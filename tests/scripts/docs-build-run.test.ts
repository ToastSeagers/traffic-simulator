import { mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDocs, wrapTables } from '../../scripts/build-docs.mjs';

const FRONT = (title: string, status = 'ready') =>
    `---\ntitle: "${title}"\nstatus: ${status}\napplies_to: "0.5"\n---\n`;

describe('buildDocs', () => {
    let dir: string;
    let src: string;
    let out: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'docs-build-'));
        src = join(dir, 'user');
        out = join(dir, 'out');
        mkdirSync(src);
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('builds a page per file, strips comments and skips STYLE.md and underscore files', async () => {
        writeFileSync(
            join(src, 'index.md'),
            FRONT('Start') + '# Start\n\nHello. <!-- verified: a.ts:1 -->\n'
        );
        writeFileSync(
            join(src, '05-run.md'),
            FRONT('Run', 'planned') + '# Run\n\n## Step one\n\nSee [start](index.md#start-here).\n'
        );
        writeFileSync(join(src, 'STYLE.md'), '# Style\n');
        writeFileSync(join(src, '_sources.json'), '{}');
        const result = await buildDocs({ srcDir: src, outDir: out });
        expect(result.errors).toEqual([]);
        expect(result.pages).toBe(2);
        const index = readFileSync(join(out, 'index.html'), 'utf8');
        expect(index).not.toContain('verified');
        expect(index).toContain('<h1>Start</h1>');
        const run = readFileSync(join(out, '05-run.html'), 'utf8');
        expect(run).toContain('id="step-one"');
        expect(run).toContain('href="index.html#start-here"');
        expect(run).toContain('This page is not written yet.');
        expect(run).toMatch(/assets\/docs\.css\?v=[0-9a-f]{8}"/);
        expect(run).toMatch(/data-index="search-index\.json\?v=[0-9a-f]{8}"/);
        expect(run).not.toContain('&larr;');
        expect(run).toContain('Previous: Start');
        expect(existsSync(join(out, 'STYLE.html'))).toBe(false);
        expect(JSON.parse(readFileSync(join(out, 'search-index.json'), 'utf8'))).toHaveLength(2);
        // The unknown heading is only a warning.
        expect(result.warnings.join('\n')).toContain('#start-here');
    });

    it('copies images and examples but not hidden files such as .gitkeep', async () => {
        writeFileSync(join(src, 'index.md'), FRONT('Start') + '# Start\n');
        mkdirSync(join(src, 'img'));
        writeFileSync(join(src, 'img', '.gitkeep'), '');
        writeFileSync(join(src, 'img', '01-shot.webp'), 'x');
        const result = await buildDocs({ srcDir: src, outDir: out });
        expect(result.errors).toEqual([]);
        expect(existsSync(join(out, 'img', '01-shot.webp'))).toBe(true);
        expect(existsSync(join(out, 'img', '.gitkeep'))).toBe(false);
    });

    it('fails on a broken page link and on missing front matter, and writes nothing', async () => {
        writeFileSync(join(src, 'index.md'), FRONT('Start') + 'A [bad](nowhere.md) link.\n');
        writeFileSync(join(src, 'faq.md'), '# No front matter\n');
        const result = await buildDocs({ srcDir: src, outDir: out });
        expect(result.errors.join('\n')).toContain('index.md: broken link: nowhere.md');
        expect(result.errors.join('\n')).toContain('faq.md: no front matter block');
        expect(existsSync(out)).toBe(false);
    });
});

describe('wrapTables', () => {
    it('wraps a Markdown table in a sideways-scrolling box', () => {
        const out = wrapTables('<table><tr><td>1</td></tr></table>');
        expect(out).toBe(
            '<div class="table-wrap" role="region" tabindex="0" aria-label="Table, scrolls sideways"><table><tr><td>1</td></tr></table></div>'
        );
    });

    it('leaves a raw HTML table with attributes alone, with no stray closing div', () => {
        const html =
            '<table class="sheet"><tr><td>a</td></tr></table><table><tr><td>b</td></tr></table>';
        const out = wrapTables(html);
        expect(
            out.startsWith(
                '<table class="sheet"><tr><td>a</td></tr></table><div class="table-wrap"'
            )
        ).toBe(true);
        expect((out.match(/<div/g) ?? []).length).toBe((out.match(/<\/div>/g) ?? []).length);
    });
});
