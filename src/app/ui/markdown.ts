/**
 * A small, safe Markdown reader for the Help text (DOC-10). It understands what public/help.md
 * uses: headings, paragraphs, bullet and numbered lists (one level of nesting or more), tables,
 * rules, code blocks, and bold, italic, code and links inside text.
 *
 * It never builds HTML text. `parseMarkdown` makes plain data; `renderMarkdown` turns that into DOM
 * elements with `textContent`, so nothing in the Markdown can run as markup. Only `https:` and
 * `http:` links are kept; any other address (a `javascript:` link, say) shows as plain text.
 * Comments (`<!-- ... -->`) are dropped. The parser is pure and tested without a page.
 */

export type Inline =
    | { kind: 'text'; text: string }
    | { kind: 'strong' | 'em'; children: Inline[] }
    | { kind: 'code'; text: string }
    | { kind: 'link'; href: string; children: Inline[] };

export interface ListItem {
    inline: Inline[];
    /** Blocks nested under the item (a sub-list). */
    children: Block[];
}

export type Block =
    | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inline: Inline[]; text: string }
    | { kind: 'paragraph'; inline: Inline[] }
    | { kind: 'list'; ordered: boolean; items: ListItem[] }
    | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
    | { kind: 'code'; text: string }
    | { kind: 'rule' };

/** True for an address the Help may link to. */
export function isSafeHref(href: string): boolean {
    return /^https?:\/\//i.test(href);
}

const MARKER = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** Reads the inline marks of one run of text. */
export function parseInline(source: string): Inline[] {
    const text = source.replace(/<!--[\s\S]*?-->/g, '');
    const out: Inline[] = [];
    let plain = '';
    const flush = (): void => {
        if (plain !== '') out.push({ kind: 'text', text: plain });
        plain = '';
    };
    let i = 0;
    while (i < text.length) {
        const ch = text[i]!;
        if (ch === '\\' && i + 1 < text.length && /[\\`*_[\]()#|<>!-]/.test(text[i + 1]!)) {
            plain += text[i + 1];
            i += 2;
            continue;
        }
        if (ch === '`') {
            const end = text.indexOf('`', i + 1);
            if (end > i + 1) {
                flush();
                out.push({ kind: 'code', text: text.slice(i + 1, end) });
                i = end + 1;
                continue;
            }
        }
        if (ch === '*' || ch === '_') {
            const double = text.startsWith(ch + ch, i);
            const mark = double ? ch + ch : ch;
            const end = text.indexOf(mark, i + mark.length);
            const body = end > i + mark.length ? text.slice(i + mark.length, end) : '';
            // An underscore inside a word (a_b) is not emphasis.
            const wordInside = ch === '_' && i > 0 && /\w/.test(text[i - 1]!);
            if (body !== '' && !/^\s|\s$/.test(body) && !wordInside) {
                flush();
                out.push({ kind: double ? 'strong' : 'em', children: parseInline(body) });
                i = end + mark.length;
                continue;
            }
        }
        if (ch === '[') {
            const link =
                /^\[((?:[^\]\\]|\\.)+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/.exec(
                    text.slice(i)
                );
            if (link) {
                flush();
                const children = parseInline(link[1]!);
                const href = link[2]!;
                // An unsafe address keeps its words and loses the link.
                if (isSafeHref(href)) out.push({ kind: 'link', href, children });
                else out.push(...children);
                i += link[0].length;
                continue;
            }
        }
        plain += ch;
        i += 1;
    }
    flush();
    return out;
}

/** The words of some inline content, with no marks (for a heading's id and the contents list). */
export function inlineText(inline: Inline[]): string {
    return inline
        .map((part) => {
            if (part.kind === 'text' || part.kind === 'code') return part.text;
            return inlineText(part.children);
        })
        .join('');
}

function splitRow(line: string): string[] {
    let text = line.trim();
    if (text.startsWith('|')) text = text.slice(1);
    if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
    return text.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

const isTableRule = (line: string): boolean =>
    /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line) && line.includes('-');

/** Reads Markdown text into blocks. */
export function parseMarkdown(source: string): Block[] {
    const lines = source
        .replace(/\r\n?/g, '\n')
        .replace(/<!--[\s\S]*?-->/g, '')
        .split('\n');
    return parseBlocks(lines);
}

function parseBlocks(lines: string[]): Block[] {
    const blocks: Block[] = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i]!;
        if (line.trim() === '') {
            i += 1;
            continue;
        }
        const fence = /^\s*(```|~~~)/.exec(line);
        if (fence) {
            const body: string[] = [];
            i += 1;
            while (i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!)) {
                body.push(lines[i]!);
                i += 1;
            }
            i += 1;
            blocks.push({ kind: 'code', text: body.join('\n') });
            continue;
        }
        const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
        if (heading) {
            const inline = parseInline(heading[2]!);
            blocks.push({
                kind: 'heading',
                level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
                inline,
                text: inlineText(inline),
            });
            i += 1;
            continue;
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line) && !MARKER.test(line)) {
            blocks.push({ kind: 'rule' });
            i += 1;
            continue;
        }
        if (line.includes('|') && i + 1 < lines.length && isTableRule(lines[i + 1]!)) {
            const head = splitRow(line).map(parseInline);
            const rows: Inline[][][] = [];
            i += 2;
            while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
                rows.push(splitRow(lines[i]!).map(parseInline));
                i += 1;
            }
            blocks.push({ kind: 'table', head, rows });
            continue;
        }
        const marker = MARKER.exec(line);
        if (marker) {
            const base = marker[1]!.length;
            const ordered = /\d/.test(marker[2]!);
            const items: ListItem[] = [];
            let current: { text: string[]; nested: string[] } | null = null;
            const finish = (): void => {
                if (!current) return;
                items.push({
                    inline: parseInline(current.text.join(' ')),
                    children: parseBlocks(dedent(current.nested)),
                });
                current = null;
            };
            while (i < lines.length) {
                const next = lines[i]!;
                const m = MARKER.exec(next);
                if (m && m[1]!.length === base && /\d/.test(m[2]!) === ordered) {
                    finish();
                    current = { text: [m[3]!.trim()], nested: [] };
                } else if (m && m[1]!.length > base && current) {
                    current.nested.push(next);
                } else if (next.trim() === '') {
                    // A blank line ends the list unless the next line is another item of it.
                    let after = i + 1;
                    while (after < lines.length && lines[after]!.trim() === '') after += 1;
                    const m2 = after < lines.length ? MARKER.exec(lines[after]!) : null;
                    if (!m2 || m2[1]!.length < base) break;
                    i = after;
                    continue;
                } else if (/^\s+\S/.test(next) && current) {
                    // A wrapped line of the item (indented, not a marker).
                    if (current.nested.length > 0) current.nested.push(next);
                    else current.text.push(next.trim());
                } else break;
                i += 1;
            }
            finish();
            blocks.push({ kind: 'list', ordered, items });
            continue;
        }
        // A paragraph runs to the next blank line or the start of another block.
        const words: string[] = [];
        while (i < lines.length) {
            const next = lines[i]!;
            if (
                next.trim() === '' ||
                /^(#{1,6})\s/.test(next) ||
                /^\s*(```|~~~)/.test(next) ||
                MARKER.test(next) ||
                (words.length > 0 && /^\s*([-*_])(\s*\1){2,}\s*$/.test(next))
            )
                break;
            words.push(next.trim());
            i += 1;
        }
        blocks.push({ kind: 'paragraph', inline: parseInline(words.join(' ')) });
    }
    return blocks;
}

/** Removes the indent the shallowest line has, so a nested list reads as a list of its own. */
function dedent(lines: string[]): string[] {
    const indents = lines.filter((l) => l.trim() !== '').map((l) => /^\s*/.exec(l)![0].length);
    const cut = indents.length === 0 ? 0 : Math.min(...indents);
    return lines.map((l) => l.slice(Math.min(cut, /^\s*/.exec(l)![0].length)));
}

// ---------------------------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------------------------

/** The words screen readers add to a link that leaves the page. */
export const NEW_TAB_NOTE = ' (opens in a new tab)';

function appendInline(parent: HTMLElement, inline: Inline[], doc: Document): void {
    for (const part of inline) {
        if (part.kind === 'text') {
            parent.append(doc.createTextNode(part.text));
        } else if (part.kind === 'code') {
            const code = doc.createElement('code');
            code.textContent = part.text;
            parent.append(code);
        } else if (part.kind === 'link') {
            const a = doc.createElement('a');
            a.href = part.href;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            appendInline(a, part.children, doc);
            const note = doc.createElement('span');
            note.className = 'visually-hidden';
            note.textContent = NEW_TAB_NOTE;
            a.append(note);
            parent.append(a);
        } else {
            const el = doc.createElement(part.kind);
            appendInline(el, part.children, doc);
            parent.append(el);
        }
    }
}

function buildBlock(block: Block, doc: Document, ids: IdMaker): HTMLElement {
    switch (block.kind) {
        case 'heading': {
            // Help sits inside a dialog headed "Help" (an h2), so the text's own h1 and h2 are
            // shown one level lower, and nothing is deeper than h5.
            const level = Math.min(block.level + 1, 5);
            const h = doc.createElement(`h${level}`);
            h.id = ids.next(block.text);
            h.tabIndex = -1;
            appendInline(h, block.inline, doc);
            return h;
        }
        case 'paragraph': {
            const p = doc.createElement('p');
            appendInline(p, block.inline, doc);
            return p;
        }
        case 'list': {
            const list = doc.createElement(block.ordered ? 'ol' : 'ul');
            for (const item of block.items) {
                const li = doc.createElement('li');
                appendInline(li, item.inline, doc);
                for (const child of item.children) li.append(buildBlock(child, doc, ids));
                list.append(li);
            }
            return list;
        }
        case 'table': {
            const wrap = doc.createElement('div');
            wrap.className = 'help-table';
            // A wide table scrolls sideways inside its own box; the box can be focused and
            // scrolled with the arrow keys.
            wrap.tabIndex = 0;
            wrap.setAttribute('role', 'region');
            wrap.setAttribute('aria-label', 'Table');
            const table = doc.createElement('table');
            const thead = table.createTHead().insertRow();
            for (const cell of block.head) {
                const th = doc.createElement('th');
                th.scope = 'col';
                appendInline(th, cell, doc);
                thead.append(th);
            }
            const tbody = table.createTBody();
            for (const row of block.rows) {
                const tr = tbody.insertRow();
                for (const cell of row) {
                    const td = tr.insertCell();
                    appendInline(td, cell, doc);
                }
            }
            wrap.append(table);
            return wrap;
        }
        case 'code': {
            const pre = doc.createElement('pre');
            const code = doc.createElement('code');
            code.textContent = block.text;
            pre.append(code);
            return pre;
        }
        case 'rule':
            return doc.createElement('hr');
    }
}

/** Makes ids that are unique inside the dialog, so the contents list can jump to a heading. */
class IdMaker {
    private readonly taken = new Set<string>();
    next(text: string): string {
        const base =
            'help-' +
            (text
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, '-')
                .replace(/^-|-$/g, '') || 'section');
        let id = base;
        for (let n = 2; this.taken.has(id); n += 1) id = `${base}-${n}`;
        this.taken.add(id);
        return id;
    }
}

export interface RenderedHelp {
    /** The contents list (a nav of the h2 headings) and then the body. */
    nodes: HTMLElement[];
}

/**
 * Builds the Help page from Markdown: a contents list of the main headings, then the text.
 * `doc` is injectable for tests; the app passes `document`.
 */
export function renderMarkdown(source: string, doc: Document = document): RenderedHelp {
    const blocks = parseMarkdown(source);
    const ids = new IdMaker();
    const body = blocks.map((b) => buildBlock(b, doc, ids));
    const nodes: HTMLElement[] = [];
    const mains = body.filter((_, n) => {
        const block = blocks[n]!;
        return block.kind === 'heading' && block.level <= 2;
    });
    if (mains.length > 2) {
        const nav = doc.createElement('nav');
        nav.className = 'help-contents';
        nav.setAttribute('aria-label', 'Help contents');
        const list = doc.createElement('ul');
        for (const heading of mains) {
            const li = doc.createElement('li');
            const a = doc.createElement('a');
            a.href = `#${heading.id}`;
            a.textContent = heading.textContent;
            li.append(a);
            list.append(li);
        }
        nav.append(list);
        nodes.push(nav);
    }
    nodes.push(...body);
    return { nodes };
}
