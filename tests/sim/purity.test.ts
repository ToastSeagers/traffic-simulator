import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

// The core must be repeatable and DOM-free. ESLint and tsconfig.sim.json enforce this too, but a
// plain text check works without them and cannot be switched off by a lint comment.
const FORBIDDEN = ['Math.random', 'performance.', 'Date.now', 'new Date', 'document.', 'window.'];

describe('src/sim purity', () => {
    const dir = new URL('../../src/sim/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

    it('finds the core files', () => {
        expect(files).toContain('rng.ts');
        expect(files).toContain('simulation.ts');
    });

    for (const file of files) {
        it(`${file} has no clock, DOM or platform randomness`, () => {
            const text = readFileSync(new URL(file, dir), 'utf8');
            for (const word of FORBIDDEN) expect(text, `${file} uses ${word}`).not.toContain(word);
        });
    }
});
