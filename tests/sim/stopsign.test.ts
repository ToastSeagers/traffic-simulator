import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { buildJunctions, canGoAllWayStop, DEFAULT_STOP_RULES } from '../../src/sim/junctions';
import type { Movement, StopVehicle } from '../../src/sim/junctions';
import { addTrip, must } from './helpers';
import { fourWay } from './junctionMap';

// CORE-07: a four-way stop. Every road stops at the line, then takes turns.

/** Demand: `perArm` vehicles an hour from each arm, spread over the three other arms. */
function loadAllArms(g: ReturnType<typeof fourWay>, perArm: number): void {
    const arms = ['W', 'E', 'N', 'S'];
    for (const from of arms) {
        for (const to of arms) {
            if (from !== to) addTrip(g.graph, g.id(from), g.id(to), perArm / 3);
        }
    }
}

describe('who goes first (canGoAllWayStop)', () => {
    const g = fourWay('stop_sign');
    const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
    const move = (from: string, to: string): Movement =>
        must(
            junction.byId.get(`${g.edge(from, 'C').id}>${g.edge('C', to).id}`),
            `${from} to ${to}`
        );
    const waiting = (id: number, m: Movement, holdStart: number): StopVehicle => ({
        id,
        movementId: m.id,
        holdStart,
        inZone: false,
    });
    const ask = (id: number, m: Movement, holdStart: number, others: StopVehicle[]) =>
        canGoAllWayStop(m, { id, holdStart }, others, junction.byId, DEFAULT_STOP_RULES);

    it('is an all-way stop with a movement for every turn', () => {
        expect(junction.control).toBe('allWayStop');
        expect(junction.movements).toHaveLength(12);
    });

    it('the vehicle that stopped first goes, and the later one waits', () => {
        const south = move('S', 'N');
        const west = move('W', 'E');
        expect(ask(1, south, 0, [waiting(2, west, 3)]).allowed).toBe(true);
        const late = ask(2, west, 3, [waiting(1, south, 0)]);
        expect(late.allowed).toBe(false);
        expect(late).toMatchObject({ reason: 'order', by: 1 });
    });

    it('a tie goes to the vehicle on the right: from the south, the east is on your right', () => {
        const south = move('S', 'N');
        const east = move('E', 'W');
        const west = move('W', 'E');
        // Within a second of each other.
        expect(ask(1, south, 0, [waiting(2, east, 0.4)]).allowed).toBe(false);
        expect(ask(2, east, 0.4, [waiting(1, south, 0)]).allowed).toBe(true);
        // The west is on the south vehicle's left, so the south vehicle goes first.
        expect(ask(1, south, 0, [waiting(3, west, 0.4)]).allowed).toBe(true);
        expect(ask(3, west, 0.4, [waiting(1, south, 0)]).allowed).toBe(false);
    });

    it('a vehicle that stopped more than a second earlier beats the one on its right', () => {
        const south = move('S', 'N');
        const east = move('E', 'W');
        expect(ask(1, south, 0, [waiting(2, east, 2.5)]).allowed).toBe(true);
    });

    it('movements that do not conflict go together', () => {
        const a = move('S', 'N');
        const b = move('N', 'S');
        expect(ask(1, a, 0, [waiting(2, b, 0)]).allowed).toBe(true);
        expect(ask(2, b, 0, [waiting(1, a, 0)]).allowed).toBe(true);
        // A left turn from the north crosses nothing coming from the south either.
        expect(ask(3, move('N', 'E'), 0, [waiting(1, a, 0)]).allowed).toBe(true);
    });

    it('four arrivals at once go round in a circle, broken by the lowest id', () => {
        const all = [
            [1, move('S', 'N')],
            [2, move('E', 'W')],
            [3, move('N', 'S')],
            [4, move('W', 'E')],
        ] as const;
        const verdicts = all.map(([id, m]) =>
            ask(
                id,
                m,
                0,
                all.filter(([o]) => o !== id).map(([o, om]) => waiting(o, om, 0))
            )
        );
        // S and N, and E and W, do not conflict with their opposite, but each crosses the other pair.
        const allowed = all.filter((_, i) => verdicts[i].allowed).map(([id]) => id);
        expect(allowed).toContain(1);
        expect(allowed).not.toContain(2);
        expect(allowed).not.toContain(4);
    });

    it('nobody enters while a vehicle on a conflicting movement is still in the junction', () => {
        const inside: StopVehicle = {
            id: 9,
            movementId: move('W', 'E').id,
            holdStart: null,
            inZone: true,
        };
        expect(ask(1, move('S', 'N'), 0, [inside])).toMatchObject({
            allowed: false,
            reason: 'occupied',
        });
        expect(
            ask(1, move('N', 'S'), 0, [{ ...inside, movementId: move('E', 'W').id }]).allowed
        ).toBe(false); // E to W vs N to S: cross
        expect(
            ask(1, move('S', 'N'), 0, [{ ...inside, movementId: move('N', 'S').id }]).allowed
        ).toBe(true); // opposing throughs
    });
});

describe('a four-way stop at work', () => {
    /** Runs the stop for `seconds` and checks what the brief asks for. */
    function run(seed: number, seconds: number, perArm: number) {
        const g = fourWay('stop_sign');
        loadAllArms(g, perArm);
        const sim = new Simulation(g.graph, { seed });
        sim.init();
        const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
        const inEdges = new Set(junction.movements.map((m) => m.inEdge.id));
        const stoppedAtLine = new Set<number>();
        const stoppedFor = new Map<number, number>();
        const lastEdge = new Map<number, string>();
        const problems: string[] = [];
        let entered = 0;
        let together = 0; // steps with two vehicles inside on movements that do not conflict
        let lastEntry = 0;
        let longestQuiet = 0;
        for (let i = 0; i < seconds * 10; i++) {
            sim.step();
            const now = sim.clock.now;
            for (const v of sim.physics.vehicles) {
                const was = lastEdge.get(v.id);
                if (was !== undefined && was !== v.edge.id && inEdges.has(was)) {
                    entered++;
                    lastEntry = now;
                    if (!stoppedAtLine.has(v.id)) problems.push(`vehicle ${v.id} did not stop`);
                    if ((stoppedFor.get(v.id) ?? 0) >= 60)
                        problems.push(`vehicle ${v.id} waited too long`);
                }
                lastEdge.set(v.id, v.edge.id);
                if (inEdges.has(v.edge.id)) {
                    const distance = sim.physics.getEdgeLength(v.edge) - v.progress;
                    if (v.speed < 0.3 && distance <= 1) stoppedAtLine.add(v.id);
                    if (v.speed < 0.3 && distance < 20) {
                        stoppedFor.set(v.id, (stoppedFor.get(v.id) ?? 0) + 0.1);
                    }
                }
            }
            longestQuiet = Math.max(longestQuiet, now - lastEntry);
            // Who is inside the junction: on an exit road, rear less than 6 m along.
            const inside = sim.physics.vehicles.filter(
                (v) =>
                    v.routeIndex >= 1 &&
                    v.progress - v.length < 6 &&
                    junction.movements.some(
                        (m) => m.outEdge === v.edge && m.inEdge.id === v.route[v.routeIndex - 1]
                    )
            );
            for (let a = 0; a < inside.length; a++) {
                for (let b = a + 1; b < inside.length; b++) {
                    const ma = junction.byId.get(
                        `${inside[a].route[inside[a].routeIndex - 1]}>${inside[a].edge.id}`
                    );
                    const mb = junction.byId.get(
                        `${inside[b].route[inside[b].routeIndex - 1]}>${inside[b].edge.id}`
                    );
                    if (!ma || !mb || ma === mb) continue;
                    if (ma.conflictKinds.has(mb.id))
                        problems.push(`conflict at ${now}: ${ma.id} ${mb.id}`);
                    else together++;
                }
            }
        }
        const maxStop = Math.max(0, ...stoppedFor.values());
        return { sim, entered, problems, together, longestQuiet, maxStop };
    }

    it('100 veh/h on every arm, 3 seeds, 1 hour: every car stops, nobody conflicts, no wait over 60 s', () => {
        for (const seed of [1, 2, 3]) {
            const r = run(seed, 3600, 100);
            expect(r.problems).toEqual([]);
            expect(r.entered).toBeGreaterThan(300); // about 400 an hour
            expect(r.maxStop).toBeLessThan(60);
            expect(r.longestQuiet).toBeLessThan(120);
            expect(r.sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(5);
        }
    });

    it('does not deadlock with traffic on all arms for 10 minutes, even when busy', () => {
        const r = run(7, 600, 300);
        expect(r.problems).toEqual([]);
        expect(r.entered).toBeGreaterThan(80);
        expect(r.longestQuiet).toBeLessThan(30);
    });

    it('opposing movements that do not conflict use the junction together', () => {
        const r = run(4, 1800, 200);
        expect(r.together).toBeGreaterThan(0);
    });

    it('the same seed gives the same run', () => {
        const a = run(5, 300, 150);
        const b = run(5, 300, 150);
        expect(a.entered).toBe(b.entered);
        expect(a.sim.physics.vehicles.map((v) => [v.edge.id, v.progress, v.speed])).toEqual(
            b.sim.physics.vehicles.map((v) => [v.edge.id, v.progress, v.speed])
        );
    });

    it('a stop sign in the middle of a straight road stops the cars too', () => {
        const g = fourWay('stop_sign');
        addTrip(g.graph, g.id('W'), g.id('E'), 200);
        const sim = new Simulation(g.graph, { seed: 2 });
        sim.init();
        let stopped = 0;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (
                    v.edge === g.edge('W', 'C') &&
                    v.speed < 0.3 &&
                    sim.physics.getEdgeLength(v.edge) - v.progress <= 1
                )
                    stopped++;
            }
        }
        expect(stopped).toBeGreaterThan(10);
        expect(sim.physics.completedJourneys).toBeGreaterThan(20);
    });
});
