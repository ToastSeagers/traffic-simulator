/**
 * `node scripts/hospital-bend-study.mjs [mode]` (ADV-08): bundles scripts/hospital-bend-study.ts with
 * Vite, as scripts/core18-gap-acceptance.mjs does, and runs it in Node. See docs/case-studies/hospital-bend.md.
 */
import { build } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = fileURLToPath(new URL('../node_modules/.cache/hospital-bend/', import.meta.url));
mkdirSync(outDir, { recursive: true });

await build({
    root,
    logLevel: 'error',
    configFile: false,
    build: {
        ssr: 'scripts/hospital-bend-study.ts',
        outDir,
        emptyOutDir: true,
        minify: false,
        rollupOptions: { output: { entryFileNames: 'study.mjs', format: 'es' } },
    },
});

await import(pathToFileURL(`${outDir}study.mjs`).href);
