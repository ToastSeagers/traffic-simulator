import { describe, expect, it } from 'vitest';
import {
    SlugCounter,
    bannersFor,
    buildSearchIndex,
    frontMatterProblems,
    groupPages,
    htmlName,
    isBuiltFile,
    orderPages,
    parseFrontMatter,
    rewriteLink,
    slugifyHeading,
    stripHtmlComments,
} from '../../scripts/docs/lib.mjs';

describe('front matter', () => {
    const page = [
        '---',
        'title: "Counting vehicles with your phone"',
        'audience: [resident, advocate]   # who it is for',
        'status: planned                    # ready | partial | planned',
        'applies_to: "0.5"',
        'last_verified: 2026-12-12',
        'needs: [EXP-06, CORE-04]',
        'time: "15 min read"',
        '---',
        '',
        '# Heading',
    ].join('\r\n');

    it('reads strings, lists and trailing comments, and returns the body', () => {
        const { data, body } = parseFrontMatter(page);
        expect(data).toEqual({
            title: 'Counting vehicles with your phone',
            audience: ['resident', 'advocate'],
            status: 'planned',
            applies_to: '0.5',
            last_verified: '2026-12-12',
            needs: ['EXP-06', 'CORE-04'],
            time: '15 min read',
        });
        expect(body.trim()).toBe('# Heading');
    });

    it('reads an empty list and gives null when there is no block', () => {
        expect(parseFrontMatter('---\nneeds: []\n---\nx').data).toEqual({ needs: [] });
        expect(parseFrontMatter('# Just text').data).toBeNull();
    });

    it('reports what is missing or wrong', () => {
        expect(frontMatterProblems(null)).toEqual(['no front matter block']);
        expect(frontMatterProblems({ title: 'T', status: 'ready', applies_to: '0.5' })).toEqual([]);
        expect(frontMatterProblems({ status: 'ready' })).toEqual([
            'missing `title`',
            'missing `applies_to`',
        ]);
        expect(frontMatterProblems({ title: 'T', status: 'done', applies_to: '0.5' })[0]).toContain(
            'must be one of'
        );
    });
});

describe('banners from status', () => {
    const base = { title: 'T', applies_to: '0.5', needs: [] as string[] };

    it('says a planned page is a plan', () => {
        const banners = bannersFor('05-x.md', { ...base, status: 'planned' }, '0.5.0');
        expect(banners[0]).toMatchObject({ kind: 'planned' });
        expect(banners[0]!.html).toContain(
            'This page is a plan. The simulator cannot do this yet.'
        );
    });

    it('uses the STYLE.md wording for a partial page', () => {
        const [banner] = bannersFor('05-x.md', { ...base, status: 'partial' }, '0.5.0');
        expect(banner!.kind).toBe('partial');
        expect(banner!.html).toContain(
            'Part of this page describes features that are not built yet.'
        );
        expect(banner!.html).toContain('say which update they wait for');
    });

    it('lists the tasks a page waits for, but only when it is not ready', () => {
        const planned = bannersFor(
            '05-x.md',
            { ...base, status: 'planned', needs: ['EXP-06'] },
            '0.5.0'
        );
        expect(
            planned.some((b) => b.kind === 'needs' && b.html.includes('<code>EXP-06</code>'))
        ).toBe(true);
        const ready = bannersFor(
            '05-x.md',
            { ...base, status: 'ready', needs: ['EXP-06'] },
            '0.5.0'
        );
        expect(ready.some((b) => b.kind === 'needs')).toBe(false);
    });

    it('links to What the numbers mean on number pages, not on the page itself or the glossary', () => {
        const ready = { ...base, status: 'ready' };
        const withLink = bannersFor('07-reference-numbers.md', ready, '0.5.0').find(
            (b) => b.kind === 'numbers'
        );
        expect(withLink!.html).toContain('href="11-what-the-numbers-mean.html"');
        expect(bannersFor('11-what-the-numbers-mean.md', ready, '0.5.0')).toEqual([]);
        expect(bannersFor('glossary.md', ready, '0.5.0')).toEqual([]);
        // Front matter can override the default either way.
        expect(bannersFor('glossary.md', { ...ready, numbers: true }, '0.5.0')).toHaveLength(1);
        expect(bannersFor('07-x.md', { ...ready, numbers: false }, '0.5.0')).toEqual([]);
    });

    it('warns when the page was written for an older version', () => {
        const ready = { ...base, status: 'ready', numbers: false };
        expect(bannersFor('a.md', ready, '0.5.3')).toEqual([]);
        expect(bannersFor('a.md', ready, '0.6.0')[0]).toMatchObject({ kind: 'version' });
    });
});

describe('link rewriting', () => {
    const pages = new Set(['glossary.md', '04-junctions-and-lights.md']);
    const files = new Set(['img/a.webp', 'STYLE.md']);
    const ctx = { fromFile: '01-quick-start.md', pages, exists: (p: string) => files.has(p) };

    it('points .md links at the built pages and keeps the anchor', () => {
        expect(rewriteLink('glossary.md#phase', ctx)).toMatchObject({
            href: 'glossary.html#phase',
            pageFile: 'glossary.md',
            hash: 'phase',
        });
        expect(rewriteLink('./04-junctions-and-lights.md', ctx).href).toBe(
            '04-junctions-and-lights.html'
        );
    });

    it('leaves external, mail and same-page links alone', () => {
        for (const href of [
            'https://example.org/a.md',
            'mailto:a@b.c',
            '#top',
            '//cdn.example/x',
        ]) {
            expect(rewriteLink(href, ctx)).toEqual({ href });
        }
    });

    it('sends links to files outside the published pages to the repository', () => {
        expect(rewriteLink('../decisions.md', ctx).href).toBe(
            'https://github.com/ToastSeagers/traffic-simulator/blob/main/docs/decisions.md'
        );
        expect(rewriteLink('STYLE.md', ctx).href).toBe(
            'https://github.com/ToastSeagers/traffic-simulator/blob/main/docs/user/STYLE.md'
        );
    });

    it('keeps an image that exists and reports one that does not', () => {
        expect(rewriteLink('img/a.webp', ctx)).toEqual({ href: 'img/a.webp' });
        expect(rewriteLink('img/missing.webp', ctx).error).toContain('broken link');
    });

    it('reports a link to a page that does not exist', () => {
        expect(rewriteLink('no-such-page.md', ctx).error).toContain('no such page');
    });
});

describe('comments and headings', () => {
    it('strips verification comments, including multi-line ones', () => {
        expect(stripHtmlComments('Waits 0.3 s. <!-- verified: src/physics.ts:251 --> Next.')).toBe(
            'Waits 0.3 s.  Next.'
        );
        expect(stripHtmlComments('a<!--\nmulti\nline-->b')).toBe('ab');
        expect(stripHtmlComments('no comment')).toBe('no comment');
    });

    it('makes the same ids GitHub does, so glossary links work', () => {
        expect(slugifyHeading('Cycle length')).toBe('cycle-length');
        expect(slugifyHeading('Origin-destination (OD)')).toBe('origin-destination-od');
        expect(slugifyHeading('Right-turn arrow?')).toBe('right-turn-arrow');
    });

    it('keeps ids unique inside a page', () => {
        const slugs = new SlugCounter();
        expect([slugs.next('Phase'), slugs.next('Phase'), slugs.next('Phase')]).toEqual([
            'phase',
            'phase-1',
            'phase-2',
        ]);
    });
});

describe('contents order', () => {
    it('skips STYLE.md, underscore files and non-Markdown files', () => {
        expect(
            ['STYLE.md', '_sources.json', '_notes.md', 'img', 'faq.md', '01-a.md'].filter(
                isBuiltFile
            )
        ).toEqual(['faq.md', '01-a.md']);
    });

    it('puts index first, numbers in numeric order, then appendices, then support pages', () => {
        const names = [
            'about-these-docs.md',
            'glossary.md',
            'appendix-councillor-email.md',
            '40-learning.md',
            '10-limits.md',
            'faq.md',
            '2-short.md',
            'appendix-count-sheet.md',
            '20-question.md',
            'index.md',
            '01-quick-start.md',
            'whats-new.md',
            'troubleshooting.md',
        ];
        expect(orderPages(names).map((p) => p.file)).toEqual([
            'index.md',
            '01-quick-start.md',
            '2-short.md',
            '10-limits.md',
            '20-question.md',
            '40-learning.md',
            'appendix-count-sheet.md',
            'appendix-councillor-email.md',
            'faq.md',
            'troubleshooting.md',
            'whats-new.md',
            'glossary.md',
            'about-these-docs.md',
        ]);
    });

    it('groups pages for the sidebar and leaves out empty groups', () => {
        const groups = groupPages(orderPages(['index.md', '05-run.md', '22-safety.md', 'faq.md']));
        expect(groups.map((g) => g.id)).toEqual(['start', 'using', 'study', 'support']);
    });
});

describe('search index', () => {
    it('lists titles and h2 to h4 headings with their anchors', () => {
        const index = buildSearchIndex([
            {
                file: '05-run.md',
                title: 'Running a simulation',
                headings: [
                    { depth: 1, text: 'Running', id: 'running' },
                    { depth: 2, text: 'Start a run', id: 'start-a-run' },
                    { depth: 5, text: 'Deep', id: 'deep' },
                ],
            },
        ]);
        expect(index).toEqual([
            {
                t: 'Running a simulation',
                u: htmlName('05-run.md'),
                h: [['Start a run', 'start-a-run']],
            },
        ]);
    });
});
