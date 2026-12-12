import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VEHICLE_TYPES } from '../../src/sim';
import { MISSING_COLOUR, PALETTE_VARS, readPalette } from '../../src/app/ui/palette';
import { otherTheme, resolveTheme, themeButtonText } from '../../src/app/ui/theme';

describe('resolveTheme', () => {
    it('uses a saved choice first', () => {
        expect(resolveTheme('light', false)).toBe('light');
        expect(resolveTheme('dark', true)).toBe('dark');
    });

    it('follows the system on a first visit, and is dark when there is no preference', () => {
        expect(resolveTheme(null, true)).toBe('light');
        expect(resolveTheme(null, false)).toBe('dark');
        expect(resolveTheme('sepia', false)).toBe('dark');
    });

    it('the button names the theme a press switches to', () => {
        expect(themeButtonText('dark').text).toBe('Light');
        expect(themeButtonText(otherTheme('dark')).text).toBe('Dark');
    });
});

describe('the canvas palette', () => {
    const css = readFileSync('index.css', 'utf8');

    it('reads every variable by name and marks a missing one', () => {
        const palette = readPalette((name) => (name === '--map-road' ? ' #123456 ' : ''));
        expect(palette.road).toBe('#123456');
        expect(palette.select).toBe(MISSING_COLOUR);
        expect(Object.keys(palette.vehicles)).toEqual(VEHICLE_TYPES.map((t) => t.id));
    });

    it('index.css defines every colour the canvas reads, in the dark theme', () => {
        const names = [...Object.values(PALETTE_VARS), ...VEHICLE_TYPES.map((t) => t.colourVar)];
        for (const name of names) expect(css, name).toMatch(new RegExp(`\\n\\s+${name}:`));
    });
});
