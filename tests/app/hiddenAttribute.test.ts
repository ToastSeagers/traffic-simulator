import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// There is no DOM in the test environment, so check the stylesheet itself (BUG-14): a class that
// sets `display: block` beats the hidden attribute, which left empty progress bars on show.
describe('the hidden attribute', () => {
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

    it('always hides, whatever display a class sets', () => {
        expect(css).toMatch(/(^|\n)\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
    });
});
