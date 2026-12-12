/**
 * Builds the user guide (DOC-13): docs/user/*.md into static HTML in dist/docs/.
 *
 *   node scripts/build-docs.mjs            build once
 *   node scripts/build-docs.mjs --serve    build, serve dist/docs on http://localhost:4174/docs/ and
 *                                          rebuild when a guide file changes (npm run docs:serve)
 *
 * It reads every docs/user/*.md except STYLE.md and files starting with an underscore, checks the
 * front matter, strips the `<!-- verified: ... -->` comments, gives headings stable ids, rewrites
 * links between pages, then writes one page per file, the search index and the assets. It exits 1
 * when a page has no valid front matter or a link points at a page or file that does not exist.
 * A link to a heading that does not exist is only a warning (a page may still be a stub).
 *
 * `npm run build` runs Vite first (which empties dist/) and then this script, so run it after.
 */
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    watch,
    writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { basename, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { remark } from 'remark';
import remarkGfm from 'remark-gfm';
import remarkHtml from 'remark-html';
import {
    LANDSCAPE_PAGES,
    SlugCounter,
    bannersFor,
    buildSearchIndex,
    escapeHtml,
    formatDate,
    frontMatterProblems,
    groupPages,
    htmlName,
    isBuiltFile,
    orderPages,
    parseFrontMatter,
    rewriteLink,
    stripHtmlComments,
} from './docs/lib.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC_DIR = join(ROOT, 'docs', 'user');
const OUT_DIR = join(ROOT, 'dist', 'docs');
const ASSETS_DIR = join(ROOT, 'scripts', 'docs', 'assets');

/** Plain text of an mdast node (what a reader sees in a heading). */

/**
 * STYLE.md lets a page name a screenshot before it exists: `![alt](img/NN-name.png)` next to a
 * `<!-- TODO screenshot -->` comment (DOC-11 makes the images). A missing image marked like that
 * becomes a visible "Screenshot to come" note instead of failing the build; any other missing
 * image still fails it.
 */
function markScreenshotPlaceholders(root, ctx) {
    const isTodo = (n) => n && n.type === 'html' && /TODO screenshot/i.test(n.value);
    const kids = root.children;
    for (let i = 0; i < kids.length; i++) {
        const para = kids[i];
        if (para.type !== 'paragraph') continue;
        const images = para.children.filter((c) => c.type === 'image');
        const others = para.children.filter(
            (c) => c.type !== 'image' && !(c.type === 'text' && c.value.trim() === '') && !isTodo(c)
        );
        if (images.length !== 1 || others.length > 0) continue;
        const todo = isTodo(kids[i - 1]) || isTodo(kids[i + 1]) || para.children.some(isTodo);
        const url = images[0].url;
        if (!todo || /^[a-z][a-z0-9+.-]*:/i.test(url) || ctx.exists(url)) continue;
        const alt = String(images[0].alt ?? '').replace(
            /[&<>"]/g,
            (ch) => `&#${ch.charCodeAt(0)};`
        );
        kids[i] = {
            type: 'html',
            value: `<p class="screenshot-todo"><strong>Screenshot to come.</strong> ${alt}</p>`,
        };
    }
}

function textOf(node) {
    if (typeof node.value === 'string' && node.type !== 'html') return node.value;
    return (node.children ?? []).map(textOf).join('');
}

/**
 * The remark plugin: one pass over a page's tree. Strips comments, gives headings ids and an anchor
 * link, drops the leading h1 (the front matter title replaces it) and rewrites addresses.
 * Results go into `state`.
 */
function guidePlugin(state) {
    return () => (tree) => {
        const slugs = new SlugCounter();
        function walk(node, isRoot) {
            if (!node.children) return;
            if (isRoot) markScreenshotPlaceholders(node, state.linkContext);
            for (const child of node.children) walk(child, false);
            node.children = node.children.filter((child) => {
                if (child.type !== 'html') return true;
                child.value = stripHtmlComments(child.value);
                return child.value.trim() !== '';
            });
            // "Text. <!-- note -->" leaves a trailing space: tidy it.
            const last = node.children[node.children.length - 1];
            if (last && last.type === 'text' && node.type !== 'root')
                last.value = last.value.replace(/\s+$/, '');
            for (const child of node.children) {
                if (
                    child.type === 'link' ||
                    child.type === 'image' ||
                    child.type === 'definition'
                ) {
                    const result = rewriteLink(child.url, state.linkContext);
                    child.url = result.href;
                    if (result.error) state.errors.push(`${state.file}: ${result.error}`);
                    if (result.pageFile && result.hash) {
                        state.anchorRefs.push({
                            from: state.file,
                            page: result.pageFile,
                            hash: result.hash,
                        });
                    }
                }
                if (child.type === 'link' && child.url.startsWith('#') && child.url.length > 1) {
                    state.anchorRefs.push({
                        from: state.file,
                        page: state.file,
                        hash: child.url.slice(1),
                    });
                }
            }
            if (isRoot) {
                const first = node.children[0];
                if (first && first.type === 'heading' && first.depth === 1) node.children.shift();
            }
            for (const child of node.children) {
                if (child.type !== 'heading') continue;
                const text = textOf(child).trim();
                const id = slugs.next(text);
                state.headings.push({ depth: child.depth, text, id });
                child.data = { ...child.data, hProperties: { id } };
                if (child.depth >= 2) {
                    child.children.push({
                        type: 'link',
                        url: `#${id}`,
                        children: [{ type: 'text', value: '#' }],
                        data: {
                            hProperties: {
                                className: ['anchor'],
                                ariaLabel: `Link to this section: ${text}`,
                            },
                        },
                    });
                }
            }
        }
        walk(tree, true);
    };
}

async function renderMarkdown(body, state) {
    const result = await remark()
        .use(remarkGfm)
        .use(guidePlugin(state))
        .use(remarkHtml, { sanitize: false })
        .process(body);
    return wrapTables(String(result));
}

/**
 * Puts each Markdown table (a bare `<table>`) in a box that scrolls sideways on a phone. Raw HTML
 * tables written with attributes, such as the printable sheets, are left as they are: wrapping
 * only their closing tag used to leave a stray `</div>`.
 */
export function wrapTables(html) {
    return html.replace(
        /<table>([\s\S]*?)<\/table>/g,
        '<div class="table-wrap" role="region" tabindex="0" aria-label="Table, scrolls sideways"><table>$1</table></div>'
    );
}

function pageHtml({ page, order, index, groups, bodyHtml, appVersion, hashes }) {
    const { data, title, headings } = page;
    const banners = bannersFor(page.file, data, appVersion)
        .map((b) => `<div class="banner banner-${b.kind}" role="note">${b.html}</div>`)
        .join('\n');
    const minutes = /^(\d+)/.exec(String(data.time ?? ''));
    const meta = [
        `Written for version ${escapeHtml(data.applies_to)}${
            data.last_verified ? `, last checked ${escapeHtml(formatDate(data.last_verified))}` : ''
        }.`,
        minutes ? `A ${minutes[1]} minute read.` : '',
    ]
        .filter(Boolean)
        .join(' ');
    // Task ids mean nothing to readers, so they go in a comment only.
    const waits =
        Array.isArray(data.needs) && data.needs.length > 0
            ? `<!-- waits for: ${data.needs.join(', ').replace(/--/g, '')} -->`
            : '';
    const nav = groups
        .map(
            (g) =>
                `<p class="nav-group">${escapeHtml(g.title)}</p>\n<ul>\n${g.pages
                    .map((p) => {
                        const current = p.file === page.file ? ' aria-current="page"' : '';
                        const planned =
                            p.status === 'planned' ? '<span class="tag">outline only</span>' : '';
                        return `<li><a href="${htmlName(p.file)}"${current}>${escapeHtml(p.title)}${planned}</a></li>`;
                    })
                    .join('\n')}\n</ul>`
        )
        .join('\n');
    const h2s = headings.filter((h) => h.depth === 2);
    const onPage =
        h2s.length >= 3
            ? `<nav class="on-page" aria-label="On this page"><strong>On this page</strong><ul>${h2s
                  .map((h) => `<li><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
                  .join('')}</ul></nav>`
            : '';
    const prev = index > 0 ? order[index - 1] : null;
    const next = index < order.length - 1 ? order[index + 1] : null;
    const pager =
        prev || next
            ? `<nav class="pager" aria-label="Previous and next page">${
                  prev
                      ? `<a class="prev" href="${htmlName(prev.file)}" rel="prev">Previous: ${escapeHtml(prev.title)}</a>`
                      : ''
              }${next ? `<a class="next" href="${htmlName(next.file)}" rel="next">Next: ${escapeHtml(next.title)}</a>` : ''}</nav>`
            : '';
    const print =
        data.print === 'landscape' || (data.print !== 'portrait' && LANDSCAPE_PAGES.has(page.file))
            ? '\n<style>@page { size: A4 landscape; margin: 12mm; }</style>'
            : '';
    return `<!doctype html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(title)} | Traffic Simulator guide</title>
<link rel="stylesheet" href="assets/docs.css?v=${hashes.css}">${print}
<script src="assets/docs.js?v=${hashes.js}" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to the page</a>
<header class="site-header">
<a class="brand" href="index.html">Traffic Simulator <span>guide</span></a>
<form class="search" role="search" data-index="search-index.json?v=${hashes.index}" hidden>
<label for="guide-search" class="visually-hidden">Search the guide</label>
<input id="guide-search" type="search" placeholder="Search the guide" autocomplete="off" aria-controls="guide-results">
<ul id="guide-results" class="search-results" hidden></ul>
</form>
<div class="header-links"><a href="../">Open the simulator</a></div>
</header>
<div class="layout">
<details class="contents" open>
<summary>Contents</summary>
<nav aria-label="Guide contents">
${nav}
</nav>
</details>
<main id="main" tabindex="-1">
<article>
<header>
<h1>${escapeHtml(title)}</h1>
<p class="meta">${meta}</p>
${waits}
${banners}
</header>
${onPage}
${bodyHtml}
${pager}
<p class="page-foot">Licensed <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Found a mistake? See <a href="about-these-docs.html#report-a-mistake">About these docs</a>.</p>
</article>
</main>
</div>
</body>
</html>
`;
}

function dirSize(dir) {
    let total = 0;
    for (const name of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, name.name);
        total += name.isDirectory() ? dirSize(full) : statSync(full).size;
    }
    return total;
}

/** Builds the guide. Returns `{ pages, bytes, errors, warnings }`; nothing is written when `errors` is not empty. */
export async function buildDocs({ srcDir = SRC_DIR, outDir = OUT_DIR } = {}) {
    const errors = [];
    const warnings = [];
    const appVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
    const files = readdirSync(srcDir).filter(isBuiltFile);
    const ordered = orderPages(files);
    const pageSet = new Set(files);
    const exists = (path) => existsSync(join(srcDir, path));

    const pages = [];
    const anchorRefs = [];
    for (const { file, group } of ordered) {
        const { data, body } = parseFrontMatter(readFileSync(join(srcDir, file), 'utf8'));
        const problems = frontMatterProblems(data);
        if (problems.length > 0) {
            for (const p of problems) errors.push(`${file}: ${p}`);
            continue;
        }
        const state = {
            file,
            errors,
            anchorRefs,
            headings: [],
            linkContext: { fromFile: file, pages: pageSet, exists },
        };
        const bodyHtml = await renderMarkdown(body, state);
        pages.push({
            file,
            group,
            data,
            title: data.title,
            status: data.status,
            headings: state.headings,
            bodyHtml,
        });
    }

    const headingIds = new Map(pages.map((p) => [p.file, new Set(p.headings.map((h) => h.id))]));
    for (const ref of anchorRefs) {
        const ids = headingIds.get(ref.page);
        if (ids && !ids.has(ref.hash))
            warnings.push(`${ref.from}: no heading #${ref.hash} in ${ref.page}`);
    }
    if (errors.length > 0) return { pages: pages.length, bytes: 0, errors, warnings };

    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(join(outDir, 'assets'), { recursive: true });
    const groups = groupPages(pages);
    // A short content hash in each asset URL, so a changed file is never served from a stale cache.
    const searchIndex = JSON.stringify(buildSearchIndex(pages));
    const hashOf = (content) => createHash('sha256').update(content).digest('hex').slice(0, 8);
    const hashes = {
        css: hashOf(readFileSync(join(ASSETS_DIR, 'docs.css'))),
        js: hashOf(readFileSync(join(ASSETS_DIR, 'docs.js'))),
        index: hashOf(searchIndex),
    };
    for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        const html = pageHtml({
            page,
            order: pages,
            index: i,
            groups,
            bodyHtml: page.bodyHtml,
            appVersion,
            hashes,
        });
        writeFileSync(join(outDir, htmlName(page.file)), html);
    }
    for (const name of ['docs.css', 'docs.js'])
        cpSync(join(ASSETS_DIR, name), join(outDir, 'assets', name));
    writeFileSync(join(outDir, 'search-index.json'), searchIndex);
    for (const folder of ['img', 'examples']) {
        if (existsSync(join(srcDir, folder)))
            // Skip hidden files such as .gitkeep: an empty file breaks the FTPS upload.
            cpSync(join(srcDir, folder), join(outDir, folder), {
                recursive: true,
                filter: (from) => !basename(from).startsWith('.'),
            });
    }
    return { pages: pages.length, bytes: dirSize(outDir), errors, warnings };
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
};

function report(result) {
    for (const w of result.warnings) console.warn(`warning: ${w}`);
    if (result.errors.length > 0) {
        for (const e of result.errors) console.error(`error: ${e}`);
        console.error(`Docs build failed: ${result.errors.length} problem(s).`);
        return false;
    }
    console.log(
        `Docs: ${result.pages} pages, ${(result.bytes / 1024).toFixed(0)} KiB, written to dist/docs/`
    );
    return true;
}

async function serve() {
    const run = async () => report(await buildDocs());
    await run();
    let timer;
    watch(SRC_DIR, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(run, 200);
    });
    const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname === '/') {
            res.writeHead(302, { location: '/docs/' }).end();
            return;
        }
        if (!url.pathname.startsWith('/docs/')) {
            res.writeHead(404).end('Not found');
            return;
        }
        let rel = decodeURIComponent(url.pathname.slice('/docs/'.length));
        if (rel === '' || rel.endsWith('/')) rel += 'index.html';
        const file = normalize(join(OUT_DIR, rel));
        if (
            !file.startsWith(resolve(OUT_DIR) + sep) ||
            !existsSync(file) ||
            statSync(file).isDirectory()
        ) {
            res.writeHead(404).end('Not found');
            return;
        }
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
        res.end(readFileSync(file));
    });
    server.listen(4174, () =>
        console.log('Serving the guide at http://localhost:4174/docs/ (Ctrl+C to stop)')
    );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (process.argv.includes('--serve')) {
        await serve();
    } else {
        const ok = report(await buildDocs());
        process.exit(ok ? 0 : 1);
    }
}
