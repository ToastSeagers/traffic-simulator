import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { inlineText, isSafeHref, parseInline, parseMarkdown } from '../../src/app/ui/markdown';

describe('Help markdown reader', () => {
    it('reads headings, paragraphs and rules', () => {
        const blocks = parseMarkdown(
            '## Title\n\nSome **bold** and *slanted* and `code`.\n\n---\n'
        );
        expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'rule']);
        const p = blocks[1]!;
        if (p.kind !== 'paragraph') throw new Error('paragraph');
        expect(p.inline.map((i) => i.kind)).toEqual([
            'text',
            'strong',
            'text',
            'em',
            'text',
            'code',
            'text',
        ]);
    });

    it('reads bullet, numbered and nested lists', () => {
        const [list, numbered] = parseMarkdown(
            '- one\n- two\n  - inner a\n  - inner b\n- three\n\n1. first\n2. second'
        );
        if (list?.kind !== 'list' || numbered?.kind !== 'list') throw new Error('lists');
        expect(list.ordered).toBe(false);
        expect(list.items).toHaveLength(3);
        expect(list.items[1]!.children[0]?.kind).toBe('list');
        expect(numbered.ordered).toBe(true);
        expect(numbered.items).toHaveLength(2);
    });

    it('reads tables', () => {
        const [table] = parseMarkdown('| Keys | Action |\n|---|---|\n| V | Select |\n| D | Draw |');
        if (table?.kind !== 'table') throw new Error('table');
        expect(table.head.map(inlineText)).toEqual(['Keys', 'Action']);
        expect(table.rows.map((r) => r.map(inlineText))).toEqual([
            ['V', 'Select'],
            ['D', 'Draw'],
        ]);
    });

    it('reads code blocks without reading marks inside them', () => {
        const [code] = parseMarkdown('```\n**not bold**\n```');
        expect(code).toEqual({ kind: 'code', text: '**not bold**' });
    });

    it('keeps http and https links and drops every other address', () => {
        expect(isSafeHref('https://example.com/a')).toBe(true);
        expect(isSafeHref('javascript:alert(1)')).toBe(false);
        expect(isSafeHref('data:text/html,hi')).toBe(false);
        const safe = parseInline('[site](https://example.com)');
        expect(safe[0]).toMatchObject({ kind: 'link', href: 'https://example.com' });
        const unsafe = parseInline('[click](javascript:alert(1))');
        expect(unsafe.some((i) => i.kind === 'link')).toBe(false);
        expect(inlineText(unsafe)).toBe('click');
    });

    it('treats markup as plain words and drops comments', () => {
        const out = parseInline('<img src=x onerror=alert(1)> hi <!-- note -->');
        expect(out).toEqual([{ kind: 'text', text: '<img src=x onerror=alert(1)> hi ' }]);
    });

    it('reads the real help.md: sections, a table-free body, no stray marks', () => {
        const blocks = parseMarkdown(readFileSync('public/help.md', 'utf8'));
        expect(blocks.filter((b) => b.kind === 'heading' && b.level === 2).length).toBeGreaterThan(
            8
        );
        const text = JSON.stringify(blocks);
        // No raw ** or heading hashes left in the words.
        expect(text).not.toMatch(/\*\*[A-Za-z]/);
        expect(
            blocks.some((b) => b.kind === 'paragraph' && inlineText(b.inline).startsWith('#'))
        ).toBe(false);
    });
});
