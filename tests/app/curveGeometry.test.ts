import { describe, expect, it } from 'vitest';
import {
    handleAt,
    midpointHandles,
    nearestSegmentIndex,
    pairedBendIndex,
} from '../../src/app/ui/curveGeometry';

// A road with two bend points: start (0,0), bends at (100,0) and (100,100), end (200,100).
const road = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
];

describe('findBestControlPointInsertion', () => {
    it('returns the nearest segment index', () => {
        expect(nearestSegmentIndex(road, { x: 50, y: 4 })).toBe(0);
        expect(nearestSegmentIndex(road, { x: 96, y: 50 })).toBe(1);
        expect(nearestSegmentIndex(road, { x: 150, y: 96 })).toBe(2);
    });

    it('returns 0 for a straight road with no bend points', () => {
        expect(nearestSegmentIndex([road[0], road[3]], { x: 90, y: 40 })).toBe(0);
    });

    it('is the index to splice at: the point lands between its neighbours', () => {
        const bends = [road[1], road[2]];
        const index = nearestSegmentIndex(road, { x: 100, y: 50 });
        bends.splice(index, 0, { x: 100, y: 50 });
        expect(bends).toEqual([road[1], { x: 100, y: 50 }, road[2]]);
    });
});

describe('midpoint handles', () => {
    it('puts one handle in the middle of every segment', () => {
        const handles = midpointHandles(road);
        expect(handles).toEqual([
            { index: 0, x: 50, y: 0 },
            { index: 1, x: 100, y: 50 },
            { index: 2, x: 150, y: 100 },
        ]);
    });

    it('skips segments too short to hold a handle', () => {
        expect(midpointHandles([road[0], { x: 10, y: 0 }, road[3]]).map((h) => h.index)).toEqual([
            1,
        ]);
    });

    it('finds the nearest handle inside the radius, or none', () => {
        const handles = midpointHandles(road);
        expect(handleAt(handles, { x: 53, y: 3 }, 10)?.index).toBe(0);
        expect(handleAt(handles, { x: 70, y: 30 }, 10)).toBeNull();
    });
});

describe('the road coming back', () => {
    it('mirrors a bend point index', () => {
        expect(pairedBendIndex(3, 0)).toBe(2);
        expect(pairedBendIndex(3, 1)).toBe(1);
        expect(pairedBendIndex(1, 0)).toBe(0);
    });
});
