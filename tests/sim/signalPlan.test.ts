import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ScenarioController } from '../../src/app/scenarios';
import {
    Graph,
    MAP_FILE_VERSION,
    Simulation,
    addMovement,
    addPhase,
    autoPlan,
    buildJunctions,
    buildRunGraph,
    countChanges,
    clonePlan,
    cycleSeconds,
    incomingEdgesOf,
    moveMovement,
    movePhase,
    planProblems,
    possibleMovements,
    removeMovement,
    removePhase,
} from '../../src/sim';
import type { Node, PhaseTimings, SignalPlan } from '../../src/sim';
import { addTrip, must } from './helpers';
import { fourWay } from './junctionMap';

// CORE-10: signal plans. Phases of movements with their own times, stored on the node, editable,
// saved with the map and in scenarios.

const fixture = (name: string): string =>
    readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const example = (name: string): string =>
    readFileSync(new URL(`../../public/examples/${name}`, import.meta.url), 'utf8');

/** The crossroads with the plan: right turns on their own phase first, then straight on and left. */
function protectedRights(g: ReturnType<typeof fourWay>) {
    const centre = g.node('C');
    const incoming = incomingEdgesOf(centre, g.graph.edges.values());
    const plan = autoPlan(centre, incoming);
    const rights = new Set(
        possibleMovements(centre, incoming)
            .filter((m) => m.turn === 'right')
            .map((m) => `${m.inEdge.id}>${m.outEdge.id}`)
    );
    const eastWest = must(
        plan.phases.find((p) => p.movements.some((m) => m.inEdgeId === g.edge('E', 'C').id))
    );
    const rightPhase = {
        ...eastWest,
        id: 'rights',
        name: 'Right turns east and west',
        green: 10,
        movements: eastWest.movements.filter((m) => rights.has(`${m.inEdgeId}>${m.outEdgeId}`)),
    };
    eastWest.movements = eastWest.movements.filter(
        (m) => !rights.has(`${m.inEdgeId}>${m.outEdgeId}`)
    );
    plan.phases.splice(plan.phases.indexOf(eastWest), 0, rightPhase);
    // Run the right turns first.
    plan.phases.splice(plan.phases.indexOf(rightPhase), 1);
    plan.phases.unshift(rightPhase);
    return { plan, rightPhase, eastWest };
}

describe('the automatic plan', () => {
    it('groups opposite roads, gives every movement of a road to its phase and uses 15 s, 3 s and 2 s', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        expect(plan.phases).toHaveLength(2);
        expect(plan.offset).toBe(0);
        for (const p of plan.phases) {
            expect(p.green).toBe(15);
            expect(p.amber).toBe(3);
            expect(p.allRed).toBe(2);
            expect(p.movements).toHaveLength(6); // two roads, three ways out of each
        }
        expect(centre.signalPlan).toBeUndefined(); // nothing is stored until someone edits it
    });

    it('takes the green times the node already has', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const timings: PhaseTimings = {};
        for (const e of incomingEdgesOf(centre, g.graph.edges.values())) timings[e.id] = 33;
        centre.phaseTimings = timings;
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        expect(plan.phases.map((p) => p.green)).toEqual([33, 33]);
    });
});

describe('a protected right-turn phase', () => {
    it('gives green to the right turns only: through traffic on the same road is red', () => {
        const g = fourWay('traffic_light');
        const { plan } = protectedRights(g);
        g.node('C').signalPlan = plan;
        const sim = new Simulation(g.graph, { seed: 1 });
        sim.init();
        const lights = sim.trafficLights;
        const east = g.edge('E', 'C');
        // The first phase is the right turns, and it starts green.
        expect(lights.getState(east, g.edge('C', 'N').id)).toBe('green'); // right
        expect(lights.getState(east, g.edge('C', 'W').id)).toBe('red'); // straight on
        expect(lights.getState(east, g.edge('C', 'S').id)).toBe('red'); // left
        expect(lights.getState(east)).toBe('green'); // the road as a whole shows its best
        expect(lights.getState(g.edge('W', 'C'), g.edge('C', 'S').id)).toBe('green');
        expect(lights.getState(g.edge('W', 'C'), g.edge('C', 'E').id)).toBe('red');
        expect(lights.getState(g.edge('N', 'C'))).toBe('red');
    });

    it('no right turner crosses while oncoming traffic moves, 10 minutes, with no overlaps', () => {
        const g = fourWay('traffic_light');
        const { plan } = protectedRights(g);
        g.node('C').signalPlan = plan;
        addTrip(g.graph, g.id('W'), g.id('E'), 600);
        addTrip(g.graph, g.id('E'), g.id('W'), 600);
        addTrip(g.graph, g.id('E'), g.id('N'), 300);
        addTrip(g.graph, g.id('W'), g.id('S'), 300);
        addTrip(g.graph, g.id('N'), g.id('S'), 300);
        const sim = new Simulation(g.graph, { seed: 5 });
        sim.init();
        const controller = must(sim.trafficLights.controllers.get(g.id('C')));
        const rightMoves = new Set([
            `${g.edge('E', 'C').id}>${g.edge('C', 'N').id}`,
            `${g.edge('W', 'C').id}>${g.edge('C', 'S').id}`,
        ]);
        const oncoming = new Set([
            `${g.edge('E', 'C').id}>${g.edge('C', 'W').id}`,
            `${g.edge('W', 'C').id}>${g.edge('C', 'E').id}`,
            `${g.edge('W', 'C').id}>${g.edge('C', 'N').id}`,
            `${g.edge('E', 'C').id}>${g.edge('C', 'S').id}`,
        ]);
        const lastEdge = new Map<number, string>();
        let rights = 0;
        let throughDuringArrow = 0;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                const was = lastEdge.get(v.id);
                if (was !== undefined && was !== v.edge.id) {
                    const move = `${was}>${v.edge.id}`;
                    if (rightMoves.has(move)) {
                        rights++;
                        // The right turns only ever have green in the first phase.
                        expect(controller.currentPhaseIndex).toBe(0);
                    }
                    if (oncoming.has(move) && controller.currentPhaseIndex === 0) {
                        throughDuringArrow++;
                    }
                }
                lastEdge.set(v.id, v.edge.id);
                // Oncoming cars are held at their line while the arrow shows.
                if (controller.currentPhaseIndex === 0 && controller.state === 'green') {
                    const next = v.route[v.routeIndex + 1];
                    if (next && oncoming.has(`${v.edge.id}>${next}`)) {
                        const toLine = sim.physics.getEdgeLength(v.edge) - v.progress;
                        if (toLine < 1) expect(v.speed).toBeLessThan(1.5);
                    }
                }
            }
            for (const occ of [...sim.physics.occupancy.values()].flat()) {
                for (let v = occ.first; v?.behind; v = v.behind) {
                    expect(v.progress - v.length - v.behind.progress).toBeGreaterThan(0);
                }
            }
        }
        expect(rights).toBeGreaterThan(8);
        expect(throughDuringArrow).toBe(0);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(80);
    });

    it('the editor warns about crossing movements that nobody gives way for, not about a right turn', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const incoming = incomingEdgesOf(centre, g.graph.edges.values());
        const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
        const { plan } = protectedRights(g);
        expect(planProblems(centre, incoming, plan, junction)).toEqual([]);
        // Straight on from the east and from the north together: they cross.
        const bad = clonePlan(plan);
        const first = must(bad.phases[1]);
        addMovement(bad, first.id, {
            inEdgeId: g.edge('N', 'C').id,
            outEdgeId: g.edge('C', 'S').id,
        });
        const problems = planProblems(centre, incoming, bad, junction);
        expect(problems.some((p) => p.kind === 'clash')).toBe(true);
    });
});

describe('editing the grouping', () => {
    it('moving a movement to another phase changes which light is green when', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        const eastWest = must(
            plan.phases.find((p) => p.movements.some((m) => m.inEdgeId === g.edge('E', 'C').id))
        );
        const northSouth = must(plan.phases.find((p) => p !== eastWest));
        const eastLeft = {
            inEdgeId: g.edge('E', 'C').id,
            outEdgeId: g.edge('C', 'S').id,
        };
        expect(moveMovement(plan, eastWest.id, northSouth.id, eastLeft)).toBe(true);
        centre.signalPlan = plan;
        const sim = new Simulation(g.graph, { seed: 1 });
        sim.init();
        const lights = sim.trafficLights;
        const phaseOfEast = plan.phases.indexOf(eastWest);
        const controller = must(lights.controllers.get(g.id('C')));
        // Run to the end of the first phase's green and into the second.
        const greenOf = (i: number) => must(plan.phases[i]).green;
        for (let t = 0; t < (greenOf(0) + 3 + 2 + 1) * 10; t++) lights.update(100);
        expect(controller.currentPhaseIndex).toBe(1);
        const second = plan.phases.indexOf(northSouth) === 1 ? 'north-south' : 'east-west';
        if (second === 'north-south') {
            expect(lights.getState(g.edge('E', 'C'), g.edge('C', 'S').id)).toBe('green');
            expect(lights.getState(g.edge('E', 'C'), g.edge('C', 'W').id)).toBe('red');
        } else {
            expect(lights.getState(g.edge('E', 'C'), g.edge('C', 'S').id)).toBe('red');
            expect(lights.getState(g.edge('E', 'C'), g.edge('C', 'W').id)).toBe('green');
        }
        expect(phaseOfEast).toBeGreaterThanOrEqual(0);
    });

    it('phases can be added, reordered and removed, never down to none', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        const ids = plan.phases.map((p) => p.id);
        const added = must(addPhase(plan));
        expect(plan.phases).toHaveLength(3);
        expect(added.green).toBe(15);
        expect(movePhase(plan, added.id, -1)).toBe(true);
        expect(plan.phases.map((p) => p.id)[1]).toBe(added.id);
        expect(movePhase(plan, must(plan.phases[0]).id, -1)).toBe(false);
        expect(removePhase(plan, added.id)).toBe(true);
        expect(plan.phases.map((p) => p.id)).toEqual(ids);
        expect(removePhase(plan, ids[0] as string)).toBe(true);
        expect(removePhase(plan, ids[1] as string)).toBe(false); // the last one stays
        const first = must(plan.phases[0]);
        const m = must(first.movements[0]);
        expect(removeMovement(plan, first.id, m)).toBe(true);
        expect(addMovement(plan, first.id, m)).toBe(true);
        expect(addMovement(plan, first.id, m)).toBe(false);
    });

    it('amber, all red and the offset change the cycle', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        expect(cycleSeconds(plan)).toBe(40);
        must(plan.phases[0]).amber = 4;
        must(plan.phases[0]).allRed = 0;
        must(plan.phases[0]).green = 20;
        plan.offset = 20;
        centre.signalPlan = plan;
        expect(cycleSeconds(plan)).toBe(20 + 4 + 0 + 15 + 3 + 2);
        const sim = new Simulation(g.graph, { seed: 1 });
        sim.init();
        const controller = must(sim.trafficLights.controllers.get(g.id('C')));
        // Offset 20 s: the first green is over, so the light starts at its amber.
        expect(controller.currentPhaseIndex).toBe(0);
        expect(controller.state).toBe('amber');
        expect(controller.timer).toBe(4000);
        controller.update(4000);
        // No all red between these: the second phase is green straight away.
        expect(controller.currentPhaseIndex).toBe(1);
        expect(controller.state).toBe('green');
    });
});

describe('adding a road to a junction that has a plan', () => {
    it('leaves every time alone; the new road has no green until it is placed', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        const plan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        must(plan.phases[0]).green = 27;
        must(plan.phases[1]).green = 9;
        centre.signalPlan = plan;
        const before = JSON.stringify(centre.signalPlan);
        const extra = g.graph.addNode(g.node('C').lat + 0.001, g.node('C').lng + 0.001);
        const inRoad = must(g.graph.addEdge(extra, centre));
        expect(JSON.stringify(centre.signalPlan)).toBe(before);
        expect(
            JSON.parse(g.graph.toJSON()).nodes.find((n: Node) => n.id === centre.id).signalPlan
        ).toEqual(JSON.parse(before));
        const sim = new Simulation(g.graph, { seed: 1 });
        sim.init();
        const lights = sim.trafficLights;
        let everGreen = false;
        for (let i = 0; i < 1200; i++) {
            lights.update(100);
            if (lights.getState(inRoad) !== 'red') everGreen = true;
        }
        expect(everGreen).toBe(false);
        const incoming = incomingEdgesOf(centre, g.graph.edges.values());
        const problems = planProblems(centre, incoming, must(centre.signalPlan));
        expect(problems.some((p) => p.kind === 'road-never-green')).toBe(true);
        expect(must(centre.signalPlan).phases.map((p) => p.green)).toEqual([27, 9]);
    });

    it('a road taken away takes its movements out of the plan; a road split keeps its place', () => {
        const g = fourWay('traffic_light');
        const centre = g.node('C');
        centre.signalPlan = autoPlan(centre, incomingEdgesOf(centre, g.graph.edges.values()));
        const count = () =>
            must(centre.signalPlan).phases.reduce((n, p) => n + p.movements.length, 0);
        const total = count();
        const north = g.edge('C', 'N');
        // Split the road leaving to the north: the half that starts at C takes its movements.
        const halves = g.graph.splitEdge(north, g.node('N').lat - 0.0005, g.node('N').lng);
        expect(halves).toBeDefined();
        expect(count()).toBe(total);
        const first = must(
            [...g.graph.edges.values()].find((e) => e.startNode === centre && e.endNode === halves)
        );
        const used = must(centre.signalPlan).phases.flatMap((p) =>
            p.movements.map((m) => m.outEdgeId)
        );
        expect(used).toContain(first.id);
        expect(used).not.toContain(north.id);
        g.graph.removeEdge(first);
        expect(count()).toBeLessThan(total);
    });
});

describe('saving and loading', () => {
    it('a plan survives toJSON and fromJSON, with its names, times and offset', () => {
        const g = fourWay('traffic_light');
        const { plan } = protectedRights(g);
        plan.offset = 12;
        must(plan.phases[0]).amber = 4;
        g.node('C').signalPlan = plan;
        const text = g.graph.toJSON();
        expect(JSON.parse(text).version).toBe(MAP_FILE_VERSION);
        const again = new Graph();
        const { warnings } = again.fromJSON(text);
        expect(warnings).toEqual([]);
        expect(must(again.nodes.get(g.id('C'))).signalPlan).toEqual(plan);
        expect(again.toJSON()).toBe(text);
    });

    it('a node with no plan writes none, and old files load with the automatic plan', () => {
        const old = JSON.parse(example('t-junction.json'));
        expect(old.version).toBeLessThan(MAP_FILE_VERSION);
        const g = new Graph();
        const { warnings } = g.fromJSON(JSON.stringify(old));
        expect(warnings).toEqual([]);
        for (const n of JSON.parse(g.toJSON()).nodes) expect(n).not.toHaveProperty('signalPlan');
    });

    it('a plan that names roads that are not there is repaired with a warning', () => {
        const g = fourWay('traffic_light');
        const { plan } = protectedRights(g);
        g.node('C').signalPlan = plan;
        const file = JSON.parse(g.graph.toJSON());
        const node = file.nodes.find((n: { id: string }) => n.id === g.id('C'));
        node.signalPlan.phases[0].movements.push({ inEdgeId: 'edge_99', outEdgeId: 'edge_98' });
        node.signalPlan.phases[1].green = 9999;
        const again = new Graph();
        const { warnings } = again.fromJSON(JSON.stringify(file));
        expect(warnings.join(' ')).toMatch(/signal plan/);
        const kept = must(must(again.nodes.get(g.id('C'))).signalPlan);
        expect(kept.phases[0]?.movements).toHaveLength(plan.phases[0]?.movements.length ?? -1);
        expect(kept.phases[1]?.green).toBe(120);
        // A plan with nothing usable is dropped: the junction runs the automatic plan.
        node.signalPlan = { phases: 'nonsense' };
        const dropped = new Graph();
        expect(dropped.fromJSON(JSON.stringify(file)).warnings.join(' ')).toMatch(/automatic plan/);
        expect(must(dropped.nodes.get(g.id('C'))).signalPlan).toBeUndefined();
    });
});

describe('signal plans in scenarios', () => {
    /** The two-junction map with trips, a scenario open, and Junction A's plan edited in it. */
    function scenarioWithPlan() {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        graph.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 500 },
            { from: 'node_3', to: 'node_0', vehPerHour: 500 },
            { from: 'node_4', to: 'node_5', vehPerHour: 200 },
        ]);
        const controller = new ScenarioController(graph);
        const scenario = must(controller.create('Longer green'));
        const light = must(graph.nodes.get('node_1'));
        const plan = autoPlan(light, incomingEdgesOf(light, graph.edges.values()));
        must(plan.phases[0]).green = 44;
        plan.offset = 7;
        light.signalPlan = plan;
        graph.notifyChanged();
        return { graph, controller, scenario, plan };
    }

    it('are stored as overrides and counted and listed like timings', () => {
        const { controller, scenario, plan } = scenarioWithPlan();
        expect(scenario.overrides.plans).toEqual({ node_1: plan });
        const lines = controller.changeLines().map((l) => l.text);
        expect(lines.some((t) => /Signal plan at Junction A/.test(t))).toBe(true);

        expect(countChanges(scenario.overrides)).toBe(1);
    });

    it('leave the base alone, come back after save and load, and run in headless runs', () => {
        const { graph, controller, scenario, plan } = scenarioWithPlan();
        const text = controller.toProjectText();
        // The base map has no plan; the scenario carries it.
        const base = buildRunGraph(text, null);
        expect(must(base.nodes.get('node_1')).signalPlan).toBeUndefined();
        const proposal = buildRunGraph(text, scenario.id);
        expect(must(proposal.nodes.get('node_1')).signalPlan).toEqual(plan);
        // Reload the whole project.
        const reloaded = new Graph();
        const again = new ScenarioController(reloaded);
        again.loadProjectText(text);
        expect(again.scenarios[0]?.overrides.plans).toEqual({ node_1: plan });
        // The simulation of the scenario runs the plan: green 44 s, offset 7 s.
        const sim = new Simulation(proposal, { seed: 1 });
        sim.init();
        const run = must(sim.trafficLights.controllers.get('node_1'));
        expect(run.plan.phases[0]?.green).toBe(44);
        expect(run.timer).toBe(37000);
        expect(graph.nodes.get('node_1')).toBeDefined();
    });

    it('going back to the automatic plan inside a scenario is kept too', () => {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        const light = must(graph.nodes.get('node_1'));
        light.signalPlan = autoPlan(light, incomingEdgesOf(light, graph.edges.values()));
        must(light.signalPlan.phases[0]).green = 30;
        graph.notifyChanged();
        const controller = new ScenarioController(graph);
        const scenario = must(controller.create('Automatic'));
        must(graph.nodes.get('node_1')).signalPlan = undefined;
        graph.notifyChanged();
        expect(scenario.overrides.plans).toEqual({ node_1: null });
        const text = controller.toProjectText();
        expect(
            must(buildRunGraph(text, scenario.id).nodes.get('node_1')).signalPlan
        ).toBeUndefined();
        expect(must(buildRunGraph(text, null).nodes.get('node_1')).signalPlan).toBeDefined();
    });
});

/** Fails if two cars on one road touch. */
function expectNoOverlap(sim: Simulation): void {
    for (const occ of [...sim.physics.occupancy.values()].flat()) {
        for (let v = occ.first; v?.behind; v = v.behind) {
            expect(v.progress - v.length - v.behind.progress).toBeGreaterThan(0);
        }
    }
}

/** The plan that gives every right turn at a light its own phase, ahead of the phase it came from. */
function withRightArrows(graph: Graph, node: Node): SignalPlan {
    const incoming = incomingEdgesOf(node, graph.edges.values());
    const plan = autoPlan(node, incoming);
    const rights = new Set(
        possibleMovements(node, incoming)
            .filter((m) => m.turn === 'right')
            .map((m) => `${m.inEdge.id}>${m.outEdge.id}`)
    );
    const phases: SignalPlan['phases'] = [];
    for (const p of plan.phases) {
        const r = p.movements.filter((m) => rights.has(`${m.inEdgeId}>${m.outEdgeId}`));
        if (r.length > 0) {
            phases.push({
                ...p,
                id: `${p.id}_arrow`,
                name: `${p.name} arrow`,
                green: 8,
                movements: r,
            });
        }
        phases.push({
            ...p,
            movements: p.movements.filter((m) => !rights.has(`${m.inEdgeId}>${m.outEdgeId}`)),
        });
    }
    return { offset: 0, phases };
}

describe('ten minutes on the example junctions', () => {
    const cases: [string, () => Graph][] = [
        [
            'two-junctions.json, Junction A',
            () => {
                const g = new Graph();
                g.fromJSON(fixture('two-junctions.json'));
                g.setDemand([
                    { from: 'node_0', to: 'node_3', vehPerHour: 600 },
                    { from: 'node_3', to: 'node_0', vehPerHour: 600 },
                    { from: 'node_4', to: 'node_3', vehPerHour: 250 },
                    { from: 'node_5', to: 'node_0', vehPerHour: 250 },
                    { from: 'node_3', to: 'node_5', vehPerHour: 250 },
                    { from: 'node_0', to: 'node_4', vehPerHour: 250 },
                ]);
                return g;
            },
        ],
        [
            'Kenilworth',
            () => {
                const g = new Graph();
                g.fromJSON(example('kenilworth.json'));
                return g;
            },
        ],
    ];
    for (const [name, load] of cases) {
        for (const edited of [false, true]) {
            it(`${name}${edited ? ' with a right-turn arrow phase' : ' with the automatic plan'}: no overlaps, no gridlock`, () => {
                const graph = load();
                const light = must(
                    [...graph.nodes.values()].find((n) => n.type === 'traffic_light')
                );
                if (edited) {
                    light.signalPlan = withRightArrows(graph, light);
                    const incoming = incomingEdgesOf(light, graph.edges.values());
                    const junction = buildJunctions(graph).junctions.get(light.id);
                    const clashes = planProblems(
                        light,
                        incoming,
                        must(light.signalPlan),
                        junction
                    ).filter((p) => p.kind === 'clash');
                    expect(clashes).toEqual([]);
                }
                const sim = new Simulation(graph, { seed: 11 });
                sim.init();
                for (let i = 0; i < 6000; i++) {
                    sim.step();
                    if (i % 5 === 0) expectNoOverlap(sim);
                }
                expect(sim.getMetrics().gridlocked).toBe(false);
                expect(sim.physics.completedJourneys).toBeGreaterThan(40);
            });
        }
    }
});
