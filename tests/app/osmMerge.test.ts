import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim';
import { GraphHistory } from '../../src/app/history';
import { ScenarioController } from '../../src/app/scenarios';
import { describeMerge, mergeIntoProject } from '../../src/app/osmMerge';
import { describeImport } from '../../src/app/osmImport';
import { importOverpass } from '../../src/osm';
import { junctionGraph, must } from '../sim/helpers';
import { options, overpass } from '../osm/helpers';

// junctionGraph: a light at (-34, 18.5), 92 m arms west, east and south. West road: edge_0 / edge_1.
const BOX = { south: -34.004, west: 18.495, north: -33.996, east: 18.505 };
const M_PER_LAT = 110574;

/** A short road crossing the west arm 3 m north of it, halfway along. Imported as its own graph. */
function crossRoad(): Graph {
    const lng = 18.4995;
    const json = overpass({
        nodes: [
            [1, -34 + 3 / M_PER_LAT, lng],
            [2, -34 + 130 / M_PER_LAT, lng],
        ],
        ways: [[1, [1, 2], { highway: 'residential', name: 'Cross Road' }]],
    });
    return importOverpass(json, options({ box: BOX })).graph;
}

function project() {
    const graph = junctionGraph();
    const controller = new ScenarioController(graph);
    const history = new GraphHistory(graph, 100, {
        snapshot: () => controller.toProjectText(true),
        restore: (text) => {
            controller.loadProjectText(text, { keepRunAndView: true });
        },
    });
    controller.subscribe(() => history.record());
    return { graph, controller, history };
}

describe('adding roads to the open project', () => {
    it('keeps the trips, and every old id', () => {
        const { graph, controller } = project();
        const { text, summary } = mergeIntoProject(controller.toProjectText(), crossRoad());
        expect(summary.roadsSplit).toBe(1);
        const after = new Graph();
        expect(after.fromJSON(text).warnings).toEqual([]);
        expect(after.demand).toEqual(graph.demand);
        for (const id of ['node_0', 'node_1', 'node_2', 'node_3']) {
            expect(after.nodes.has(id)).toBe(true);
        }
        // The new road got numbers after the old ones.
        const fresh = [...after.nodes.keys()].filter((id) => !graph.nodes.has(id));
        expect(fresh.length).toBeGreaterThan(0);
        for (const id of fresh) expect(Number(id.split('_')[1])).toBeGreaterThanOrEqual(4);
    });

    it('carries a scenario over a road that was cut', () => {
        const { graph, controller } = project();
        const proposal = must(controller.create('Longer green, slower west road'));
        must(graph.nodes.get('node_1')).phaseTimings.edge_0 = 30;
        must(graph.edges.get('edge_0')).speedLimit = 30;
        graph.notifyChanged();
        expect(proposal.overrides.speeds).toEqual({ edge_0: 30 });
        const before = JSON.stringify(controller.scenarios);

        const { text } = mergeIntoProject(controller.toProjectText(), crossRoad());
        const warnings = controller.loadProjectText(text);
        expect(warnings).toEqual([]);
        expect(controller.scenarios).toHaveLength(1);
        expect(controller.activeId).toBe(proposal.id);
        expect(JSON.stringify(controller.scenarios)).not.toBe(before);

        // The scenario is open, so the live map shows it: both pieces of the old road are slow, and
        // the piece that arrives at the light has the longer green.
        // (West arm: the pieces on the line of the old road, west of the light.)
        const west = [...graph.edges.values()].filter(
            (e) =>
                Math.abs(e.startNode.lat + 34) < 1e-6 &&
                Math.abs(e.endNode.lat + 34) < 1e-6 &&
                e.startNode.lng <= 18.5 &&
                e.endNode.lng <= 18.5
        );
        expect(west.length).toBe(4); // two pieces each way
        for (const e of west.filter((e) => e.startNode.lng < e.endNode.lng)) {
            expect(e.speedLimit).toBe(30);
        }
        const arriving = west.filter((e) => e.endNode.id === 'node_1');
        const timings = must(graph.nodes.get('node_1')).phaseTimings;
        expect(arriving.some((e) => timings[e.id] === 30)).toBe(true);
        // The base map has the old green again.
        controller.select(null);
        expect(Object.values(must(graph.nodes.get('node_1')).phaseTimings)).not.toContain(30);
    });

    it('carries a lane count in a scenario onto both pieces of a road that was cut (ADV-01)', () => {
        const { graph, controller } = project();
        const proposal = must(controller.create('Two lanes on the west road'));
        must(graph.edges.get('edge_0')).laneCount = 2;
        graph.notifyChanged();
        expect(proposal.overrides.lanes).toEqual({ edge_0: 2 });

        const { text } = mergeIntoProject(controller.toProjectText(), crossRoad());
        expect(controller.loadProjectText(text)).toEqual([]);
        const pieces = [...graph.edges.values()].filter(
            (e) =>
                Math.abs(e.startNode.lat + 34) < 1e-6 &&
                Math.abs(e.endNode.lat + 34) < 1e-6 &&
                e.startNode.lng < e.endNode.lng &&
                e.endNode.lng <= 18.5
        );
        expect(pieces).toHaveLength(2);
        for (const e of pieces) expect(e.laneCount).toBe(2);
        controller.select(null);
        for (const e of graph.edges.values()) expect(e.laneCount).toBe(1);
    });

    it('is one undo step, and undo brings back the exact old project', () => {
        const { graph, controller, history } = project();
        controller.create('Proposal');
        const before = controller.toProjectText(true);
        const nodesBefore = graph.nodes.size;

        const { text } = mergeIntoProject(controller.toProjectText(), crossRoad());
        controller.loadProjectText(text);
        expect(graph.nodes.size).toBeGreaterThan(nodesBefore);
        expect(history.canUndo).toBe(true);

        expect(history.undo()).toBe(true);
        expect(controller.toProjectText(true)).toBe(before);
        expect(graph.nodes.size).toBe(nodesBefore);

        expect(history.redo()).toBe(true);
        expect(graph.nodes.size).toBeGreaterThan(nodesBefore);
        // Two steps back is the start: the merge was one step, not several.
        history.undo();
        expect(history.canUndo).toBe(true);
    });

    it('does not change the text it was given', () => {
        const { controller } = project();
        const text = controller.toProjectText();
        mergeIntoProject(text, crossRoad());
        expect(controller.toProjectText()).toBe(text);
    });

    it('words what it did', () => {
        const { controller } = project();
        const { summary } = mergeIntoProject(controller.toProjectText(), crossRoad());
        const lines = describeMerge(summary);
        expect(lines[0]).toMatch(/^Adding 1 new road, /);
        expect(lines.some((l) => /joined up with your map/.test(l))).toBe(true);
        expect(lines.join(' ')).not.toContain('\u2014');
    });
});

describe('junction counts in the import preview', () => {
    // A three-way junction (node 2), a bend (node 5, tagged so it stays) and dead ends at 1, 4 and 6.
    function tee() {
        const lng = 18.4995;
        const json = overpass({
            nodes: [
                [1, -34 + 10 / M_PER_LAT, lng - 0.0006],
                [2, -34 + 10 / M_PER_LAT, lng],
                [3, -34 + 10 / M_PER_LAT, lng + 0.0006],
                [4, -34 + 80 / M_PER_LAT, lng],
                [5, -34 + 130 / M_PER_LAT, lng + 0.0003, { highway: 'crossing' }],
                [6, -34 + 160 / M_PER_LAT, lng + 0.0006],
            ],
            ways: [
                [1, [1, 2, 3], { highway: 'residential', name: 'Main Road' }],
                [2, [2, 4], { highway: 'residential', name: 'Side Street' }],
                [3, [4, 5, 6], { highway: 'residential', name: 'Bend Lane' }],
            ],
        });
        return importOverpass(json, options({ box: BOX, simplify: {} }));
    }

    it('both lines count the same thing: every point that is not a boundary point', () => {
        const { graph, summary } = tee();
        const nonBoundary = [...graph.nodes.values()].filter((n) => n.type !== 'inflow_outflow');
        expect(summary.junctions).toBe(nonBoundary.length);
        expect(summary.deadEnds).toBeGreaterThan(0);
        expect(summary.junctions).toBeGreaterThan(summary.deadEnds);

        const empty = new Graph().toJSON();
        const merged = mergeIntoProject(empty, graph).summary;
        expect(merged.nodesAdded - merged.boundaryAdded).toBe(summary.junctions);
    });

    it('both lines give the same number and say what it counts', () => {
        const { graph, summary } = tee();
        const merged = mergeIntoProject(new Graph().toJSON(), graph).summary;
        const first = describeImport(summary, 'preview')[0];
        const second = describeMerge(merged)[0];
        const n = summary.junctions;
        expect(first).toContain(
            `${n} ${n === 1 ? 'junction' : 'junctions'} (counting bends and dead ends)`
        );
        expect(second).toContain(
            `${n} new ${n === 1 ? 'junction' : 'junctions'} (counting bends and dead ends)`
        );
    });
});
