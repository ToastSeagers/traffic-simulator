import { describe, expect, it } from 'vitest';
import { mapCentreFor, shiftDown, visibleCentre } from '../../src/app/ui/viewOffset';

const view = { lat: -33.995, lng: 18.472 };

describe('framing above the bottom sheet', () => {
    it('changes nothing when no sheet covers the map', () => {
        expect(mapCentreFor(view, 16, 0)).toEqual(view);
        expect(visibleCentre(view, 16, 0)).toEqual(view);
    });

    it('puts the map centre south of the view, never east or west', () => {
        const c = mapCentreFor(view, 16, 365);
        expect(c.lat).toBeLessThan(view.lat);
        expect(c.lng).toBe(view.lng);
    });

    it('moves by half the covered height (182.5 px for a 365 px sheet)', () => {
        const c = mapCentreFor(view, 16, 365);
        const metres = (view.lat - c.lat) * 111_320;
        const expected = 182.5 * ((156543.03392 * Math.cos((view.lat * Math.PI) / 180)) / 2 ** 16);
        expect(metres).toBeCloseTo(expected, 0);
    });

    it('moves further when the sheet is taller, and less when zoomed in', () => {
        const near = view.lat - mapCentreFor(view, 18, 365).lat;
        const far = view.lat - mapCentreFor(view, 14, 365).lat;
        expect(far).toBeGreaterThan(near);
        expect(view.lat - mapCentreFor(view, 16, 400).lat).toBeGreaterThan(
            view.lat - mapCentreFor(view, 16, 200).lat
        );
    });

    it('is undone by visibleCentre, so the saved view is the same on every screen', () => {
        for (const covered of [57, 365, 650]) {
            const back = visibleCentre(mapCentreFor(view, 16, covered), 16, covered);
            expect(back.lat).toBeCloseTo(view.lat, 9);
            expect(back.lng).toBe(view.lng);
        }
    });

    it('shifts up for a negative number of pixels', () => {
        expect(shiftDown(view, 16, -100).lat).toBeGreaterThan(view.lat);
    });
});
