import { showMessage } from '../ui/status';

/**
 * Saves the project text (the map and its scenarios) as the browser's download, named after the
 * map name box (traffic-sim-corridor.json), or traffic_map.json when the box is empty.
 */
export function exportMap(json: string, fileName = 'traffic_map.json'): void {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
}

/** What the caller wants done after a map file has replaced the graph. */
export interface ImportHooks {
    /** The graph was replaced. `warnings` lists problems the loader repaired (often empty). */
    onLoaded: (warnings: string[]) => void;
}

/**
 * Loads the file chosen in a file input into the graph. No prompt first: the import is one undo
 * step, so Undo brings the old map back. A bad file leaves the current map untouched and shows
 * the loader's message. The input is emptied afterwards so the same file can be chosen again.
 */
export function importMap(
    input: HTMLInputElement,
    load: (text: string) => string[],
    hooks: ImportHooks
): void {
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        try {
            const text = reader.result;
            if (typeof text !== 'string') throw new Error('The file could not be read as text.');
            const warnings = load(text);
            hooks.onLoaded(warnings);
        } catch (err) {
            showMessage(
                `The map was not loaded. ${err instanceof Error ? err.message : String(err)}`,
                'error'
            );
        } finally {
            // Reset file input so the same file can be chosen again
            input.value = '';
        }
    };
    reader.onerror = () => {
        showMessage('The map was not loaded. The file could not be read.', 'error');
        input.value = '';
    };
    reader.readAsText(file);
}

/** One line for the status area when a loaded map needed repairs, or null when it was clean. */
export function describeWarnings(warnings: string[]): string | null {
    if (warnings.length === 0) return null;
    const shown = warnings.slice(0, 3).join(' ');
    const more = warnings.length > 3 ? ` and ${warnings.length - 3} more` : '';
    const count = warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`;
    return `Map loaded with ${count}: ${shown}${more}`;
}
