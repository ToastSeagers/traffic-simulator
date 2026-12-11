import { describe, it, expect } from 'vitest';
import { importOverpass } from '../../src/osm';
import type { OverpassResponse } from '../../src/osm/types';
import { Graph, Simulation } from '../../src/sim';
import type { Node } from '../../src/sim';
import { KENILWORTH_BOX, M3_BOX, loadFixture, options, overpass } from './helpers';

const LAT = -34.005;
const LON = 18.466;
type N = [id: number, lat: number, lon: number, tags?: Record<string, string>];
const M_PER_LON = 111320 * Math.cos((LAT * Math.PI) / 180);
const M_PER_LAT = 110574;
/** A node `east` and `north` metres from the base point. */
const at = (id: number, east: number, north = 0, tags?: Record<string, string>): N =>
    [id, LAT + north / M_PER_LAT, LON + east / M_PER_LON, ...(tags ? [tags] : [])] as N;
const road = { highway: 'residential', name: 'Test Road' };
const SIGNAL = { highway: 'traffic_signals' };

/**
 * A crossroads with arms of `arm` metres. Way 1 runs west to east (nodes 1, [extra west nodes], 10,
 * [extra east nodes], 2) and way 2 south to north (3, [extra south], 10, [extra north], 4). The centre is
 * node 10 at the base point.
 */
function crossroads(
    extra: {
        west?: N[];
        east?: N[];
        south?: N[];
        north?: N[];
        centre?: Record<string, string>;
    } = {},
    arm = 120
): OverpassResponse {
    const west = extra.west ?? [];
    const east = extra.east ?? [];
    const south = extra.south ?? [];
    const north = extra.north ?? [];
    return overpass({
        nodes: [
            at(1, -arm),
            ...west,
            at(10, 0, 0, extra.centre),
            ...east,
            at(2, arm),
            at(3, 0, -arm),
            ...south,
            ...north,
            at(4, 0, arm),
        ],
        ways: [
            [1, [1, ...west.map((n) => n[0]), 10, ...east.map((n) => n[0]), 2], road],
            [2, [3, ...south.map((n) => n[0]), 10, ...north.map((n) => n[0]), 4], road],
        ],
    });
}

const run = (json: OverpassResponse) => importOverpass(json, options());
const lights = (g: Graph): Node[] =>
    [...g.nodes.values()].filter((n) => n.type === 'traffic_light');
const centre = (g: Graph): Node => {
    const found = [...g.nodes.values()].find((n) => n.osmIds?.includes(10));
    if (!found) throw new Error('no centre node');
    return found;
};

describe('controls: traffic signals', () => {
    it('a signal at a dead end or on a plain joint is ignored: no light with nothing to control', () => {
        // A crossroads plus a 60 m cul-de-sac off the east arm, its far end (node 21) tagged as a signal.
        const json = crossroads({ east: [at(20, 50)] });
        json.elements.push(
            {
                type: 'node',
                id: 21,
                lat: LAT + 60 / M_PER_LAT,
                lon: LON + 50 / M_PER_LON,
                tags: SIGNAL,
            },
            { type: 'way', id: 3, nodes: [20, 21], tags: road }
        );
        const { graph, summary } = run(json);
        expect(lights(graph)).toHaveLength(0);
        expect(summary.controls.signals.ignored).toBe(1);
    });

    it('signal on the junction node makes it traffic_light', () => {
        const { graph, summary } = run(crossroads({ centre: SIGNAL }));
        expect(centre(graph).type).toBe('traffic_light');
        expect(lights(graph)).toHaveLength(1);
        expect(summary.controls.signals).toMatchObject({
            osm: 1,
            atJunction: 1,
            snapped: 0,
            lights: 1,
        });
        expect(summary.warnings.some((w) => w.code === 'signalTimings')).toBe(true);
        expect(centre(graph).phaseTimings).toEqual({});
    });

    it('signal 18 m before the junction snaps to that junction', () => {
        const { graph, summary } = run(crossroads({ west: [at(20, -18, 0, SIGNAL)] }));
        expect(lights(graph).map((n) => n.id)).toEqual([centre(graph).id]);
        expect(summary.controls.signals).toMatchObject({ snapped: 1, atJunction: 0, ignored: 0 });
        expect(summary.controls.signals.ambiguous).toBe(0);
    });

    it('signal with direction=forward snaps ahead only', () => {
        // 10 m east of the junction. Forward is eastwards: ahead is the far end, 110 m away, so nothing.
        const east = (dir: string) => [
            at(20, 10, 0, { ...SIGNAL, 'traffic_signals:direction': dir }),
        ];
        const forward = run(crossroads({ east: east('forward') }));
        expect(lights(forward.graph)).toHaveLength(0);
        expect(forward.summary.controls.signals.ignored).toBe(1);
        // Backward is westwards: the junction is 10 m ahead.
        const backward = run(crossroads({ east: east('backward') }));
        expect(lights(backward.graph).map((n) => n.id)).toEqual([centre(backward.graph).id]);
        // With no direction the nearer junction wins.
        const none = run(crossroads({ east: [at(20, 10, 0, SIGNAL)] }));
        expect(lights(none.graph)).toHaveLength(1);
    });

    it('signal 70 m from any junction is ignored and counted', () => {
        // A pedestrian crossing in the middle of a 140 m block.
        const json = overpass({
            nodes: [at(1, 0), at(2, 70, 0, { ...SIGNAL, crossing: 'traffic_signals' }), at(3, 140)],
            ways: [[1, [1, 2, 3], road]],
        });
        const { graph, summary } = run(json);
        expect(lights(graph)).toHaveLength(0);
        expect(summary.controls.signals).toMatchObject({
            osm: 1,
            onRoads: 1,
            ignored: 1,
            lights: 0,
        });
        expect(summary.warnings.some((w) => w.code === 'signalTimings')).toBe(false);
    });

    it('two signals 25 m apart become one node', () => {
        const json = overpass({
            nodes: [
                at(1, -100),
                at(10, 0, 0, SIGNAL),
                at(11, 25, 0, SIGNAL),
                at(2, 125),
                at(3, 0, -100),
                at(4, 0, 100),
                at(5, 25, -100),
                at(6, 25, 100),
            ],
            ways: [
                [1, [1, 10, 11, 2], road],
                [2, [3, 10, 4], road],
                [3, [5, 11, 6], road],
            ],
        });
        const { graph, summary } = run(json);
        const found = lights(graph);
        expect(found).toHaveLength(1);
        expect(found[0].osmIds).toEqual([10, 11]);
        expect(summary.controls.signals).toMatchObject({ atJunction: 2, merged: 1, lights: 1 });
        // It sits halfway between the two, and the 25 m road between them is gone.
        expect(found[0].lng).toBeCloseTo(LON + 12.5 / M_PER_LON, 6);
        for (const e of graph.edges.values()) expect(e.startNode).not.toBe(e.endNode);
    });

    it('two signals 50 m apart stay two lights', () => {
        const json = overpass({
            nodes: [
                at(1, -100),
                at(10, 0, 0, SIGNAL),
                at(11, 50, 0, SIGNAL),
                at(2, 150),
                at(3, 0, -100),
                at(4, 0, 100),
                at(5, 50, -100),
                at(6, 50, 100),
            ],
            ways: [
                [1, [1, 10, 11, 2], road],
                [2, [3, 10, 4], road],
                [3, [5, 11, 6], road],
            ],
        });
        expect(lights(run(json).graph)).toHaveLength(2);
    });

    it('crossing=traffic_signals alone is ignored', () => {
        const crossing = { highway: 'crossing', crossing: 'traffic_signals' };
        const { graph, summary } = run(
            crossroads({ west: [at(20, -18, 0, crossing)], centre: crossing })
        );
        expect(lights(graph)).toHaveLength(0);
        expect(summary.controls.signals.osm).toBe(0);
    });

    it('a signal on a way that was not imported is not counted as on a road', () => {
        const json = overpass({
            nodes: [at(1, 0), at(2, 100), at(3, 50, 20, SIGNAL), at(4, 50, 40)],
            ways: [
                [1, [1, 2], road],
                [2, [3, 4], { highway: 'footway' }],
            ],
        });
        const { summary } = run(json);
        expect(summary.controls.signals).toMatchObject({ osm: 1, onRoads: 0, lights: 0 });
    });
});

describe('controls: stop and give way signs', () => {
    const stop = (dir?: string): Record<string, string> => ({
        highway: 'stop',
        ...(dir ? { direction: dir } : {}),
    });

    it('single stop sign sets endControl, all-way sets stop_sign', () => {
        // 10 m south of the junction on the south arm; forward is northwards, towards the junction.
        const single = run(crossroads({ south: [at(20, 0, -10, stop('forward'))] }));
        const c = centre(single.graph);
        const marked = [...single.graph.edges.values()].filter((e) => e.endControl === 'stop');
        expect(marked).toHaveLength(1);
        expect(marked[0].endNode).toBe(c);
        expect(marked[0].startNode.osmIds).toEqual([3]);
        expect(c.type).toBe('none');
        expect(single.summary.controls.stops).toMatchObject({ stopApproaches: 1, allWayStops: 0 });

        // The same sign facing the other way does nothing for the junction: its junction ahead is 110 m off.
        const wrong = run(crossroads({ south: [at(20, 0, -10, stop('backward'))] }));
        expect([...wrong.graph.edges.values()].some((e) => e.endControl)).toBe(false);
        expect(wrong.summary.controls.stops.ignored).toBe(1);

        // stop=all on the junction node stops every road.
        const all = run(crossroads({ centre: { highway: 'stop', stop: 'all' } }));
        expect(centre(all.graph).type).toBe('stop_sign');
        const into = [...all.graph.edges.values()].filter((e) => e.endNode === centre(all.graph));
        expect(into).toHaveLength(4);
        expect(into.every((e) => e.endControl === 'stop')).toBe(true);
        expect(all.summary.controls.stops.allWayStops).toBe(1);
    });

    it('four separate signs, one on each approach, also make an all-way stop', () => {
        const json = crossroads({
            west: [at(20, -10, 0, stop('forward'))],
            east: [at(21, 10, 0, stop('backward'))],
            south: [at(22, 0, -10, stop('forward'))],
            north: [at(23, 0, 10, stop('backward'))],
        });
        const { graph } = run(json);
        expect(centre(graph).type).toBe('stop_sign');
    });

    it('a give way sign marks only its own road and does not change the junction', () => {
        const { graph, summary } = run(
            crossroads({ south: [at(20, 0, -10, { highway: 'give_way', direction: 'forward' })] })
        );
        const marked = [...graph.edges.values()].filter((e) => e.endControl !== undefined);
        expect(marked).toHaveLength(1);
        expect(marked[0].endControl).toBe('give_way');
        expect(centre(graph).type).toBe('none');
        expect(summary.controls.stops.giveWayApproaches).toBe(1);
    });

    it('a stop sign on a side street junction node with no direction marks the road that ends there', () => {
        // A T junction: the side street (way 2) ends at node 10, which carries the sign.
        const json = overpass({
            nodes: [at(1, -100), at(10, 0, 0, { highway: 'stop' }), at(2, 100), at(3, 0, -100)],
            ways: [
                [1, [1, 10, 2], road],
                [2, [3, 10], road],
            ],
        });
        const { graph } = run(json);
        const marked = [...graph.edges.values()].filter((e) => e.endControl === 'stop');
        expect(marked).toHaveLength(1);
        expect(marked[0].startNode.osmIds).toEqual([3]);
        expect(centre(graph).type).toBe('none');
    });

    it('endControl survives a save and load', () => {
        const { graph } = run(crossroads({ south: [at(20, 0, -10, stop('forward'))] }));
        const again = new Graph();
        const { warnings } = again.fromJSON(graph.toJSON());
        expect(warnings).toEqual([]);
        expect([...again.edges.values()].filter((e) => e.endControl === 'stop')).toHaveLength(1);
    });
});

describe('controls: the fixtures', () => {
    for (const [name, box] of [
        ['overpass-kenilworth', KENILWORTH_BOX],
        ['overpass-m3-newlands', M3_BOX],
    ] as const) {
        it(`${name}: signals become lights, with every number accounted for`, () => {
            const { graph, summary } = importOverpass(
                loadFixture(name),
                options({ box, simplify: {} })
            );
            const s = summary.controls.signals;
            expect(s.osm).toBeGreaterThan(0);
            expect(s.atJunction + s.snapped + s.ignored).toBe(s.onRoads);
            expect(s.lights).toBe(lights(graph).length);
            expect(s.lights).toBeGreaterThan(0);
            // Fewer lights than signal nodes: several signals share a junction, and dual carriageways merge.
            expect(s.lights).toBeLessThanOrEqual(s.atJunction + s.snapped - s.merged);
            expect(summary.controls.stops.stopApproaches).toBeGreaterThan(0);
        });

        it(`${name}: the lights cycle and never show two conflicting greens`, () => {
            const { graph } = importOverpass(loadFixture(name), options({ box, simplify: {} }));
            const sim = new Simulation(graph);
            sim.init();
            const controllers = [...sim.trafficLights.controllers.values()];
            expect(controllers.length).toBeGreaterThan(0);
            const seen = new Map<string, Set<number>>();
            for (let step = 0; step < 3000; step++) {
                sim.step(); // 300 s at 10 steps a second
                for (const c of controllers) {
                    const open = c.phases.filter((phase) =>
                        phase.some((e) => sim.trafficLights.getState(e) !== 'red')
                    );
                    expect(open.length).toBeLessThanOrEqual(1);
                    if (open.length === 1) {
                        const set = seen.get(c.node.id) ?? new Set<number>();
                        set.add(c.phases.indexOf(open[0]));
                        seen.set(c.node.id, set);
                    }
                }
            }
            for (const c of controllers) {
                // Every road is in exactly one phase, and every phase gets its turn.
                const all = c.phases.flat();
                expect(new Set(all).size).toBe(all.length);
                expect(all).toHaveLength(c.incomingEdges.length);
                expect(seen.get(c.node.id)?.size).toBe(c.phases.length);
            }
        });
    }
});
