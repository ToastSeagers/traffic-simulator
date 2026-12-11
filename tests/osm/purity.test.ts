import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

// Every file in src/osm except overpass.ts must be plain and repeatable: no network, storage, clock or randomness.
const FORBIDDEN = [
    'Math.random',
    'Date.now',
    'new Date',
    'document.',
    'window.',
    'fetch(',
    'indexedDB',
    'localStorage',
];

describe('src/osm purity', () => {
    const dir = new URL('../../src/osm/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'overpass.ts');

    it('finds the converter', () => {
        expect(files).toContain('convert.ts');
    });

    for (const file of files) {
        it(`${file} has no network, storage, clock or platform randomness`, () => {
            const text = readFileSync(new URL(file, dir), 'utf8');
            for (const word of FORBIDDEN) expect(text, `${file} uses ${word}`).not.toContain(word);
        });
    }
});
