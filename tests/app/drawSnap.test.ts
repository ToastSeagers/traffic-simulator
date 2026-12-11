import { describe, it, expect } from 'vitest';
import { closestOnPath, MIN_NODE_GAP_PX, pickDrawTarget } from '../../src/app/ui/drawSnap';

const nodes = [
    { item: 'A', at: { x: 0, y: 0 } },
    { item: 'B', at: { x: 100, y: 0 } },
];
const roads = [
    {
        item: 'AB',
        path: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
        ],
    },
];

describe('closestOnPath', () => {
    it('finds the nearest point and clamps to the ends', () => {
        const path = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
        ];
        expect(closestOnPath(path, { x: 4, y: 3 })).toEqual({ distance: 3, x: 4, y: 0 });
        expect(closestOnPath(path, { x: -3, y: 4 })).toEqual({ distance: 5, x: 0, y: 0 });
    });
});

describe('pickDrawTarget', () => {
    it('snaps to a junction within the minimum gap', () => {
        const t = pickDrawTarget({ x: MIN_NODE_GAP_PX, y: 0 }, nodes, roads);
        expect(t).toEqual({ kind: 'node', node: 'A' });
    });

    it('prefers the junction over the road it sits on', () => {
        expect(pickDrawTarget({ x: 98, y: 5 }, nodes, roads).kind).toBe('node');
    });

    it('joins a road beyond the junction gap and reports the point on it', () => {
        const t = pickDrawTarget({ x: 50, y: 9 }, nodes, roads);
        expect(t).toEqual({ kind: 'road', edge: 'AB', x: 50, y: 0 });
    });

    it('returns ground when nothing is close, and the nearest road when two are', () => {
        expect(pickDrawTarget({ x: 50, y: 40 }, nodes, roads)).toEqual({ kind: 'ground' });
        const two = [
            ...roads,
            {
                item: 'CD',
                path: [
                    { x: 0, y: 6 },
                    { x: 100, y: 6 },
                ],
            },
        ];
        const t = pickDrawTarget({ x: 50, y: 5 }, [], two);
        expect(t.kind === 'road' && t.edge).toBe('CD');
    });
});
