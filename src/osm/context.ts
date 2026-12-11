import type { Bounds } from '../sim';

/** A flat map of a small area, in metres east and north of its centre. */
export interface Projection {
    originLat: number;
    originLng: number;
    toXY(lat: number, lng: number): { x: number; y: number };
    toLatLng(x: number, y: number): { lat: number; lng: number };
}

/** Metres in one degree of latitude, and of longitude at the equator (docs/design/sim-core.md section 4). */
export const METRES_PER_DEG_LAT = 110574;
export const METRES_PER_DEG_LNG = 111320;

/** The projection centred on a box. Good to well under a metre at the sizes the import allows. */
export function createProjection(box: Bounds): Projection {
    const originLat = (box.south + box.north) / 2;
    const originLng = (box.west + box.east) / 2;
    const kx = Math.cos((originLat * Math.PI) / 180) * METRES_PER_DEG_LNG;
    return {
        originLat,
        originLng,
        toXY: (lat, lng) => ({
            x: (lng - originLng) * kx,
            y: (lat - originLat) * METRES_PER_DEG_LAT,
        }),
        toLatLng: (x, y) => ({ lat: originLat + y / METRES_PER_DEG_LAT, lng: originLng + x / kx }),
    };
}
