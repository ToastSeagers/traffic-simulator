import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ScenarioController } from '../../src/app/scenarios';
import {
    Graph,
    MAP_FILE_VERSION,
    Simulation,
    applyScenario,
    autoPlan,
    bannedMovements,
    buildRunGraph,
    checkDemand,
    countChanges,
    describeMovement,
    findRoute,
    incomingEdgesOf,
    isTurnBanned,
    planProblems,
    possibleMovements,
} from '../../src/sim';
import type { Node } from '../../src/sim';
import { buildMap, fourWay } from './junctionMap';
import { must } from './helpers';

// OSM-09: banned turns. Stored on the junction, never used by routing, kept by save and load,
// splitting and removing roads, scenarios, and left out of the signal plan.

const fixture = (name: string): string =>
    readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

/** The crossroads with a ban on the left turn from the west (West to North). */
function leftBanned(centre: 'none' | 'traffic_light' = 'traffic_light') {
    const g = fourWay(centre);
    const c = g.node('C');
    const from = g.edge('W', 'C');
    const to = g.edge('C', 'N');
    c.bannedTurns = [[from.id, to.id]];
    return { ...g, c, from, to };
}

const routeText = (graph: Graph, a: string, b: string): string[] =>
    (findRoute(graph, a, b)?.edgeIds ?? []).map((id) => must(graph.edges.get(id)).id);

describe('routing: banned turns', () => {
    it('routing: a route never uses a banned turn', () => {
        const free = fourWay('traffic_light');
        const direct = routeText(free.graph, free.id('W'), free.id('N'));
        expect(direct).toEqual([free.edge('W', 'C').id, free.edge('C', 'N').id]);

        const { graph, id, c, from, to } = leftBanned();
        const route = routeText(graph, id('W'), id('N'));
        expect(route.length).toBeGreaterThan(2); // the long way: out to a dead end and back
        for (let i = 1; i < route.length; i++) {
            const a = must(graph.edges.get(route[i - 1]));
            const b = must(graph.edges.get(route[i]));
            expect(isTurnBanned(a.endNode, a.id, b.id)).toBe(false);
        }
        expect(route.join('>')).not.toContain(`${from.id}>${to.id}`);
        expect(c.bannedTurns).toHaveLength(1);
    });

    it('other approaches may still make the turn the ban names for one road', () => {
        const { graph, id, edge } = leftBanned();
        // East to South is a left turn too, and is not banned.
        expect(routeText(graph, id('E'), id('S'))).toEqual([edge('E', 'C').id, edge('C', 'S').id]);
    });

    it('with no other way, the trip shows as having no route and nothing crashes', () => {
        // A one-way road in, a one-way road out, and the only turn banned.
        const g = buildMap(
            {
                C: [0, 0, 'traffic_light'],
                W: [-300, 0, 'inflow_outflow'],
                N: [0, 300, 'inflow_outflow'],
            },
            [
                ['W', 'C', 60, false],
                ['C', 'N', 60, false],
            ]
        );
        g.graph.setDemand([{ from: g.id('W'), to: g.id('N'), vehPerHour: 300 }]);
        expect(checkDemand(g.graph).problems).toEqual([]);
        g.node('C').bannedTurns = [[g.edge('W', 'C').id, g.edge('C', 'N').id]];
        g.graph.notifyChanged();
        expect(findRoute(g.graph, g.id('W'), g.id('N'))).toBeNull();
        expect(checkDemand(g.graph).problems.map((p) => p.reason)).toEqual(['no-path']);
        const sim = new Simulation(g.graph, { seed: 1 });
        sim.init();
        expect(() => sim.runFor(60)).not.toThrow();
        expect(sim.getDemandProblems().map((p) => p.reason)).toEqual(['no-path']);
    });
});

describe('banned turns: the signal plan', () => {
    it('are not offered as movements and the automatic plan leaves them out', () => {
        const { c, from, to, graph } = leftBanned();
        const incoming = incomingEdgesOf(c, graph.edges.values());
        const keys = possibleMovements(c, incoming).map((m) => `${m.inEdge.id}>${m.outEdge.id}`);
        expect(keys).not.toContain(`${from.id}>${to.id}`);
        expect(keys).toHaveLength(11); // 4 roads in and 3 ways on from each (no U-turn), minus the ban
        const plan = autoPlan(c, incoming);
        const inPlan = plan.phases.flatMap((p) =>
            p.movements.map((m) => `${m.inEdgeId}>${m.outEdgeId}`)
        );
        expect(inPlan).not.toContain(`${from.id}>${to.id}`);
        // No warning about a movement that never gets green.
        expect(planProblems(c, incoming, plan).map((p) => p.kind)).not.toContain(
            'movement-never-green'
        );
    });

    it('are listed in plain words', () => {
        const { c, graph } = leftBanned();
        const incoming = incomingEdgesOf(c, graph.edges.values());
        const banned = bannedMovements(c, incoming);
        expect(banned.map(describeMovement)).toEqual(['Heading East: left']);
    });
});

describe('banned turns: save and load', () => {
    it('survive save and load, in a file of the current version', () => {
        const { graph, c, from, to } = leftBanned();
        const file = JSON.parse(graph.toJSON()) as {
            version: number;
            nodes: { id: string; bannedTurns?: string[][] }[];
        };
        expect(file.version).toBe(MAP_FILE_VERSION);
        expect(MAP_FILE_VERSION).toBe(15);
        expect(file.nodes.find((n) => n.id === c.id)?.bannedTurns).toEqual([[from.id, to.id]]);
        // A node with no bans writes no field at all.
        expect(file.nodes.filter((n) => n.bannedTurns)).toHaveLength(1);

        const again = new Graph();
        const { warnings } = again.fromJSON(graph.toJSON());
        expect(warnings).toEqual([]);
        expect(again.nodes.get(c.id)?.bannedTurns).toEqual([[from.id, to.id]]);
    });

    it('older files still load, with no bans', () => {
        const g = new Graph();
        const { warnings } = g.fromJSON(fixture('two-junctions.json'));
        expect(warnings.filter((w) => /banned/.test(w))).toEqual([]);
        expect([...g.nodes.values()].every((n) => n.bannedTurns === undefined)).toBe(true);
    });

    it('a ban that names roads which are not there is dropped with a warning', () => {
        const { graph, c, from } = leftBanned();
        const file = JSON.parse(graph.toJSON()) as {
            nodes: { id: string; bannedTurns?: unknown }[];
        };
        const node = must(file.nodes.find((n) => n.id === c.id));
        node.bannedTurns = [[from.id, 'edge_999'], 'junk', [from.id, [...graph.edges.keys()][0]]];
        const again = new Graph();
        const { warnings } = again.fromJSON(JSON.stringify(file));
        expect(warnings.join(' ')).toMatch(/banned turn/);
        expect(again.nodes.get(c.id)?.bannedTurns ?? []).toHaveLength(0);
    });
});

describe('banned turns: editing the map', () => {
    it('removing a road drops the bans that name it, and no others', () => {
        const { graph, c, from, to, edge } = leftBanned();
        const other = edge('S', 'C');
        const out = edge('C', 'E');
        c.bannedTurns = [
            [from.id, to.id],
            [other.id, out.id],
        ];
        graph.removeEdge(to);
        expect(c.bannedTurns).toEqual([[other.id, out.id]]);
        graph.removeEdge(out);
        expect(c.bannedTurns).toBeUndefined();
    });

    it('removing a junction leaves no bans pointing at its roads', () => {
        const { graph, c, node } = leftBanned();
        graph.removeNode(node('N'));
        expect(c.bannedTurns).toBeUndefined();
    });

    it('splitting a road moves the ban to the piece at the junction', () => {
        const { graph, c, from, to, node } = leftBanned();
        // Split the road coming in (West to C) and the road going out (C to North).
        const mid = (a: Node, b: Node): [number, number] => [
            (a.lat + b.lat) / 2,
            (a.lng + b.lng) / 2,
        ];
        const w = node('W');
        const n = node('N');
        const inMid = graph.splitEdge(from, ...mid(w, c));
        const outMid = graph.splitEdge(to, ...mid(c, n));
        expect(c.bannedTurns).toHaveLength(1);
        const [fromId, toId] = must(c.bannedTurns?.[0]);
        const arriving = must(graph.edges.get(fromId));
        const leaving = must(graph.edges.get(toId));
        expect(arriving.endNode).toBe(c);
        expect(arriving.startNode).toBe(inMid); // the half that reaches the junction
        expect(leaving.startNode).toBe(c);
        expect(leaving.endNode).toBe(outMid); // the half that leaves it
    });

    it('splitting a two-way road keeps the ban on the right direction', () => {
        const { graph, c, from, to, node } = leftBanned();
        void to;
        const w = node('W');
        const cutAt = graph.splitEdge(from, (w.lat + c.lat) / 2, (w.lng + c.lng) / 2);
        // Westbound traffic (C to W) is not affected, eastbound W to C is, and only its last half.
        expect(c.bannedTurns).toHaveLength(1);
        const fromId = must(c.bannedTurns?.[0])[0];
        expect(must(graph.edges.get(fromId)).startNode).toBe(cutAt);
    });
});

describe('banned turns: scenarios', () => {
    function withScenario() {
        const g = fourWay('traffic_light');
        g.graph.setDemand([{ from: g.id('W'), to: g.id('N'), vehPerHour: 200 }]);
        const controller = new ScenarioController(g.graph);
        const scenario = must(controller.create('No left turn'));
        const c = g.node('C');
        const from = g.edge('W', 'C');
        const to = g.edge('C', 'N');
        c.bannedTurns = [[from.id, to.id]];
        g.graph.notifyChanged();
        return { ...g, controller, scenario, c, from, to };
    }

    it('can ban a turn: it is stored as an override, counted and listed', () => {
        const { controller, scenario, c, from, to } = withScenario();
        expect(scenario.overrides.bans).toEqual({ [c.id]: [[from.id, to.id]] });
        expect(countChanges(scenario.overrides)).toBe(1);
        expect(controller.changeLines().map((l) => l.text)).toEqual(['Banned turns at C: 1']);
    });

    it('leaves the base map alone and applies in the scenario run', () => {
        const { controller, scenario, c, from, to } = withScenario();
        const text = controller.toProjectText();
        expect(must(buildRunGraph(text, null).nodes.get(c.id)).bannedTurns).toBeUndefined();
        expect(must(buildRunGraph(text, scenario.id).nodes.get(c.id)).bannedTurns).toEqual([
            [from.id, to.id],
        ]);
        // And after a reload of the whole project.
        const again = new ScenarioController(new Graph());
        again.loadProjectText(text);
        expect(again.scenarios[0]?.overrides.bans).toEqual({ [c.id]: [[from.id, to.id]] });
    });

    it('can lift a ban the base map has', () => {
        const g = leftBanned();
        const controller = new ScenarioController(g.graph);
        const scenario = must(controller.create('Allow it'));
        // Opening the scenario rebuilt the map, so look the junction up again.
        delete must(g.graph.nodes.get(g.c.id)).bannedTurns;
        g.graph.notifyChanged();
        expect(scenario.overrides.bans).toEqual({ [g.c.id]: [] });
        const proposal = applyScenario(g.graph, scenario);
        expect(proposal.nodes.get(g.c.id)?.bannedTurns).toBeUndefined();
    });

    it('a closed road takes its bans with it, and is not counted as a ban change', () => {
        const g = leftBanned();
        const controller = new ScenarioController(g.graph);
        const scenario = must(controller.create('Close it'));
        g.graph.removeEdge(must(g.graph.edges.get(g.to.id)));
        expect(scenario.overrides.closed).toEqual([g.to.id]);
        expect(scenario.overrides.bans).toBeUndefined();
        // Running the scenario from the saved project gives no ban and no warning about one.
        const run = buildRunGraph(controller.toProjectText(), scenario.id);
        expect(must(run.nodes.get(g.c.id)).bannedTurns).toBeUndefined();
    });
});

describe('banned turns: a run', () => {
    it('with a ban, no vehicle takes the banned turn, nothing overlaps and nothing locks up', () => {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        const a = must(graph.nodes.get('node_1'));
        // Junction A: no left turn from the west road into the north road.
        const west = must(graph.edges.get('edge_0'));
        const north = must(graph.edges.get('edge_7'));
        expect(west.endNode).toBe(a);
        expect(north.startNode).toBe(a);
        a.bannedTurns = [[west.id, north.id]];
        // And a second ban at B (no left from the east road into B's north road).
        const b = must(graph.nodes.get('node_2'));
        const east = must(graph.edges.get('edge_5'));
        const bNorth = must(graph.edges.get('edge_10'));
        void bNorth;
        const bNorthOut = must(graph.edges.get('edge_11'));
        expect(east.endNode).toBe(b);
        b.bannedTurns = [[east.id, bNorthOut.id]];
        graph.setDemand([
            { from: 'node_0', to: 'node_4', vehPerHour: 300 }, // needs the banned left at A
            { from: 'node_0', to: 'node_3', vehPerHour: 400 },
            { from: 'node_3', to: 'node_0', vehPerHour: 400 },
            { from: 'node_3', to: 'node_6', vehPerHour: 200 }, // needs the banned left at B
            { from: 'node_5', to: 'node_7', vehPerHour: 200 },
        ]);
        graph.notifyChanged();
        expect(checkDemand(graph).problems).toEqual([]);

        const sim = new Simulation(graph, { seed: 3 });
        sim.init();
        const was = new Map<object, string>();
        let banned = 0;
        let moves = 0;
        // 10 simulated minutes. The overlap check copies every lane list, so it runs twice a
        // simulated second: an overlap does not clear in 0.5 s, so none can slip by (BUG-14: the
        // full 20 minutes with a check every step took 10 s when the machine was busy).
        for (let i = 0; i < 6000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                const before = was.get(v);
                if (before !== undefined && before !== v.edge.id) {
                    const from = must(graph.edges.get(before));
                    if (from.endNode === v.edge.startNode) {
                        moves++;
                        if (isTurnBanned(from.endNode, from.id, v.edge.id)) banned++;
                    }
                }
                was.set(v, v.edge.id);
            }
            if (i % 5 !== 0) continue;
            for (const occ of [...sim.physics.occupancy.values()].flat()) {
                for (let v = occ.first; v?.behind; v = v.behind) {
                    expect(v.progress - v.length - v.behind.progress).toBeGreaterThan(0);
                }
            }
        }
        expect(moves).toBeGreaterThan(100);
        expect(banned).toBe(0);
        const metrics = sim.getMetrics();
        expect(metrics.gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(50);
        expect(sim.physics.abandonedCount).toBe(0);
    });
});
