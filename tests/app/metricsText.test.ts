import { describe, expect, it } from 'vitest';
import { DashboardTimer, DASHBOARD_INTERVAL_MS } from '../../src/app/dashboard';
import {
    dashboardRows,
    formatClock,
    formatJourney,
    formatWorst,
    gridlockLine,
    resultRows,
    statusLine,
} from '../../src/app/ui/metricsText';
import { Graph, Simulation } from '../../src/sim';
import { readFileSync } from 'node:fs';

function metricsAfter(seconds: number) {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    const sim = new Simulation(graph, { seed: 4, warmupSeconds: 60 });
    sim.init();
    sim.runFor(seconds);
    return sim.getMetrics();
}

describe('metrics in words', () => {
    it('says it is warming up, then what the figures cover', () => {
        expect(statusLine(metricsAfter(20))).toBe('Warming up: figures start in 0:40');
        expect(statusLine(metricsAfter(180))).toContain('last 2:00 (after a 1:00 warm-up)');
    });

    it('shows "None yet" rather than 0 or NaN before there is anything to average', () => {
        const rows = dashboardRows(metricsAfter(10));
        expect(rows.delay).toBe('None yet');
        expect(rows.stops).toBe('None yet');
        expect(rows.throughput).toBe('None yet');
        expect(rows.worst).toBe('None yet');
        for (const [, value] of resultRows(metricsAfter(10))) expect(value).not.toMatch(/NaN/);
    });

    it('does not show a longest queue of 0 while warming up', () => {
        expect(dashboardRows(metricsAfter(30)).queues).toMatch(/now, longest not measured yet$/);
        expect(dashboardRows(metricsAfter(600)).queues).toMatch(/now, longest \d+$/);
    });

    it('formats times and shows the figures once measuring', () => {
        expect(formatClock(187)).toBe('3:07');
        expect(formatJourney(45)).toBe('45 s');
        expect(formatJourney(187)).toBe('3 min 7 s');
        const rows = dashboardRows(metricsAfter(600));
        expect(rows.delay).toMatch(/^\d+\.\d s$/);
        expect(rows.throughput).toMatch(/veh\/h$/);
    });

    it('puts the worst approach delay first so a narrow panel cannot hide it', () => {
        const m = metricsAfter(600);
        const bottleneck = {
            edgeId: 'e',
            nodeId: 'n',
            label: 'Light 3, from East',
            meanDelay: 41.23,
        };
        expect(formatWorst({ ...m, bottleneck })).toBe('41.2 s: Light 3, from East');
        expect(formatWorst({ ...m, bottleneck: null })).toBe('None yet');
    });

    it('warns of gridlock only when it is set', () => {
        const m = metricsAfter(30);
        expect(gridlockLine(m)).toBeNull();
        expect(gridlockLine({ ...m, gridlocked: true, gridlockedAt: 400 })).toContain(
            'Gridlock at 6:40'
        );
    });
});

describe('DashboardTimer', () => {
    it('is due about 4 times a second, not every frame', () => {
        const timer = new DashboardTimer();
        let due = 0;
        for (let frame = 0; frame < 120; frame++) if (timer.due(frame * (1000 / 60))) due++;
        expect(due).toBe(8); // 2 seconds of 60 Hz frames
        expect(DASHBOARD_INTERVAL_MS).toBe(250);
    });

    it('can be forced', () => {
        const timer = new DashboardTimer();
        timer.due(0);
        expect(timer.due(10)).toBe(false);
        expect(timer.due(11, true)).toBe(true);
    });
});
