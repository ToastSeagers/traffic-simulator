import { readFileSync } from 'node:fs';
import { DEFAULT_CLASSES } from '../../src/osm/config';
import type { ImportOptions, OverpassRelation, OverpassResponse } from '../../src/osm/types';

/** About 1.1 x 1.1 km. Put synthetic cases inside it: 0.0001 degrees is about 11 m north-south and 9.2 m east-west. */
export const SYNTH_BOX = { south: -34.01, west: 18.46, north: -34.0, east: 18.472 };
export const KENILWORTH_BOX = { south: -34.0025, west: 18.466, north: -33.9895, east: 18.484 };
export const M3_BOX = { south: -33.98, west: 18.448, north: -33.972, east: 18.47 };

export const FIXED_SOURCE = {
    endpoint: 'https://example.test/api/interpreter',
    osmTimestamp: '2026-12-11T07:16:59Z',
    fetchedAt: '2026-12-11T08:00:00.000Z',
};

export function loadFixture(name: 'overpass-kenilworth' | 'overpass-m3-newlands'): unknown {
    return JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
}

/** Builds an Overpass-shaped response. Coordinates in degrees. */
export function overpass(spec: {
    nodes: [id: number, lat: number, lon: number, tags?: Record<string, string>][];
    ways: [id: number, nodeIds: number[], tags: Record<string, string>][];
    relations?: OverpassRelation[];
    remark?: string;
}): OverpassResponse {
    return {
        version: 0.6,
        osm3s: { timestamp_osm_base: FIXED_SOURCE.osmTimestamp },
        ...(spec.remark ? { remark: spec.remark } : {}),
        elements: [
            ...spec.nodes.map(([id, lat, lon, tags]) => ({
                type: 'node' as const,
                id,
                lat,
                lon,
                ...(tags ? { tags } : {}),
            })),
            ...spec.ways.map(([id, nodes, tags]) => ({ type: 'way' as const, id, nodes, tags })),
            ...(spec.relations ?? []),
        ],
    };
}

/** Import options. Simplifying is off unless a test asks for it (`simplify: {}`), so conversion tests see the raw conversion. */
export function options(over: Partial<ImportOptions> = {}): ImportOptions {
    return {
        simplify: false,
        box: SYNTH_BOX,
        classes: [...DEFAULT_CLASSES],
        area: 'urban',
        source: FIXED_SOURCE,
        ...over,
    };
}
