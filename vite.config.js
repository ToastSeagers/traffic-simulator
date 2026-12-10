import { defineConfig } from 'vite';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.js'],
        coverage: {
            // No threshold yet; coverage output is not tracked.
            reportsDirectory: 'coverage',
        },
    },
});
