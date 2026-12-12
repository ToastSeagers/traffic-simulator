import { describe, it, expect } from 'vitest';
import { importOverpass } from '../../src/osm';
import { Graph, Simulation } from '../../src/sim';
import { KENILWORTH_BOX, loadFixture, options, overpass } from './helpers';

// ADV-01: the import fills the lanes the simulation drives (`laneCount`) from OpenStreetMap's
// `lanes`, `lanes:forward` and `lanes:backward` (read per direction by OSM-02's `lanesFor`).

const BASE_LAT = -34.005;
const BASE_LON = 18.466;
const east = (id: number, steps: number): [number, number, number] => [
    id,
    BASE_LAT,
    BASE_LON + steps * 0.0001,
];

/** One way from west to east with these tags: [laneCount, lanes] of each direction, forward first. */
function imported(tags: Record<string, string>) {
    const r = overpass({
        nodes: [east(1, 0), east(2, 3)],
        ways: [[10, [1, 2], { highway: 'secondary', ...tags }]],
    });
    const { graph, summary } = importOverpass(r, options());
    const edges = [...graph.edges.values()];
    return { counts: edges.map((e) => [e.laneCount, e.lanes]), summary };
}

describe('import: lane counts from OpenStreetMap', () => {
    it('shares `lanes` between the directions of a two-way road', () => {
        expect(imported({ lanes: '4' }).counts).toEqual([
            [2, 2],
            [2, 2],
        ]);
        expect(imported({ lanes: '3' }).counts).toEqual([
            [2, 2],
            [1, 1],
        ]);
    });

    it('takes lanes:forward and lanes:backward where they are tagged', () => {
        expect(
            imported({ lanes: '4', 'lanes:forward': '3', 'lanes:backward': '1' }).counts
        ).toEqual([
            [3, 3],
            [1, 1],
        ]);
    });

    it("gives a one-way road its whole count, at most 6, and keeps OpenStreetMap's figure as a record", () => {
        expect(imported({ oneway: 'yes', lanes: '6' }).counts).toEqual([[6, 6]]);
        expect(imported({ oneway: 'yes', lanes: '5' }).counts).toEqual([[5, 5]]);
        expect(imported({ oneway: 'yes', lanes: '2' }).counts).toEqual([[2, 2]]);
    });

    it('gives an untagged road one lane, and counts roads with more than one', () => {
        const none = imported({});
        expect(none.counts).toEqual([
            [1, undefined],
            [1, undefined],
        ]);
        expect(none.summary.lanes.multiLane).toBe(0);
        expect(imported({ lanes: '4' }).summary.lanes.multiLane).toBe(1);
        expect(imported({ lanes: '3' }).summary.lanes.multiLane).toBe(1);
    });

    it('still imports the Kenilworth fixture, with lane counts that save, load and run', () => {
        const { graph, summary } = importOverpass(
            loadFixture('overpass-kenilworth'),
            options({ box: KENILWORTH_BOX, simplify: {} })
        );
        const counts = [...graph.edges.values()].map((e) => e.laneCount);
        for (const c of counts) {
            expect(c).toBeGreaterThanOrEqual(1);
            expect(c).toBeLessThanOrEqual(4);
        }
        expect(counts.some((c) => c > 1)).toBe(true);
        expect(summary.lanes.multiLane).toBeGreaterThan(0);
        const back = new Graph();
        back.fromJSON(graph.toJSON());
        expect([...back.edges.values()].map((e) => e.laneCount)).toEqual(counts);
        // A short run on it: every vehicle stays in a lane its road has.
        const ends = [...back.nodes.values()].filter((n) => n.type === 'inflow_outflow');
        back.setDemand(
            ends
                .slice(0, 6)
                .flatMap((from, i) =>
                    ends
                        .slice(0, 6)
                        .flatMap((to, j) =>
                            i === j ? [] : [{ from: from.id, to: to.id, vehPerHour: 60 }]
                        )
                )
        );
        const sim = new Simulation(back, { seed: 1 });
        sim.init();
        for (let i = 0; i < 1200; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) expect(v.lane).toBeLessThan(v.edge.laneCount);
        }
        expect(sim.physics.generatedCount).toBeGreaterThan(0);
    });
});
