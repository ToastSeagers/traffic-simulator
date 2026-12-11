import { describe, expect, it } from 'vitest';
import { cachedEdgeLength, distanceAlongEdge } from '../../src/sim';
import { addStop, MIN_STOP_GAP } from '../../src/app/ui/stopsPanel';
import { BASE, makeGraph, must } from '../sim/helpers';

const M = 1 / 111194.93;

function road(lengthM: number) {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM * M],
        ],
        edges: [[0, 1, 60]],
    });
    return must(made.edges[0]);
}

describe('the Add stop tool', () => {
    it('puts a taxi stop where the road was clicked, and keeps them in order', () => {
        const edge = road(500);
        expect(addStop(edge, 300)).toMatchObject({ what: expect.any(String) });
        expect(addStop(edge, 100)).toMatchObject({ what: expect.any(String) });
        expect(edge.stops?.map((s) => s.s)).toEqual([100, 300]);
        expect(edge.stops?.[0]).toMatchObject({ kind: 'taxi', bay: false });
    });

    it('moves a stop clear of the ends and refuses one too close to another', () => {
        const edge = road(500);
        addStop(edge, 0);
        expect(edge.stops?.[0].s).toBeGreaterThanOrEqual(12);
        const near = addStop(edge, (edge.stops?.[0].s ?? 0) + MIN_STOP_GAP - 1);
        expect(near).toHaveProperty('refused');
        expect(edge.stops).toHaveLength(1);
    });

    it('refuses a road that is too short', () => {
        expect(addStop(road(20), 10)).toHaveProperty('refused');
    });

    it('measures a click as metres along the road', () => {
        const edge = road(500);
        expect(distanceAlongEdge(edge, BASE.lat + 200 * M, BASE.lng)).toBeCloseTo(200, 0);
        expect(cachedEdgeLength(edge)).toBeGreaterThan(490);
    });
});
