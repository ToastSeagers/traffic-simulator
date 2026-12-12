import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { GUIDE_LINKS, guideHref, guideLabel, isGuideKey } from '../../src/app/ui/guideLinks';
import { SlugCounter, parseFrontMatter } from '../../scripts/docs/lib.mjs';

/**
 * DOC-10: every link from the app into the guide must point at a page and a heading that exist.
 * The ids are worked out with the docs build's own SlugCounter, in the same order: the page's
 * first H1 is dropped (the front matter title replaces it), every other heading gets an id.
 */
const root = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

function headingIds(page: string): string[] {
    const { body } = parseFrontMatter(read(`docs/user/${page}.md`));
    const slugs = new SlugCounter();
    const ids: string[] = [];
    let fenced = false;
    let first = true;
    for (const raw of body.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
        if (/^\s*(```|~~~)/.test(raw)) fenced = !fenced;
        if (fenced) continue;
        const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(raw);
        if (!m) continue;
        const text = m[2]!
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/[*_`]/g, '')
            .trim();
        if (first && m[1]!.length === 1) {
            first = false;
            continue;
        }
        first = false;
        ids.push(slugs.next(text));
    }
    return ids;
}

describe('guide links from the app', () => {
    const pages = new Set(
        readdirSync(new URL('docs/user/', root))
            .filter((f) => f.endsWith('.md'))
            .map((f) => f.slice(0, -3))
    );

    for (const [key, link] of Object.entries(GUIDE_LINKS) as [
        string,
        { page: string; anchor?: string },
    ][]) {
        it(`${key} points at a page and heading that exist`, () => {
            if (link.page === '') {
                expect(link.anchor).toBeUndefined();
                expect(existsSync(new URL('docs/user/index.md', root))).toBe(true);
                return;
            }
            expect(pages.has(link.page), `docs/user/${link.page}.md`).toBe(true);
            if (link.anchor) {
                expect(headingIds(link.page), `${link.page}#${link.anchor}`).toContain(link.anchor);
            }
        });
    }

    it('builds relative addresses that work on a sub-path', () => {
        expect(guideHref('guide')).toBe('docs/');
        expect(guideHref('delay')).toBe('docs/07-reference-numbers.html#delay');
        for (const key of Object.keys(GUIDE_LINKS)) {
            expect(guideHref(key as keyof typeof GUIDE_LINKS).startsWith('/')).toBe(false);
        }
    });

    it('gives each link a label that says where it goes and that it opens a new tab', () => {
        expect(guideLabel('queues')).toBe(
            'Learn more about queues in the guide (opens in a new tab)'
        );
    });

    it('every data-guide key in index.html and the code is in the table', () => {
        const html = read('index.html');
        const keys = [...html.matchAll(/data-guide="([^"]+)"/g)].map((m) => m[1]!);
        for (const file of ['src/app/ui/phases.ts', 'src/app/ui/demand.ts']) {
            for (const m of read(file).matchAll(/guideLinkElement\('([^']+)'\)/g)) {
                keys.push(m[1]!);
            }
        }
        expect(keys.length).toBeGreaterThanOrEqual(10);
        for (const key of keys) expect(isGuideKey(key), key).toBe(true);
    });

    it('the help text links only to guide pages through the table, not by hand', () => {
        const help = read('public/help.md');
        expect(help).not.toMatch(/\]\((?:\.\/)?docs\//);
    });
});
