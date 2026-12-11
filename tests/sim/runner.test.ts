import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, RunError, Simulation, runSimulation } from '../../src/sim';
import type { RunRequest } from '../../src/sim';
import { ScenarioController } from '../../src/app/scenarios';
import { must } from './helpers';

const kenilworth = readFileSync(
    new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
    'utf8'
);

/** A project with the Base map and one scenario that lengthens every green on the first light. */
function project() {
    const graph = new Graph();
    graph.fromJSON(kenilworth);
    const controller = new ScenarioController(graph);
    const scenario = must(controller.create('Longer green'));
    const light = must([...graph.nodes.values()].find((n) => n.type === 'traffic_light'));
    for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 60;
    graph.notifyChanged();
    return { graph, controller, scenarioId: scenario.id, text: controller.toProjectText() };
}

const request = (text: string, scenarioId: string | null, seed: number): RunRequest => ({
    projectText: text,
    scenarioId,
    seed,
    warmupSeconds: 20,
    durationSeconds: 100,
});

/** What the app would do on the main thread: open the map, build a Simulation, step it. */
function mainThread(graph: Graph, controller: ScenarioController, id: string | null, seed: number) {
    controller.select(id);
    const sim = new Simulation(graph, { seed, warmupSeconds: 20, durationSeconds: 100 });
    sim.init();
    sim.runFor(120);
    return sim.getMetrics();
}

describe('runSimulation (EXP-02)', () => {
    it('gives the same metrics as a Simulation run on the main thread, for the base and a scenario', () => {
        const { graph, controller, scenarioId, text } = project();
        for (const [id, seed] of [
            [null, 7],
            [scenarioId, 7],
            [scenarioId, 12345],
        ] as const) {
            const expected = mainThread(graph, controller, id, seed);
            const result = runSimulation(request(text, id, seed));
            expect(result.metrics).toEqual(expected);
            expect(result.simSeconds).toBe(120);
        }
    });

    it('is repeatable and the seed matters', () => {
        const { text } = project();
        const a = runSimulation(request(text, null, 3));
        expect(runSimulation(request(text, null, 3))).toEqual(a);
        expect(runSimulation(request(text, null, 4)).metrics).not.toEqual(a.metrics);
    });

    it('reports progress up to 1 and a series point each simulated minute', () => {
        const { text } = project();
        const fractions: number[] = [];
        const result = runSimulation(request(text, null, 1), {
            onProgress: (p) => fractions.push(p.fraction),
        });
        expect(fractions.length).toBeGreaterThan(5);
        expect([...fractions].sort((x, y) => x - y)).toEqual(fractions);
        expect(fractions.at(-1)).toBe(1);
        expect(result.series.map((s) => s.simSeconds)).toEqual([60, 120]);
        expect(result.atWarmupEnd).not.toBeNull();
    });

    it('stops when cancelled', () => {
        const { text } = project();
        let calls = 0;
        expect(() =>
            runSimulation(request(text, null, 1), {
                shouldCancel: () => ++calls > 2,
            })
        ).toThrow(RunError);
    });

    it('rejects a bad map, an unknown scenario and bad numbers with a RunError', () => {
        const { text } = project();
        expect(() => runSimulation(request('not json', null, 1))).toThrow(/not valid JSON/);
        expect(() => runSimulation(request(text, 'nope', 1))).toThrow(/not in the project/);
        expect(() => runSimulation({ ...request(text, null, 1), durationSeconds: 0 })).toThrow(
            RunError
        );
        expect(() => runSimulation({ ...request(text, null, 1), seed: -1 })).toThrow(RunError);
    });

    it('simulates much faster than real time', () => {
        const { text } = project();
        const started = process.hrtime.bigint();
        runSimulation({ ...request(text, null, 1), warmupSeconds: 0, durationSeconds: 600 });
        const seconds = Number(process.hrtime.bigint() - started) / 1e9;
        console.log(`EXP-02 speed: 600 simulated s in ${seconds.toFixed(2)} s`);
        expect(600 / seconds).toBeGreaterThan(10);
    });
});
