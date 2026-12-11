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
