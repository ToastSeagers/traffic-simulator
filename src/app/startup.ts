import './ui/startup.css';
import type { Graph } from '../sim';
import { Autosave, browserStorage, describeSavedAt } from './autosave';
import type { MapManager } from './map';
import type { UIManager } from './ui';
import { showNotice } from './ui/notice';
import { showMessage } from './ui/status';

/**
 * Everything that happens when the page opens (UX-02): bring back the autosaved map and watch for
 * another tab changing it. Called once by the Engine, after the rest is wired.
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
    });
    mapManager.map.on('moveend zoomend', () => autosave.viewChanged());
    window.addEventListener('pagehide', () => autosave.flush());

    const startFresh = (): void => {
        autosave.startFresh();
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
}
