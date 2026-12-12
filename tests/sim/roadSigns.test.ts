import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Graph } from '../../src/sim/graph';
import { applyScenarioJSON, diffAgainstBase } from '../../src/sim/scenario';
import { buildJunctions, canEnter, signRelation } from '../../src/sim/junctions';
import type { ConflictingVehicle } from '../../src/sim/junctions';
import { cachedEdgeLength } from '../../src/sim/geometry';
import type { EndControl, GraphJSON } from '../../src/sim/types';
import { addTrip, must } from './helpers';
import { buildMap } from './junctionMap';

// CORE-17: a stop or give way sign at the end of one road.

/** A T-junction: a main road W to E (both ways) with a one-way side road S joining at C. */
function tJunction(sign?: EndControl, mainSpeed = 60, sideSpeed = 60) {
    const g = buildMap(
        {
            C: [0, 0],
            W: [-400, 0, 'inflow_outflow'],
            E: [400, 0, 'inflow_outflow'],
            S: [0, -250, 'inflow_outflow'],
        },
        [
            ['W', 'C', mainSpeed],
            ['C', 'E', mainSpeed],
            ['S', 'C', sideSpeed, false],
        ]
    );
    if (sign) g.edge('S', 'C').endControl = sign;
    return g;
}

describe('ranking with a sign (signRelation)', () => {
    // A T where the north-south road is the main road because it is straight; the west road is the side road.
    const t = () =>
        buildMap(
            {
                C: [0, 0],
                N: [0, 300, 'inflow_outflow'],
                S: [0, -300, 'inflow_outflow'],
                W: [-300, 0, 'inflow_outflow'],
            },
            [
                ['N', 'C'],
                ['S', 'C'],
                ['W', 'C'],
            ]
        );
    const movement = (g: ReturnType<typeof t>, from: string, to: string) => {
        const table = buildJunctions(g.graph);
        return must(
            table.lookup.get(g.edge(from, 'C').id)?.get(g.edge('C', to).id),
            `${from}>${to}`
        );
    };

    it('without a sign nothing changes: the straight road is the main road', () => {
        const g = t();
        const m = movement(g, 'S', 'N');
        expect(m.sign).toBeNull();
        expect(m.cls).toBe('majorThrough');
        expect(m.criticalGap).toBe(0);
    });

    it('a signed main road gives way to the unsigned side road, whatever the ranks', () => {
        const g = t();
        g.edge('S', 'C').endControl = 'give_way';
        const signed = movement(g, 'S', 'N');
        const side = movement(g, 'W', 'N'); // merges into the same exit road
        expect(signed.sign).toBe('give_way');
        expect(signed.major).toBe(false);
        expect(signed.criticalGap).toBeGreaterThan(0);
        expect(signRelation(signed, side)).toBe('yield');
        expect(signRelation(side, signed)).toBe('ignore');
    });

    it('a signed vehicle is refused when an unsigned one is within the critical gap, even a lower-ranked one', () => {
        const g = t();
        g.edge('S', 'C').endControl = 'stop';
        const table = buildJunctions(g.graph);
        const junction = must(table.junctions.get(g.id('C')));
        const signed = movement(g, 'S', 'N');
        const side = movement(g, 'W', 'N');
        const near: ConflictingVehicle = {
            id: 9,
            movementId: side.id,
            timeToLine: 4,
            inZone: false,
        };
        const far = { ...near, timeToLine: signed.criticalGap + 1 };
        const ask = (m: typeof signed, others: ConflictingVehicle[]) =>
            canEnter(
                m,
                { vehicleId: 1, timeToLine: 0, platoon: 0, sinceFirst: 0 },
                others,
                junction.byId
            );
        expect(ask(signed, [near]).allowed).toBe(false);
        expect(ask(signed, [far]).allowed).toBe(true);
        // The unsigned road does not give way to the signed one.
        const back: ConflictingVehicle = { ...near, movementId: signed.id, timeToLine: 0.1 };
        expect(
            canEnter(
                side,
                { vehicleId: 2, timeToLine: 3, platoon: 0, sinceFirst: 0 },
                [back],
                junction.byId
            ).allowed
        ).toBe(true);
    });

    it('when every road has a sign the ranks decide as before', () => {
        const g = t();
        g.edge('S', 'C').endControl = 'stop';
        g.edge('W', 'C').endControl = 'give_way';
        g.edge('N', 'C').endControl = 'give_way';
        const a = movement(g, 'S', 'N');
        const b = movement(g, 'W', 'N');
        expect(a.major).toBe(true);
        expect(signRelation(a, b)).toBe('ignore');
        expect(signRelation(b, a)).toBe('yield');
    });
});

/** Runs a T-junction and watches the side road's vehicles. */
function runSideRoad(g: ReturnType<typeof tJunction>, seed: number, steps: number) {
    const side = g.edge('S', 'C');
    const sideLength = cachedEdgeLength(side);
    const mainIds = new Set([g.edge('W', 'C').id, g.edge('E', 'C').id]);
    const sim = new Simulation(g.graph, { seed });
    sim.init();
    const halted = new Set<number>();
    const entered = new Set<number>();
    const onSide = new Set<number>();
    const committedSeen = new Set<number>();
    let worstGap = Infinity;
    let checks = 0;
    let minSpeedAtLine = Infinity;
    for (let i = 0; i < steps; i++) {
        sim.step();
        const now = new Set<number>();
        for (const v of sim.physics.vehicles) {
            if (v.edge.id === side.id) {
                now.add(v.id);
                onSide.add(v.id);
                if (v.progress >= sideLength - 1.5 && v.speed < 0.5) halted.add(v.id);
                if (v.progress > sideLength - 20)
                    minSpeedAtLine = Math.min(minSpeedAtLine, v.speed);
                if (v.committed && !committedSeen.has(v.id)) {
                    committedSeen.add(v.id);
                    // At the moment it is let go, every main-road vehicle must be a while away.
                    for (const w of sim.physics.vehicles) {
                        if (!mainIds.has(w.edge.id)) continue;
                        const d = cachedEdgeLength(w.edge) - w.progress;
                        worstGap = Math.min(worstGap, d / Math.max(w.speed, w.v0));
                    }
                    checks++;
                }
            }
        }
        for (const id of onSide) if (!now.has(id)) entered.add(id);
    }
    return { halted, entered, worstGap, checks, minSpeedAtLine, sim };
}

describe('a stop sign on the side road of a T-junction', () => {
    it('every side-road vehicle halts at the line, and none is let go inside the critical gap of the main road', () => {
        const g = tJunction('stop');
        addTrip(g.graph, g.id('W'), g.id('E'), 400);
        addTrip(g.graph, g.id('E'), g.id('W'), 400);
        addTrip(g.graph, g.id('S'), g.id('E'), 120);
        const r = runSideRoad(g, 21, 30000);
        expect(r.entered.size).toBeGreaterThan(30);
        for (const id of r.entered) expect(r.halted.has(id), `vehicle ${id} halted`).toBe(true);
        expect(r.checks).toBeGreaterThan(30);
        // The right turn needs 7.1 s, or 3.6 s behind another vehicle; the best-case arrival of a main-road
        // vehicle is at least that, less a step of 0.2 s.
        expect(r.worstGap).toBeGreaterThanOrEqual(3.6 - 0.2);
    });

    it('halts even when the main road is empty, then goes', () => {
        const g = tJunction('stop');
        addTrip(g.graph, g.id('S'), g.id('E'), 120);
        const r = runSideRoad(g, 3, 12000);
        expect(r.entered.size).toBeGreaterThan(10);
        for (const id of r.entered) expect(r.halted.has(id)).toBe(true);
        expect(r.sim.physics.completedJourneys).toBeGreaterThan(10);
    });
});

describe('a give way sign on the side road of a T-junction', () => {
    it('does not stop when the main road is empty', () => {
        const g = tJunction('give_way');
        addTrip(g.graph, g.id('S'), g.id('E'), 120);
        const r = runSideRoad(g, 3, 12000);
        expect(r.entered.size).toBeGreaterThan(10);
        expect(r.halted.size).toBe(0);
        expect(r.minSpeedAtLine).toBeGreaterThan(0.5);
    });

    it('waits for a gap when the main road is busy', () => {
        const g = tJunction('give_way');
        addTrip(g.graph, g.id('W'), g.id('E'), 500);
        addTrip(g.graph, g.id('E'), g.id('W'), 500);
        addTrip(g.graph, g.id('S'), g.id('E'), 100);
        const r = runSideRoad(g, 8, 30000);
        expect(r.entered.size).toBeGreaterThan(20);
        expect(r.worstGap).toBeGreaterThanOrEqual(3.6 - 0.2);
    });
});

describe('the sign is saved, loaded and set by a scenario', () => {
    it('survives a save and load', () => {
        const g = tJunction('stop');
        const again = new Graph();
        again.fromJSON(g.graph.toJSON());
        const edges = [...again.edges.values()].filter((e) => e.endControl !== undefined);
        expect(edges).toHaveLength(1);
        expect(edges[0].endControl).toBe('stop');
    });

    it('a scenario can set, change and take away a sign, and the difference is read back', () => {
        const g = tJunction('stop');
        const base = JSON.parse(g.graph.toJSON()) as GraphJSON;
        const sideId = g.edge('S', 'C').id;
        const mainId = g.edge('W', 'C').id;
        const scenario = {
            overrides: {
                lights: {},
                speeds: {},
                closed: [],
                demand: [],
                signs: { [sideId]: null, [mainId]: 'give_way' as const },
            },
        };
        const changed = new Graph();
        changed.fromJSON(JSON.stringify(applyScenarioJSON(base, scenario)));
        expect(changed.edges.get(sideId)?.endControl).toBeUndefined();
        expect(changed.edges.get(mainId)?.endControl).toBe('give_way');
        const diff = diffAgainstBase(base, JSON.parse(changed.toJSON()) as GraphJSON);
        expect(diff.ok).toBe(true);
        if (diff.ok) expect(diff.overrides.signs).toEqual({ [sideId]: null, [mainId]: 'give_way' });
    });
});
