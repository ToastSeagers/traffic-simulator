/**
 * Finds an element by id and throws when it is missing, so a broken index.html fails at
 * start-up with a clear message instead of later with a null error.
 * The element type is the caller's claim (for example `byId<HTMLInputElement>('node-name')`).
 */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing element #${id}`);
    return el as T;
}
