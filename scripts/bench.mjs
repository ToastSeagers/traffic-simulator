/**
 * `npm run bench` (CORE-12): bundles scripts/bench.ts with Vite (so the TypeScript in src/sim runs
 * in plain Node, with no extra dependency) and runs it. Pass options through: `npm run bench -- --runs 3`.
 */
import { build } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = fileURLToPath(new URL('../node_modules/.cache/bench/', import.meta.url));
mkdirSync(outDir, { recursive: true });

await build({
    root,
    logLevel: 'error',
    configFile: false,
    build: {
        ssr: 'scripts/bench.ts',
        outDir,
        emptyOutDir: true,
        minify: false,
        rollupOptions: { output: { entryFileNames: 'bench.mjs', format: 'es' } },
    },
});

await import(pathToFileURL(`${outDir}bench.mjs`).href);
