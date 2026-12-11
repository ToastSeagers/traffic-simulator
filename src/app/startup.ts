import './ui/startup.css';
import { Graph } from '../sim';
import { Autosave, browserStorage, describeSavedAt } from './autosave';
import { fetchExample, fetchExampleIndex } from './io/examples';
import type { ExampleInfo } from './io/examples';
import type { MapManager } from './map';
import type { UIManager } from './ui';
import { hideNotice, showNotice } from './ui/notice';
import { openSharedFragment } from './ui/shareLink';
import { showMessage } from './ui/status';
import { shouldShowWelcome, WelcomeDialog } from './ui/welcome';
import { shouldWarnOnLeave } from './unsaved';

const BLANK_MAP = JSON.stringify({ version: 3, nodes: [], edges: [] });

/**
 * Everything that happens when the page opens (UX-02, UX-07): bring back the autosaved map, offer
 * the example maps, show the welcome on a first visit, and tell the user how to begin on an empty
 * map. Called once by the Engine, after the rest is wired.
 */
export function startSession(graph: Graph, ui: UIManager, mapManager: MapManager): void {
    const storage = browserStorage();

    // --- Autosave -------------------------------------------------------------------------------
    const autosave = new Autosave(graph, () => mapManager.getView(), {
        storage,
        onProblem: () =>
            showNotice(
                'Autosave is off in this browser, so your map will not be kept if you close the page. Use Export Map to save it.'
            ),
        load: (text, view) => ui.loadMapText(text, { view, animate: false, message: null }),
        save: () => ui.scenarios.toProjectText(),
        // A save that fails turns the Unsaved changes marker on (UX-14), one that works turns it off.
        onSaveAttempt: () => ui.refreshUnsaved(),
    });
    ui.autosaveWorking = () => autosave.ok;
    // Renaming or deleting a scenario changes no road, so the graph does not announce it.
    ui.scenarios.subscribe(() => autosave.changed());
    mapManager.map.on('moveend zoomend', () => autosave.viewChanged());
    window.addEventListener('pagehide', () => autosave.flush());
    // Warn before leaving only when the map would really be lost (UX-14, see unsaved.ts).
    window.addEventListener('beforeunload', (e) => {
        const warn = shouldWarnOnLeave({
            dirty: ui.unsaved.dirty,
            autosaveOk: autosave.ok,
            empty: graph.nodes.size === 0,
            msSinceLoad: performance.now(),
        });
        if (!warn) return;
        e.preventDefault();
        e.returnValue = '';
    });

    const startFresh = (): void => {
        autosave.startFresh();
        ui.markSaved();
        ui.chooseTool('draw');
        showMessage('Started with a blank map. Undo brings your old map back.');
    };

    const restored = autosave.restore();
    if (restored.kind === 'restored') {
        showNotice(`Restored your map from ${describeSavedAt(restored.savedAt)}.`, [
            { label: 'Start fresh', run: startFresh },
        ]);
    } else {
        if (restored.kind === 'discarded') {
            showMessage(
                'The map saved in this browser could not be read, so it was cleared.',
                'warning',
                { timeoutMs: null }
            );
        }
        ui.chooseTool('draw'); // an empty map: begin by drawing
    }

    // Another tab saved over the entry: ask before replacing what this tab shows.
    window.addEventListener('storage', (e) => {
        if (!autosave.storageChanged(e.key)) return;
        showNotice(
            'This map was changed in another tab.',
            [
                {
                    label: 'Reload it',
                    run: () => {
                        const result = autosave.adoptStored();
                        if (result.kind === 'restored') {
                            showMessage(
                                'Loaded the map from the other tab. Undo brings your old map back.'
                            );
                        } else {
                            autosave.keepMine();
                            showMessage('The other tab has no saved map, so this map stays.');
                        }
                    },
                },
                { label: 'Keep this one', run: () => autosave.keepMine() },
            ],
            { dismissible: false }
        );
    });

    // --- Examples and the welcome ---------------------------------------------------------------
    let examples: ExampleInfo[] = [];
    const select = document.getElementById('example-select');
    const loadButton = document.getElementById('btn-example-load');
    if (!(select instanceof HTMLSelectElement) || !(loadButton instanceof HTMLButtonElement)) {
        throw new Error('Missing the example picker in index.html');
    }

    const openExample = (file: string): void => {
        const example = examples.find((e) => e.file === file);
        const hadMap = graph.nodes.size > 0;
        fetchExample(file)
            .then((text) => {
                hideNotice();
                ui.loadMapText(text, {
                    message:
                        `${example?.title ?? 'The example'} loaded. ${example?.teaches ?? ''}` +
                        (hadMap ? ' Undo brings your old map back.' : ''),
                });
                ui.markSaved();
            })
            .catch((err: unknown) => {
                showMessage(
                    `The example was not loaded. ${err instanceof Error ? err.message : String(err)}`,
                    'error'
                );
            });
    };

    const startBlank = (): void => {
        if (graph.nodes.size > 0) {
            ui.loadMapText(BLANK_MAP, {
                message: 'Started with a blank map. Undo brings your old map back.',
            });
            ui.markSaved();
        }
        ui.chooseTool('draw');
    };

    const welcome = new WelcomeDialog(storage, {
        openExample,
        startBlank,
        openHelp: () => ui.openHelp(),
    });
    ui.isOtherDialogOpen = () =>
        welcome.isOpen ||
        document.getElementById('share-open-modal')?.hasAttribute('open') === true;
    // A shared link (#p=...): ask before it replaces the map. The welcome stays out of its way.
    const sharedDeps = {
        // Checks the whole project the way the loader does, on a scratch graph.
        validate: (text: string): void => void new Graph().fromJSON(text),
        open: (text: string): void =>
            void ui.loadMapText(text, {
                message: 'Shared project opened. Undo brings your old map back.',
            }),
    };
    const hasSharedLink = window.location.hash.startsWith('#p=');
    if (hasSharedLink) {
        void openSharedFragment(window.location.hash, sharedDeps);
    } else if (shouldShowWelcome(storage, restored.kind === 'restored')) welcome.open();
    window.addEventListener('hashchange', () => {
        void openSharedFragment(window.location.hash, sharedDeps);
    });

    loadButton.addEventListener('click', () => {
        if (select.value !== '') openExample(select.value);
    });
    fetchExampleIndex()
        .then((list) => {
            examples = list;
            select.replaceChildren(
                ...list.map((e) => {
                    const option = document.createElement('option');
                    option.value = e.file;
                    option.textContent = e.title;
                    option.title = e.description;
                    return option;
                })
            );
            select.disabled = list.length === 0;
            loadButton.disabled = list.length === 0;
            welcome.setExamples(list);
        })
        .catch(() => {
            select.replaceChildren(new Option('Examples could not be loaded', ''));
            welcome.setExamples(null);
        });
}
