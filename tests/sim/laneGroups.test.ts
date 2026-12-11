import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { TrafficLightController, runPlan } from '../../src/sim/signals';
import {
    describeLaneGroup,
    effectiveLanes,
    hasLaneChoice,
    laneWords,
    lanesOffered,
    staleLanes,
    toggledGroup,
} from '../../src/sim/laneGroups';
import {
    clonePlan,
    incomingEdgesOf,
    moveMovement,
    planKey,
    planProblems,
} from '../../src/sim/signalPlan';
import type { SignalPlan } from '../../src/sim/types';
import { editPlan } from '../../src/app/ui/phases';
import { BASE, must } from './helpers';

// ADV-09: lane groups in the plan editor. Design: docs/design/lanes.md section 13.5.

const M_LAT = 1 / 111194.93;

function at(graph: Graph, east: number, north: number): Node {
    return graph.addNode(BASE.lat + north * M_LAT, BASE.lng + (east * M_LAT) / Math.cos(0.6));
}

/** A light C with a `lanes`-lane approach from the south and roads north, west and east. */
function approach(lanes: number) {
    const graph = new Graph();
    const s = at(graph, 0, -300);
    const c = at(graph, 0, 0);
    const n = at(graph, 0, 300);
    const w = at(graph, -300, 0);
    const e = at(graph, 300, 0);
    for (const x of [s, n, w, e]) x.type = 'inflow_outflow';
    c.type = 'traffic_light';
    const road = (a: Node, b: Node, count = 1): Edge => {
        const edge = must(graph.addEdge(a, b, 60));
        edge.laneCount = count;
        return edge;
    };
    const into = road(s, c, lanes);
    const north = road(c, n, lanes);
    const west = road(c, w);
    const east = road(c, e);
    return { graph, c, into, north, west, east };
}

const plan = (m: ReturnType<typeof approach>, lanes?: number[]): SignalPlan => ({
    offset: 0,
    phases: [
        {
            id: 'p1',
            name: 'One',
            movements: [
                { inEdgeId: m.into.id, outEdgeId: m.north.id },
                { inEdgeId: m.into.id, outEdgeId: m.east.id, ...(lanes ? { lanes } : {}) },
            ],
            green: 20,
            amber: 3,
            allRed: 2,
        },
        {
            id: 'p2',
            name: 'Two',
            movements: [{ inEdgeId: m.into.id, outEdgeId: m.west.id }],
            green: 20,
            amber: 3,
            allRed: 2,
        },
    ],
});

/** Three lanes, with the right turn allowed from the two upper lanes. */
function twoRightLanes() {
    const m = approach(3);
    m.into.laneArrows = [
        ['left', 'through'],
        ['through', 'right'],
        ['through', 'right'],
    ];
    return m;
}

describe('lane groups: which lanes are offered', () => {
    it('offers the lanes the arrows allow, and none to choose between when only one can', () => {
        const m = approach(3);
        expect(lanesOffered(m.into, m.east)).toEqual([2]);
        expect(hasLaneChoice(lanesOffered(m.into, m.east))).toBe(false);
        expect(lanesOffered(m.into, m.north)).toEqual([0, 1, 2]);
        expect(lanesOffered(m.into, m.west)).toEqual([0]);
        const two = twoRightLanes();
        expect(lanesOffered(two.into, two.east)).toEqual([1, 2]);
        expect(hasLaneChoice(lanesOffered(two.into, two.east))).toBe(true);
    });

    it('offers the one lane of a one-lane road, so no picker', () => {
        const m = approach(1);
        expect(lanesOffered(m.into, m.north)).toEqual([0]);
    });
});

describe('lane groups: toggling and words', () => {
    const offered = [1, 2];
    it('starts from every lane, and storing every lane stores nothing', () => {
        expect(toggledGroup(undefined, offered, 1)).toEqual({ lanes: [2] });
        expect(toggledGroup([2], offered, 1)).toEqual({ lanes: undefined });
        expect(toggledGroup([2], offered, 2)).toBeNull();
        expect(toggledGroup(undefined, offered, 0)).toBeNull();
    });

    it('says it in plain words, counting lanes from the kerb as 1', () => {
        expect(laneWords([2])).toBe('lane 3');
        expect(laneWords([0, 1])).toBe('lanes 1 and 2');
        expect(laneWords([0, 1, 3])).toBe('lanes 1, 2 and 4');
        expect(describeLaneGroup([2], offered)).toBe('lane 3 only');
        expect(describeLaneGroup(undefined, offered)).toBe('');
        expect(describeLaneGroup([1, 2], offered)).toBe('');
    });

    it('leaves out lanes that cannot make the movement now, and ignores a group with none left', () => {
        expect(effectiveLanes([0, 2], [1, 2, 3])).toEqual([2]);
        expect(staleLanes([0, 2], [1, 2, 3])).toEqual([0]);
        expect(effectiveLanes([0], [1, 2])).toBeNull();
    });
});

describe('lane groups: the running light', () => {
    it('gives the right turn green to the top lane only, not to the other right-allowed lane', () => {
        const m = twoRightLanes();
        m.c.signalPlan = plan(m, [2]);
        const light = new TrafficLightController(m.c, [m.into]);
        expect(light.getStateForEdge(m.into, m.east.id, 2)).toBe('green');
        expect(light.getStateForEdge(m.into, m.east.id, 1)).toBe('red');
        expect(light.getStateForEdge(m.into, m.north.id, 1)).toBe('green');
        // Without a group both right-allowed lanes get green.
        m.c.signalPlan = plan(m);
        const open = new TrafficLightController(m.c, [m.into]);
        expect(open.getStateForEdge(m.into, m.east.id, 1)).toBe('green');
        expect(open.getStateForEdge(m.into, m.east.id, 2)).toBe('green');
    });

    it('ignores a group whose lanes can no longer make the turn, so the movement is never stuck red', () => {
        const m = twoRightLanes();
        m.c.signalPlan = plan(m, [0]);
        const light = new TrafficLightController(m.c, [m.into]);
        expect(light.getStateForEdge(m.into, m.east.id, 1)).toBe('green');
        expect(light.getStateForEdge(m.into, m.east.id, 2)).toBe('green');
        const [first] = runPlan(must(m.c.signalPlan), [m.into], m.c);
        expect(first.servedLanes(m.into.id) & 0b110).toBe(0b110);
    });

    it('warns about a stale group in plain words, and not about a good one', () => {
        const m = twoRightLanes();
        const incoming = incomingEdgesOf(m.c, m.graph.edges.values());
        expect(
            planProblems(m.c, incoming, plan(m, [2])).filter((p) => p.kind === 'lane-group')
        ).toHaveLength(0);
        const stale = planProblems(m.c, incoming, plan(m, [0, 2])).filter(
            (p) => p.kind === 'lane-group'
        );
        expect(stale).toHaveLength(1);
        expect(stale[0].text).toContain('lane 1');
        expect(stale[0].text).toContain('left out');
        const none = planProblems(m.c, incoming, plan(m, [0])).filter(
            (p) => p.kind === 'lane-group'
        );
        expect(none[0].text).toContain('every lane that can make the turn gets green');
    });
});

describe('lane groups: the plan editor', () => {
    const click = (data: Record<string, string>) => ({ dataset: data }) as unknown as HTMLElement;

    it('sets a group from a lane button and keeps a plan without one byte-identical', () => {
        const m = twoRightLanes();
        m.c.signalPlan = plan(m);
        const before = planKey(m.c.signalPlan);
        const edit = must(
            editPlan(
                m.c,
                m.graph,
                click({
                    action: 'toggle-lane',
                    phase: 'p1',
                    movement: `${m.into.id}>${m.east.id}`,
                    lane: '1',
                })
            )
        );
        const right = must(edit.plan).phases[0].movements.find((x) => x.outEdgeId === m.east.id);
        expect(right?.lanes).toEqual([2]);
        expect(planKey(edit.plan)).not.toBe(before);
        // Lighting lane 2 again goes back to every lane and writes no field at all.
        m.c.signalPlan = must(edit.plan);
        const back = must(
            editPlan(
                m.c,
                m.graph,
                click({
                    action: 'toggle-lane',
                    phase: 'p1',
                    movement: `${m.into.id}>${m.east.id}`,
                    lane: '1',
                })
            )
        );
        expect(planKey(back.plan)).toBe(before);
        expect(JSON.stringify(back.plan)).not.toContain('lanes');
    });

    it('refuses to take the last lane away', () => {
        const m = twoRightLanes();
        m.c.signalPlan = plan(m, [2]);
        const edit = editPlan(
            m.c,
            m.graph,
            click({
                action: 'toggle-lane',
                phase: 'p1',
                movement: `${m.into.id}>${m.east.id}`,
                lane: '2',
            })
        );
        expect(edit).toBeNull();
    });

    it('keeps the lane group when a movement moves to another phase', () => {
        const m = twoRightLanes();
        const p = clonePlan(plan(m, [2]));
        expect(moveMovement(p, 'p1', 'p2', { inEdgeId: m.into.id, outEdgeId: m.east.id })).toBe(
            true
        );
        expect(p.phases[1].movements.find((x) => x.outEdgeId === m.east.id)?.lanes).toEqual([2]);
    });
});
