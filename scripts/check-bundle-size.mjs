// Fails when the entry bundle (the script index.html loads) is over the limit (OPS-07).
// Run after `npm run build`: `npm run check:bundle`. Reads dist/ only, no network.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { entryBundle } from './deploy-core.mjs';

/** The most bytes the entry bundle may have. Vite warns at 500 kB (500,000 bytes). */
export const LIMIT_BYTES = 500000;

/**
 * Checks the entry bundle named in `<distDir>/index.html`. Returns { ok, file, bytes, limit,
 * message }; never throws for a missing build, it reports it as a failure.
 */
export function checkBundleSize(distDir, limit = LIMIT_BYTES) {
    let html;
    try {
        html = readFileSync(path.join(distDir, 'index.html'), 'utf8');
    } catch {
        return {
            ok: false,
            file: null,
            bytes: 0,
            limit,
            message: `No ${distDir}/index.html: run npm run build first.`,
        };
    }
    const file = entryBundle(html);
    if (!file) {
        return {
            ok: false,
            file: null,
            bytes: 0,
            limit,
            message: 'index.html names no script bundle.',
        };
    }
    let bytes;
    try {
        bytes = statSync(path.join(distDir, file)).size;
    } catch {
        return {
            ok: false,
            file,
            bytes: 0,
            limit,
            message: `${file} is named in index.html but missing.`,
        };
    }
    const ok = bytes <= limit;
    const message = `${file} is ${bytes.toLocaleString('en-ZA')} bytes, limit ${limit.toLocaleString('en-ZA')}${ok ? '' : ': too big. Move code that is not needed to draw or edit the map into a lazily loaded chunk with import().'}`;
    return { ok, file, bytes, limit, message };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const result = checkBundleSize(path.join(root, 'dist'));
    console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${result.message}`);
    process.exit(result.ok ? 0 : 1);
}
