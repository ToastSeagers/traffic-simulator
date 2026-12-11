import { describe, it, expect } from 'vitest';
import { importOverpass, OsmImportError } from '../../src/osm';
import { DEFAULT_CLASSES, HIGHWAY_CLASSES } from '../../src/osm/config';
import { createProjection } from '../../src/osm/context';
import { Graph } from '../../src/sim';
import type { Edge } from '../../src/sim';
import { KENILWORTH_BOX, M3_BOX, SYNTH_BOX, loadFixture, options, overpass } from './helpers';

const BASE_LAT = -34.005;
const BASE_LON = 18.466;
/** A node east of the base point; 0.0001 degrees of longitude is about 9.2 m here. */
const east = (id: number, steps: number, dLat = 0): [number, number, number] => [
    id,
    BASE_LAT + dLat,
    BASE_LON + steps * 0.0001,
];

const kenilworth = (): ReturnType<typeof importOverpass> =>
    importOverpass(loadFixture('overpass-kenilworth'), options({ box: KENILWORTH_BOX }));

const pairKeys = (g: Graph): string[] =>
    [...g.edges.values()].map((e) => `${e.startNode.id}>${e.endNode.id}`);

const edgesOfWay = (g: Graph, wayId: number): Edge[] =>
    [...g.edges.values()].filter((e) => e.osmWayIds?.includes(wayId));

describe('convert: the Kenilworth fixture', () => {
    it('builds a graph with more than 50 edges and no edge with start === end', () => {
        const { graph } = kenilworth();
        expect(graph.edges.size).toBeGreaterThan(50);
        for (const e of graph.edges.values()) expect(e.startNode).not.toBe(e.endNode);
    });

    it('has no repeated directed pair, and reloads through fromJSON with no warnings', () => {
        const { graph } = kenilworth();
        const keys = pairKeys(graph);
        expect(new Set(keys).size).toBe(keys.length);
        expect(new Graph().fromJSON(graph.toJSON()).warnings).toEqual([]);
    });

    it('keeps every node inside the box', () => {
        const { graph } = kenilworth();
        const tol = 1e-9;
        for (const n of graph.nodes.values()) {
            expect(n.lat).toBeGreaterThanOrEqual(KENILWORTH_BOX.south - tol);
            expect(n.lat).toBeLessThanOrEqual(KENILWORTH_BOX.north + tol);
            expect(n.lng).toBeGreaterThanOrEqual(KENILWORTH_BOX.west - tol);
            expect(n.lng).toBeLessThanOrEqual(KENILWORTH_BOX.east + tol);
        }
    });

    it('is deterministic, and the order of the elements does not matter', () => {
        const json = loadFixture('overpass-kenilworth') as { elements: unknown[] };
        const a = importOverpass(json, options({ box: KENILWORTH_BOX })).graph.toJSON();
        const b = importOverpass(json, options({ box: KENILWORTH_BOX })).graph.toJSON();
        const reversed = { ...json, elements: [...json.elements].reverse() };
        const c = importOverpass(reversed, options({ box: KENILWORTH_BOX })).graph.toJSON();
        expect(b).toBe(a);
        expect(c).toBe(a);
    });

    it('leaves service roads out unless chosen', () => {
        const json = loadFixture('overpass-kenilworth');
        const plain = importOverpass(json, options({ box: KENILWORTH_BOX })).graph;
        expect([...plain.edges.values()].some((e) => e.highway === 'service')).toBe(false);
        const withService = importOverpass(
            json,
            options({ box: KENILWORTH_BOX, classes: [...HIGHWAY_CLASSES] })
        ).graph;
        expect([...withService.edges.values()].some((e) => e.highway === 'service')).toBe(true);
        const keys = pairKeys(withService);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('skips and counts private ways', () => {
        expect(kenilworth().summary.ways.skipped.private).toBeGreaterThan(0);
    });

    it('does not trust a 15 km/h tag on Rosmead Avenue, and says so', () => {
        const { graph, summary } = kenilworth();
        const rosmead = [...graph.edges.values()].filter((e) => e.name === 'Rosmead Avenue');
        expect(rosmead.length).toBeGreaterThan(0);
        for (const e of rosmead) {
            expect(e.speedSource === 'default' ? e.speedLimit === 60 : e.speedLimit >= 30).toBe(
                true
            );
        }
        expect(summary.warnings.some((w) => w.message.startsWith('Rosmead Avenue'))).toBe(true);
        expect(summary.speeds.suspect).toBeGreaterThan(0);
    });

    it('names boundary points after their side and records where the roads came from', () => {
        const { graph, summary } = kenilworth();
        const edges = [...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow');
        expect(edges.length).toBe(summary.boundaryNodes);
        expect(edges.every((n) => / \((north|south|east|west) edge\)$/.test(n.name))).toBe(true);
        expect(graph.sources).toHaveLength(1);
        const json = JSON.parse(graph.toJSON());
        expect(json.attribution).toBe('\u00a9 OpenStreetMap contributors');
        expect(json.license).toBe('ODbL 1.0');
        expect(json.sources[0].box).toEqual(KENILWORTH_BOX);
    });

    it('imports the M3 fixture too', () => {
        const { graph, summary } = importOverpass(
            loadFixture('overpass-m3-newlands'),
            options({ box: M3_BOX })
        );
        expect(graph.edges.size).toBeGreaterThan(50);
        expect(new Graph().fromJSON(graph.toJSON()).warnings).toEqual([]);
        expect(summary.roundabouts).toBeGreaterThanOrEqual(0);
    });
});

describe('convert: synthetic cases', () => {
    it('oneway=-1 reverses the node order', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 1), east(3, 2)],
            ways: [[10, [1, 2, 3], { highway: 'residential', oneway: '-1' }]],
        });
        const { graph } = importOverpass(r, options());
        expect(graph.edges.size).toBe(1);
        const edge = [...graph.edges.values()][0];
        expect(edge.pairedEdgeId).toBeNull();
        expect(edge.startNode.osmIds).toEqual([3]);
        expect(edge.endNode.osmIds).toEqual([1]);
        expect(edge.controlPoints).toHaveLength(1);
        expect(edge.controlPoints[0].lng).toBeCloseTo(BASE_LON + 0.0001, 9);
    });

    it('imports roundabout ways one-way and clockwise as tagged', () => {
        const centre = { lat: BASE_LAT, lon: BASE_LON + 0.002 };
        const ring: [number, number, number][] = [];
        for (let k = 0; k < 6; k++) {
            const angle = ((90 - 60 * k) * Math.PI) / 180; // anticlockwise from east, so this runs clockwise
            ring.push([
                1 + k,
                centre.lat + (30 / 110574) * Math.sin(angle),
                centre.lon +
                    (30 / (111320 * Math.cos((centre.lat * Math.PI) / 180))) * Math.cos(angle),
            ]);
        }
        const r = overpass({
            nodes: [
                ...ring,
                [7, ring[1][1], ring[1][2] + 0.001],
                [8, ring[4][1], ring[4][2] - 0.001],
            ],
            ways: [
                [10, [1, 2, 3, 4, 5, 6, 1], { highway: 'residential', junction: 'roundabout' }],
                [11, [7, 2], { highway: 'residential' }],
                [12, [8, 5], { highway: 'residential' }],
            ],
        });
        const { graph, summary } = importOverpass(r, options());
        const ringEdges = edgesOfWay(graph, 10);
        expect(ringEdges.length).toBeGreaterThanOrEqual(3);
        for (const e of ringEdges) expect(e.pairedEdgeId).toBeNull();
        const projection = createProjection(SYNTH_BOX);
        let twiceArea = 0;
        for (const e of ringEdges) {
            const pts = [e.startNode, ...e.controlPoints, e.endNode].map((p) =>
                projection.toXY(p.lat, 'lng' in p ? p.lng : 0)
            );
            for (let i = 0; i + 1 < pts.length; i++) {
                twiceArea += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
            }
        }
        expect(twiceArea / 2).toBeLessThan(0);
        expect(summary.roundabouts).toBe(1);
        expect(summary.warnings.some((w) => w.code === 'roundabouts')).toBe(true);
    });

    it('makes a two-way way into two paired edges with reversed bend points', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 1, 0.0001), east(3, 2, 0.0001), east(4, 3)],
            ways: [[10, [1, 2, 3, 4], { highway: 'residential' }]],
        });
        const { graph } = importOverpass(r, options());
        expect(graph.edges.size).toBe(2);
        const [a, b] = [...graph.edges.values()];
        expect(a.pairedEdgeId).toBe(b.id);
        expect(b.pairedEdgeId).toBe(a.id);
        expect(b.controlPoints).toEqual([...a.controlPoints].reverse());
        expect(a.startNode).toBe(b.endNode);
    });

    it('resolves parallel ways between the same junctions without a repeated pair', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 4), east(3, 2, 0.0003)],
            ways: [
                [10, [1, 2], { highway: 'residential' }],
                [11, [1, 3, 2], { highway: 'residential' }],
                [12, [1, 2], { highway: 'residential' }],
            ],
        });
        const { graph, summary } = importOverpass(r, options());
        const keys = pairKeys(graph);
        expect(new Set(keys).size).toBe(keys.length);
        expect(summary.duplicatesSplit).toBe(1);
        expect(summary.duplicatesDropped).toBe(1);
        expect(graph.nodes.size).toBe(3);
    });

    it('splits a loop at a middle bend', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 2, 0.0002), east(3, 4), east(4, 2, -0.0002), east(5, -3)],
            ways: [
                [10, [1, 2, 3, 4, 1], { highway: 'residential', oneway: 'yes' }],
                [11, [5, 1], { highway: 'residential' }],
            ],
        });
        const { graph, summary } = importOverpass(r, options());
        expect(summary.loopsSplit).toBe(1);
        for (const e of graph.edges.values()) expect(e.startNode).not.toBe(e.endNode);
        expect(new Graph().fromJSON(graph.toJSON()).warnings).toEqual([]);
    });

    it('gives a motorway with no maxspeed 120, one-way unless oneway=no', () => {
        const mk = (extra: Record<string, string>) =>
            importOverpass(
                overpass({
                    nodes: [east(1, 0), east(2, 3)],
                    ways: [[10, [1, 2], { highway: 'motorway', ...extra }]],
                }),
                options()
            ).graph;
        const one = mk({});
        expect(one.edges.size).toBe(1);
        expect([...one.edges.values()][0].speedLimit).toBe(120);
        expect(mk({ oneway: 'no' }).edges.size).toBe(2);
    });

    it('clips ways at the box edge and ends them in a boundary point', () => {
        const r = overpass({
            nodes: [
                [1, -34.005, 18.466],
                [2, -33.998, 18.466],
            ],
            ways: [[10, [1, 2], { highway: 'residential', name: 'Test Road' }]],
        });
        const { graph } = importOverpass(r, options());
        const boundary = [...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow');
        expect(boundary).toHaveLength(1);
        expect(Math.abs(boundary[0].lat - SYNTH_BOX.north)).toBeLessThan(1e-9);
        expect(boundary[0].osmIds).toBeUndefined();
        expect(boundary[0].name).toBe('Test Road (north edge)');
        const inside = [...graph.nodes.values()].find((n) => n.osmIds?.[0] === 1);
        expect(inside?.type).toBe('none');
        expect(graph.edges.size).toBe(2);
    });

    it('turns a way that only crosses the box into two boundary points, and drops one outside it', () => {
        const r = overpass({
            nodes: [
                [1, -34.005, 18.45],
                [2, -34.005, 18.48],
                [3, -34.05, 18.45],
                [4, -34.05, 18.48],
            ],
            ways: [
                [10, [1, 2], { highway: 'residential' }],
                [11, [3, 4], { highway: 'residential' }],
            ],
        });
        const { graph, summary } = importOverpass(r, options());
        expect(graph.nodes.size).toBe(2);
        expect([...graph.nodes.values()].every((n) => n.type === 'inflow_outflow')).toBe(true);
        expect(summary.ways.used).toBe(1);
        expect(summary.ways.skipped.outsideBox).toBe(1);
    });

    it('skips parking aisles even when service roads are chosen', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 3)],
            ways: [[10, [1, 2], { highway: 'service', service: 'parking_aisle' }]],
        });
        const { graph, summary } = importOverpass(r, options({ classes: [...HIGHWAY_CLASSES] }));
        expect(graph.edges.size).toBe(0);
        expect(summary.ways.skipped.serviceKind).toBe(1);
    });

    it('counts bus-only, no-access and area ways', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 3), east(3, 6)],
            ways: [
                [10, [1, 2], { highway: 'residential', access: 'no', bus: 'yes' }],
                [11, [2, 3], { highway: 'residential', motor_vehicle: 'no' }],
                [12, [1, 3], { highway: 'residential', area: 'yes' }],
            ],
        });
        const { summary } = importOverpass(r, options());
        expect(summary.ways.skipped.busOnly).toBe(1);
        expect(summary.ways.skipped.noAccess).toBe(1);
        expect(summary.ways.skipped.area).toBe(1);
    });

    it('splits lanes per direction', () => {
        const lanes = (
            tags: Record<string, string>
        ): [number | undefined, number | undefined, number] => {
            const r = overpass({
                nodes: [east(1, 0), east(2, 3)],
                ways: [[10, [1, 2], { highway: 'secondary', ...tags }]],
            });
            const { graph, summary } = importOverpass(r, options());
            const [a, b] = [...graph.edges.values()];
            return [a.lanes, b.lanes, summary.lanes.oddSplit];
        };
        expect(lanes({ lanes: '3', 'lanes:forward': '2', 'lanes:backward': '1' })).toEqual([
            2, 1, 0,
        ]);
        expect(lanes({ lanes: '4' })).toEqual([2, 2, 0]);
        expect(lanes({ lanes: '3' })).toEqual([2, 1, 1]);
        expect(lanes({ lanes: '1' })).toEqual([1, 1, 0]);
        expect(lanes({})).toEqual([undefined, undefined, 0]);
    });

    it('uses the :backward tags for the reverse edge and for oneway=-1', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 3), east(3, 0, 0.0003), east(4, 3, 0.0003)],
            ways: [
                [10, [1, 2], { highway: 'secondary', maxspeed: '60', 'maxspeed:backward': '40' }],
                [11, [4, 3], { highway: 'secondary', oneway: '-1', 'maxspeed:backward': '50' }],
            ],
        });
        const { graph } = importOverpass(r, options());
        const [fwd, back] = edgesOfWay(graph, 10);
        expect(fwd.speedLimit).toBe(60);
        expect(back.speedLimit).toBe(40);
        expect(edgesOfWay(graph, 11)[0].speedLimit).toBe(50);
    });

    it('refuses a response with a runtime error remark, and one that is not a response', () => {
        const bad = overpass({ nodes: [], ways: [], remark: 'runtime error: Query timed out' });
        expect(() => importOverpass(bad, options())).toThrow(OsmImportError);
        expect(() => importOverpass({ nope: 1 }, options())).toThrow(OsmImportError);
        expect(() => importOverpass(null, options())).toThrow(OsmImportError);
    });

    it('names a junction after the roads that meet there, most important first', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 4), east(3, 2, 0.0003)],
            ways: [
                [10, [1, 2], { highway: 'residential', name: 'Alpha Street' }],
                [11, [3, 2], { highway: 'primary', name: 'Zulu Road' }],
            ],
        });
        const { graph } = importOverpass(r, options());
        const node = [...graph.nodes.values()].find((n) => n.osmIds?.[0] === 2);
        expect(node?.name).toBe('Zulu Road / Alpha Street');
    });

    it('counts the classes it was given and no others', () => {
        const r = overpass({
            nodes: [east(1, 0), east(2, 3)],
            ways: [[10, [1, 2], { highway: 'footway' }]],
        });
        const { summary } = importOverpass(r, options({ classes: DEFAULT_CLASSES }));
        expect(summary.ways.skipped.wrongClass).toBe(1);
        expect(summary.edges).toBe(0);
    });
});
