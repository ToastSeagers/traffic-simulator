import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/** WCAG relative luminance and contrast ratio for #rrggbb colours. */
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
function variable(name: string): string {
    const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
    if (!match) throw new Error(`--${name} is missing from index.css`);
    return match[1];
}

describe('contrast in index.css (WCAG AA)', () => {
    const panel = variable('panel-bg');

    it('white text on the filled buttons is at least 4.5:1', () => {
        for (const name of [
            'accent-fill',
            'accent-hover',
            'help-fill',
            'danger-fill',
            'danger-hover',
        ])
            expect(contrast('#ffffff', variable(name)), name).toBeGreaterThanOrEqual(4.5);
    });

    it('green text and the focus ring on the panel are at least 4.5:1', () => {
        expect(contrast(variable('accent-colour'), panel)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(variable('warn-colour'), panel)).toBeGreaterThanOrEqual(4.5);
    });

    it('body text on the panel is at least 4.5:1', () => {
        expect(contrast(variable('text-colour'), panel)).toBeGreaterThanOrEqual(4.5);
    });

    it('the edge of a text box is at least 3:1 against the box', () => {
        expect(contrast(variable('control-border'), '#2a2a2a')).toBeGreaterThanOrEqual(3);
    });
});
