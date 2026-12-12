import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Graph, applyGroup, createGroupAlong, suggestOffsets, traceCorridor } from '../../src/sim';
import { must } from './helpers';

const SEEDS = [1, 2, 3, 4, 5];

const load = (): Graph => {
    const graph = new Graph();
    const text = readFileSync(
        new URL('../../public/examples/corridor.json', import.meta.url),
        'utf8'
    );
    expect(graph.fromJSON(text).warnings).toEqual([]);
    return graph;
};

/** Mean stops for vehicles that drove the whole corridor (and for all), over five seeds of 15 minutes after 2 minutes of warm-up. */
function measure(graph: Graph, groupId: string) {
    const group = must(graph.coordination.find((g) => g.id === groupId));
    let through = 0;
    let all = 0;
    let count = 0;
    for (const seed of SEEDS) {
        const trace = must(
            traceCorridor(graph, group, { seed, warmupSeconds: 120, windowSeconds: 900 })
        );
        through += must(trace.endToEndStops);
        all += must(trace.stopsPerVehicle);
        count += trace.endToEndCount;
    }
    return { through: through / SEEDS.length, all: all / SEEDS.length, count };
}

describe('the corridor example map', () => {
    it('Suggest offsets cuts stops for vehicles that drive the whole corridor by at least 20%', () => {
        const graph = load();
        const nodes = [...graph.nodes.values()];
        const west = must(nodes.find((n) => n.name === 'Main road west'));
        const east = must(nodes.find((n) => n.name === 'Main road east'));
        const group = must(createGroupAlong(graph, west.id, east.id));
        graph.coordination = [group];
        // The map's own lights run a 60 s cycle, so the group keeps it.
        expect(group.cycle).toBe(60);
        applyGroup(graph, group);
        const zero = measure(graph, group.id);

        const suggestion = must(suggestOffsets(graph, group, 'along'));
        group.members.forEach((m, i) => (m.offset = must(suggestion.offsets[i])));
        applyGroup(graph, group);
        const wave = measure(graph, group.id);

        console.log(
            `corridor example: through ${zero.through.toFixed(2)} -> ${wave.through.toFixed(2)}, all ${zero.all.toFixed(2)} -> ${wave.all.toFixed(2)}, n ${zero.count}/${wave.count}`
        );
        expect(zero.count).toBeGreaterThan(100);
        expect(wave.through).toBeLessThan(zero.through * 0.8);
        // BUG-24: the old free-flow suggestion gave 1.49 stops per through car (10 runs), 30 s steps 1.01.
        expect(wave.through).toBeLessThan(1.25);
    });
});
