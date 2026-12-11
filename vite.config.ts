import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, configDefaults } from 'vitest/config';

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

export default defineConfig({
    // The site lives at the subdomain root (traffic.seagers.co.za), so assets use absolute paths.
    base: '/',
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
        __APP_COMMIT__: JSON.stringify(commitHash()),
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
        // The 10-minute simulation tests take 2 to 3 s alone and hit the 5 s default when 60+ test
        // files run at once (seen on CORE-14 with and without the change).
        testTimeout: 20000,
        // Other agents work in git worktrees under .claude/; their tests are not ours.
        exclude: [...configDefaults.exclude, '.claude/**'],
        coverage: {
            // No threshold yet; coverage output is not tracked.
            reportsDirectory: 'coverage',
        },
    },
});
