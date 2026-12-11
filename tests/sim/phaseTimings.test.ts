import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, MAP_FILE_VERSION } from '../../src/sim/graph';
import {
    groupEdgesIntoPhases,
    getPhaseGreenSeconds,
    setPhaseGreenSeconds,
    TrafficLightSystem,
} from '../../src/sim/signals';
import { makeGraph, junction, crossroads, BASE, must } from './helpers';
import type { Edge, Node } from '../../src/sim/graph';

/** The parts of the fixture the tests edit; a map file read as JSON is otherwise untyped. */
interface MapFixture {
    version?: number;
    nodes: Array<{ id: string; phaseTimings?: unknown }>;
    edges: unknown[];
}
const fixture = (): MapFixture =>
    JSON.parse(readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8'));
const loadMap = (data: unknown) => {
    const graph = new Graph();
    const { warnings } = graph.fromJSON(JSON.stringify(data));
    return { graph, warnings };
};
const incoming = (graph: Graph, node: Node) =>
    [...graph.edges.values()].filter((e) => e.endNode === node);
const phasesOf = (graph: Graph, node: Node) => groupEdgesIntoPhases(incoming(graph, node));
const ids = (phase: { edges: Edge[] }) => phase.edges.map((e) => e.id);
const greens = (graph: Graph, node: Node) =>
    phasesOf(graph, node).map((p) => getPhaseGreenSeconds(node, p.edges));

/** The warning every old file gets when its node inflow rates become trips (CORE-04). */
const withoutDemandNote = (warnings: string[]) =>
    warnings.filter((w) => !w.startsWith('Demand was converted'));

describe('phase timings keyed by approach (BUG-08)', () => {
    it('phase timing stays with its road when another road is added', () => {
        const { graph, nodes, junction: j } = crossroads();
        const north = must(phasesOf(graph, j).find((p) => ids(p).includes('edge_1')));
        setPhaseGreenSeconds(j, north.edges, 30);

        // A fifth road, coming in from the north-east.
        const extra = graph.addNode(BASE.lat + 0.001, BASE.lng + 0.001);
        graph.addEdge(extra, j);

        const after = phasesOf(graph, j);
        expect(after).toHaveLength(3);
        const northAfter = must(after.find((p) => ids(p).includes('edge_1')));
        expect(getPhaseGreenSeconds(j, northAfter.edges)).toBe(30);
        expect(greens(graph, j).filter((s) => s === 15)).toHaveLength(2); // the others keep the default
        expect(nodes).toHaveLength(5);
    });

    it('phases are in a stable order whatever order edges were created', () => {
        const a = junction([0, 90, 180, 270]);
        const b = junction([270, 180, 90, 0]);
        const c = junction([90, 0, 270, 180]);
        const labels = (m: { graph: Graph; junction: Node }) =>
            groupEdgesIntoPhases(incoming(m.graph, m.junction)).map((p) => p.label);
        expect(labels(b)).toEqual(labels(a));
        expect(labels(c)).toEqual(labels(a));
        // Lowest angle first: the east/west phase leads.
        expect(labels(a)[0]).toMatch(/East/);
        // Shuffling the order the edges are passed in changes nothing either.
        const edges = incoming(a.graph, a.junction);
        const shuffled = [edges[2], edges[0], edges[3], edges[1]];
        expect(groupEdgesIntoPhases(shuffled).map(ids)).toEqual(
            groupEdgesIntoPhases(edges).map(ids)
        );
    });

    it('legacy array timings are converted onto the matching groups on import', () => {
        const kenilworth = JSON.parse(
            readFileSync(
                new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        const { graph, warnings } = loadMap(kenilworth); // node_1 has [5, 10, 15, 15]
        const node = must(graph.nodes.get('node_1'));
        // Old phase 0 was edge_0 alone, old phase 1 was edge_5 + edge_7.
        expect(node.phaseTimings).toEqual({ edge_0: 5, edge_5: 10, edge_7: 10 });
        expect(withoutDemandNote(warnings)).toEqual([]);
    });

    it('legacy timings on the two-junction fixture land on the right approaches, extras are cleaned up', () => {
        const data = fixture();
        must(data.nodes.find((n) => n.id === 'node_1')).phaseTimings = [20, 15, 15, 15]; // four entries, two phases
        const { graph, warnings } = loadMap(data);
        const a = must(graph.nodes.get('node_1'));
        expect(Object.keys(a.phaseTimings).sort()).toEqual([
            'edge_0',
            'edge_3',
            'edge_6',
            'edge_8',
        ]);
        expect(a.phaseTimings.edge_0).toBe(20);
        expect(a.phaseTimings.edge_3).toBe(20);
        expect(a.phaseTimings.edge_6).toBe(15);
        expect(withoutDemandNote(warnings)).toEqual([]);
        // A node with one incoming road only gets an entry for that road.
        expect(must(graph.nodes.get('node_0')).phaseTimings).toEqual({ edge_1: 15 });
    });

    it('warns when a legacy timing matches no phase', () => {
        const data = fixture();
        must(data.nodes.find((n) => n.id === 'node_1')).phaseTimings = [25, 10, 40, 30];
        const { graph, warnings } = loadMap(data);
        expect(must(graph.nodes.get('node_1')).phaseTimings.edge_0).toBe(25);
        expect(warnings.some((w) => w.includes('node_1') && w.includes('match no phase'))).toBe(
            true
        );
    });

    it('removing a road removes its timing entry', () => {
        const { graph, junction: j, edges } = crossroads();
        setPhaseGreenSeconds(j, phasesOf(graph, j)[0].edges, 40);
        setPhaseGreenSeconds(j, phasesOf(graph, j)[1].edges, 25);
        graph.removeEdge(edges[1]);
        expect(j.phaseTimings.edge_1).toBeUndefined();
        expect(j.phaseTimings.edge_3).toBe(25);
        // Removing the whole start node removes the road and its entry too.
        graph.removeNode(must(graph.nodes.get('node_3'))); // edge_2 starts here
        expect(j.phaseTimings.edge_0).toBe(40);
        expect(j.phaseTimings.edge_2).toBeUndefined();
    });

    it('export then import keeps timings', () => {
        const { graph } = loadMap(fixture());
        const a = must(graph.nodes.get('node_1'));
        const phases = phasesOf(graph, a);
        setPhaseGreenSeconds(a, phases[0].edges, 25);
        setPhaseGreenSeconds(a, phases[1].edges, 10);
        const json = graph.toJSON();
        expect(JSON.parse(json).version).toBe(MAP_FILE_VERSION);
        expect(
            JSON.parse(json).nodes.find((n: { id: string }) => n.id === 'node_1').phaseTimings
        ).toEqual(a.phaseTimings);
        const { graph: again, warnings } = loadMap(JSON.parse(json));
        expect(warnings).toEqual([]);
        const b = must(again.nodes.get('node_1'));
        expect(b.phaseTimings).toEqual(a.phaseTimings);
        expect(greens(again, b)).toEqual([25, 10]);
    });

    it('version 2 timings for roads that do not enter the node are dropped with a warning', () => {
        const data = fixture();
        data.version = 2;
        must(data.nodes.find((n) => n.id === 'node_1')).phaseTimings = {
            edge_0: 30,
            edge_99: 12,
            edge_1: 12,
            edge_3: 'x',
        };
        const { graph, warnings } = loadMap(data);
        expect(must(graph.nodes.get('node_1')).phaseTimings).toEqual({ edge_0: 30 });
        expect(withoutDemandNote(warnings)).toHaveLength(3);
    });

    it('the light holds each phase for its own time, and timings survive a controller rebuild', () => {
        const { graph } = loadMap(fixture());
        const a = must(graph.nodes.get('node_1'));
        const phases = phasesOf(graph, a);
        setPhaseGreenSeconds(a, phases[0].edges, 25);
        setPhaseGreenSeconds(a, phases[1].edges, 10);

        const lights = new TrafficLightSystem();
        lights.init(graph);
        expect(must(lights.controllers.get('node_1')).timer).toBe(25000);
        lights.update(25000);
        lights.update(3000);
        lights.update(2000); // amber, then all red, then the second phase
        expect(must(lights.controllers.get('node_1')).currentPhaseIndex).toBe(1);
        expect(must(lights.controllers.get('node_1')).timer).toBe(10000);

        // Delete a side road (north approach), rebuild: the east/west phase keeps its 25 s,
        // and the surviving south road keeps its 10 s.
        graph.removeEdge(must(graph.edges.get('edge_6')));
        lights.init(graph);
        expect(greens(graph, a)).toEqual([25, 10]);
        expect(must(lights.controllers.get('node_1')).timer).toBe(25000);

        // Add a road back: still the same.
        const north = must(graph.nodes.get('node_4'));
        graph.addEdge(north, a);
        lights.init(graph);
        expect(greens(graph, a)).toEqual([25, 10]);
    });

    it('a re-created reverse road starts at the default green time', () => {
        const { graph, nodes } = makeGraph({
            nodes: [
                [0, 0],
                [0.001, 0],
            ],
            edges: [[0, 1]],
            types: { 0: 'traffic_light' },
        });
        const reverse = must(graph.addEdge(nodes[1], nodes[0]));
        setPhaseGreenSeconds(nodes[0], [reverse], 40);
        graph.removeEdge(reverse);
        expect(nodes[0].phaseTimings).toEqual({});
        const again = must(graph.addEdge(nodes[1], nodes[0]));
        expect(again.id).not.toBe(reverse.id);
        expect(getPhaseGreenSeconds(nodes[0], [again])).toBe(15);
    });
});
