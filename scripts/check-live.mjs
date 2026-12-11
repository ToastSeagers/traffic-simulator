#!/usr/bin/env node
/**
 * Checks that https://traffic.seagers.co.za is served the way public/.htaccess says it should be
 * (OPS-03): HTTPS redirect, security headers, cache headers and the hidden deploy manifest.
 * It only makes HTTP GET requests to the public site. No credentials, nothing is changed.
 *
 * Usage: npm run check:live        (exits 1 if any check fails)
 * Also run at the end of `npm run deploy`. See docs/hosting.md.
 */

import { pathToFileURL } from 'node:url';

export const SITE = 'https://traffic.seagers.co.za';

async function get(url, init = {}) {
    return fetch(url, { redirect: 'manual', ...init });
}

function check(name, ok, detail) {
    return { name, ok, detail };
}

/** Runs every check against `site` (https origin, no trailing slash). Returns one result each. */
export async function runChecks(site = SITE) {
    const host = new URL(site).host;
    const results = [];
    const safe = async (name, fn) => {
        try {
            results.push(...(await fn()));
        } catch (err) {
            results.push(check(name, false, `request failed: ${err.message}`));
        }
    };

    await safe('http redirect', async () => {
        const res = await get(`http://${host}/`);
        const location = res.headers.get('location') ?? '';
        return [
            check(
                'http:// redirects to https:// (301)',
                res.status === 301 && location.startsWith(`https://${host}`),
                `status ${res.status}${location ? `, location ${location}` : ''}`
            ),
        ];
    });

    let html = '';
    await safe('home page', async () => {
        const res = await get(`${site}/`);
        html = await res.text();
        const h = res.headers;
        const cache = h.get('cache-control') ?? '';
        return [
            check('/ returns 200', res.status === 200, `status ${res.status}`),
            check(
                'strict-transport-security',
                /max-age=\d+/.test(h.get('strict-transport-security') ?? ''),
                h.get('strict-transport-security') ?? 'missing'
            ),
            check(
                'x-content-type-options: nosniff',
                (h.get('x-content-type-options') ?? '').toLowerCase() === 'nosniff',
                h.get('x-content-type-options') ?? 'missing'
            ),
            check(
                'x-frame-options',
                Boolean(h.get('x-frame-options')),
                h.get('x-frame-options') ?? 'missing'
            ),
            check(
                'referrer-policy',
                Boolean(h.get('referrer-policy')),
                h.get('referrer-policy') ?? 'missing'
            ),
            check(
                'permissions-policy',
                Boolean(h.get('permissions-policy')),
                h.get('permissions-policy') ?? 'missing'
            ),
            check('/ cache-control has max-age=0', /max-age=0/.test(cache), cache || 'missing'),
        ];
    });

    await safe('bundle', async () => {
        const match = html.match(/\/assets\/[^"']+\.js/);
        if (!match)
            return [check('main bundle named in the page', false, 'no /assets/*.js in the HTML')];
        const res = await get(`${site}${match[0]}`);
        const cache = res.headers.get('cache-control') ?? '';
        return [
            check(
                `${match[0]} is cached for a year, immutable`,
                res.status === 200 && /max-age=31536000/.test(cache) && /immutable/.test(cache),
                `status ${res.status}, ${cache || 'no cache-control'}`
            ),
        ];
    });

    await safe('help', async () => {
        const res = await get(`${site}/help.md`);
        const cache = res.headers.get('cache-control') ?? '';
        return [
            check(
                '/help.md is revalidated (max-age=0)',
                res.status === 200 && /max-age=0/.test(cache),
                `status ${res.status}, ${cache || 'no cache-control'}`
            ),
        ];
    });

    await safe('favicon', async () => {
        const res = await get(`${site}/favicon.ico`);
        return [check('/favicon.ico returns 200', res.status === 200, `status ${res.status}`)];
    });

    await safe('manifest', async () => {
        const res = await get(`${site}/.deploy-manifest.json`);
        return [
            check(
                '/.deploy-manifest.json is hidden (403 or 404)',
                res.status === 403 || res.status === 404,
                `status ${res.status}`
            ),
        ];
    });

    return results;
}

/** Prints one line per check. Returns true when all passed. */
export function report(results, log = console.log) {
    for (const r of results) log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name} (${r.detail})`);
    const failed = results.filter((r) => !r.ok).length;
    log(
        failed
            ? `\n${failed} of ${results.length} checks failed.`
            : `\nAll ${results.length} checks passed.`
    );
    return failed === 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    console.log(`Checking ${SITE} ...\n`);
    const ok = report(await runChecks());
    process.exit(ok ? 0 : 1);
}
