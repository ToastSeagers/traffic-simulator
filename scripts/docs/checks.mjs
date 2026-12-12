/**
 * Style and reference checks for docs/user (DOC-18). Pure functions over page text plus one
 * runner that reads the files. The link, anchor and screenshot checks live in the build
 * (build-docs.mjs); the reference coverage tests are in tests/docs/. This file adds:
 *
 *  - verified comments: every cited file exists, every cited line or range is inside the file,
 *    every `file#id` names an id that is in the file, every `file:SYMBOL` names text that is there
 *  - glossary links resolve to a heading, and no glossary heading is repeated
 *  - no em-dashes or arrows in the prose
 *  - front matter: title, status, applies_to, last_verified (a real date) and time
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
    isBuiltFile,
    parseFrontMatter,
    frontMatterProblems,
    slugifyHeading,
    STATUSES,
} from './lib.mjs';

/** Characters the style guide bans from the pages: the em-dash and the arrows. */
const BANNED = /[\u2014\u2190-\u21FF\u27F5-\u27F9\u2B00-\u2B11]/u;

const VERIFIED_COMMENT = /<!--\s*verified:([\s\S]*?)-->/g;
const REF = /^([\w./-]+?)(?::(\d+)(?:-(\d+))?|#([\w-]+)|:([A-Za-z_]\w*))?(?:\s*\([^)]*\))?$/;

/**
 * Every reference in the verified comments of a page, with its 1-based line in the page.
 * A comment holds one or more references separated by commas; a reference is `path`,
 * `path:12`, `path:12-30`, `path#element-id` or `path:SYMBOL`, optionally followed by a
 * note in brackets. `raw` is set when a reference could not be read.
 */
export function parseVerifiedComments(text) {
    const refs = [];
    for (const match of text.matchAll(VERIFIED_COMMENT)) {
        const pageLine = text.slice(0, match.index).split('\n').length;
        for (const part of match[1].split(/,\s*(?![^()]*\))/)) {
            const item = part.trim();
            if (item === '') continue;
            const m = REF.exec(item);
            if (!m) {
                refs.push({ pageLine, raw: item });
                continue;
            }
            refs.push({
                pageLine,
                path: m[1],
                from: m[2] ? Number(m[2]) : undefined,
                to: m[3] ? Number(m[3]) : m[2] ? Number(m[2]) : undefined,
                id: m[4],
                symbol: m[5],
                raw: item,
            });
        }
    }
    return refs;
}

/** Problems with the references in one page. `readSource(path)` returns the text or null. */
export function verifiedProblems(refs, readSource) {
    const problems = [];
    const cache = new Map();
    const source = (path) => {
        if (!cache.has(path)) cache.set(path, readSource(path));
        return cache.get(path);
    };
    for (const ref of refs) {
        const where = `line ${ref.pageLine}`;
        if (ref.path === undefined) {
            problems.push(`${where}: cannot read verified reference "${ref.raw}"`);
            continue;
        }
        const text = source(ref.path);
        if (text === null) {
            problems.push(`${where}: ${ref.path} does not exist`);
        } else if (ref.from !== undefined) {
            const length = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
            if (ref.from < 1 || ref.to < ref.from) {
                problems.push(`${where}: ${ref.path}:${ref.from}-${ref.to} is not a valid range`);
            } else if (ref.to > length) {
                problems.push(
                    `${where}: ${ref.path} has ${length} lines, so :${ref.to} is past the end`
                );
            }
        } else if (ref.id !== undefined) {
            if (
                !new RegExp(`\\bid=["']${ref.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(
                    text
                )
            ) {
                problems.push(`${where}: ${ref.path} has no element with id="${ref.id}"`);
            }
        } else if (ref.symbol !== undefined && !text.includes(ref.symbol)) {
            problems.push(`${where}: ${ref.path} does not contain "${ref.symbol}"`);
        }
    }
    return problems;
}

/** Heading ids of a Markdown page the way the build makes them (duplicates get -1, -2). */
export function headingIds(markdown) {
    const ids = [];
    const seen = new Map();
    let fenced = false;
    for (const line of markdown.split('\n')) {
        if (/^\s*```/.test(line)) fenced = !fenced;
        const m = !fenced && /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
        if (!m) continue;
        const base = slugifyHeading(m[1].replace(/<!--[\s\S]*?-->/g, '').replace(/[*_`]/g, ''));
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        ids.push({ text: m[1], base, id: n === 0 ? base : `${base}-${n}` });
    }
    return ids;
}

/** Repeated glossary headings. */
export function glossaryDuplicates(glossaryMarkdown) {
    const seen = new Set();
    const problems = [];
    for (const h of headingIds(glossaryMarkdown)) {
        if (seen.has(h.base))
            problems.push(`glossary.md: heading "${h.text}" appears more than once`);
        seen.add(h.base);
    }
    return problems;
}

/** Links to `glossary.md#anchor` in a page whose anchor is not a glossary heading. */
export function glossaryLinkProblems(markdown, glossaryIds) {
    const problems = [];
    const body = markdown.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
    body.split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/\]\((?:\.\/)?glossary\.md(?:#([^)\s]*))?\)/g)) {
            if (m[1] !== undefined && m[1] !== '' && !glossaryIds.has(m[1])) {
                problems.push(`line ${i + 1}: glossary.md#${m[1]} is not a glossary heading`);
            }
        }
    });
    return problems;
}

/** Em-dashes and arrows in the prose of a page (the front matter and comments are included). */
export function bannedCharacterProblems(markdown) {
    const problems = [];
    markdown.split('\n').forEach((line, i) => {
        const m = BANNED.exec(line);
        if (m) {
            const code = m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
            problems.push(
                `line ${i + 1}: banned character U+${code} (use a comma, colon or the word "to")`
            );
        }
    });
    return problems;
}

/** Front matter problems beyond the ones the build already reports. */
export function strictFrontMatterProblems(data) {
    const problems = frontMatterProblems(data);
    if (!data) return problems;
    const date = String(data.last_verified ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
        problems.push('`last_verified` must be a date like 2026-12-12');
    }
    if (typeof data.time !== 'string' || data.time.trim() === '') problems.push('missing `time`');
    if (!Array.isArray(data.audience) || data.audience.length === 0)
        problems.push('missing `audience`');
    if (data.needs !== undefined && !Array.isArray(data.needs))
        problems.push('`needs` must be a list');
    if (typeof data.status === 'string' && !STATUSES.includes(data.status))
        problems.push('bad `status`');
    return problems;
}

/**
 * Runs every check over a docs folder. `root` is the repository root. Returns a list of
 * "file: problem" strings.
 */
export function checkDocs(root, { srcDir = join(root, 'docs', 'user') } = {}) {
    const problems = [];
    const readSource = (path) => {
        const file = join(root, path);
        return existsSync(file) ? readFileSync(file, 'utf8') : null;
    };
    const names = readdirSync(srcDir).filter((n) => n.endsWith('.md'));
    const glossaryPath = join(srcDir, 'glossary.md');
    const glossary = existsSync(glossaryPath)
        ? readFileSync(glossaryPath, 'utf8').replace(/\r\n?/g, '\n')
        : '';
    const glossaryIds = new Set(headingIds(glossary).map((h) => h.id));
    for (const p of glossaryDuplicates(glossary)) problems.push(p);

    for (const name of names) {
        const text = readFileSync(join(srcDir, name), 'utf8').replace(/\r\n?/g, '\n');
        const add = (list) => list.forEach((p) => problems.push(`${name}: ${p}`));
        add(bannedCharacterProblems(text));
        if (!isBuiltFile(name)) continue; // STYLE.md has made-up examples
        add(verifiedProblems(parseVerifiedComments(text), readSource));
        add(glossaryLinkProblems(text, glossaryIds));
        add(strictFrontMatterProblems(parseFrontMatter(text).data));
    }
    return problems;
}
