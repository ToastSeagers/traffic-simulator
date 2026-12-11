import { describe, it, expect } from 'vitest';
import type { Edge } from '../../src/sim/graph';
import {
    getCardinalDirection,
    groupEdgesIntoPhases,
    TrafficLightSystem,
} from '../../src/sim/signals';
import {
    makeGraph,
    junction,
    crossroads,
    tJunction,
    skewed,
    yJunction,
    BASE,
    must,
} from './helpers';

// Phases as a sorted list of sorted edge-id lists, so input order does not matter.
const phaseSets = (edges: Edge[]) =>
    groupEdgesIntoPhases(edges)
        .map((p) => p.edges.map((e) => e.id).sort())
        .sort();

describe('getCardinalDirection', () => {
    it.each([
        [0, 'East'],
        [90, 'North'],
        [180, 'West'],
        [270, 'South'],
        [45, 'North-East'],
        [359, 'East'],
    ])('%d degrees is %s', (angle, name) => {
        expect(getCardinalDirection(angle)).toBe(name);
    });
});

describe('groupEdgesIntoPhases', () => {
    it('crossroads gives 2 phases of 2, each pair opposite', () => {
        const { edges } = crossroads();
        // edge_0 east and edge_2 west; edge_1 north and edge_3 south
        expect(phaseSets(edges)).toEqual([
            ['edge_0', 'edge_2'],
            ['edge_1', 'edge_3'],
        ]);
    });

    it('T-junction gives 2 phases of sizes 2 and 1', () => {
        const { edges } = tJunction();
        expect(phaseSets(edges)).toEqual([['edge_0', 'edge_1'], ['edge_2']]);
    });

    it('skewed junction (pairs 20 degrees off opposite) still gives 2 phases of 2', () => {
        const { edges } = skewed();
        expect(phaseSets(edges)).toEqual([
            ['edge_0', 'edge_1'],
            ['edge_2', 'edge_3'],
        ]);
    });

    it('Y-junction (60 degrees from opposite) gives 3 phases of 1', () => {
        const { edges } = yJunction();
        expect(phaseSets(edges)).toEqual([['edge_0'], ['edge_1'], ['edge_2']]);
    });

    it('one edge gives one phase; no edges gives []', () => {
        const { edges } = junction([0]);
        expect(phaseSets(edges)).toEqual([['edge_0']]);
        expect(groupEdgesIntoPhases([])).toEqual([]);
    });

    it('uses the last segment, so a control point can change the heading', () => {
        // Edge A arrives heading east. Edge B starts due north of the junction
        // (heading south on its own, 90 degrees off opposite) ...
        const d = 0.001;
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [-d, 0],
                [0, 3 * d],
            ],
            edges: [
                [1, 0],
                [2, 0],
            ],
        });
        expect(phaseSets(edges)).toEqual([['edge_0'], ['edge_1']]);
        // ... but a control point east of the junction makes its last segment head west.
        edges[1].controlPoints = [{ lat: BASE.lat, lng: BASE.lng + d }];
        expect(phaseSets(edges)).toEqual([['edge_0', 'edge_1']]);
    });
});

describe('TrafficLightSystem.reset', () => {
    it('restarts controllers at phase 0', () => {
        const { graph } = crossroads();
        const lights = new TrafficLightSystem();
        lights.init(graph);
        const controller = () => must(lights.controllers.get('node_0'));

        // 15 s green, 3 s amber and 2 s all red bring the light to its second phase.
        for (let i = 0; i < 250; i++) lights.update(100);
        expect(controller().currentPhaseIndex).toBe(1);

        lights.reset(graph);
        expect(controller().currentPhaseIndex).toBe(0);
        expect(controller().state).toBe('green');
        expect(controller().timer).toBe(15000);
    });
});
