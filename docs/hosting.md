# Hosting: how traffic.seagers.co.za is served

Written for OPS-01. It records what can be seen from outside (checked on 12 December 2026), what only Toast can read in the 1-grid control panel (still to fill in), and what the deploy script and `.htaccess` therefore do. **Never put a password, token or full FTP login in this file.**

## What can be seen from outside

| Question | Answer |
|---|---|
| Where does `traffic.seagers.co.za` point? | An A record to `41.185.8.132` (no CNAME, no Cloudflare in front) |
| And `www.seagers.co.za`? | The same `41.185.8.132` (it is an alias of `seagers.co.za`). So the main site and the simulator are on **the same 1-grid server** |
| Who runs DNS? | The host: `ns1.hostserv.co.za` and `ns2.hostserv.co.za` (not Cloudflare) |
| Web server and WAF | `Server: BitNinja-WafPro` (the host's web application firewall), Apache-style 404 pages, HTTP/3 advertised (`Alt-Svc: h3=":443"`), gzip on |
| TLS certificate | Let's Encrypt (issuer `YR1`), valid **28 October 2026 to 26 January 2027**, covers `traffic.seagers.co.za` and `www.traffic.seagers.co.za`. TLS 1.3, trusted. Renewal is probably automatic (AutoSSL): see the checklist |
| Live app | Still the **April 2026 build**: `Last-Modified: Tue, 28 Apr 2026 10:35:46 GMT`, `assets/index-CpZp2Civ.js` and `assets/index-CwlPnJsN.css`. Everything built since is not live |
| `http://traffic.seagers.co.za/` | Answers **200 with the page, no redirect to HTTPS** |
| Headers on `/` and `/assets/*` | Only `Last-Modified`, `Content-Type`, `Content-Length`, `Vary`, `Alt-Svc`, `Server`. No `Cache-Control`, no `Strict-Transport-Security`, no `X-Content-Type-Options`, no `X-Frame-Options`, no `Referrer-Policy`, no `Permissions-Policy` |
| `/.htaccess` | 403 (hidden, as it should be) |
| `/.deploy-manifest.json` | 404 (no deploy script has ever run here) |
| `/help.md`, `/favicon.ico`, `/version.json` | 404 |
| `/README.md` | 200 (an old copy, left on the server. The script never uploaded it, so it will never prune it. Delete it once by FTP, or ignore it) |

To re-check: `nslookup traffic.seagers.co.za`, `nslookup -type=NS seagers.co.za`, `curl.exe -sI https://traffic.seagers.co.za/` and `npm run check:live`.

## What Toast must fill in from the 1-grid control panel

**To fill in by Toast.** Claude does not handle passwords, so none of this is guessed.

| Question | Answer |
|---|---|
| Document-root folder of `traffic.seagers.co.za`, and is it a separate folder from the main site's `public_html`? | _to fill in by Toast_ |
| FTP accounts, and the folder each opens into | _to fill in by Toast_ |
| Is FTPS (explicit, port 21) on, and the server name to use as `FTP_HOST` (the main site's script uses `srv32.hostserv.co.za`) | _to fill in by Toast_ |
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
7. Run `npm run deploy:dry`, then tell Claude "go" for the first real deploy. It replaces the April app with the current one.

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

## Rollback

The April build that is live today is reproducible from the repository:

```sh
git checkout 6bd969f && npm ci && npm run build
```

That checkout has no deploy script, so upload its `dist/` by hand over FTP to put the old app back. **No git tag is created or pushed** for it: a tag on the public repository needs Toast's say-so.
