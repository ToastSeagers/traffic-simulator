# Hosting: how traffic.seagers.co.za is served

Written for OPS-01. It records what can be seen from outside (checked on 12 December 2026, before and after the first deploy), what only Toast can read in the 1-grid control panel (still to fill in), and what the deploy script and `.htaccess` therefore do. **Never put a password, token or full FTP login in this file.**

## What can be seen from outside

| Question | Answer |
|---|---|
| Where does `traffic.seagers.co.za` point? | An A record to `41.185.8.132` (no CNAME, no Cloudflare in front) |
| And `www.seagers.co.za`? | The same `41.185.8.132` (it is an alias of `seagers.co.za`). So the main site and the simulator are on **the same 1-grid server** |
| Who runs DNS? | The host: `ns1.hostserv.co.za` and `ns2.hostserv.co.za` (not Cloudflare) |
| Web server and WAF | `Server: BitNinja-WafPro` (the host's web application firewall), Apache-style 404 pages, HTTP/3 advertised (`Alt-Svc: h3=":443"`), gzip on |
| TLS certificate | Let's Encrypt (issuer `YR1`), valid **28 October 2026 to 26 January 2027**, covers `traffic.seagers.co.za` and `www.traffic.seagers.co.za`. TLS 1.3, trusted. Renewal is probably automatic (AutoSSL): see the checklist |
| Live app | Since 12 December 2026, the current build from `main`, deployed by `npm run deploy` (`/version.json` names the commit). Until then it was the April 2026 build (`assets/index-CpZp2Civ.js`) |
| `http://traffic.seagers.co.za/` | Redirects (301) to HTTPS, through `public/.htaccess`. Before the first deploy it answered 200 with no redirect |
| Headers on `/` and `/assets/*` | `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`; `/` is revalidated on every visit and hashed assets are cached for a year. `npm run check:live` checks all of these (12 of 12 passed after the first deploy). Before it there were none |
| `/.htaccess` | 403 (hidden, as it should be) |
| `/.deploy-manifest.json` | 403 (present and hidden by `.htaccess`) |
| `/help.md`, `/favicon.ico`, `/version.json` | 404 |
| `/README.md`, `/out.zip` | `README.md` still answers 200: an old copy the script never uploaded, so it will never prune it. Delete it once by FTP, or ignore it. `out.zip` (15 KB, April 2026) was removed by hand on 12 December 2026 |
| `/BingSiteAuth.xml` | 200. Bing Webmaster Tools' ownership file for `traffic.seagers.co.za`, uploaded by Toast on 12 December 2026. A copy is in `public/`, so every deploy keeps it: do not remove it, or Bing loses the verification |

To re-check: `nslookup traffic.seagers.co.za`, `nslookup -type=NS seagers.co.za`, `curl.exe -sI https://traffic.seagers.co.za/` and `npm run check:live`.

## What Toast must fill in from the 1-grid control panel

**To fill in by Toast.** Claude does not handle passwords, so none of this is guessed.

| Question | Answer |
|---|---|
| Document-root folder of `traffic.seagers.co.za`, and is it a separate folder from the main site's `public_html`? | _to fill in by Toast_ |
| FTP accounts, and the folder each opens into | A deploy-only account whose home is the subdomain's folder (created by Toast on 12 December 2026). The folder also holds the host's `.well-known`, `cgi-bin` and `.ftpquota`, which the deploy never touches |
| Is FTPS (explicit, port 21) on, and the server name to use as `FTP_HOST` | Yes. `FTP_HOST` must be **`srv32.hostserv.co.za`**: the server's certificate covers `*.hostserv.co.za` only, so `ftp.seagers.co.za` fails the certificate check (same server, `41.185.8.132`) |
| Does the panel have a "force HTTPS" toggle, and is it on? (The live behaviour says it is off.) | _to fill in by Toast_ |
| Apache and PHP versions shown | _to fill in by Toast_ |
| How the TLS certificate renews (AutoSSL or Let's Encrypt), and is the 26 January 2027 expiry going to renew by itself? | _to fill in by Toast_ |
| Is there a backup or restore feature for that folder? | _to fill in by Toast_ |

### Checklist for Toast, before the first deploy

1. Sign in to the 1-grid control panel and find the folder that `traffic.seagers.co.za` is served from. Note whether it sits beside `public_html` or inside it.
2. **Create a separate FTP account whose home folder is that subdomain folder and nothing else.** Then a wrong path cannot touch seagers.co.za, and the deploy uses `FTP_REMOTE_DIR=/`. Do not reuse the main site's account.
3. Check FTPS (explicit, port 21) is on, and copy the server name the panel shows for FTP.
4. Copy `.env.example` to `.env.local` (git-ignored) and fill in `FTP_HOST`, `FTP_USER` and `FTP_PASSWORD` yourself. Do not paste them into chat. Leave `FTP_REMOTE_DIR` empty or `/`.
5. Look for a force-HTTPS toggle and the certificate renewal setting, and fill in the table above.
6. Optional: add the site in Cloudflare Web Analytics (host `traffic.seagers.co.za`) and put the token in `.env.local` as `VITE_CF_BEACON_TOKEN`.
7. Run `npm run deploy:dry`, then tell Claude "go" for the first real deploy. It replaces the April app with the current one. (Done on 12 December 2026, see below.)

## The first deploy, 12 December 2026

- `.env.example` had been renamed to `.env.local` instead of copied; it was restored from git.
- `ftp.seagers.co.za` failed the certificate check, so `FTP_HOST` was changed to `srv32.hostserv.co.za` (above).
- The server's old `.htaccess` held only cPanel's PHP handler (`alt-php82`). The app uses no PHP, so the deploy replaced it. A copy is kept locally in `.deploy-backup/` (git-ignored, not committed).
- The first run stopped at file 67 of 109: the server closed the FTPS connection while uploading the empty `docs/img/.gitkeep`. The docs build now skips hidden files (PR 116). Because `index.html` and `.htaccess` go last, the April app kept working meanwhile.
- The second run uploaded all 108 files. Its smoke test then looked for a lazily loaded panel's bundle on the home page, which never names it, and reported a failure although the site was right. It now looks for the bundle `index.html` loads.
- Checked afterwards: `npm run check:live` 12 of 12, all 106 public files answer 200, and the Corridor example runs in the browser with three lights and no console errors.

## Decisions

- **Separate FTP account for the subdomain** (above), plus a deploy script that refuses any remote folder that looks like the main site (it holds `_next`, `wp-config.php`, `public_html` or `sitemap.xml`).
- **No probe upload.** The brief (OPS-01 part 3) asked for a throwaway `_ops-probe/` folder to learn which `.htaccess` directives this host allows. It is skipped: the main site's `.htaccess` already runs on this same server, so `public/.htaccess` uses only directives that file proves work. See the list of dropped directives in the comments of `public/.htaccess`.
- **No Cloudflare in front**, so no `cf-cache-status` checks are needed.

## What OPS-02 and OPS-03 therefore do

- **Remote folder:** `FTP_REMOTE_DIR=/` with the dedicated account. The script reads the remote listing and refuses to continue on a folder that looks like another site.
- **Account:** the subdomain-only FTP account, never the main site's.
- **Modules:** `mod_rewrite`, `mod_headers`, `<If>` expressions (Apache 2.4), `<FilesMatch>`, `<Files>` and `Require all denied` are all used by the main site's `.htaccess` on this server, so they are safe here.
- **`Options -Indexes`, `AddType`, `AddDefaultCharset` and `mod_deflate` rules** are not proven on this server (the main site does not use them), so they are left out. gzip is already on.
- **Redirect:** the HTTPS redirect is written in `.htaccess` because the panel toggle seems to be off. If the redirect loops after a deploy, see `docs/handoff/02-hosting-and-deploy.md`, OPS-03 pitfalls.
- **Deploy order:** `assets/` first, then other files, then `index.html`, then `.htaccess` last. A bad `.htaccess` returns 500 for the whole subdomain: delete the remote `.htaccess` by FTP and run `npm run deploy -- --full`.

## First download size (OPS-07)

The entry bundle (the script `index.html` loads) must stay under 500,000 bytes, the point where Vite warns. It was 504 KB before OPS-07 and is about 421 KB now: the Fast run and Import roads panels (with all of `src/osm/`) load as lazy chunks, like the analysis panels. `npm run check:bundle` (`scripts/check-bundle-size.mjs`) checks it after a build, and CI runs it after the build step. If it fails, move code that is not needed to draw or edit the map into a dynamic `import()`; do not raise `chunkSizeWarningLimit`.

## Rollback

The April build that is live today is reproducible from the repository:

```sh
git checkout 6bd969f && npm ci && npm run build
```

That checkout has no deploy script, so upload its `dist/` by hand over FTP to put the old app back. **No git tag is created or pushed** for it: a tag on the public repository needs Toast's say-so.
