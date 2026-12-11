import { createRequire } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';
import eslintConfigPrettier from 'eslint-config-prettier';

// typescript-eslint needs the TypeScript JavaScript API, which TypeScript 7 (the native
// compiler we use for `tsc`) does not ship. Point its `require('typescript')` at the
// TypeScript 6 compatibility package instead. This only affects the ESLint process.
const require = createRequire(import.meta.url);
const Module = require('node:module');
const originalResolve = Module._resolveFilename;
const typescript6 = require.resolve('@typescript/typescript6');
Module._resolveFilename = function (request, ...rest) {
    return originalResolve.call(this, request === 'typescript' ? typescript6 : request, ...rest);
};

const { default: tseslint } = await import('typescript-eslint');

export default tseslint.config(
    {
        ignores: [
            'dist/',
            'coverage/',
            'node_modules/',
            'public/',
            '.claude/',
            'docs/review/',
            'docs/handoff/tracker/',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['src/**/*.ts'],
        languageOptions: { globals: globals.browser },
    },
    {
        files: ['scripts/docs/assets/*.js'],
        languageOptions: { globals: globals.browser },
    },
    {
        files: ['tests/**/*.ts', 'vite.config.ts', 'scripts/**/*.{js,mjs,ts}', 'eslint.config.js'],
        languageOptions: { globals: globals.node },
    },
    // The simulation core (src/sim) must run in Node and in a Web Worker: no DOM, no Leaflet,
    // nothing from src/app, no clock and no Math.random (REPO-09). Time comes from the sim clock and
    // randomness from the seeded streams in rng.ts (CORE-03). tsconfig.sim.json enforces the same
    // boundary at compile time.
    {
        files: ['src/sim/**/*.ts'],
        rules: {
            'no-restricted-globals': [
                'error',
                ...[
                    'window',
                    'document',
                    'performance',
                    'localStorage',
                    'fetch',
                    'requestAnimationFrame',
                    'alert',
                ].map((name) => ({
                    name,
                    message: 'src/sim must not touch the browser. Pass what it needs in.',
                })),
            ],
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['**/app/**', '**/app'],
                            message: 'src/sim must not import from src/app.',
                        },
                        {
                            group: ['leaflet', 'leaflet/**'],
                            message: 'src/sim must not use Leaflet.',
                        },
                    ],
                },
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: "MemberExpression[object.name='Math'][property.name='random']",
                    message:
                        'Use the seeded streams in src/sim/rng.ts. Nothing in src/sim may call Math.random.',
                },
            ],
        },
    },
    eslintConfigPrettier
);
