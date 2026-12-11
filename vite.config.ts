import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
    // The site lives at the subdomain root (traffic.seagers.co.za), so assets use absolute paths.
    base: '/',
    build: {
        outDir: 'dist',
        sourcemap: false,
    },
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        // Other agents work in git worktrees under .claude/; their tests are not ours.
        exclude: [...configDefaults.exclude, '.claude/**'],
        coverage: {
            // No threshold yet; coverage output is not tracked.
            reportsDirectory: 'coverage',
        },
    },
});
