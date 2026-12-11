/**
 * How big the things you can grab on the map are (UX-05). A mouse is exact, so its reach stays as
 * it always was; a finger covers about 40 px, so a coarse pointer gets bigger targets. Pure.
 */

/** Reach in pixels from a junction's centre. Mouse: its drawn radius plus 5. */
export function nodeHitRadius(coarse: boolean, drawnRadius: number): number {
    return coarse ? Math.max(COARSE_NODE_REACH_PX, drawnRadius + 5) : drawnRadius + 5;
}

/** Reach in pixels from a road's centre line. Mouse: half its drawn width plus 5. */
export function roadHitReach(coarse: boolean, roadWidthPx: number): number {
    const mouse = roadWidthPx / 2 + 5;
    return coarse ? Math.max(COARSE_ROAD_REACH_PX, mouse) : mouse;
}

/** Reach in pixels of a bend point or a "+" handle. Mouse: its drawn radius plus 5. */
export function bendHitRadius(coarse: boolean, drawnRadius: number): number {
    return coarse ? COARSE_NODE_REACH_PX : drawnRadius + 5;
}

export const COARSE_NODE_REACH_PX = 22;
export const COARSE_ROAD_REACH_PX = 16;

/** Drawn sizes in pixels. Handles are a little bigger on a touch screen so they can be seen. */
export interface DrawnSizes {
    node: number;
    bend: number;
    bendSelected: number;
    handle: number;
}

export function drawnSizes(coarse: boolean): DrawnSizes {
    return coarse
        ? { node: 10, bend: 7, bendSelected: 10, handle: 6 }
        : { node: 8, bend: 5, bendSelected: 8, handle: 4 };
}

/** True when the main pointer is a finger. Live: a tablet with a mouse attached can change. */
export function isCoarsePointer(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches
    );
}
