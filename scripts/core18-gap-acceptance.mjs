/**
 * `node scripts/core18-gap-acceptance.mjs` (CORE-18): bundles scripts/core18-gap-acceptance.ts with
 * Vite, as `npm run bench` does, so the TypeScript in src/sim runs in plain Node. Options after the
 * file name go through: `--runs 10`, `--quick` (3 runs, 2 flows), `--only baseline,tc-1.8`.
 * See docs/review/core-18-gap-acceptance.md.
 */
import { build } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = fileURLToPath(new URL('../node_modules/.cache/core18/', import.meta.url));
mkdirSync(outDir, { recursive: true });

await build({
    root,
    logLevel: 'error',
    configFile: false,
    build: {
        ssr: 'scripts/core18-gap-acceptance.ts',
        outDir,
        emptyOutDir: true,
        minify: false,
        rollupOptions: { output: { entryFileNames: 'core18.mjs', format: 'es' } },
    },
});

await import(pathToFileURL(`${outDir}core18.mjs`).href);
