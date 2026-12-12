import { MapNameField } from './ui/exportActions';
import { checkDemand } from '../sim';
import type { Graph, MapView } from '../sim';
import { byId } from './dom';
import { HISTORY_LIMIT, GraphHistory } from './history';
import { ScenarioController } from './scenarios';
import { ShareLink } from './ui/shareLink';
import { appBuild, mapFileName } from './export/meta';
import { savedMapName } from './export/context';
import { ScenarioPanel } from './ui/scenarioPanel';
// The Fast run and Import roads panels load late (OPS-07), but their boxes are in the page from the
// start, so their styles load with it: no unstyled flash before the panels arrive.
import './ui/fastRun.css';
import './ui/importRoads.css';
import { describeWarnings, exportMap, importMap } from './io/mapFile';
import type { MapManager } from './map';
import type { Renderer } from './renderer';
import { clearFieldErrorOnInput } from './ui/fields';
import { HelpDialog } from './ui/help';
import { ContentsList } from './ui/contentsList';
import { Inspector } from './ui/inspector';
import { MapInput } from './ui/mapInput';
import { PhoneLayout } from './ui/phoneLayout';
import type { EditorState } from './ui/mapInput';
import type { SelectionModel } from './ui/selection';
import { focusKind, resolveShortcut, shortcutText } from './ui/shortcuts';
import type { Shortcut, ShortcutId } from './ui/shortcuts';
import { onMac, ShortcutsDialog } from './ui/shortcutsDialog';
import { startWarning } from './ui/startCheck';
import { clearMessage, showMessage, TOOL_HINTS } from './ui/status';
import { UnsavedChanges } from './unsaved';

const EMPTY_HINT =
    'Click the map to place an intersection. Click one intersection, then another, to join them with a road. Esc stops.';
const EMPTY_HINT_LOCKED =
    'Load an example map from the panel, or press Edit anyway in the Edit Tools to draw roads.';

/**
 * Wires the panel together: the mode and tool buttons, Export / Import, the keyboard shortcuts,
 * and the modules that do the real work (Inspector, MapInput, HelpDialog, mapFile).
 */
export class UIManager {
    /** Called after a map file has replaced the graph. Engine sets it to reset the run. */
    onGraphReplaced: () => void = () => {};
    /** Called when the user switches to Edit Mode. Engine sets it to pause the run. */
    onEnterEdit: () => void = () => {};
    /** True while a dialog this class does not own (the welcome) is open, so keys do nothing behind it. */
    isOtherDialogOpen: () => boolean = () => false;
    /** Whether autosave is keeping the map (UX-02). Startup sets it; the Unsaved changes marker reads it. */
    autosaveWorking: () => boolean = () => true;
    /** The map as it was at the last export, import, example load or Start fresh (UX-14). */
    readonly unsaved: UnsavedChanges;

    private readonly state: EditorState = { mode: 'edit', editSubMode: 'select', locked: false };
    private readonly selection: SelectionModel;
    private readonly inspector: Inspector;
    private readonly mapInput: MapInput;
    private readonly help: HelpDialog;
    private readonly shortcuts: ShortcutsDialog;
    private readonly history: GraphHistory;
    /** The base map and its scenarios (EXP-01). Startup and autosave read and write through it. */
    readonly scenarios: ScenarioController;
    /** Whether Space should pause or start. Follows the Start, Pause and Reset buttons. */
    private running = false;
    /** The late-loaded panels' one-off load (see loadLatePanels), and whether it has finished. */
    private latePanels: Promise<void> | null = null;
    private latePanelsReady = false;

    private readonly btnEditMode = byId<HTMLButtonElement>('btn-edit-mode');
    private readonly btnSimMode = byId<HTMLButtonElement>('btn-sim-mode');
    private readonly editTools = byId('edit-tools');
    private readonly simTools = byId('sim-tools');
    private readonly btnToolSelect = byId<HTMLButtonElement>('btn-tool-select');
    private readonly btnToolDraw = byId<HTMLButtonElement>('btn-tool-draw');
    private readonly btnToolStop = byId<HTMLButtonElement>('btn-tool-stop');
    private readonly btnUndo = byId<HTMLButtonElement>('btn-undo');
    private readonly btnRedo = byId<HTMLButtonElement>('btn-redo');
    private readonly toolInstruction = byId('tool-instruction');
    private readonly btnRemovePoint = byId<HTMLButtonElement>('btn-remove-point');
    private readonly fileImport = byId<HTMLInputElement>('file-import');
    private readonly unsavedMarker = byId('unsaved-marker');

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly mapManager: MapManager
    ) {
        this.selection = renderer.selection;
        // First, so a refused scenario edit is put back before undo history records it.
        this.scenarios = new ScenarioController(graph);
        // Taken now, while the map is still empty: a new page has nothing unsaved.
        this.unsaved = new UnsavedChanges(() => this.scenarios.toProjectText(true));
        this.scenarios.onBlocked = (reason) => {
            this.mapInput.abortGestures();
            this.selection.clear();
            this.renderer.draw();
            showMessage(reason, 'warning', { timeoutMs: 10_000 });
        };
        this.scenarios.onPruned = (count) =>
            showMessage(
                `${count} ${count === 1 ? 'scenario change was' : 'scenario changes were'} dropped because the road or junction they changed is gone. Undo brings ${count === 1 ? 'it' : 'them'} back.`,
                'warning'
            );
        this.inspector = new Inspector(graph, renderer, this.selection);
        new ContentsList(graph, renderer, mapManager, this.selection);
        this.mapInput = new MapInput(
            graph,
            renderer,
            mapManager,
            this.selection,
            this.state,
            (edit) => this.history.amendLastStep(edit)
        );
        this.help = new HelpDialog();
        this.shortcuts = new ShortcutsDialog();
        // Undo covers the whole project: the base map and its scenarios, which one is open included.
        this.history = new GraphHistory(graph, HISTORY_LIMIT, {
            snapshot: () => this.scenarios.toProjectText(true),
            restore: (text) => {
                this.scenarios.loadProjectText(text, { keepRunAndView: true });
            },
        });
        this.history.onUpdate = () => this.updateHistoryButtons();
        // A rename or delete changes no road, so the graph does not announce it: record it here.
        this.scenarios.subscribe(() => this.history.record());
        this.scenarios.subscribe(() => this.refreshUnsaved());
        graph.onChange(() => this.refreshUnsaved());
        this.inspector.scenarioName = () => this.scenarios.active?.name ?? null;
        new ScenarioPanel(this.scenarios, (message) => this.afterScenarioSwitch(message));
        new MapNameField();
        new ShareLink(() => {
            this.graph.view = mapManager.getView();
            return this.scenarios.toProjectText();
        }, appBuild().appVersion);

        this.initEventListeners();
        // Phones: a bottom sheet, and road drawing behind "Edit anyway" (UX-05).
        const phone = new PhoneLayout();
        phone.onLockChange = (locked) => this.setLocked(locked);
        this.setLocked(phone.locked);
        // Views are framed in the part of the map above the sheet. The first call also moves the
        // starting view there; later ones leave the map where it is.
        mapManager.setCoveredBottom(phone.coveredPx, true);
        phone.onSheetChange = (px) => mapManager.setCoveredBottom(px);
        graph.onChange(() => this.updateEmptyState());
        // Imported roads carry OpenStreetMap's licence: show the credit on the map while they are there.
        graph.onChange(() => mapManager.setRoadCredit(graph.sources.length > 0));
        this.addShortcutTooltips();
        this.updateHistoryButtons();
        // Make the starting state consistent (also turns double-click zoom off in Edit Mode).
        this.setMode('edit');
        // The heavier panels are not needed at first paint: load them once the page is idle.
        const idle = (window as { requestIdleCallback?: (fn: () => void) => number })
            .requestIdleCallback;
        // Opening the import block before the idle load has run starts the load at once.
        document
            .getElementById('osm-import')
            ?.addEventListener('click', () => void this.loadLatePanels(), { once: true });
        if (idle) idle(() => void this.loadLatePanels());
        else setTimeout(() => void this.loadLatePanels(), 200);
    }

    /**
     * Builds the Fast run, Import roads, Compare, Signal timings, Green waves and Calibration panels (BUG-14, OPS-07). Their code
     * is a separate chunk so the first load is smaller. Each panel reads the current map when it is
     * built, so building late loses nothing. Safe to call again: it loads once. Entering Sim Mode
     * calls it too, in case the user got there before the idle load ran.
     */
    private loadLatePanels(): Promise<void> {
        this.latePanels ??= (async () => {
            const [compare, optimise, coordination, calibration, fastRun, importRoads] =
                await Promise.all([
                    import('./ui/comparePanel'),
                    import('./ui/optimisePanel'),
                    import('./ui/coordinationPanel'),
                    import('./ui/calibrationPanel'),
                    // OPS-07: the Fast run and OpenStreetMap import panels (and the whole src/osm code
                    // behind the import) are not needed to draw or edit, so they load with the rest.
                    import('./ui/fastRun'),
                    import('./ui/importRoads'),
                ]);
            const mapManager = this.mapManager;
            new compare.ComparePanel(this.scenarios, this.graph);
            new optimise.OptimisePanel(this.scenarios, this.graph, (message) =>
                this.afterScenarioSwitch(message)
            );
            new coordination.CoordinationPanel(this.scenarios, this.graph, this.renderer);
            new calibration.CalibrationPanel(this.scenarios, this.graph);
            new fastRun.FastRunPanel(this.scenarios, this.graph);
            new importRoads.ImportRoadsPanel({
                getBounds: () => mapManager.getVisibleBounds(),
                onViewChanged: (fn) => mapManager.map.on('moveend', fn),
                hasContent: () => this.graph.nodes.size > 0 || this.scenarios.scenarios.length > 0,
                hasScenarios: () => this.scenarios.scenarios.length > 0,
                getProjectText: () => this.scenarios.toProjectText(),
                showPreview: (preview) => this.renderer.setImportPreview(preview),
                // The view stays where it is: the box that was imported is the box on screen.
                apply: (text) =>
                    this.loadMapText(text, {
                        view: mapManager.getView(),
                        animate: false,
                        message: null,
                    }),
            });
            this.latePanelsReady = true;
        })().catch(() => {
            // Most likely offline after a new version was uploaded: a reload fetches the new chunks.
            this.latePanels = null;
            showMessage(
                'Some tools could not load. Check your connection and reload the page.',
                'error'
            );
        });
        return this.latePanels;
    }

    /**
     * Records that the map is safe in a file now: after an export, a file import, an example load
     * or Start fresh (UX-14). Other loads (an OpenStreetMap import, a restored autosave) do not count.
     */
    markSaved(): void {
        this.unsaved.markSaved();
        this.refreshUnsaved();
    }

    /**
     * Shows "Unsaved changes" next to Export Map while autosave is not working and the map differs
     * from the last file. With autosave working the map is kept, so there is no marker. Cheap when
     * autosave works: the map is not read at all.
     */
    refreshUnsaved(): void {
        this.unsavedMarker.hidden = this.autosaveWorking() || !this.unsaved.dirty;
    }

    /** True in Edit Mode. */
    get editing(): boolean {
        return this.state.mode === 'edit';
    }

    /** Picks the Select or Draw Road tool (the startup code picks Draw for an empty map). */
    chooseTool(tool: 'select' | 'draw'): void {
        this.setEditSubMode(tool);
    }

    /** Opens Help (the welcome offers it). */
    openHelp(): void {
        this.help.open();
    }

    /**
     * Replaces the map with a map file's text (an example or an autosave), the same way Import does:
     * checked first, one undo step, the run restarts. Throws the loader's MapFileError for a bad
     * file, leaving the current map as it is. `view` overrides the file's own view; `message` is
     * the line to show after (null shows none, so the caller can show its own). Returns the loader's
     * warnings.
     */
    loadMapText(
        text: string,
        options: { view?: MapView | null; animate?: boolean; message?: string | null } = {}
    ): string[] {
        const warnings = this.scenarios.loadProjectText(text);
        if (options.view) this.graph.view = options.view;
        this.afterImport(warnings, options);
        return warnings;
    }

    /** A click on the map (not a drag). main.ts calls this. */
    handleMapClick(lat: number, lng: number): void {
        this.mapInput.handleClick(lat, lng);
    }

    /** Shows a message in the status area (main.ts uses it to say the run was reset). */
    updateSelectionUI(text: string): void {
        showMessage(text);
    }

    private initEventListeners(): void {
        this.btnEditMode.addEventListener('click', () => this.setMode('edit'));
        this.btnSimMode.addEventListener('click', () => this.setMode('sim'));
        this.btnToolSelect.addEventListener('click', () => this.setEditSubMode('select'));
        this.btnToolDraw.addEventListener('click', () => this.setEditSubMode('draw'));
        this.btnToolStop.addEventListener('click', () => this.setEditSubMode('stop'));

        this.btnRemovePoint.addEventListener('click', () =>
            this.mapInput.removeSelectedBendPoint()
        );
        // Finishing a road is a double-click or Enter; a touch screen has neither, so offer a button.
        const finishRoad = byId<HTMLButtonElement>('btn-finish-road');
        finishRoad.addEventListener('click', () => {
            if (this.mapInput.finishRoad()) showMessage('Road finished. Tap to start another.');
        });
        this.selection.subscribe(() => {
            this.btnRemovePoint.disabled = this.selection.bendPoint === null;
            finishRoad.hidden = !(
                this.state.editSubMode === 'draw' && this.selection.drawingStart !== null
            );
        });

        byId('btn-add-curve-point').addEventListener('click', () =>
            this.mapInput.addCurvePointToSelectedRoad()
        );
        this.btnUndo.addEventListener('click', () => this.undo());
        this.btnRedo.addEventListener('click', () => this.redo());

        byId('btn-export').addEventListener('click', () => this.exportMap());
        byId('btn-import-trigger').addEventListener('click', () => this.fileImport.click());
        this.fileImport.addEventListener('change', () =>
            importMap(this.fileImport, (text) => this.scenarios.loadProjectText(text), {
                onLoaded: (w) => {
                    this.markSaved();
                    this.afterImport(w);
                },
            })
        );

        // Warn when Start would give an empty run. Start itself is wired in main.ts.
        byId('btn-start').addEventListener('click', () => {
            this.running = true;
            this.warnIfNothingToRun();
        });
        // Anything that stops the run, so Space knows to start it next.
        for (const id of ['btn-pause', 'btn-reset', 'btn-random-seed']) {
            byId(id).addEventListener('click', () => (this.running = false));
        }
        byId('seed-input').addEventListener('change', () => (this.running = false));

        clearFieldErrorOnInput();
        document.addEventListener('keydown', (e) => this.handleKey(e));
    }

    private handleKey(e: KeyboardEvent): void {
        const shortcut = resolveShortcut(e, {
            mode: this.state.mode,
            dialogOpen: this.help.isOpen || this.shortcuts.isOpen || this.isOtherDialogOpen(),
            focus: focusKind(e.target),
        });
        if (!shortcut) return;
        if (shortcut.preventDefault) e.preventDefault();
        this.runShortcut(shortcut, e);
    }

    private runShortcut(shortcut: Shortcut, e: KeyboardEvent): void {
        switch (shortcut.id) {
            case 'select-tool':
                this.setEditSubMode('select');
                break;
            case 'draw-tool':
                this.setEditSubMode('draw');
                break;
            case 'edit-mode':
                this.setMode('edit');
                break;
            case 'sim-mode':
                this.setMode('sim');
                break;
            case 'start-pause':
                byId(this.running ? 'btn-pause' : 'btn-start').click();
                break;
            case 'undo':
                this.undo();
                break;
            case 'redo':
                this.redo();
                break;
            case 'delete':
                if (this.selection.bendPoint !== null) {
                    this.mapInput.removeSelectedBendPoint();
                    e.preventDefault();
                } else if (this.inspector.deleteSelection() && e.key === 'Backspace') {
                    // Old browsers treat Backspace as "back".
                    e.preventDefault();
                }
                break;
            case 'deselect':
                this.mapInput.dismiss();
                break;
            case 'finish-road':
                if (this.state.editSubMode === 'draw' && this.mapInput.finishRoad()) {
                    showMessage('Road finished. Click to start another.');
                }
                break;
            case 'export':
                this.exportMap();
                break;
            case 'import':
                this.fileImport.click();
                break;
            case 'shortcuts':
                this.shortcuts.open();
                break;
            default:
                break;
        }
    }

    private exportMap(): void {
        this.graph.view = this.mapManager.getView();
        exportMap(this.scenarios.toProjectText(), mapFileName(savedMapName()));
        this.markSaved();
    }

    /** Goes back one step. The run restarts, because the map under it changed. */
    undo(): void {
        if (this.history.undo()) this.afterRestore('Undone.');
        else showMessage('Nothing to undo.');
    }

    /** Re-does the step that was undone. */
    redo(): void {
        if (this.history.redo()) this.afterRestore('Redone.');
        else showMessage('Nothing to redo.');
    }

    /** The map was put back by undo or redo: drop the selection and any half-drawn road. */
    private afterRestore(message: string): void {
        this.mapInput.abortGestures();
        this.selection.clear();
        this.onGraphReplaced();
        this.renderer.draw();
        showMessage(message);
    }

    /** A scenario was opened, created, copied or deleted: restart the run and drop the selection. */
    private afterScenarioSwitch(message: string): void {
        this.mapInput.abortGestures();
        this.selection.clear();
        this.onGraphReplaced();
        this.renderer.draw();
        showMessage(message);
    }

    private updateHistoryButtons(): void {
        this.btnUndo.disabled = !this.history.canUndo;
        this.btnRedo.disabled = !this.history.canRedo;
    }

    /** Shows each shortcut in its button's tooltip, in the keys of this computer. */
    private addShortcutTooltips(): void {
        const mac = onMac();
        const tips: Array<[string, string, ShortcutId]> = [
            ['btn-undo', 'Undo', 'undo'],
            ['btn-redo', 'Redo', 'redo'],
            ['btn-tool-select', 'Select tool', 'select-tool'],
            ['btn-tool-draw', 'Draw Road tool', 'draw-tool'],
            ['btn-edit-mode', 'Edit Mode', 'edit-mode'],
            ['btn-sim-mode', 'Simulation Mode', 'sim-mode'],
            ['btn-export', 'Export Map', 'export'],
            ['btn-import-trigger', 'Import Map', 'import'],
            ['btn-shortcuts', 'Keyboard shortcuts', 'shortcuts'],
        ];
        for (const [id, name, shortcut] of tips) {
            byId(id).title = `${name} (${shortcutText(shortcut, mac)})`;
        }
    }

    /** A map file has replaced the graph: start a fresh run, drop the selection, show its view. */
    private afterImport(
        warnings: string[],
        options: { animate?: boolean; message?: string | null } = {}
    ): void {
        this.onGraphReplaced();
        this.selection.clear();
        this.mapManager.showView(this.graph.view, this.graph.getBounds(), options.animate ?? true);
        this.renderer.draw();
        const message = describeWarnings(warnings);
        if (message) showMessage(message, 'warning');
        else if (options.message === null) return;
        else if (options.message !== undefined) showMessage(options.message);
        else if (this.history.canUndo) {
            showMessage(
                `Map loaded. Undo (${shortcutText('undo', onMac())}) brings your old map back.`
            );
        } else showMessage('Map loaded.');
    }

    private setMode(mode: 'edit' | 'sim'): void {
        this.state.mode = mode;
        // Drop half-finished gestures and highlights so nothing stale carries across modes.
        this.mapInput.abortGestures();
        this.renderer.hoveredEdges = null;
        const editing = mode === 'edit';
        if (editing) {
            this.running = false;
            this.onEnterEdit();
        }
        this.updateEmptyState();
        this.btnEditMode.classList.toggle('active', editing);
        this.btnSimMode.classList.toggle('active', !editing);
        this.btnEditMode.setAttribute('aria-pressed', String(editing));
        this.btnSimMode.setAttribute('aria-pressed', String(!editing));
        this.editTools.classList.toggle('hidden', !editing);
        this.simTools.classList.toggle('hidden', editing);
        if (editing) {
            this.mapManager.map.doubleClickZoom.disable();
        } else {
            this.selection.clear();
            this.mapManager.map.doubleClickZoom.enable();
            if (!this.latePanelsReady) {
                showMessage('Loading the analysis tools...', 'info', { timeoutMs: null });
                void this.loadLatePanels().then(() => {
                    if (this.latePanelsReady) clearMessage();
                });
            }
        }
    }

    /** Phone lock on or off: when it goes on, drop any half-drawn road and go back to Select. */
    private setLocked(locked: boolean): void {
        this.state.locked = locked;
        if (locked) {
            this.mapInput.abortGestures();
            this.setEditSubMode('select');
        }
        this.updateEmptyState();
    }

    private setEditSubMode(subMode: 'select' | 'draw' | 'stop'): void {
        // On a locked phone only Select is on offer (a keyboard shortcut could still ask).
        if (this.state.locked) subMode = 'select';
        this.state.editSubMode = subMode;
        const selecting = subMode === 'select';
        const tools: [HTMLButtonElement, string][] = [
            [this.btnToolSelect, 'select'],
            [this.btnToolDraw, 'draw'],
            [this.btnToolStop, 'stop'],
        ];
        for (const [button, name] of tools) {
            button.classList.toggle('active', subMode === name);
            button.setAttribute('aria-pressed', String(subMode === name));
        }
        this.toolInstruction.textContent = TOOL_HINTS[subMode];
        // Drawing, and the stop tool in the middle of a road, start from a clean slate.
        this.selection.setDrawingStart(null);
        if (!selecting) this.selection.clear();
    }

    /**
     * On an empty map in Edit Mode, shows how to begin and hides the Selection box ("Nothing
     * selected" has nothing to say yet).
     */
    private updateEmptyState(): void {
        const empty = this.graph.nodes.size === 0;
        const hint = byId('empty-hint');
        hint.hidden = !(empty && this.editing);
        hint.textContent = this.state.locked ? EMPTY_HINT_LOCKED : EMPTY_HINT;
        byId('selection-info').classList.toggle('hidden', empty);
    }

    private warnIfNothingToRun(): void {
        const { usable, problems } = checkDemand(this.graph);
        const warning = startWarning({
            roadCount: this.graph.edges.size,
            runnableTrips: usable.filter((trip) => trip.vehPerHour > 0).length,
            blockedTrips: problems.length,
        });
        if (warning) showMessage(warning, 'warning');
    }
}
