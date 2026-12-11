import { checkDemand } from '../sim';
import type { Graph } from '../sim';
import { byId } from './dom';
import { describeWarnings, exportMap, importMap } from './io/mapFile';
import type { MapManager } from './map';
import type { Renderer } from './renderer';
import { clearFieldErrorOnInput } from './ui/fields';
import { HelpDialog } from './ui/help';
import { Inspector } from './ui/inspector';
import { MapInput } from './ui/mapInput';
import type { EditorState } from './ui/mapInput';
import type { SelectionModel } from './ui/selection';
import { startWarning } from './ui/startCheck';
import { showMessage, TOOL_HINTS } from './ui/status';

/**
 * Wires the panel together: the mode and tool buttons, Export / Import, the keyboard shortcuts,
 * and the modules that do the real work (Inspector, MapInput, HelpDialog, mapFile).
 */
export class UIManager {
    /** Called after a map file has replaced the graph. Engine sets it to reset the run. */
    onGraphReplaced: () => void = () => {};
    /** Called when the user switches to Edit Mode. Engine sets it to pause the run. */
    onEnterEdit: () => void = () => {};

    private readonly state: EditorState = { mode: 'edit', editSubMode: 'select' };
    private readonly selection: SelectionModel;
    private readonly inspector: Inspector;
    private readonly mapInput: MapInput;
    private readonly help: HelpDialog;

    private readonly btnEditMode = byId<HTMLButtonElement>('btn-edit-mode');
    private readonly btnSimMode = byId<HTMLButtonElement>('btn-sim-mode');
    private readonly editTools = byId('edit-tools');
    private readonly simTools = byId('sim-tools');
    private readonly btnToolSelect = byId<HTMLButtonElement>('btn-tool-select');
    private readonly btnToolDraw = byId<HTMLButtonElement>('btn-tool-draw');
    private readonly toolInstruction = byId('tool-instruction');
    private readonly fileImport = byId<HTMLInputElement>('file-import');

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly mapManager: MapManager
    ) {
        this.selection = renderer.selection;
        this.inspector = new Inspector(graph, renderer, this.selection);
        this.mapInput = new MapInput(graph, renderer, mapManager, this.selection, this.state);
        this.help = new HelpDialog();

        this.initEventListeners();
        // Make the starting state consistent (also turns double-click zoom off in Edit Mode).
        this.setMode('edit');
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

        byId('btn-export').addEventListener('click', () =>
            exportMap(this.graph, this.mapManager.getView())
        );
        byId('btn-import-trigger').addEventListener('click', () => this.fileImport.click());
        this.fileImport.addEventListener('change', () =>
            importMap(this.fileImport, this.graph, { onLoaded: (w) => this.afterImport(w) })
        );

        // Warn when Start would give an empty run. Start itself is wired in main.ts.
        byId('btn-start').addEventListener('click', () => this.warnIfNothingToRun());

        clearFieldErrorOnInput();
        document.addEventListener('keydown', (e) => this.handleKey(e));
    }

    private handleKey(e: KeyboardEvent): void {
        if (this.state.mode !== 'edit') return;
        // Escape inside the Help dialog closes the dialog (the browser does that), nothing else.
        if (this.help.isOpen) return;

        if (e.key === 'Escape') {
            this.mapInput.dismiss();
            return;
        }

        // Typing, or a focused button or dropdown, must never delete the selection.
        if (
            e.target instanceof Element &&
            e.target.closest('input, select, textarea, button, [contenteditable]')
        )
            return;

        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (this.inspector.deleteSelection() && e.key === 'Backspace') {
                // Old browsers treat Backspace as "back".
                e.preventDefault();
            }
        }
    }

    /** A map file has replaced the graph: start a fresh run, drop the selection, show its view. */
    private afterImport(warnings: string[]): void {
        this.onGraphReplaced();
        this.selection.clear();
        this.mapManager.showView(this.graph.view, this.graph.getBounds());
        this.renderer.draw();
        const message = describeWarnings(warnings);
        if (message) showMessage(message, 'warning');
        else showMessage('Map loaded.');
    }

    private setMode(mode: 'edit' | 'sim'): void {
        this.state.mode = mode;
        // Drop half-finished gestures and highlights so nothing stale carries across modes.
        this.mapInput.abortGestures();
        this.renderer.hoveredEdges = null;
        const editing = mode === 'edit';
        if (editing) this.onEnterEdit();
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
        }
    }

    private setEditSubMode(subMode: 'select' | 'draw'): void {
        this.state.editSubMode = subMode;
        const selecting = subMode === 'select';
        this.btnToolSelect.classList.toggle('active', selecting);
        this.btnToolDraw.classList.toggle('active', !selecting);
        this.btnToolSelect.setAttribute('aria-pressed', String(selecting));
        this.btnToolDraw.setAttribute('aria-pressed', String(!selecting));
        this.toolInstruction.textContent = selecting ? TOOL_HINTS.select : TOOL_HINTS.draw;
        if (selecting) this.selection.setDrawingStart(null);
        else this.selection.clear();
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
