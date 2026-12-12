import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import {
    bannedCharacterProblems,
    checkDocs,
    glossaryDuplicates,
    glossaryLinkProblems,
    headingIds,
    parseVerifiedComments,
    strictFrontMatterProblems,
    verifiedProblems,
} from '../../scripts/docs/checks.mjs';

/**
 * DOC-18: the docs checks. The first test runs them over the real pages. The rest plant one
 * error at a time and make sure each is caught with a clear message.
 */
describe('the real docs', () => {
    it('pass every check', () => {
        const root = fileURLToPath(new URL('../../', import.meta.url));
        expect(checkDocs(root)).toEqual([]);
    });
});

const FILES: Record<string, string> = {
    'src/a.ts': 'one\ntwo\nthree\n',
    'index.html': '<div id="fast-warmup"></div>\n<p id="status">x</p>\n',
};
const read = (path: string): string | null => FILES[path] ?? null;
const check = (comment: string): string[] =>
    verifiedProblems(parseVerifiedComments(`text <!-- verified: ${comment} -->`), read);

describe('verified comments', () => {
    it('accepts lines, ranges, ids, symbols, whole files and notes', () => {
        expect(check('src/a.ts:3')).toEqual([]);
        expect(check('src/a.ts:1-3')).toEqual([]);
        expect(check('src/a.ts:2, index.html#fast-warmup')).toEqual([]);
        expect(check('src/a.ts:two')).toEqual([]);
        expect(check('src/a.ts (the whole thing)')).toEqual([]);
        expect(check('src/a.ts')).toEqual([]);
    });

    it('catches a missing file, a line past the end, a bad range, a missing id and a missing symbol', () => {
        expect(check('src/nope.ts:1')).toEqual(['line 1: src/nope.ts does not exist']);
        expect(check('src/a.ts:4')[0]).toContain('has 3 lines');
        expect(check('src/a.ts:3-9')[0]).toContain('past the end');
        expect(check('src/a.ts:3-2')[0]).toContain('not a valid range');
        expect(check('index.html#gone')[0]).toContain('no element with id="gone"');
        expect(check('src/a.ts:zzz')[0]).toContain('does not contain "zzz"');
    });

    it('reports an unreadable reference and the page line of each comment', () => {
        const refs = parseVerifiedComments('a\n\nb <!-- verified: ??? -->');
        expect(verifiedProblems(refs, read)).toEqual([
            'line 3: cannot read verified reference "???"',
        ]);
    });
});

describe('glossary', () => {
    it('catches a repeated heading and a link to a missing term', () => {
        expect(glossaryDuplicates('# Glossary\n\n## Seed\n\n## seed\n')).toEqual([
            'glossary.md: heading "seed" appears more than once',
        ]);
        const ids = new Set(headingIds('## 95% range\n## Phase\n').map((h) => h.id));
        expect(ids.has('95-range')).toBe(true);
        expect(
            glossaryLinkProblems(
                '[a](glossary.md#phase) [b](glossary.md#nope) [c](glossary.md)',
                ids
            )
        ).toEqual(['line 1: glossary.md#nope is not a glossary heading']);
    });
});

describe('style', () => {
    it('catches em-dashes and arrows', () => {
        expect(bannedCharacterProblems('fine\nbad \u2014 here\nalso \u2192 this')).toHaveLength(2);
        expect(bannedCharacterProblems('A hyphen - and an en dash \u2013 are fine.')).toEqual([]);
    });

    it('catches bad front matter', () => {
        const good = {
            title: 'T',
            audience: ['resident'],
            status: 'ready',
            applies_to: '0.5',
            last_verified: '2026-12-12',
            time: '5 min read',
            needs: [],
        };
        expect(strictFrontMatterProblems(good)).toEqual([]);
        expect(strictFrontMatterProblems({ ...good, last_verified: '12 Dec' })[0]).toContain(
            'last_verified'
        );
        expect(strictFrontMatterProblems({ ...good, status: 'done' })[0]).toContain('status');
        expect(strictFrontMatterProblems({ ...good, time: '' })).toEqual(['missing `time`']);
        expect(strictFrontMatterProblems(null)).toEqual(['no front matter block']);
    });
});
