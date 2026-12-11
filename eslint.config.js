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
        files: ['tests/**/*.ts', 'vite.config.ts', 'scripts/**/*.{js,mjs,ts}', 'eslint.config.js'],
        languageOptions: { globals: globals.node },
    },
    eslintConfigPrettier
);
