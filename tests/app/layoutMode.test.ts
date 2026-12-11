import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    DESKTOP_MIN_WIDTH_PX,
    PHONE_MAX_WIDTH_PX,
    editLocked,
    layoutFor,
    sheetToggleLabel,
} from '../../src/app/ui/layoutMode';
import {
    COARSE_NODE_REACH_PX,
    COARSE_ROAD_REACH_PX,
    bendHitRadius,
    drawnSizes,
    nodeHitRadius,
    roadHitReach,
} from '../../src/app/ui/touchTargets';

describe('layoutFor', () => {
    it('calls 375 a phone, 768 a tablet and 1280 a desktop', () => {
        expect(layoutFor(375)).toBe('phone');
        expect(layoutFor(768)).toBe('tablet');
        expect(layoutFor(1280)).toBe('desktop');
    });

    it('switches exactly at 700 and 1000', () => {
        expect(layoutFor(699)).toBe('phone');
        expect(layoutFor(700)).toBe('tablet');
        expect(layoutFor(999)).toBe('tablet');
        expect(layoutFor(1000)).toBe('desktop');
    });
});

describe('editLocked', () => {
    it('locks drawing on a narrow touch screen until Edit anyway', () => {
        expect(editLocked(375, true, false)).toBe(true);
        expect(editLocked(375, true, true)).toBe(false);
    });

    it('never locks a tablet or a mouse', () => {
        expect(editLocked(768, true, false)).toBe(false);
        expect(editLocked(1280, true, false)).toBe(false);
        expect(editLocked(375, false, false)).toBe(false);
    });
});

describe('touch targets', () => {
    it('leaves the mouse reach as it always was', () => {
        expect(nodeHitRadius(false, 8)).toBe(13);
        expect(bendHitRadius(false, 5)).toBe(10);
        expect(roadHitReach(false, 8)).toBe(9);
        expect(drawnSizes(false)).toEqual({ node: 8, bend: 5, bendSelected: 8, handle: 4 });
    });

    it('gives a finger 22 px on junctions and bend points and 16 px on roads', () => {
        expect(nodeHitRadius(true, 10)).toBe(COARSE_NODE_REACH_PX);
        expect(bendHitRadius(true, 7)).toBe(22);
        expect(roadHitReach(true, 8)).toBe(COARSE_ROAD_REACH_PX);
        expect(COARSE_ROAD_REACH_PX).toBe(16);
    });

    it('never makes a wide road harder to hit on a touch screen', () => {
        expect(roadHitReach(true, 60)).toBe(35);
    });

    it('draws handles a little bigger for a finger', () => {
        const fine = drawnSizes(false);
        const coarse = drawnSizes(true);
        expect(coarse.node).toBeGreaterThan(fine.node);
        expect(coarse.handle).toBeGreaterThan(fine.handle);
    });
});

describe('the sheet toggle label', () => {
    it('names what pressing it does', () => {
        expect(sheetToggleLabel(true)).toBe('Hide panel');
        expect(sheetToggleLabel(false)).toBe('Show panel');
    });
});

// There is no DOM in the test environment, so check the page and the stylesheet themselves.
describe('index.html and index.css for phones', () => {
    const html = readFileSync('index.html', 'utf8');
    const css = readFileSync('index.css', 'utf8');

    it('uses the same breakpoints as layoutMode.ts', () => {
        expect(css).toContain(`@media (max-width: ${PHONE_MAX_WIDTH_PX}px)`);
        expect(css).toContain(
            `@media (min-width: 700px) and (max-width: ${DESKTOP_MIN_WIDTH_PX - 1}px)`
        );
    });

    it('sizes the app with dvh, so a phone address bar does not hide the bottom', () => {
        expect(css).toMatch(/height:\s*100dvh/);
    });

    it('has a real toggle button that says what it controls', () => {
        const button = /<button[^>]*id="btn-sheet-toggle"[^>]*>/.exec(html)?.[0] ?? '';
        expect(button).toContain('type="button"');
        expect(button).toContain('aria-expanded="true"');
        expect(button).toContain('aria-controls="ui-panel-body"');
        expect(html).toContain('id="ui-panel-body"');
    });

    it('puts Draw Road, Add stop, deletes and curve edits behind the gate', () => {
        for (const id of [
            'btn-tool-draw',
            'btn-tool-stop',
            'btn-delete-node',
            'btn-delete-edge',
            'btn-add-curve-point',
            'btn-remove-point',
            'btn-finish-road',
        ]) {
            const tag = new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? '';
            expect(tag, id).toContain('needs-edit');
        }
        expect(html).toContain('id="btn-edit-anyway"');
        expect(html).toContain('Edit tools need a larger screen.');
    });

    it('keeps Select and the Selection forms available when locked', () => {
        const select = /<[^>]*id="btn-tool-select"[^>]*>/.exec(html)?.[0] ?? '';
        expect(select).not.toContain('needs-edit');
        expect(css).toMatch(/\.phone-locked \.needs-edit\s*\{\s*display:\s*none\s*!important/);
    });

    it('enlarges buttons only for a coarse pointer', () => {
        const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));
        expect(coarse).toContain('min-height: 44px');
        expect(css.slice(0, css.indexOf('@media (pointer: coarse)'))).not.toMatch(
            /(^|\n)button\s*\{[^}]*min-height/
        );
    });
});
