import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
    checkRemoteFolder,
    diffManifests,
    entryBundle,
    hashBytes,
    hashFile,
    isExcluded,
    listLocalFiles,
    normaliseRemoteDir,
    orderForUpload,
    remotePath,
} from '../../scripts/deploy-core.mjs';

const dirs: string[] = [];
function tempDir(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'deploy-core-'));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('hashing', () => {
    it('hashes the bytes, so line endings count', () => {
        const dir = tempDir();
        writeFileSync(path.join(dir, 'a.txt'), 'one\r\ntwo\r\n');
        writeFileSync(path.join(dir, 'b.txt'), 'one\ntwo\n');
        expect(hashFile(path.join(dir, 'a.txt'))).toBe(hashBytes(Buffer.from('one\r\ntwo\r\n')));
        expect(hashFile(path.join(dir, 'a.txt'))).not.toBe(hashFile(path.join(dir, 'b.txt')));
    });

    it('gives the known SHA-256 for a known input', () => {
        expect(hashBytes(Buffer.from('abc'))).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
        );
    });
});

describe('exclusions and listing', () => {
    it('excludes source maps and operating-system litter', () => {
        expect(isExcluded('assets/index-abc.js.map')).toBe(true);
        expect(isExcluded('.DS_Store')).toBe(true);
        expect(isExcluded('examples/.DS_Store')).toBe(true);
        expect(isExcluded('Thumbs.db')).toBe(true);
        expect(isExcluded('assets/index-abc.js')).toBe(false);
        expect(isExcluded('.htaccess')).toBe(false);
    });

    it('lists files as sorted POSIX paths, dotfiles in, exclusions out', () => {
        const dir = tempDir();
        mkdirSync(path.join(dir, 'assets'));
        writeFileSync(path.join(dir, 'index.html'), 'x');
        writeFileSync(path.join(dir, '.htaccess'), 'x');
        writeFileSync(path.join(dir, 'assets', 'a.js'), 'x');
        writeFileSync(path.join(dir, 'assets', 'a.js.map'), 'x');
        writeFileSync(path.join(dir, 'Thumbs.db'), 'x');
        expect(listLocalFiles(dir)).toEqual(['.htaccess', 'assets/a.js', 'index.html']);
    });
});

describe('remote paths', () => {
    it('joins with forward slashes', () => {
        expect(remotePath('/', 'assets/a.js')).toBe('/assets/a.js');
        expect(remotePath('/traffic', 'assets/a.js')).toBe('/traffic/assets/a.js');
    });

    it('cleans the FTP_REMOTE_DIR setting', () => {
        expect(normaliseRemoteDir(undefined)).toBe('/');
        expect(normaliseRemoteDir('')).toBe('/');
        expect(normaliseRemoteDir('traffic/')).toBe('/traffic');
        expect(normaliseRemoteDir('\\traffic\\app\\')).toBe('/traffic/app');
        expect(normaliseRemoteDir('/')).toBe('/');
    });
});

describe('manifest diff', () => {
    it('uploads everything when the server has no manifest', () => {
        const { toUpload, removed } = diffManifests({ 'b.js': '2', 'a.js': '1' }, {});
        expect(toUpload).toEqual(['a.js', 'b.js']);
        expect(removed).toEqual([]);
    });

    it('uploads only new and changed files and reports the ones that left the build', () => {
        const local = { 'same.js': '1', 'changed.js': '2b', 'new.js': '3' };
        const previous = { 'same.js': '1', 'changed.js': '2a', 'gone.js': '4' };
        const { toUpload, removed } = diffManifests(local, previous);
        expect(toUpload).toEqual(['changed.js', 'new.js']);
        expect(removed).toEqual(['gone.js']);
    });

    it('uploads nothing when nothing changed', () => {
        const same = { 'a.js': '1' };
        expect(diffManifests(same, { ...same }).toUpload).toEqual([]);
    });
});

describe('upload order', () => {
    it('puts assets first, index.html next to last and .htaccess last', () => {
        const ordered = orderForUpload([
            '.htaccess',
            'index.html',
            'help.md',
            'assets/b.js',
            'version.json',
            'assets/a.css',
        ]);
        expect(ordered).toEqual([
            'assets/a.css',
            'assets/b.js',
            'help.md',
            'version.json',
            'index.html',
            '.htaccess',
        ]);
    });
});

describe('remote folder safety check', () => {
    it('accepts the folder of an earlier deploy', () => {
        expect(checkRemoteFolder(['.', '..', 'index.html', 'assets', '.htaccess'])).toEqual([]);
        expect(checkRemoteFolder(['assets'])).toEqual([]);
    });

    it.each(['_next', 'wp-config.php', 'public_html', 'sitemap.xml'])(
        'refuses a folder that holds %s',
        (name) => {
            const problems = checkRemoteFolder(['index.html', 'assets', name]);
            expect(problems.length).toBeGreaterThan(0);
            expect(problems.join(' ')).toContain(name);
        }
    );

    it('refuses even with --allow-empty when it looks like the main site', () => {
        expect(checkRemoteFolder(['_next', 'index.html'], { allowEmpty: true })).toHaveLength(1);
    });

    it('refuses an empty folder unless --allow-empty', () => {
        expect(checkRemoteFolder(['.', '..', '.ftpquota'])).toHaveLength(1);
        expect(checkRemoteFolder([], { allowEmpty: true })).toEqual([]);
    });

    it('refuses a non-empty folder with neither index.html nor assets/', () => {
        expect(checkRemoteFolder(['cgi-bin', 'photos'])).toHaveLength(1);
        expect(checkRemoteFolder(['cgi-bin'], { allowEmpty: true })).toEqual([]);
    });
});

describe('entryBundle', () => {
    it('finds the script the page loads, not a lazily loaded panel', () => {
        const html =
            '<link rel="stylesheet" href="/assets/index-aV.css">' +
            '<script type="module" crossorigin src="/assets/index-Cd0Aawv8.js"></script>';
        expect(entryBundle(html)).toBe('assets/index-Cd0Aawv8.js');
    });
    it('returns null when the page loads no bundle', () => {
        expect(entryBundle('<p>No scripts</p>')).toBeNull();
    });
});
