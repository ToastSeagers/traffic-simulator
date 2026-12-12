import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * Contrast of the colour tokens in index.css (WCAG 2.2 AA), in both themes (UX-11). The tokens are
 * read from the stylesheet itself, so a later change to a colour that breaks a pair fails here.
 * Colours with an alpha (shadows, washes) are not text or control colours and are left out.
 */

function luminance(hex: string): number {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const css = readFileSync('index.css', 'utf8');

/** The custom properties declared in the block that starts with `selector {`. */
function block(selector: string): Record<string, string> {
    const start = css.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`${selector} is missing from index.css`);
    const end = css.indexOf('\n}', start);
    const vars: Record<string, string> = {};
    for (const m of css.slice(start, end).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
        vars[m[1]] = m[2];
    }
    return vars;
}

const dark = block(':root');
const themes: Record<string, Record<string, string>> = {
    dark,
    // The light block only overrides what differs; the rest (the brand colours) is shared.
    light: { ...dark, ...block(":root[data-theme='light']") },
};

/** Text on a background: 4.5:1. */
const TEXT: [string, string[]][] = [
    ['text-colour', ['panel-bg', 'surface', 'surface-2', 'surface-3']],
    ['text-2', ['panel-bg', 'surface', 'surface-2', 'surface-3']],
    ['text-3', ['panel-bg', 'surface', 'surface-2']],
    ['accent-colour', ['panel-bg', 'surface', 'surface-2']],
    ['warn-colour', ['panel-bg', 'surface']],
    ['danger-text', ['panel-bg', 'surface']],
    ['go-colour', ['panel-bg', 'surface']],
    ['link-colour', ['panel-bg']],
    ['chart-text', ['panel-bg', 'surface']],
    // Text on a filled control.
    ['accent-on', ['accent-fill', 'accent-hover']],
    ['help-on', ['help-fill']],
    ['danger-on', ['danger-fill', 'danger-hover']],
    ['go-on', ['go-fill']],
    ['warn-on', ['warn-colour']],
    // The header, navy in both themes.
    ['brand-cream', ['brand-navy']],
    ['brand-gold', ['brand-navy']],
];

/** Lines and edges you need to see: 3:1. */
const GRAPHIC: [string, string[]][] = [
    ['control-border', ['surface', 'panel-bg']],
    ['accent-colour', ['panel-bg']],
    ['chart-1', ['panel-bg', 'surface']],
    ['chart-2', ['panel-bg', 'surface']],
    ['chart-3', ['panel-bg', 'surface']],
    ['chart-4', ['panel-bg', 'surface']],
];

describe.each(Object.keys(themes))('contrast of the %s theme (WCAG AA)', (name) => {
    const t = themes[name];
    const get = (token: string): string => {
        const value = t[token];
        if (!value) throw new Error(`--${token} is not a #rrggbb colour in the ${name} theme`);
        return value;
    };

    it.each(TEXT.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))(
        'text --%s on --%s is at least 4.5:1',
        (fg, bg) => {
            expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
        }
    );

    it.each(GRAPHIC.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))(
        'edge --%s on --%s is at least 3:1',
        (fg, bg) => {
            expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(3);
        }
    );

    it('the map colours that must stand out on pale tiles are at least 3:1 on OpenStreetMap beige', () => {
        const tile = '#f2efe9';
        for (const token of ['map-road', 'map-select', 'map-preview'])
            expect(contrast(get(token), tile), token).toBeGreaterThanOrEqual(3);
    });
});

describe('the theme blocks', () => {
    it('the light theme overrides every colour the dark one defines for the panel', () => {
        const light = block(":root[data-theme='light']");
        for (const token of [
            'panel-bg',
            'surface',
            'text-colour',
            'text-2',
            'text-3',
            'accent-colour',
        ])
            expect(light[token], token).toBeDefined();
    });
});
