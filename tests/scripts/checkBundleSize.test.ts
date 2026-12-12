import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkBundleSize, LIMIT_BYTES } from '../../scripts/check-bundle-size.mjs';

const dirs: string[] = [];
function build(bundleBytes: number, html?: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'bundle-size-'));
    dirs.push(dir);
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'assets', 'index-abc.js'), 'x'.repeat(bundleBytes));
    writeFileSync(
        path.join(dir, 'index.html'),
        html ?? '<script type="module" crossorigin src="/assets/index-abc.js"></script>'
    );
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('checkBundleSize', () => {
    it('passes a bundle under the limit and one exactly at it', () => {
        expect(checkBundleSize(build(1000)).ok).toBe(true);
        expect(checkBundleSize(build(LIMIT_BYTES)).ok).toBe(true);
    });

    it('fails a bundle one byte over', () => {
        const result = checkBundleSize(build(LIMIT_BYTES + 1));
        expect(result.ok).toBe(false);
        expect(result.bytes).toBe(LIMIT_BYTES + 1);
        expect(result.file).toBe('assets/index-abc.js');
    });

    it('fails when there is no build or no script', () => {
        expect(checkBundleSize(path.join(tmpdir(), 'no-such-dist-folder')).ok).toBe(false);
        expect(checkBundleSize(build(10, '<html></html>')).ok).toBe(false);
    });
});
