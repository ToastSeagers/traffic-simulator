import { describe, it, expect } from 'vitest';
import {
    carSizePx,
    laneCentrePx,
    laneDividersPx,
    leftNormal,
    metresPerPixel,
    offsetLeftOfHeading,
    offsetPath,
    pixelsPerMetre,
    roadStyle,
} from '../../src/app/ui/roadScale';
import { closestOnPath } from '../../src/app/ui/drawSnap';

describe('metresPerPixel', () => {
    it('is the standard web-map figure at the equator and halves with each zoom', () => {
        expect(metresPerPixel(0, 0)).toBeCloseTo(156543.03392, 3);
        expect(metresPerPixel(0, 1)).toBeCloseTo(156543.03392 / 2, 3);
    });
    it('shrinks with latitude: Cape Town zoom 19 is about a quarter of a metre', () => {
        expect(metresPerPixel(-33.99, 19)).toBeCloseTo(0.2475, 3);
        expect(pixelsPerMetre(-33.99, 19)).toBeCloseTo(4.04, 1);
    });
});

describe('carSizePx', () => {
    it('is to scale when zoomed in', () => {
        const size = carSizePx(4.5, 4);
        expect(size.length).toBeCloseTo(18);
        expect(size.width).toBeCloseTo(7.2);
    });
    it('uses the width of the vehicle: a 2.55 m bus is wider than a car', () => {
        expect(carSizePx(12, 4, 2.55)).toEqual({ length: 48, width: 10.2 });
        expect(carSizePx(12, 4, 2.55).width).toBeGreaterThan(carSizePx(4.5, 4).width);
    });
    it('never goes below 5 by 3 pixels', () => {
        expect(carSizePx(4.5, 0.1)).toEqual({ length: 5, width: 3 });
    });
});

describe('roadStyle', () => {
    it('keeps a one-way road on the middle', () => {
        expect(roadStyle(4, false).offset).toBe(0);
        expect(roadStyle(0.1, false).width).toBe(4);
        expect(roadStyle(4, false).width).toBeCloseTo(14);
    });
    it('puts the two directions half a lane out, with a gap, never closer than 3 px', () => {
        const near = roadStyle(4, true);
        expect(near.offset).toBeCloseTo(7);
        expect(near.width).toBeLessThan(2 * near.offset);
        const far = roadStyle(0.1, true);
        expect(far.offset).toBe(3);
        expect(far.width).toBeLessThan(2 * far.offset);
    });
});

describe('leftNormal', () => {
    it('points west when going north (screen y is down)', () => {
        expect(leftNormal(0, -5)).toEqual({ x: -1, y: -0 });
    });
    it('points north when going east and south when going west', () => {
        expect(leftNormal(5, 0)).toEqual({ x: 0, y: -1 });
        expect(leftNormal(-5, 0).y).toBeCloseTo(1);
    });
});

describe('offsetLeftOfHeading', () => {
    const origin = { x: 100, y: 100 };
    it('agrees with leftNormal for the heading', () => {
        // heading is anticlockwise from east: east 0, north pi/2
        const east = offsetLeftOfHeading(origin, 0, 5);
        expect(east.x).toBeCloseTo(100);
        expect(east.y).toBeCloseTo(95);
        const north = offsetLeftOfHeading(origin, Math.PI / 2, 5);
        expect(north.x).toBeCloseTo(95);
        expect(north.y).toBeCloseTo(100);
    });
});

describe('offsetPath', () => {
    it('shifts a straight road to the left of travel', () => {
        const north = offsetPath(
            [
                { x: 50, y: 100 },
                { x: 50, y: 0 },
            ],
            6
        );
        expect(north[0].x).toBeCloseTo(44);
        expect(north[1].x).toBeCloseTo(44);
        const back = offsetPath(
            [
                { x: 50, y: 0 },
                { x: 50, y: 100 },
            ],
            6
        );
        expect(back[0].x).toBeCloseTo(56);
    });
    it('keeps a bend the same distance from both segments', () => {
        const path = [
            { x: 0, y: 100 },
            { x: 0, y: 0 },
            { x: 100, y: 0 },
        ];
        const shifted = offsetPath(path, 5);
        expect(shifted).toHaveLength(3);
        // Left of north is west, left of east is north: the corner moves up and left.
        expect(shifted[1].x).toBeCloseTo(-5);
        expect(shifted[1].y).toBeCloseTo(-5);
    });
    it('clamps the mitre on a sharp bend', () => {
        const spike = offsetPath(
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 0, y: 2 },
            ],
            5
        );
        expect(Math.hypot(spike[1].x - 100, spike[1].y - 0)).toBeLessThanOrEqual(10.0001);
    });
    it('copes with repeated points and with doubling back', () => {
        const same = offsetPath(
            [
                { x: 0, y: 0 },
                { x: 0, y: 0 },
                { x: 10, y: 0 },
            ],
            2
        );
        expect(same.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
        const back = offsetPath(
            [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 0, y: 0 },
            ],
            2
        );
        expect(back.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    });
    it('leaves the path alone for a zero offset', () => {
        const path = [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
        ];
        expect(offsetPath(path, 0)).toEqual(path);
    });
});

describe('hit testing the offset line', () => {
    it('finds the road where it is drawn, and each direction apart', () => {
        const forward = [
            { x: 50, y: 100 },
            { x: 50, y: 0 },
        ];
        const reverse = [...forward].reverse();
        const drawnForward = offsetPath(forward, 6); // west line
        const drawnReverse = offsetPath(reverse, 6); // east line
        const onWest = { x: 44, y: 50 };
        const onEast = { x: 56, y: 50 };
        expect(closestOnPath(drawnForward, onWest).distance).toBeLessThan(0.01);
        expect(closestOnPath(drawnReverse, onEast).distance).toBeLessThan(0.01);
        expect(closestOnPath(drawnForward, onEast).distance).toBeCloseTo(12);
    });
});

describe('lanes on screen (ADV-01)', () => {
    it('keeps a one-lane road where it was drawn', () => {
        for (const twoWay of [true, false]) {
            expect(roadStyle(4, twoWay, 1)).toMatchObject(roadStyle(4, twoWay));
            expect(laneCentrePx(4, twoWay, 1, 0)).toBe(roadStyle(4, twoWay).offset);
        }
        expect(laneDividersPx(4, true, 1)).toEqual([]);
    });

    it('makes a road with several lanes lanes * 3.5 m wide, on its own side of a two-way road', () => {
        const style = roadStyle(4, true, 2);
        expect(style.width).toBeCloseTo(28);
        expect(style.offset - style.width / 2).toBeCloseTo(0.5); // a pixel's gap from the middle
        expect(roadStyle(4, false, 3)).toMatchObject({ offset: 0, width: 42 });
    });

    it('on a north-heading road puts lane 0 furthest left (west), every lane left of the centre line', () => {
        const middle = { x: 100, y: 100 };
        const north = Math.PI / 2;
        const lane0 = offsetLeftOfHeading(middle, north, laneCentrePx(4, true, 2, 0));
        const lane1 = offsetLeftOfHeading(middle, north, laneCentrePx(4, true, 2, 1));
        expect(lane0.x).toBeLessThan(lane1.x);
        expect(lane1.x).toBeLessThan(middle.x);
        expect(lane1.x - lane0.x).toBeCloseTo(14); // one lane, 3.5 m at 4 px a metre
        // One-way: centred, lane 0 still on the left.
        const one0 = offsetLeftOfHeading(middle, north, laneCentrePx(4, false, 2, 0));
        const one1 = offsetLeftOfHeading(middle, north, laneCentrePx(4, false, 2, 1));
        expect(one0.x).toBeCloseTo(93);
        expect(one1.x).toBeCloseTo(107);
    });

    it('draws dividers between the lanes, only when they are wide enough to see', () => {
        expect(laneDividersPx(4, true, 3)).toEqual([28.5, 14.5]); // from the kerb side in
        expect(laneDividersPx(4, false, 2)).toEqual([0]);
        expect(laneDividersPx(0.5, true, 2)).toEqual([]);
    });
});
