// The pure parts of scripts/deploy.mjs: hashing, manifest diffing, exclusions, upload order and
// the remote-folder safety check. No network and no process exit here, so tests/scripts/ can
// cover them. Types are in deploy-core.d.mts.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const MANIFEST_NAME = '.deploy-manifest.json';

/** Files that never go to the server. */
export const EXCLUDE = [/\.map$/, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/];

/** Names that mean the remote folder is the main site or some other site, never this app. */
export const FORBIDDEN_REMOTE_NAMES = ['_next', 'wp-config.php', 'public_html', 'sitemap.xml'];

/** Entries the host puts in a folder that say nothing about what is served from it. */
const IGNORED_REMOTE_NAMES = new Set(['.', '..', '.ftpquota']);

export function isExcluded(rel) {
    return EXCLUDE.some((re) => re.test(rel));
}

/** SHA-256 of the bytes as they are on disk (never re-read as text, so line endings count). */
export function hashBytes(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

export function hashFile(file) {
    return hashBytes(readFileSync(file));
}

/** Every file under `dir`, as sorted POSIX paths relative to it, minus the exclusions. */
export function listLocalFiles(dir, base = dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...listLocalFiles(full, base));
        } else if (entry.isFile()) {
            const rel = path.relative(base, full).split(path.sep).join('/');
            if (!isExcluded(rel)) files.push(rel);
        }
    }
    return files.sort();
}

/** Remote paths are always POSIX, also when the script runs on Windows. */
export function remotePath(remoteDir, rel) {
    return remoteDir === '/' ? `/${rel}` : `${remoteDir}/${rel}`;
}

/** Turns the FTP_REMOTE_DIR setting into a clean absolute POSIX path. Empty means the root. */
export function normaliseRemoteDir(value) {
    let dir = (value ?? '').trim().replace(/\\/g, '/');
    if (!dir) return '/';
    if (!dir.startsWith('/')) dir = `/${dir}`;
    return dir.replace(/\/+$/, '') || '/';
}

/**
 * What a deploy would do. `local` and `previous` map a relative path to its hash; `previous` is
 * the manifest on the server (an empty object when there is none, or with --full).
 */
export function diffManifests(local, previous) {
    const toUpload = Object.keys(local)
        .filter((rel) => previous[rel] !== local[rel])
        .sort();
    const removed = Object.keys(previous)
        .filter((rel) => !(rel in local))
        .sort();
    return { toUpload, removed };
}

/**
 * Upload order for a Vite build: hashed bundles under assets/ first, then everything else,
 * then index.html (which points at the new bundles), and .htaccess last (a bad one takes the
 * whole site down, so nothing should depend on it being early).
 */
/**
 * The script bundle that index.html loads, as a path relative to the site root
 * (e.g. assets/index-AbC123.js), or null. The smoke test looks for it on the live page:
 * lazily loaded panels are never named in index.html, so any other bundle would not do.
 */
export function entryBundle(html) {
    const m = /<script\b[^>]*\bsrc="\/?(assets\/[^"]+\.js)"/.exec(html);
    return m ? m[1] : null;
}

export function orderForUpload(files) {
    const rank = (rel) => {
        if (rel === '.htaccess') return 3;
        if (rel === 'index.html') return 2;
        if (rel.startsWith('assets/')) return 0;
        return 1;
    };
    return [...files].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Checks the names found in the remote folder before anything is uploaded. Returns the problems
 * found, as sentences; an empty list means go ahead.
 */
export function checkRemoteFolder(entryNames, { allowEmpty = false } = {}) {
    const names = entryNames.filter((n) => !IGNORED_REMOTE_NAMES.has(n));
    const problems = [];
    const forbidden = FORBIDDEN_REMOTE_NAMES.filter((n) => names.includes(n));
    if (forbidden.length) {
        problems.push(
            `This folder contains ${forbidden.join(', ')}, which means it is the main site or ` +
                `another site, not the traffic simulator.`
        );
    }
    if (!names.length) {
        if (!allowEmpty) {
            problems.push(
                'This folder is empty, so it is probably not the web root of the subdomain. ' +
                    'For a brand-new empty site, rerun with --allow-empty.'
            );
        }
    } else if (!names.includes('index.html') && !names.includes('assets') && !forbidden.length) {
        if (!allowEmpty) {
            problems.push(
                'This folder is not empty but has neither index.html nor assets/, so it does not ' +
                    'look like the traffic simulator. Rerun with --allow-empty only if you are sure.'
            );
        }
    }
    return problems;
}

export function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
