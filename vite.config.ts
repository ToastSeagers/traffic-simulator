import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, configDefaults } from 'vitest/config';
import type { Plugin } from 'vite';

/** The short commit the build was made from, so a result can be traced to its code (EXP-05). */
function commitHash(): string {
    try {
        return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
            .toString()
            .trim();
    } catch {
        return 'unknown';
    }
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
};

/**
 * Lets `npm run dev` show the guide at /docs/. It serves the files `npm run docs` wrote to
 * dist/docs/ (Vite does not build them); run that first, or use `npm run docs:serve`, which also
 * rebuilds when a guide file changes.
 */
function serveBuiltDocs(): Plugin {
    const mime: Record<string, string> = {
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
    const docsDir = resolve(fileURLToPath(new URL('./dist/docs', import.meta.url)));
    return {
        name: 'serve-built-docs',
        configureServer(server) {
            server.middlewares.use('/docs', (req, res) => {
                let rel = decodeURIComponent((req.url ?? '/').split('?')[0]!).replace(/^\//, '');
                if (rel === '' || rel.endsWith('/')) rel += 'index.html';
                const file = normalize(join(docsDir, rel));
                if (
                    !file.startsWith(docsDir + sep) ||
                    !existsSync(file) ||
                    statSync(file).isDirectory()
                ) {
                    // Without a built guide every /docs/ address is a dead end (the app's own page
                    // would be served instead), so say what to run. With one, a missing page is
                    // an ordinary 404.
                    res.statusCode = 404;
                    res.setHeader('content-type', 'text/plain; charset=utf-8');
                    res.end(
                        existsSync(join(docsDir, 'index.html'))
                            ? 'No such guide page.'
                            : 'The guide is not built yet. Run npm run docs, then reload.'
                    );
                    return;
                }
                res.setHeader('content-type', mime[extname(file)] ?? 'application/octet-stream');
                res.end(readFileSync(file));
            });
        },
    };
}

export default defineConfig({
    plugins: [serveBuiltDocs()],
    // The site lives at the subdomain root (traffic.seagers.co.za), so assets use absolute paths.
    base: '/',
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
        __APP_COMMIT__: JSON.stringify(commitHash()),
        // The day of the build (UTC), shown in the footer.
        __APP_BUILT__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    },
    server: {
        // Agents edit copies of the app in git worktrees under .claude/. Without this, the dev server
        // reloads the page whenever one of them saves index.html.
        watch: { ignored: ['**/.claude/**'] },
    },
    build: {
        outDir: 'dist',
        sourcemap: false,
    },
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        // The 10-minute simulation tests take 2 to 6 s alone. Every simulation test is
        // deterministic (seeded, simulated time), so the timeout is only a guard against a hang,
        // never a speed check. It has to leave room for a loaded machine: with 22 CPU hogs running
        // beside the suite, 18 tests took more than 20 s (BUG-15), and other agents often run
        // their own suites at the same time.
        testTimeout: 60000,
        // Other agents work in git worktrees under .claude/; their tests are not ours.
        exclude: [...configDefaults.exclude, '.claude/**'],
        coverage: {
            // No threshold yet; coverage output is not tracked.
            reportsDirectory: 'coverage',
        },
    },
});
