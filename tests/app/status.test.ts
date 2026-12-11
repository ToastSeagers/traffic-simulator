import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim';
import { describeNode, describeRoad, nodeName } from '../../src/app/ui/names';
import { startWarning } from '../../src/app/ui/startCheck';
import { MESSAGE_TIMEOUT_MS, messageTimeout, TOOL_HINTS } from '../../src/app/ui/status';

describe('messageTimeout', () => {
    it('hides info and warning messages after 6 seconds', () => {
        expect(MESSAGE_TIMEOUT_MS).toBe(6000);
        expect(messageTimeout('info')).toBe(6000);
        expect(messageTimeout('warning')).toBe(6000);
    });

    it('keeps errors until the next message', () => {
        expect(messageTimeout('error')).toBeNull();
    });

    it('lets the caller choose the time, or keep a message on screen', () => {
        expect(messageTimeout('info', 1500)).toBe(1500);
        expect(messageTimeout('info', null)).toBeNull();
        expect(messageTimeout('error', 2000)).toBe(2000);
    });
});

describe('tool hints', () => {
    it('describe what each tool does and how to stop', () => {
        expect(TOOL_HINTS.select).toContain('Drag a node');
        expect(TOOL_HINTS.select).toContain('Double-click');
        expect(TOOL_HINTS.draw).toContain('Esc stops');
    });
});

describe('naming', () => {
    function setup() {
        const graph = new Graph();
        const a = graph.addNode(-33.98, 18.47);
        const b = graph.addNode(-33.99, 18.48);
        a.name = 'Junction A';
        b.name = 'Junction B';
        const edge = graph.addEdge(a, b);
        if (!edge) throw new Error('the test road was not created');
        return { graph, a, b, edge };
    }

    it('names a junction by what it does, never by its id', () => {
        const { a, b } = setup();
        expect(describeNode(a)).toBe('Junction A');
        a.type = 'traffic_light';
        b.type = 'stop_sign';
        expect(describeNode(a)).toBe('Junction A (lights)');
        expect(describeNode(b)).toBe('Junction B (4-way stop)');
        b.type = 'inflow_outflow';
        expect(describeNode(b)).toBe('Junction B (spawn and exit)');
    });

    it('does not repeat the note when the name already says it', () => {
        const { a } = setup();
        a.name = 'Junction A (Lights)';
        a.type = 'traffic_light';
        expect(describeNode(a)).toBe('Junction A (Lights)');
    });

    it('falls back to a number when the name is empty', () => {
        const { a } = setup();
        a.name = '   ';
        expect(nodeName(a)).toMatch(/^Junction \S+$/);
        expect(nodeName(a)).not.toContain('node_');
    });

    it('describes a road by where it goes', () => {
        const { edge } = setup();
        expect(describeRoad(edge)).toBe('Road from Junction A to Junction B');
        expect(describeRoad(edge)).not.toContain(edge.id);
    });

    it('describes a two-way road', () => {
        const { graph, a, b, edge } = setup();
        const back = graph.addEdge(b, a);
        if (!back) throw new Error('the return road was not created');
        graph.pairEdges(edge, back);
        expect(describeRoad(edge)).toBe('Two-way road between Junction A and Junction B');
    });
});

describe('startWarning', () => {
    it('warns when there are no roads', () => {
        expect(startWarning({ roadCount: 0, runnableTrips: 0, blockedTrips: 0 })).toMatch(
            /no roads/i
        );
    });

    it('warns when no trip is set', () => {
        expect(startWarning({ roadCount: 2, runnableTrips: 0, blockedTrips: 0 })).toMatch(
            /No cars will start/
        );
    });

    it('says when every trip has no road to its destination', () => {
        expect(startWarning({ roadCount: 2, runnableTrips: 0, blockedTrips: 2 })).toMatch(
            /no road leads/
        );
    });

    it('says when some trips cannot run, and that the rest will', () => {
        const w = startWarning({ roadCount: 2, runnableTrips: 3, blockedTrips: 1 });
        expect(w).toMatch(/1 trip has no road/);
        expect(w).toMatch(/rest will run/);
    });

    it('stays quiet when all traffic can start', () => {
        expect(startWarning({ roadCount: 2, runnableTrips: 2, blockedTrips: 0 })).toBeNull();
    });
});
