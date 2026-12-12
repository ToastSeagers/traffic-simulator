#!/usr/bin/env node
/**
 * Deploy the static build in dist/ to https://traffic.seagers.co.za over FTP(S) (OPS-02).
 * Adapted from the main site's scripts/deploy.js. Background and the server facts: docs/hosting.md.
 *
 * Only changed files are uploaded. A manifest of file hashes is kept on the server
 * (.deploy-manifest.json) and compared with the local build.
 *
 * Usage:
 *   npm run deploy:dry              build, then list every file a first deploy would upload.
 *                                   Never connects to the server and needs no credentials.
 *   npm run deploy:dry -- --remote  also connect (read-only) to compare with what is on the server
 *   npm run deploy                  tests and type check, build, upload what changed, smoke test
 *   npm run deploy -- --no-build    use the existing dist/ (version.json is still rewritten)
 *   npm run deploy -- --full        ignore the server manifest and upload everything
 *   npm run deploy -- --prune       also delete files this script uploaded before that are no
 *                                   longer in the build (it never touches files it did not upload)
 *   npm run deploy -- --allow-empty allow an empty remote folder (a brand-new site)
 *   npm run deploy -- --skip-checks skip `npm test` and `npm run typecheck`
 *   npm run deploy -- --allow-dirty allow uncommitted changes, or a HEAD that is not origin/main
 *
 * Hashed bundles in assets/ pile up over time. They are kept on purpose: a browser tab that is
 * already open may still need the previous bundle, and the page itself is revalidated on every
 * load, so new visitors always get the new one. Use --prune to clear old ones out.
 *
 * Settings come from .env.local (git-ignored). The dry run does not read it.
 *   FTP_HOST, FTP_USER, FTP_PASSWORD   required. FTP_HOST is the server's own name (see
 *                                      docs/hosting.md), so the TLS certificate matches.
 *                                      Use an FTP account limited to the subdomain's folder.
 *   FTP_REMOTE_DIR                     default /  (the account's home is the subdomain's folder)
 *   FTP_PORT                           default 21
 *   FTP_SECURE                         true (default, explicit FTPS) | implicit | false
 *
 * Upload order: assets/, other files, index.html, then .htaccess last, then the manifest.
 */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import {
    MANIFEST_NAME,
    checkRemoteFolder,
    diffManifests,
    entryBundle,
    formatSize,
    hashFile,
    listLocalFiles,
    normaliseRemoteDir,
    orderForUpload,
    remotePath,
} from './deploy-core.mjs';

const SITE = 'https://traffic.seagers.co.za';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const REMOTE = args.has('--remote');
const SKIP_BUILD = args.has('--no-build');
const SKIP_CHECKS = args.has('--skip-checks');
const ALLOW_DIRTY = args.has('--allow-dirty');
const PRUNE = args.has('--prune');
const FULL = args.has('--full');
const ALLOW_EMPTY = args.has('--allow-empty');

function fail(message) {
    console.error(`\nERROR: ${message}`);
    process.exit(1);
}

function run(command) {
    execSync(command, { cwd: ROOT, stdio: 'inherit' });
}

function capture(command) {
    return execSync(command, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
}

async function getConfig() {
    const { config } = await import('dotenv');
    config({ path: path.join(ROOT, '.env.local'), quiet: true });
    const missing = ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD'].filter((k) => !process.env[k]);
    if (missing.length) {
        fail(
            `Missing ${missing.join(', ')} in .env.local (names only, no values are shown). ` +
                'Copy .env.example to .env.local and fill it in. See the header of scripts/deploy.mjs.'
        );
    }
    const secureEnv = (process.env.FTP_SECURE || 'true').toLowerCase();
    const secure = secureEnv === 'implicit' ? 'implicit' : secureEnv !== 'false';
    return {
        host: process.env.FTP_HOST,
        user: process.env.FTP_USER,
        password: process.env.FTP_PASSWORD,
        port: Number(process.env.FTP_PORT || 21),
        secure,
        remoteDir: normaliseRemoteDir(process.env.FTP_REMOTE_DIR || '/'),
    };
}

function preflight() {
    if (DRY_RUN) {
        console.log(
            '\nDry run: tests, type check and git checks are skipped (a real deploy runs them).'
        );
        return;
    }
    if (!ALLOW_DIRTY) {
        if (capture('git status --porcelain')) {
            fail('There are uncommitted changes. Commit them first, or pass --allow-dirty.');
        }
        try {
            run('git fetch origin main --quiet');
        } catch {
            fail('Could not run "git fetch origin main". Fix that, or pass --allow-dirty.');
        }
        if (capture('git rev-parse HEAD') !== capture('git rev-parse origin/main')) {
            fail(
                'HEAD is not the same as origin/main. A deploy must be reproducible from a pushed ' +
                    'commit on main. Switch to main and pull, or pass --allow-dirty.'
            );
        }
    }
    if (!SKIP_CHECKS) {
        console.log('\nRunning tests and the type check...');
        run('npm test');
        run('npm run typecheck');
    }
}

function writeVersionStamp() {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    let commit = 'unknown';
    try {
        commit = capture('git rev-parse --short HEAD');
    } catch {
        // not a git checkout
    }
    // No build time here: it would change the file's hash and force an upload on every deploy.
    const stamp = { commit, version: pkg.version };
    writeFileSync(path.join(DIST, 'version.json'), JSON.stringify(stamp) + '\n');
    return stamp;
}

async function readRemoteManifest(client, remoteDir) {
    const tmp = path.join(tmpdir(), `traffic-manifest-${process.pid}.json`);
    try {
        await client.downloadTo(tmp, remotePath(remoteDir, MANIFEST_NAME));
        return JSON.parse(readFileSync(tmp, 'utf8'));
    } catch {
        return null;
    } finally {
        rmSync(tmp, { force: true });
    }
}

function printPlan(localFiles, toUpload, removed, sizeOf, note) {
    const bytes = toUpload.reduce((t, rel) => t + sizeOf(rel), 0);
    console.log(`\n${localFiles.length} files in the build`);
    console.log(`  ${toUpload.length} to upload (${formatSize(bytes)})`);
    console.log(
        `  ${removed.length} no longer in the build` +
            (removed.length
                ? PRUNE
                    ? ' (will be deleted)'
                    : ' (left on the server, use --prune)'
                : '')
    );
    if (note) console.log(`  ${note}`);
    if (toUpload.length) {
        console.log('\nWould upload, in this order:');
        for (const rel of orderForUpload(toUpload))
            console.log(`  ${rel} (${formatSize(sizeOf(rel))})`);
    }
    if (removed.length && PRUNE)
        console.log('\nWould delete:\n' + removed.map((f) => `  ${f}`).join('\n'));
}

async function smokeTest(stamp) {
    console.log('\nSmoke test: waiting for the new version to show on the live site...');
    const bundle = entryBundle(readFileSync(path.join(DIST, 'index.html'), 'utf8'));
    const deadline = Date.now() + 30_000;
    let problem;
    do {
        try {
            const home = await fetch(`${SITE}/`, { cache: 'no-store' });
            if (home.status >= 500) {
                problem = `the home page returned ${home.status}. A bad .htaccess is the usual cause: delete the remote .htaccess by FTP, then re-run "npm run deploy -- --full".`;
            } else if (home.status !== 200) {
                problem = `the home page returned ${home.status}`;
            } else if (bundle && !(await home.text()).includes(bundle)) {
                problem = `the page does not name the new bundle ${bundle} yet`;
            } else {
                const js = bundle ? await fetch(`${SITE}/${bundle}`, { cache: 'no-store' }) : null;
                const version = await fetch(`${SITE}/version.json`, { cache: 'no-store' });
                const live = version.ok ? await version.json() : null;
                if (js && js.status !== 200) problem = `${bundle} returned ${js.status}`;
                else if (live?.commit !== stamp.commit)
                    problem = `/version.json says ${live?.commit ?? `status ${version.status}`}, expected ${stamp.commit}`;
                else problem = '';
            }
        } catch (err) {
            problem = `request failed: ${err.message}`;
        }
        if (!problem) break;
        await sleep(3000);
    } while (Date.now() < deadline);
    if (problem) {
        console.error(`\nSmoke test FAILED: ${problem}`);
        return false;
    }
    console.log(`  OK: ${SITE}/ serves commit ${stamp.commit}`);
    console.log('\nHeader and cache checks (npm run check:live):');
    // Loaded here so deploy.mjs works before check-live.mjs exists (it arrives with OPS-03).
    const { report, runChecks } = await import('./check-live.mjs');
    return report(await runChecks(SITE));
}

async function main() {
    console.log(
        'Traffic Simulator deploy' + (DRY_RUN ? ' (dry run, nothing will be changed)' : '')
    );
    preflight();

    if (!SKIP_BUILD) {
        console.log('\nBuilding...');
        run('npm run build');
    }
    if (!existsSync(path.join(DIST, 'index.html')))
        fail('No build found in dist/. Run "npm run build" first.');
    const stamp = writeVersionStamp();
    console.log(`Version stamp: commit ${stamp.commit}, version ${stamp.version}`);

    const localFiles = listLocalFiles(DIST);
    const local = {};
    for (const rel of localFiles) local[rel] = hashFile(path.join(DIST, rel));
    const sizeOf = (rel) => statSync(path.join(DIST, rel)).size;

    if (DRY_RUN && !REMOTE) {
        const { toUpload, removed } = diffManifests(local, {});
        printPlan(
            localFiles,
            toUpload,
            removed,
            sizeOf,
            'Offline dry run: not connected, so this is what a first deploy (no manifest on the server) would upload. Add --remote to compare with the server.'
        );
        console.log('\nDry run complete. Nothing was uploaded or changed.');
        return;
    }

    const config = await getConfig();
    const { Client } = await import('basic-ftp');
    const client = new Client(60_000);
    try {
        if (config.secure === false) {
            console.warn(
                '\nWARNING: FTP_SECURE=false, so the password and files travel unencrypted.'
            );
        }
        console.log(`\nConnecting to ${config.host}:${config.port} as ${config.user}...`);
        await client.access({
            host: config.host,
            port: config.port,
            user: config.user,
            password: config.password,
            secure: config.secure,
        });
        console.log(`  Connected. Remote folder: ${config.remoteDir}`);

        let entries;
        try {
            entries = await client.list(config.remoteDir);
        } catch {
            fail(
                `Remote folder ${config.remoteDir} does not exist or cannot be read. Check FTP_REMOTE_DIR. ` +
                    'An FTP account limited to the subdomain folder opens straight into it: use FTP_REMOTE_DIR=/'
            );
        }
        const names = entries.map((e) => e.name);
        const problems = checkRemoteFolder(names, { allowEmpty: ALLOW_EMPTY });
        console.log(
            `  It holds ${names.length} item(s): ${names.slice(0, 15).join(', ')}${names.length > 15 ? ', ...' : ''}`
        );
        if (problems.length) {
            fail(
                `Refusing to deploy into ${config.remoteDir}:\n  - ${problems.join('\n  - ')}\n` +
                    'Check FTP_REMOTE_DIR and which folder the FTP account opens into (docs/hosting.md).'
            );
        }

        const remoteManifest = FULL ? null : await readRemoteManifest(client, config.remoteDir);
        const previous = remoteManifest?.files ?? {};
        if (!remoteManifest && !FULL)
            console.log('  No deploy manifest on the server, so every file will be uploaded.');
        const { toUpload, removed } = diffManifests(local, previous);
        printPlan(localFiles, toUpload, removed, sizeOf);

        if (DRY_RUN) {
            console.log('\nDry run complete. Nothing was uploaded or changed.');
            return;
        }

        const ordered = orderForUpload(toUpload);
        const madeDirs = new Set();
        let done = 0;
        for (const rel of ordered) {
            const dir = path.posix.dirname(rel);
            if (dir !== '.' && !madeDirs.has(dir)) {
                await client.ensureDir(remotePath(config.remoteDir, dir));
                madeDirs.add(dir);
            }
            await client.uploadFrom(path.join(DIST, rel), remotePath(config.remoteDir, rel));
            done++;
            process.stdout.write(
                `\r  Uploaded ${done}/${ordered.length}: ${rel}`.padEnd(100).slice(0, 100)
            );
        }
        if (ordered.length) process.stdout.write('\n');

        const kept = {};
        if (PRUNE) {
            for (const rel of removed) {
                try {
                    await client.remove(remotePath(config.remoteDir, rel));
                    console.log(`  Deleted ${rel}`);
                } catch (err) {
                    console.warn(`  Could not delete ${rel}: ${err.message}`);
                }
            }
        } else {
            // Keep tracking files left behind, so a later --prune can still remove them.
            for (const rel of removed) kept[rel] = previous[rel];
        }

        // Written last: if anything above failed, the next deploy retries it.
        const tmp = path.join(tmpdir(), `traffic-manifest-out-${process.pid}.json`);
        writeFileSync(
            tmp,
            JSON.stringify({ deployedAt: new Date().toISOString(), files: { ...kept, ...local } })
        );
        await client.uploadFrom(tmp, remotePath(config.remoteDir, MANIFEST_NAME));
        rmSync(tmp, { force: true });
        console.log(`\nDeployed ${toUpload.length} file(s) to ${config.host}${config.remoteDir}`);
    } finally {
        client.close();
    }

    if (!(await smokeTest(stamp))) {
        process.exit(1);
    }
}

main().catch((err) => {
    const message = err.message || String(err);
    if (/does not match certificate's altnames/.test(message)) {
        fail(
            `${message}\n  Shared hosting presents the server's own certificate, not one for your domain. ` +
                'Set FTP_HOST to the server name (see docs/hosting.md) in .env.local.'
        );
    }
    if (/SSL|TLS|handshake/i.test(message)) {
        fail(
            `${message}\n  The secure connection failed. The script does not fall back to plain FTP.`
        );
    }
    fail(message);
});
