# 01 - Live site vs local repo

Checked 10 Dec 2026. Local clone at HEAD 6bd969f (28 Apr 2026), working tree clean. Nothing in the repo was modified except this file.
Scratch copies: live files in scratchpad `live-traffic\`, build in scratchpad `repo-build\` (copy without .git).

## Verdict (observed)
The live site is a byte-for-byte match of a fresh `npm install && npm run build` of the repo.

- Built JS `/assets/index-CpZp2Civ.js` (29,920 bytes) is identical (cmp) to the live file, same Vite content hash.
- Built CSS `/assets/index-CwlPnJsN.css` (4,070 bytes) is identical to the live file, same hash.
- Built `index.html` is identical to the live one (line-for-line, ignoring CRLF; live is 7,480 bytes, local build 7,627 because of CRLF line endings on Windows).
- Because the bundles match exactly, there are no strings, functions or UI labels live that are absent from src/ or vice versa. No un-pushed work is implied.
- Vite 5.4.21 built it (package.json says ^5.2.0; lockfile used by npm install).

## One difference: README.md
- `https://traffic.seagers.co.za/README.md` exists (200, 5,076 bytes, Last-Modified 28 Apr 2026 10:38:51 GMT). The app fetches `./README.md` for the "Read Me / Help" modal (src/ui.js:487).
- The live README lacks a "How to Run the Project" section (8 lines, about running via a local web server / Live Server) that is in the repo's `public/README.md` and root `README.md` (the two are identical).
- Timing: live README uploaded 10:38:51 UTC, the repo commit "updated notes" is 12:39 +0200 (= 10:39 UTC). So the section was probably added/edited just after upload. Guess, not verified.
- Note: that section is developer-oriented and would appear in the in-app help modal after a redeploy. Both versions have an empty "## Getting Started" heading.
- Other live assets are not in the repo's public/: `traffic_map.json`, `test.json` and `index.css` are repo-only files and return 404 live (expected, they are not part of the build).

## External resources loaded
- Leaflet CSS and JS 1.9.4 from unpkg.com, both with SRI `integrity` hashes and `crossorigin`. Leaflet JS is a plain `<script>` loaded after the module bundle tag in source order (module scripts are deferred, so Leaflet is ready first).
- OpenStreetMap raster tiles `https://{s}.tile.openstreetmap.org/...` (src/map.js:18), attribution is just "© OpenStreetMap".
- No http:// (mixed content) URLs found in index.html or the JS bundle.
- Outbound links: github.com/ToastSeagers/traffic-simulator and seagers.co.za/projects/traffic-simulator/.

## Asset check (HTTP)
- `/` 200, `/assets/index-CpZp2Civ.js` 200, `/assets/index-CwlPnJsN.css` 200, `/README.md` 200. All referenced local assets resolve. (unpkg URLs not fetched here; they are the pinned 1.9.4 files.)
- 404 (Apache default HTML page) for `/favicon.ico`, `/favicon.svg`, `/vite.svg`, `/nonexistent`. There is no favicon, so browsers will log a 404 for /favicon.ico (console noise only).
- http:// requests to the site return 200 directly, not a redirect to https (`curl http://traffic.seagers.co.za/` gave 200 with no Location). HTTPS works. No HSTS header seen. So plain HTTP is served rather than upgraded. Caveat: checked from curl only.

## Headers
- `Server: BitNinja-WafPro`, `Accept-Ranges: bytes`, `Alt-Svc: h3=":443"` (HTTP/3 advertised), `Vary: Accept-Encoding`.
- Compression: gzip is applied when the client sends Accept-Encoding (JS confirmed `Content-Encoding: gzip`). Content-Type `application/javascript` for the JS.
- Caching: no `Cache-Control`, `Expires` or `ETag` headers seen on `/` or the JS; only `Last-Modified: Tue, 28 Apr 2026 10:35:46 GMT` (so heuristic caching only). The hashed `/assets/` files could safely have long-lived immutable caching but do not.
- No security headers seen (no HSTS, X-Frame-Options, nosniff, CSP).

## Hosting (observed vs guess)
- Observed: BitNinja WAF in front (a server-security product common on shared/VPS hosting), Apache-style 404 pages (`text/html; charset=iso-8859-1`), Last-Modified identical on index.html and the JS (single upload on 28 Apr 2026 ~10:35 UTC).
- Guess: same 1-grid shared hosting as seagers.co.za, with the Vite `dist/` contents FTP-uploaded manually to a subdomain folder (no CI/deploy script in the repo). The repo has no deploy script and no `.htaccess`.

## Notable problems / suggestions
1. Live README missing the "How to Run" section present in the repo (minor; arguably the section should not be in the user-facing help at all).
2. No http->https redirect and no HSTS on the subdomain.
3. No cache headers on hashed assets; no favicon (404).
4. Leaflet loaded from unpkg CDN (SRI-protected, fine, but a third-party dependency; unpkg has had outages).
5. `npm install` reported audit issues (not triaged here; devDependency vite only).
