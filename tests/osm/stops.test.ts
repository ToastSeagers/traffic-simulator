import { describe, it, expect } from 'vitest';
import { importOverpass, mergeGraphs } from '../../src/osm';
import type { OverpassResponse } from '../../src/osm/types';
import { Graph } from '../../src/sim';
import type { Edge } from '../../src/sim';
import { KENILWORTH_BOX, loadFixture, options, overpass } from './helpers';

const LAT = -34.005;
const LON = 18.466;
const M_PER_LON = 111320 * Math.cos((LAT * Math.PI) / 180);
const M_PER_LAT = 110574;
type N = [id: number, lat: number, lon: number, tags?: Record<string, string>];
const at = (id: number, east: number, north = 0, tags?: Record<string, string>): N => [
    id,
    LAT + north / M_PER_LAT,
    LON + east / M_PER_LON,
    tags,
];
const road = { highway: 'residential', name: 'Test Road' };
const busStop = { highway: 'bus_stop', name: 'Test Stop' };

/** A two-way road 200 m long running west to east, centred on the origin, plus the given stop nodes. */
function eastWest(stops: N[], oneway = false): OverpassResponse {
    return overpass({
        nodes: [at(1, -100), at(2, 100), ...stops],
        ways: [[1, [1, 2], oneway ? { ...road, oneway: 'yes' } : road]],
    });
}

const roads = (g: Graph): Edge[] => [...g.edges.values()];
const eastbound = (g: Graph): Edge => roads(g).find((e) => e.endNode.lng > e.startNode.lng) as Edge;
const westbound = (g: Graph): Edge => roads(g).find((e) => e.endNode.lng < e.startNode.lng) as Edge;

describe('stops: snapping', () => {
    it('a bus stop 10 m from a road snaps to it with the right offset', () => {
        const { graph, summary } = importOverpass(eastWest([at(10, 30, 10, busStop)]), options());
        // Eastbound has the north side on its left; the stop is 30 m east of the middle of 200 m.
        const stops = eastbound(graph).stops ?? [];
        expect(stops).toHaveLength(1);
        expect(stops[0].kind).toBe('bus');
        expect(stops[0].s).toBeCloseTo(130, 0);
        expect(stops[0].bay).toBe(false);
        expect(stops[0].dwellMean).toBe(25);
        expect(stops[0].name).toBe('Test Stop');
        expect(westbound(graph).stops).toBeUndefined();
        expect(summary.stops.imported).toEqual({ bus: 1, taxi: 0, bay: 0 });
        expect(summary.stops.skipped.total).toBe(0);
    });

    it('a stop 40 m from every road is skipped and counted, with a warning', () => {
        const { graph, summary } = importOverpass(
            eastWest([at(10, 0, 40, busStop), at(11, 20, 10, busStop)]),
            options()
        );
        expect(roads(graph).flatMap((e) => e.stops ?? [])).toHaveLength(1);
        expect(summary.stops.found.bus).toBe(2);
        expect(summary.stops.skipped).toEqual({ total: 1, tooFar: 1, tooShort: 0, tooMany: 0 });
        expect(summary.warnings.some((w) => w.code === 'stops')).toBe(true);
    });

    it('on a two-way road the direction whose kerb is on the stop side owns it', () => {
        const { graph } = importOverpass(
            eastWest([at(10, -40, 8, busStop), at(11, 40, -8, busStop)]),
            options()
        );
        // North of the road is the left of eastbound traffic, south is the left of westbound.
        expect(eastbound(graph).stops?.map((x) => Math.round(x.s))).toEqual([60]);
        expect(westbound(graph).stops?.map((x) => Math.round(x.s))).toEqual([60]);
    });

    it('a one-way road takes a stop from either side', () => {
        const { graph } = importOverpass(
            eastWest([at(10, -40, 8, busStop), at(11, 40, -8, busStop)], true),
            options()
        );
        expect(roads(graph)).toHaveLength(1);
        expect(roads(graph)[0].stops).toHaveLength(2);
    });

    it('a taxi rank mapped as an area uses its centre', () => {
        const json = eastWest([]);
        json.elements.push({
            type: 'way',
            id: 500,
            nodes: [],
            tags: { amenity: 'taxi', name: 'Rank' },
            center: { lat: LAT + 12 / M_PER_LAT, lon: LON + -20 / M_PER_LON },
        });
        const { graph, summary } = importOverpass(json, options());
        const stops = eastbound(graph).stops ?? [];
        expect(stops).toHaveLength(1);
        expect(stops[0]).toMatchObject({ kind: 'taxi', bay: false, dwellMean: 15, name: 'Rank' });
        expect(stops[0].s).toBeCloseTo(80, 0);
        expect(summary.stops.imported.taxi).toBe(1);
    });

    it('a bus_bay tag makes a bay, "no" does not', () => {
        const { graph } = importOverpass(
            eastWest([
                at(10, -40, 8, { ...busStop, bus_bay: 'both' }),
                at(11, 20, 8, { ...busStop, bus_bay: 'no' }),
            ]),
            options()
        );
        expect(eastbound(graph).stops?.map((x) => x.bay)).toEqual([true, false]);
    });

    it('a stop near a junction is moved clear of the line, and a platform repeating a bus stop is dropped', () => {
        const { graph, summary } = importOverpass(
            eastWest([
                at(10, 98, 5, busStop),
                at(11, -60, 6, { public_transport: 'platform', bus: 'yes' }), // alone: a bus stop
                at(12, 0, 8, { highway: 'bus_stop' }), // the same stop mapped twice
                at(13, 2, 9, { public_transport: 'platform', bus: 'yes' }), // repeats node 12
            ]),
            options()
        );
        const stops = eastbound(graph).stops ?? [];
        expect(stops.map((x) => Math.round(x.s))).toEqual([40, 100, 185]);
        expect(summary.stops.found.bus).toBe(3);
        expect(summary.stops.merged).toBe(0);
    });

    it('stops within 8 m of each other are one stop and keep a name', () => {
        const { graph, summary } = importOverpass(
            eastWest([
                at(10, 0, 8, { highway: 'bus_stop' }),
                at(11, 5, 9, { highway: 'bus_stop', name: 'Named' }),
                at(12, 0, 8, { amenity: 'taxi' }),
            ]),
            options()
        );
        const stops = eastbound(graph).stops ?? [];
        expect(stops).toHaveLength(1);
        expect(stops[0].name).toBe('Named');
        expect(summary.stops.merged).toBe(2);
    });

    it('saving and loading a map keeps the stops, with their names', () => {
        const { graph } = importOverpass(eastWest([at(10, 30, 10, busStop)]), options());
        const copy = new Graph();
        copy.fromJSON(JSON.parse(JSON.stringify(graph.toJSON())));
        const [stop] = eastbound(copy).stops ?? [];
        expect(stop).toMatchObject({ kind: 'bus', name: 'Test Stop', bay: false });
        expect(stop.s).toBeCloseTo(130, 0);
    });

    it('is the same every time', () => {
        const json = eastWest([at(10, 30, 10, busStop), at(11, -30, -10, busStop)]);
        const a = JSON.stringify(importOverpass(json, options()).graph.toJSON());
        const b = JSON.stringify(importOverpass(json, options()).graph.toJSON());
        expect(a).toBe(b);
    });
});

describe('stops: adding to a map', () => {
    const stopsOf = (g: Graph): number => roads(g).reduce((n, e) => n + (e.stops?.length ?? 0), 0);

    it('Add to my map keeps the stops already there and adds the new ones', () => {
        const base = importOverpass(eastWest([at(10, -60, 8, busStop)]), options()).graph;
        // The stop you added by hand, on the westbound half.
        westbound(base).stops = [{ s: 100, kind: 'taxi', dwellMean: 20, bay: false }];
        // A new road to the north with a stop on it; it crosses the first road.
        const incoming = importOverpass(
            overpass({
                nodes: [
                    at(1, -100),
                    at(2, 100),
                    at(3, 0, -100),
                    at(4, 0, 100),
                    at(20, 12, 50, busStop),
                ],
                ways: [
                    [1, [1, 2], road],
                    [2, [3, 4], { ...road, name: 'Cross Road' }],
                ],
            }),
            options()
        ).graph;
        const { graph, summary } = mergeGraphs(base, incoming);
        expect(westbound(graph).stops).toEqual([
            { s: 100, kind: 'taxi', dwellMean: 20, bay: false },
        ]);
        expect(summary.stopsAdded).toBeGreaterThanOrEqual(1);
        expect(stopsOf(graph)).toBe(stopsOf(base) + summary.stopsAdded);
        // And the old bus stop is still there, whichever piece of road it ended up on.
        expect(
            roads(graph)
                .flatMap((e) => e.stops ?? [])
                .filter((x) => x.kind === 'bus').length
        ).toBe(2);
    });

    it('adding the same area twice does not double the stops', () => {
        const json = eastWest([at(10, 30, 10, busStop), at(11, -30, -10, busStop)]);
        const first = importOverpass(json, options()).graph;
        const again = importOverpass(json, options()).graph;
        const { graph, summary } = mergeGraphs(first, again);
        expect(summary.stopsAdded).toBe(0);
        expect(stopsOf(graph)).toBe(2);
    });
});

describe('stops: Kenilworth fixture', () => {
    it('finds the stops put in the fixture and skips the one far from any road', () => {
        const { graph, summary } = importOverpass(
            loadFixture('overpass-kenilworth'),
            options({ box: KENILWORTH_BOX, simplify: {} })
        );
        expect(summary.stops.found).toEqual({ bus: 4, taxi: 1 });
        expect(summary.stops.skipped.tooFar).toBe(1);
        expect(summary.stops.imported.bus + summary.stops.imported.taxi).toBe(
            roads(graph).reduce((n, e) => n + (e.stops?.length ?? 0), 0)
        );
        expect(summary.stops.imported.taxi).toBe(1);
        expect(summary.stops.imported.bay).toBe(1);
    });
});
