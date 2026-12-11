import type { LatLng } from '../../sim';

/**
 * Framing the map above a bottom sheet (UX-05). On a phone the sheet covers the bottom of the map,
 * so a view is centred in the part that shows, not on the whole container. Pure Web Mercator
 * maths (the maths of Leaflet's default projection, 256 px tiles), so it is tested without a map.
 */

const TILE_PX = 256;
const MAX_LAT = 85.0511287798;

function worldPixelY(lat: number, zoom: number): number {
    const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const sin = Math.sin((clamped * Math.PI) / 180);
    const scale = TILE_PX * 2 ** zoom;
    return scale * (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI));
}

function latFromWorldPixelY(y: number, zoom: number): number {
    const scale = TILE_PX * 2 ** zoom;
    const n = Math.PI - (2 * Math.PI * y) / scale;
    return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** The point `pixelsDown` screen pixels below `at` at this zoom (negative: above it). */
export function shiftDown(at: LatLng, zoom: number, pixelsDown: number): LatLng {
    if (pixelsDown === 0) return { lat: at.lat, lng: at.lng };
    return { lat: latFromWorldPixelY(worldPixelY(at.lat, zoom) + pixelsDown, zoom), lng: at.lng };
}

/**
 * Where the map's own centre must go so that `view` appears in the middle of the part of the map
 * not covered by `coveredBottomPx` of sheet. The covered part is below, so the centre moves south.
 */
export function mapCentreFor(view: LatLng, zoom: number, coveredBottomPx: number): LatLng {
    return shiftDown(view, zoom, coveredBottomPx / 2);
}

/** The reverse: the middle of the part that shows, given where the map's own centre is. */
export function visibleCentre(mapCentre: LatLng, zoom: number, coveredBottomPx: number): LatLng {
    return shiftDown(mapCentre, zoom, -coveredBottomPx / 2);
}
