/**
 * The pure parts of the docs build (DOC-13): front matter, headings, links, comments, banners, the
 * order of the contents list and the search index. No file access and no DOM, so tests/scripts/
 * can run them directly. scripts/build-docs.mjs does the reading and writing.
 */

/** Pages the build never turns into HTML: the style guide, and anything starting with an underscore. */
export const SKIPPED_FILES = new Set(['STYLE.md']);

export const REPO_BLOB_URL = 'https://github.com/ToastSeagers/traffic-simulator/blob/main/';

export const STATUSES = ['ready', 'partial', 'planned'];

/** The page the "what the numbers mean" banner links to. */
export const NUMBERS_PAGE = '11-what-the-numbers-mean.md';

/**
 * Pages that show no figures from the simulator, so they do not get the "numbers" link by default.
 * A page can say otherwise with `numbers: true` or `numbers: false` in its front matter.
 */
export const NO_NUMBERS_PAGES = new Set([
    'index.md',
    NUMBERS_PAGE,
    'glossary.md',
    'about-these-docs.md',
    'whats-new.md',
]);

/** Pages that print on A4 landscape unless their front matter says `print: portrait`. */
export const LANDSCAPE_PAGES = new Set(['appendix-count-sheet.md']);

/** Appendices in reading order (the order of the page table in about-these-docs.md). */
const APPENDIX_ORDER = [
    'appendix-count-sheet.md',
    'appendix-signal-timing-sheet.md',
    'appendix-queue-and-travel-time-sheet.md',
    'appendix-one-page-summary.md',
    'appendix-councillor-email.md',
];

/** Support pages after the appendices, in reading order. */
const SUPPORT_ORDER = [
    'faq.md',
    'troubleshooting.md',
    'whats-new.md',
    'glossary.md',
    'about-these-docs.md',
];

export const GROUPS = [
    { id: 'start', title: 'Start' },
    { id: 'using', title: 'Using the simulator' },
    { id: 'study', title: 'Making your case' },
    { id: 'learn', title: 'Learning' },
    { id: 'appendices', title: 'Appendices' },
    { id: 'support', title: 'Help and reference' },
];

/** True when a file in docs/user/ becomes a page. */
export function isBuiltFile(name) {
    return name.endsWith('.md') && !name.startsWith('_') && !SKIPPED_FILES.has(name);
}

/** The built file name for a Markdown file: `04-junctions.md` becomes `04-junctions.html`. */
export function htmlName(mdName) {
    return mdName.replace(/\.md$/, '.html');
}

// ---------------------------------------------------------------------------------------------
// Front matter
// ---------------------------------------------------------------------------------------------

function parseScalar(raw) {
    const text = raw.trim();
    if (text === '') return '';
    const quote = text[0];
    if (quote === '"' || quote === "'") {
        const end = text.indexOf(quote, 1);
        if (end > 0) return text.slice(1, end);
    }
    const unCommented = text.replace(/\s+#.*$/, '').trim();
    if (unCommented.startsWith('[')) {
        const close = unCommented.lastIndexOf(']');
        const inner = unCommented.slice(1, close < 0 ? undefined : close).trim();
        if (inner === '') return [];
        return inner.split(',').map((part) => String(parseScalar(part)));
    }
    if (unCommented === 'true') return true;
    if (unCommented === 'false') return false;
    return unCommented;
}

/**
 * Splits a page into its front matter and body. Handles the flat `key: value` blocks the guide
 * uses (strings, quoted strings, `[a, b]` lists, true or false, trailing `# comments`). Returns
 * `data: null` when the page has no front matter block.
 */
export function parseFrontMatter(source) {
    const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
    if (!match) return { data: null, body: text };
    const data = {};
    for (const line of match[1].split('\n')) {
        if (line.trim() === '' || line.trim().startsWith('#')) continue;
        const colon = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(line);
        if (colon) data[colon[1]] = parseScalar(colon[2]);
    }
    return { data, body: text.slice(match[0].length) };
}

/** What is wrong with a page's front matter, as readable strings (empty when it is fine). */
export function frontMatterProblems(data) {
    if (!data) return ['no front matter block'];
    const problems = [];
    for (const key of ['title', 'status', 'applies_to']) {
        if (typeof data[key] !== 'string' || data[key].trim() === '') {
            problems.push(`missing \`${key}\``);
        }
    }
    if (typeof data.status === 'string' && !STATUSES.includes(data.status)) {
        problems.push(`\`status\` must be one of ${STATUSES.join(', ')} (got "${data.status}")`);
    }
    return problems;
}

// ---------------------------------------------------------------------------------------------
// Comments and headings
// ---------------------------------------------------------------------------------------------

/** Removes HTML comments (the `<!-- verified: ... -->` notes) from a string. */
export function stripHtmlComments(text) {
    return text.replace(/<!--[\s\S]*?-->/g, '');
}

/** The id for a heading, the way GitHub makes it: lower case, punctuation gone, spaces to hyphens. */
export function slugifyHeading(text) {
    return text
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');
}

/** Makes heading ids unique within a page: `phase`, then `phase-1`, `phase-2`. */
export class SlugCounter {
    constructor() {
        this.taken = new Set();
        this.counts = new Map();
    }
    next(text) {
        const base = slugifyHeading(text) || 'section';
        let id = base;
        while (this.taken.has(id)) {
            const n = (this.counts.get(base) ?? 0) + 1;
            this.counts.set(base, n);
            id = `${base}-${n}`;
        }
        this.taken.add(id);
        return id;
    }
}

// ---------------------------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------------------------

function normalisePath(path) {
    const out = [];
    for (const part of path.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..') {
            if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
            else out.push('..');
        } else out.push(part);
    }
    return out.join('/');
}

/**
 * Rewrites one link or image address found in a page.
 *
 * - Addresses with a scheme (https:, mailto:), `//host` and `#anchor` are left alone.
 * - A link to another guide page, `foo.md#x`, becomes `foo.html#x`.
 * - A link to a file in the repository outside the built pages (STYLE.md, ../decisions.md)
 *   becomes a GitHub link.
 * - Anything else relative (img/x.webp, examples/x.csv) is kept and checked for existence.
 *
 * `ctx.fromFile` is the page's file name, `ctx.pages` the set of built .md names and
 * `ctx.exists(path)` says whether a path relative to docs/user/ exists. Returns
 * `{ href, error?, pageFile?, hash? }`: `pageFile` and `hash` are set for links to built pages, so
 * the build can check anchors later.
 */
export function rewriteLink(href, ctx) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//') || href.startsWith('#')) {
        return { href };
    }
    const hashAt = href.search(/[#?]/);
    const rawPath = hashAt < 0 ? href : href.slice(0, hashAt);
    const tail = hashAt < 0 ? '' : href.slice(hashAt);
    if (rawPath === '') return { href };
    const from = ctx.fromFile.includes('/')
        ? ctx.fromFile.slice(0, ctx.fromFile.lastIndexOf('/') + 1)
        : '';
    const target = normalisePath(from + rawPath.replace(/\\/g, '/'));
    const outside = target.startsWith('..');
    if (!outside && ctx.pages.has(target)) {
        return {
            href: htmlName(target) + tail,
            pageFile: target,
            hash: tail.startsWith('#') ? tail.slice(1) : '',
        };
    }
    if (outside) {
        // Relative to docs/user/: ../decisions.md is docs/decisions.md in the repository.
        const repoPath = normalisePath('docs/user/' + target);
        if (repoPath.startsWith('..'))
            return { href, error: `link leaves the repository: ${href}` };
        return { href: REPO_BLOB_URL + repoPath + tail };
    }
    if (ctx.exists(target)) {
        // A skipped Markdown page (STYLE.md) is not published: point at the repository instead.
        if (target.endsWith('.md')) return { href: REPO_BLOB_URL + 'docs/user/' + target + tail };
        return { href: target + tail };
    }
    return {
        href,
        error: `broken link: ${href} (no such ${target.endsWith('.md') ? 'page' : 'file'} in docs/user/)`,
    };
}

// ---------------------------------------------------------------------------------------------
// Banners and headers
// ---------------------------------------------------------------------------------------------

/** "2026-12-12" becomes "12 December 2026"; anything else comes back unchanged. */
export function formatDate(text) {
    const months = [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
    ];
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''));
    if (!match) return String(text ?? '');
    const month = months[Number(match[2]) - 1];
    return month ? `${Number(match[3])} ${month} ${match[1]}` : String(text);
}

/** Whether a page gets the "what the numbers mean" link. */
export function showsNumbers(file, data) {
    if (data && typeof data.numbers === 'boolean') return data.numbers;
    return !NO_NUMBERS_PAGES.has(file);
}

/**
 * The banners a page shows, as plain data: `kind` is the CSS class, `html` the inner HTML (only
 * fixed text and the `needs` task ids, which are escaped). The wording comes from STYLE.md.
 */
export function bannersFor(file, data, appVersion) {
    const banners = [];
    const needs = Array.isArray(data.needs) ? data.needs.filter((id) => id !== '') : [];
    if (data.status === 'planned') {
        banners.push({
            kind: 'planned',
            html: '<strong>Planned.</strong> This page is a plan. The simulator cannot do this yet.',
        });
    } else if (data.status === 'partial') {
        banners.push({
            kind: 'partial',
            html:
                '<strong>Partly planned.</strong> Part of this page describes features that are not built yet. ' +
                'Those parts are marked <strong>Planned</strong> and say which update they wait for.',
        });
    }
    if (data.status !== 'ready' && needs.length > 0) {
        banners.push({
            kind: 'needs',
            html: `Waiting for: ${needs.map((id) => `<code>${escapeHtml(id)}</code>`).join(', ')}.`,
        });
    }
    if (
        appVersion &&
        data.applies_to &&
        data.applies_to !== appVersion &&
        !isSameMinor(data.applies_to, appVersion)
    ) {
        banners.push({
            kind: 'version',
            html: `This page was written for version ${escapeHtml(data.applies_to)}. The simulator is now at version ${escapeHtml(appVersion)}, so some details may have changed.`,
        });
    }
    if (showsNumbers(file, data)) {
        banners.push({
            kind: 'numbers',
            html: `Figures on this page come from a model. Read <a href="${htmlName(NUMBERS_PAGE)}">What the numbers mean and do not mean</a> before you quote them.`,
        });
    }
    return banners;
}

/** `0.5` matches `0.5.0` and `0.5.3`: guide pages name the major and minor version only. */
function isSameMinor(appliesTo, appVersion) {
    return appVersion === appliesTo || appVersion.startsWith(appliesTo + '.');
}

export function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------------------------
// The order of the contents list
// ---------------------------------------------------------------------------------------------

/** Where a file sits: its group, and a sort key inside the whole guide. */
export function placeFile(name) {
    if (name === 'index.md') return { group: 'start', rank: [0, 0, name] };
    const numbered = /^(\d+)-/.exec(name);
    if (numbered) {
        const n = Number(numbered[1]);
        const group = n < 20 ? 'using' : n < 40 ? 'study' : 'learn';
        return { group, rank: [1, n, name] };
    }
    const appendix = APPENDIX_ORDER.indexOf(name);
    if (name.startsWith('appendix-') || appendix >= 0) {
        return {
            group: 'appendices',
            rank: [2, appendix < 0 ? APPENDIX_ORDER.length : appendix, name],
        };
    }
    const support = SUPPORT_ORDER.indexOf(name);
    return { group: 'support', rank: [3, support < 0 ? SUPPORT_ORDER.length : support, name] };
}

function compareRank(a, b) {
    for (let i = 0; i < 2; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0;
}

/**
 * Puts file names in contents order: index, the numbered pages by number, the appendices, then the
 * support pages. Returns `[{ file, group }]`.
 */
export function orderPages(names) {
    return names
        .map((file) => ({ file, ...placeFile(file) }))
        .sort((a, b) => compareRank(a.rank, b.rank))
        .map(({ file, group }) => ({ file, group }));
}

/** The ordered pages cut into the groups the sidebar shows (empty groups left out). */
export function groupPages(ordered) {
    return GROUPS.map((g) => ({
        ...g,
        pages: ordered.filter((p) => p.group === g.id),
    })).filter((g) => g.pages.length > 0);
}

// ---------------------------------------------------------------------------------------------
// Search index
// ---------------------------------------------------------------------------------------------

/**
 * The JSON the search box reads: one entry per page, with its title and its h2 to h4 headings.
 * `pages` is `[{ file, title, headings: [{ depth, text, id }] }]` in contents order.
 */
export function buildSearchIndex(pages) {
    return pages.map((p) => ({
        t: p.title,
        u: htmlName(p.file),
        h: p.headings.filter((h) => h.depth >= 2 && h.depth <= 4).map((h) => [h.text, h.id]),
    }));
}
