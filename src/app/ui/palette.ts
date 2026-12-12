import { VEHICLE_TYPES } from '../../sim';

/**
 * The colours the canvas draws with (UX-11). They live in index.css as --map-* and --vehicle-* custom
 * properties, one set per theme. This file is pure (no DOM): `readPalette` takes a function that
 * reads one property, so the same code serves the browser and the tests. The renderer reads the
 * palette once at start and again after each theme change, never per frame.
 */
export interface Palette {
    road: string;
    select: string;
    node: string;
    nodeOutline: string;
    nodeSelect: string;
    bend: string;
    hover: string;
    preview: string;
    ring: string;
    halo: string;
    ghost: string;
    ghostStrong: string;
    ghostOutline: string;
    lightRed: string;
    lightAmber: string;
    lightGreen: string;
    lightIdle: string;
    stopSign: string;
    giveWay: string;
    laneDivider: string;
    vehicleEdge: string;
    /** Vehicle type id to colour. */
    vehicles: Record<string, string>;
}

/** The CSS custom property of each plain palette entry. */
export const PALETTE_VARS: Record<Exclude<keyof Palette, 'vehicles'>, string> = {
    road: '--map-road',
    select: '--map-select',
    node: '--map-node',
    nodeOutline: '--map-node-outline',
    nodeSelect: '--map-node-select',
    bend: '--map-bend',
    hover: '--map-hover',
    preview: '--map-preview',
    ring: '--map-ring',
    halo: '--map-halo',
    ghost: '--map-ghost',
    ghostStrong: '--map-ghost-strong',
    ghostOutline: '--map-ghost-outline',
    lightRed: '--map-light-red',
    lightAmber: '--map-light-amber',
    lightGreen: '--map-light-green',
    lightIdle: '--map-light-idle',
    stopSign: '--map-stop-sign',
    giveWay: '--map-give-way',
    laneDivider: '--lane-divider',
    vehicleEdge: '--vehicle-edge',
};

/** Used only when index.css does not define a variable, so a typo shows as grey, not as nothing. */
export const MISSING_COLOUR = '#888888';

/** Reads every palette colour through `read` (a property name in, its value out, '' when unset). */
export function readPalette(read: (property: string) => string): Palette {
    const get = (property: string): string => read(property).trim() || MISSING_COLOUR;
    const palette = { vehicles: {} } as Palette;
    for (const key of Object.keys(PALETTE_VARS) as (keyof typeof PALETTE_VARS)[]) {
        palette[key] = get(PALETTE_VARS[key]);
    }
    for (const type of VEHICLE_TYPES) palette.vehicles[type.id] = get(type.colourVar);
    return palette;
}

/** The palette from the page's computed style (browser only). */
export function readPagePalette(): Palette {
    const style = getComputedStyle(document.documentElement);
    return readPalette((property) => style.getPropertyValue(property));
}
