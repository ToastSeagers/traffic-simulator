import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Graph, SimClock, Simulation } from '../../src/sim';

function kenilworth(): Graph {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    return graph;
}

describe('SimClock', () => {
    it('counts whole steps, so 600 steps is exactly 60 s', () => {
        const clock = new SimClock(10);
        for (let i = 0; i < 600; i++) clock.advance();
        expect(clock.now).toBe(60);
        expect(clock.nowMs).toBe(60000);
        expect(clock.dt).toBe(0.1);
    });

    it('resets to zero and rejects a bad rate', () => {
        const clock = new SimClock();
        clock.advance();
        clock.reset();
        expect(clock.now).toBe(0);
        expect(() => new SimClock(0)).toThrow(RangeError);
        expect(() => new SimClock(2.5)).toThrow(RangeError);
    });
});

describe('Simulation clock', () => {
    it('steps 600 times and clock.now equals 60.0 s exactly', () => {
        const sim = new Simulation(kenilworth(), { random: () => 0.5 });
        sim.init();
        for (let i = 0; i < 600; i++) sim.step();
        expect(sim.clock.now).toBe(60.0);
    });

    it('runFor advances whole steps and runUntil stops when the predicate holds', () => {
        const sim = new Simulation(kenilworth(), { random: () => 0.5 });
        sim.init();
        sim.runFor(2.5);
        expect(sim.clock.step).toBe(25);
        expect(sim.runUntil((s) => s.clock.now >= 4, 10)).toBe(true);
        expect(sim.clock.now).toBe(4);
        expect(sim.runUntil(() => false, 1)).toBe(false);
        expect(sim.clock.now).toBe(5);
    });

    it('reset puts the clock and the one-minute windows back to zero', () => {
        const sim = new Simulation(kenilworth(), { random: () => 0.5 });
        sim.init();
        sim.runFor(30);
        sim.reset();
        expect(sim.clock.now).toBe(0);
        expect(sim.physics.nowMs).toBe(0);
        expect(sim.getMetrics().inflowPerMin).toBe(0);
    });

    it('the one-minute windows move only when the clock does (frozen while paused)', () => {
        const sim = new Simulation(kenilworth(), { random: () => 0.5 });
        sim.init();
        sim.runFor(20);
        const before = sim.getMetrics();
        // Paused: the app calls nothing, so nothing can change. A long real-time wait is nothing.
        expect(sim.getMetrics()).toEqual(before);
        sim.runFor(100); // the window slides on sim time alone
        expect(sim.physics.spawnTimestamps.every((t) => t >= sim.clock.nowMs - 60000)).toBe(true);
    });
});

describe('src/sim stays free of real time and the DOM', () => {
    it('has no Date.now, performance.now, document or window in any source file', () => {
        const dir = new URL('../../src/sim/', import.meta.url);
        for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
            const code = readFileSync(new URL(name, dir), 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^\s*\/\/.*$/gm, '');
            expect(code, name).not.toMatch(/performance\.|Date\.now|new Date|document\.|window\./);
        }
    });
});
