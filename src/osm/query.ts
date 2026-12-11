import {
    BOX_MAX_KM2,
    BOX_MAX_SIDE_KM,
    BOX_WARN_KM2,
    DROPPED_SERVICE,
    HIGHWAY_CLASSES,
    QUERY_VERSION,
    SERVER_MAXSIZE,
    SERVER_TIMEOUT_S,
} from './config';
import type { HighwayClass } from './config';
import { METRES_PER_DEG_LAT, METRES_PER_DEG_LNG } from './context';
import type { Bounds, QueryBlocks } from './types';

const DEFAULT_BLOCKS: QueryBlocks = { restrictions: true, stops: true };

/**
 * Rounds a box outwards to 4 decimals (about 11 m). The 1e-6 guards float error: 18.4840 * 1e4 is
 * 184840.00000000003 and ceil would give 18.4841. The query, the cache key and the converter's clip
 * all use the rounded box, so a cached response and its box always agree.
 */
export function roundBox(b: Bounds): Bounds {
    const down = (v: number): number => Math.floor(v * 1e4 + 1e-6) / 1e4;
    const up = (v: number): number => Math.ceil(v * 1e4 - 1e-6) / 1e4;
    return { south: down(b.south), west: down(b.west), north: up(b.north), east: up(b.east) };
}

/** Width, height and area of a box in kilometres (same constants as the simulation's projection). */
export function boxAreaKm2(b: Bounds): { widthKm: number; heightKm: number; areaKm2: number } {
    const midLat = (b.south + b.north) / 2;
    const widthKm =
        ((b.east - b.west) * Math.cos((midLat * Math.PI) / 180) * METRES_PER_DEG_LNG) / 1000;
    const heightKm = ((b.north - b.south) * METRES_PER_DEG_LAT) / 1000;
    return { widthKm, heightKm, areaKm2: widthKm * heightKm };
}

export interface BoxCheck {
    ok: boolean;
    warn: boolean;
    message: string;
    widthKm: number;
    heightKm: number;
    areaKm2: number;
}

/** Whether a box may be imported: refused above 4 km2 or a 3 km side, warned above 2 km2. */
export function checkBox(b: Bounds): BoxCheck {
    const { widthKm, heightKm, areaKm2 } = boxAreaKm2(b);
    const finite = [b.south, b.west, b.north, b.east].every((v) => Number.isFinite(v));
    const base = { widthKm, heightKm, areaKm2 };
    if (
        !finite ||
        b.north <= b.south ||
        b.east <= b.west ||
        Math.abs(b.south) > 85 ||
        Math.abs(b.north) > 85
    ) {
        return { ok: false, warn: false, message: 'This area is not valid.', ...base };
    }
    if (widthKm > BOX_MAX_SIDE_KM || heightKm > BOX_MAX_SIDE_KM || areaKm2 > BOX_MAX_KM2) {
        return {
            ok: false,
            warn: false,
            message: `This area is too big to import (${areaKm2.toFixed(1)} km\u00b2). Zoom in until it is under ${BOX_MAX_KM2} km\u00b2.`,
            ...base,
        };
    }
    if (areaKm2 > BOX_WARN_KM2) {
        return {
            ok: true,
            warn: true,
            message: `This is a large area (${areaKm2.toFixed(1)} km\u00b2). The import may be slow.`,
            ...base,
        };
    }
    return { ok: true, warn: false, message: '', ...base };
}

function sortedClasses(classes: HighwayClass[]): HighwayClass[] {
    for (const c of classes) {
        if (!HIGHWAY_CLASSES.some((known) => known === c)) {
            throw new Error(`Unknown road class: ${String(c)}`);
        }
    }
    return [...classes].sort();
}

const fmt = (n: number): string => n.toFixed(4);
const boxText = (b: Bounds): string =>
    `(${fmt(b.south)},${fmt(b.west)},${fmt(b.north)},${fmt(b.east)})`;

/**
 * The Overpass QL request (docs/design/osm-import.md section 6): roads, their nodes, turn
 * restrictions, and bus stops and taxi ranks, in one request. Access rules are applied by the
 * converter, so skipped ways can be counted. Throws for a class that is not in HIGHWAY_CLASSES.
 */
export function buildQuery(
    box: Bounds,
    classes: HighwayClass[],
    blocks: QueryBlocks = DEFAULT_BLOCKS
): string {
    const sorted = sortedClasses(classes);
    const b = boxText(box);
    const service = sorted.includes('service')
        ? `["service"!~"^(${DROPPED_SERVICE.join('|')})$"]`
        : '';
    let q = `[out:json][timeout:${SERVER_TIMEOUT_S}][maxsize:${SERVER_MAXSIZE}];\n`;
    q += `way["highway"~"^(${sorted.join('|')})$"]["area"!="yes"]${service}${b}->.roads;\n`;
    q += '(.roads; node(w.roads););\nout body qt;\n';
    if (blocks.restrictions) {
        q += 'rel(bw.roads)["type"="restriction"];\nout body qt;\n';
    }
    if (blocks.stops) {
        q += '(\n';
        q += `  node["highway"="bus_stop"]${b};\n`;
        q += `  node["public_transport"="platform"]["bus"="yes"]${b};\n`;
        q += `  nwr["amenity"="taxi"]${b};\n`;
        q += ');\nout center qt;\n';
    }
    return q;
}

/** The cache key: the query version, the rounded box, the classes (any order) and the blocks. */
export function cacheKey(box: Bounds, classes: HighwayClass[], blocks: QueryBlocks): string {
    const b = `${fmt(box.south)},${fmt(box.west)},${fmt(box.north)},${fmt(box.east)}`;
    return `q${QUERY_VERSION}|${b}|${sortedClasses(classes).join(',')}|r${Number(blocks.restrictions)}s${Number(blocks.stops)}`;
}
