# 02: Hosting, deploy and page basics

**Goal**
One-command deploys, a secure and well-cached site, and proper icons, share metadata and cookie-free analytics for https://traffic.seagers.co.za.

**Why it matters**
Today the build is uploaded by hand, nobody can say what is live without comparing bundles (the review had to do exactly that), plain `http://` is served without redirecting, there are no security or cache headers, browsers log a 404 for the favicon, and links shared on WhatsApp or LinkedIn show a bare title. The main site already solved all of this (`personal-website`), so this brief adapts that work to a Vite app on a subdomain instead of inventing something new.

**Current state** (live checks from `docs/review/01-live-vs-repo.md`, 10 Dec 2026; repo facts re-checked against `main`)
- Live site is a byte-for-byte match of a fresh build of `main` (`index.html`, `assets/index-CpZp2Civ.js`, `assets/index-CwlPnJsN.css`). Only `/README.md` differs (older copy). It was uploaded manually on 28 Apr 2026.
- Server: `BitNinja-WafPro` in front, Apache-style 404 pages, HTTP/3 advertised. Believed (not verified) to be the same 1-grid shared hosting as the main site.
- `http://traffic.seagers.co.za/` returns **200**, not a redirect. No `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`. No `Cache-Control`, `Expires` or `ETag` (only `Last-Modified`), so the hashed bundle is re-validated needlessly. gzip is on. `/favicon.ico`, `/favicon.svg`, `/robots.txt` and unknown paths return 404 (Apache default page).
- The repo has no deploy script, no `public/.htaccess`, no `public/favicon*`, no manifest. `<title>` is just `Traffic Simulator` (`index.html:6`), there is no `meta description`, no canonical, no Open Graph tags, `lang="en"` (`index.html:2`). `package.json` scripts are only `dev`, `build`, `preview` (see brief 01).
- The app loads two external resources today: Leaflet from unpkg (removed by REPO-06) and OpenStreetMap raster tiles `https://{s}.tile.openstreetmap.org` (`src/map.js:18`; UX-12 may change the URL to the current one). The in-app Help modal fetches `./README.md` (`src/ui.js:487`; REPO-01 renames it `help.md`).
- Vite output is `dist/index.html` plus `dist/assets/*.js|css` with content hashes, plus everything in `public/` copied to the root (so `public/.htaccess` ends up at `dist/.htaccess`: **verify** after the first build that Vite copies dotfiles).
- Main-site reference files (read them; do **not** read its `.env.local`):
  - `C:\Users\Toast Seagers\Documents\Seagers.co.za\personal-website\scripts\deploy.js`: FTPS with `basic-ftp`, SHA-256 manifest stored on the server as `.deploy-manifest.json`, uploads only changed files, `.htaccess` uploaded last, flags `--dry-run`, `--no-build`, `--prune`, `--full`, `--allow-empty`, remote-folder sanity checks, helpful message for certificate-name mismatch. Env keys: `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_REMOTE_DIR` (default `/public_html`), `FTP_PORT` (21), `FTP_SECURE` (`true` = explicit FTPS). Use the server's own name for `FTP_HOST` (for 1-grid the main script's own error text says `srv32.hostserv.co.za`), because shared hosting presents the server's certificate, not one for your domain.
  - `...\personal-website\public\.htaccess`: HTTPS redirect, www redirect, trailing-slash rule, HSTS **without** `includeSubDomains`, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HTML `max-age=0, must-revalidate`, static files 1 week, `/_next/static/` one year immutable, `.deploy-manifest.json` denied.
  - `...\personal-website\src\components\performance\Analytics.tsx`: Cloudflare Web Analytics, production only, token from env, nothing loads without a token.
  - `...\personal-website\scripts\generate-icons.js`: draws two clinking champagne flutes (SVG, navy gradient `#111827` to `#1e3a8a`, gold `#fde68a` and `#f59e0b`, white sparkle) and renders them with `sharp`; wraps a PNG in an `.ico` header.
- The main site's `.htaccess` is written for **Next.js** (`trailingSlash`, `/_next/`). Do not copy the trailing-slash rule, the www rule or the `/_next/` rule: this app is a single page at the root of its own subdomain with assets under `/assets/`.
- Privacy and credentials rules for every task here: credentials live only in `.env.local` (git-ignored by REPO-01), which **Toast fills in himself**: do not ask him to paste a password into chat, do not print env values in logs, and do not read the main site's `.env.local`. There is a file called `1-grid.txt` in `Documents`: leave it alone.

**Order of work**
`OPS-01` (needs Toast) and `OPS-04`, `OPS-05` (no dependencies) can start together. `OPS-04` and `OPS-05` both edit `index.html`'s `<head>`: do them in one branch, one after the other. Then `OPS-02` (needs `OPS-01` and `REPO-01`), then `OPS-03`, then `OPS-06`.

## Tasks

### OPS-01 Confirm how the subdomain is hosted today
- **What to change:** Produce `docs/hosting.md` (committed; **no passwords, tokens or full FTP credentials**) recording how `traffic.seagers.co.za` is served, so OPS-02 and OPS-03 can be written without guessing. Work in three parts.
  1. **From outside** (no access needed). In PowerShell use `curl.exe` (plain `curl` is an alias for `Invoke-WebRequest`). Record: `nslookup traffic.seagers.co.za` and the same for `www.seagers.co.za` (same IP? a CNAME?) and the nameservers (`nslookup -type=NS seagers.co.za`: is Cloudflare or the host's DNS in charge?); the TLS certificate issuer, validity dates and which names it covers (`curl.exe -svI https://traffic.seagers.co.za/ 2>&1`, look at the `SSL certificate` lines, or `openssl s_client -connect traffic.seagers.co.za:443 -servername traffic.seagers.co.za`); the full response headers of `/`, `/assets/<the js file>` and `/README.md`, for both `http://` and `https://` (`curl.exe -sI`); `https://traffic.seagers.co.za/.htaccess` and `/.deploy-manifest.json` (expect 403 or 404, never the contents).
  2. **From the 1-grid control panel** (Toast, or an agent driving the browser while he is signed in). Ask for and write down: the document-root folder of `traffic.seagers.co.za` and whether it is a separate folder from the main site's `public_html`; the FTP accounts and which folder each account opens into (the account used for the main site probably opens in `public_html` or above it, which would let a wrong path overwrite the main site: see OPS-02); whether FTPS (explicit, port 21) is enabled and the server name to use as `FTP_HOST`; whether the panel has a "force HTTPS" or redirect toggle (if it does, say whether it is on; the live behaviour says it is off); Apache and PHP versions shown; whether `.htaccess` overrides are allowed; how the TLS certificate renews (AutoSSL, Let's Encrypt) and when it expires; whether a backup or restore feature exists for that folder.
  3. **Safe probe** (only after Toast has put his FTP details into `.env.local` and says go). Using `basic-ftp` from a throwaway script in the scratchpad (not committed), create a folder `_ops-probe/` **inside the subdomain's document root**, upload `probe.txt` (the text `ok`) and an `.htaccess` that contains `Header always set X-Ops-Probe "yes"`, a `<If "%{REQUEST_URI} =~ m#^/_ops-probe/#">` block that sets `X-Ops-If "yes"`, a `Header set Cache-Control "public, max-age=60"`, and `Options -Indexes`. Fetch `https://traffic.seagers.co.za/_ops-probe/probe.txt` and record which headers appear, then **delete the folder** and check it returns 404 again. This answers: is `mod_headers` on, is `<If>` supported (Apache 2.4), is `Options -Indexes` allowed (if the response is HTTP 500, the host does not allow it, so OPS-03 must leave it out), and whether the BitNinja WAF strips or rewrites any header.
  4. **Rollback point.** Because live equals `main` at `6bd969f`, record in `docs/hosting.md` that the previous live version is reproducible with `git checkout 6bd969f && npm ci && npm run build`, and (with Toast's go-ahead, it pushes a tag to the public repo) create the tag `live-2026-04-28` on that commit.
- **Files:** `docs/hosting.md` (new). Nothing else; the probe script stays out of the repo.
- **Done when:** `docs/hosting.md` answers every question above with an observed value or "not available", has a short "what OPS-02 and OPS-03 must therefore do" section (remote folder path to use, which account, which modules work, whether `Options -Indexes` is allowed), and contains no secrets (`git grep -iE "password|passwd|secret"` on it finds only the word in prose). `curl.exe -sI https://traffic.seagers.co.za/_ops-probe/probe.txt` returns 404 after clean-up.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Needs Toast:** (a) the answers in part 2 (or screen access to the panel); (b) fill in `.env.local` (copy `.env.example` from REPO-01) before the probe; (c) say go before anything is uploaded; (d) approve pushing the `live-2026-04-28` tag. **Recommended while he is in the panel:** create a **new FTP account whose home folder is the subdomain's document root and nothing else**, and use that account for deploys. Then `FTP_REMOTE_DIR=/` and a wrong path cannot touch the main site.
- **Notes / pitfalls:** If part 1 shows Cloudflare is the DNS or proxy for the subdomain, say so loudly: caching and header behaviour then differ (Cloudflare caches by file extension and may add its own headers), and OPS-03's verification has to look at `cf-cache-status`. The `Server: BitNinja-WafPro` header suggests the host's WAF, not Cloudflare, but that is a guess. Never leave the probe folder behind.

### OPS-02 Deploy script (FTPS, upload changed files only)
- **What to change:** Add `scripts/deploy.mjs` (this repo is `"type": "module"`, so ESM, no `require`) adapted from the main site's `scripts/deploy.js`, and the npm scripts `"deploy:dry": "node scripts/deploy.mjs --dry-run"` and `"deploy": "node scripts/deploy.mjs"`. `npm i -D basic-ftp dotenv` (check current versions with `npm view basic-ftp version`; docs https://github.com/patrickjuchli/basic-ftp). Differences from the main script:
  - **Source folder** is `dist/`, built with `npm run build`. Env is read with `dotenv` from `.env.local` (the main site uses `@next/env`, which is not available here). Same keys: `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_REMOTE_DIR`, `FTP_PORT`, `FTP_SECURE`. **Default `FTP_REMOTE_DIR` to `/`**, not `/public_html` (the dedicated account recommended in OPS-01 opens in the subdomain root). Fail with a clear message if any required key is missing.
  - **Drop** IndexNow and the `SITE_URL` ping (no sitemap here).
  - **Keep** from the original: hash manifest at `<remote>/.deploy-manifest.json`, upload only changed files, `--dry-run`, `--no-build`, `--prune`, `--full`, `--allow-empty`, excluding `*.map`, `.DS_Store`, `Thumbs.db`, the empty-folder check, and the certificate-mismatch hint.
  - **Stricter remote-folder safety.** Refuse to run (exit 1) if the remote folder listing contains `_next`, `wp-config.php`, `public_html` or `sitemap.xml` (signs this is the main site or another site). Refuse if it is non-empty but contains neither `index.html` nor `assets/`, unless `--allow-empty`.
  - **Upload order** matters for a Vite build, whose `index.html` points at hashed files: upload `assets/*` first, then every other file, then `index.html`, then `.htaccess` **last**. The main script only holds back `.htaccess`.
  - **Pre-flight gate.** Before building, run `npm test` and `npm run typecheck` if those scripts exist (they appear with REPO-04 and REPO-05), and stop on failure, unless `--skip-checks` is passed. Warn (and stop unless `--allow-dirty`) if `git status --porcelain` is not empty or `HEAD` is not the same as `origin/main` (`git fetch` first). A deploy should always be reproducible from a pushed commit.
  - **Version stamp.** After the build and before hashing, write `dist/version.json` with `{ "commit": "<git rev-parse --short HEAD>", "version": "<package.json version>", "builtAt": "<ISO time>" }`. It is generated per build, so it does not belong in `public/`. This lets anyone check what is live with one request.
  - **Post-deploy smoke test.** After the manifest is written, fetch `https://traffic.seagers.co.za/` and check: status 200, the body contains the file name of the new main JS bundle, that bundle returns 200, `/version.json` returns the commit just deployed. Retry for up to 30 s (the WAF or a cache may lag). If anything is wrong print what failed and, for a 500, the rollback instruction: "delete the remote `.htaccess` by FTP, then re-run `npm run deploy -- --full`".
  - **Pruning.** Hashed bundles pile up in `assets/` over time. Default is to keep them (an open browser tab may still need the previous bundle, and HTML is revalidated on every load so new visitors are never affected). `--prune` deletes only files the script uploaded earlier that are no longer in the build, as the original does. Document this in the script header.
  - Never log the password; log the host, user name and remote folder only.
  - Header comment: usage, the env keys, and a pointer to `docs/hosting.md`.
  Also: add `deploy:dry` and `deploy` to the commands tables in `README.md` and `AGENTS.md`, and note there that **deploys are made only with `npm run deploy`**.
- **Files:** `scripts/deploy.mjs`, `package.json`, `package-lock.json`, `README.md`, `AGENTS.md`
- **Done when:** (a) `npm run deploy:dry` prints the number of files and bytes that would be uploaded and **changes nothing on the server** (check that the remote listing and `.deploy-manifest.json` are untouched); (b) with a deliberately wrong `FTP_REMOTE_DIR` pointing at a folder holding `_next`, the script exits 1 with the safety message; (c) with `FTP_PASSWORD` unset it exits 1 naming the missing key and not the value; (d) after Toast says go, `npm run deploy` uploads the build, then `curl.exe -s https://traffic.seagers.co.za/version.json` shows the commit that was deployed and the smoke test prints "OK"; (e) a second `npm run deploy` with no changes uploads **0 files** (only `version.json` may change if `builtAt` is in it: if it forces an upload on every deploy, drop `builtAt` from the hashed file); (f) `git status` shows `.env.local` is not tracked.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** OPS-01, REPO-01
- **Needs Toast:** fills `.env.local` himself, and confirms the first real deploy (it replaces the live site; the first run has no manifest on the server, so it uploads every file). Tell him that the old `README.md` on the server will stay behind after REPO-01 renames the help file to `help.md`: the script never uploaded it, so it will never prune it. He can delete it by FTP once, or ignore it.
- **Notes / pitfalls:**
  - FTP is plain text unless FTPS is on. Keep `FTP_SECURE=true` (explicit FTPS) and never fall back silently to plain FTP; if the TLS handshake fails, stop and say why.
  - Use POSIX paths (`/`) for remote paths even on Windows (the original does, via `path.posix`).
  - Windows line endings: hash the file bytes as they are in `dist/`, never re-read as text.
  - A first deploy that includes `.htaccess` (OPS-03) can take the whole site down if the file has an error: that is why it goes last and why the smoke test checks for it.
  - CI does not deploy (no FTP secrets in GitHub). If Toast later wants that, it is a separate decision.

### OPS-03 Add .htaccess: HTTPS, HSTS, headers, caching
- **What to change:** Create `public/.htaccess` (Vite copies it to `dist/.htaccess`; confirm with `ls -la dist`). Start from the proposal below, then **remove any directive that OPS-01's probe showed the host does not allow** (an unsupported directive turns the whole site into a 500). Also add `scripts/check-live.mjs` and `"check:live": "node scripts/check-live.mjs"`, and call it at the end of `deploy.mjs`'s smoke test.

  Proposed file:
  ```apache
  # Traffic Simulator, https://traffic.seagers.co.za
  # Adapted from the main site's public/.htaccess. Single page app at the root of its own
  # subdomain: no www rule, no trailing-slash rule.

  # 1. Force HTTPS, one hop, to the canonical host
  <IfModule mod_rewrite.c>
    RewriteEngine On
    RewriteCond %{HTTPS} off
    RewriteRule ^ https://traffic.seagers.co.za%{REQUEST_URI} [L,R=301]
  </IfModule>

  # 2. Security headers
  <IfModule mod_headers.c>
    # 1 week at first; raise to 31536000 (1 year) once HTTPS is confirmed everywhere.
    # No includeSubDomains and no preload (same as the main site).
    Header always set Strict-Transport-Security "max-age=604800"
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Referrer-Policy "strict-origin-when-cross-origin"
    # The simulator needs none of these device features
    Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  </IfModule>

  # 3. Caching
  <IfModule mod_headers.c>
    # The page and anything fetched at runtime that changes in place: always re-check
    <FilesMatch "\.(html|md|json|webmanifest)$">
      Header set Cache-Control "public, max-age=0, must-revalidate"
    </FilesMatch>
    <If "%{REQUEST_URI} == '/'">
      Header set Cache-Control "public, max-age=0, must-revalidate"
    </If>
    # Icons and images keep their names when replaced: 1 week
    <FilesMatch "\.(ico|png|jpg|jpeg|svg|webp)$">
      Header set Cache-Control "public, max-age=604800"
    </FilesMatch>
    # Vite puts a content hash in every file name under /assets/: cache for a year, never re-check
    <If "%{REQUEST_URI} =~ m#^/assets/#">
      Header set Cache-Control "public, max-age=31536000, immutable"
    </If>
  </IfModule>

  # 4. Types and compression
  AddType application/manifest+json .webmanifest
  AddType text/markdown .md
  AddDefaultCharset UTF-8
  <IfModule mod_deflate.c>
    AddOutputFilterByType DEFLATE text/html text/css application/javascript text/javascript application/json application/manifest+json image/svg+xml text/markdown
  </IfModule>

  # 5. Hide the deploy manifest and don't list folders (drop Options if OPS-01 says it is not allowed)
  <Files ".deploy-manifest.json">
    Require all denied
  </Files>
  Options -Indexes
  ```
  Decisions and notes for the agent:
  - **HSTS in two steps.** First deploy with `max-age=604800` (1 week), confirm `https://` works for every path including `/assets/*`, `/help.md`, `/favicon.ico`, then raise to `31536000` in a second deploy. HSTS cannot be undone quickly once browsers have cached it. Do not add `includeSubDomains` or `preload`.
  - **Cache rule order.** `<If>` sections override `<FilesMatch>` sections in Apache 2.4, which is what the main site relies on for `/_next/static/`. After deploying, **check the actual headers** (below); do not trust the file.
  - **The root `/`** is served by `DirectoryIndex`, and `FilesMatch` may not match it, which is why the extra `<If ... == '/'>` is there. Confirm `Cache-Control` on `/`.
  - **Content-Security-Policy (optional, report-only first).** Once REPO-06 has removed unpkg, a policy is possible. Start with `Content-Security-Policy-Report-Only` and read the browser console while using every feature: `default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.tile.openstreetmap.org https://tile.openstreetmap.org; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'self'; base-uri 'self'; object-src 'none'`. `'unsafe-inline'` for styles stays until UX-10 removes the many inline `style=` attributes in `index.html` (for example lines 24, 29, 30, 36, 62, 74, 106). The tile hosts must follow whatever tile URL UX-12 settles on, and the bare host `tile.openstreetmap.org` is not matched by `*.tile.openstreetmap.org`. Do not switch to an enforcing header in this task.
  - **Framing.** `SAMEORIGIN` stops `www.seagers.co.za` from embedding the simulator in an `<iframe>` (a different host counts as a different origin). The project page links out today, so keep `SAMEORIGIN` (same as the main site). If Toast ever wants to embed it, replace it with `Content-Security-Policy: frame-ancestors 'self' https://www.seagers.co.za` and remove `X-Frame-Options`.
  - `scripts/check-live.mjs` (Node 22+, built-in `fetch`, no dependencies): requests `http://traffic.seagers.co.za/` with `redirect: 'manual'` and expects `301` to `https://traffic.seagers.co.za/...`; requests `https://traffic.seagers.co.za/` and expects `strict-transport-security`, `x-content-type-options: nosniff`, `x-frame-options`, `referrer-policy`, `permissions-policy`, and `cache-control` containing `max-age=0`; requests the hashed JS bundle named in the HTML and expects `max-age=31536000` and `immutable`; requests `/help.md` and expects a `cache-control` with `max-age=0`; requests `/favicon.ico` and expects 200; requests `/.deploy-manifest.json` and expects 403 or 404. Prints one line per check and exits 1 on any failure.
- **Files:** `public/.htaccess`, `scripts/check-live.mjs`, `scripts/deploy.mjs`, `package.json`
- **Done when:** after `npm run deploy` (with Toast's go-ahead): `npm run check:live` exits 0; by hand `curl.exe -sI http://traffic.seagers.co.za/` shows `301` and `Location: https://traffic.seagers.co.za/`; `curl.exe -sI https://traffic.seagers.co.za/` shows the five security headers and `Cache-Control: public, max-age=0, must-revalidate`; the same for the JS bundle shows `max-age=31536000, immutable`; the app still loads and works in a normal browser window (not only curl); a second visit shows the bundle served from cache (DevTools Network, "disk cache"). If `Content-Security-Policy-Report-Only` was added, the console shows no violations during a full pass (draw, edit, simulate, import, export, help).
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** OPS-02
- **Needs Toast:** go-ahead for the deploy, and (optional) whether the project page will ever embed the simulator in an iframe.
- **Notes / pitfalls:**
  - A bad `.htaccess` returns HTTP 500 for the **whole subdomain**. The deploy order (it is uploaded last) and the smoke test exist for that. To roll back, delete the remote `.htaccess` by FTP.
  - If OPS-01 found Cloudflare in front, add a check for `cf-cache-status` and read https://developers.cloudflare.com/cache/ before trusting `immutable` caching.
  - If the redirect loops (`curl.exe -sIL` keeps bouncing), HTTPS detection is failing behind the WAF or a proxy: replace the condition with `RewriteCond %{HTTP:X-Forwarded-Proto} !https` only if OPS-01 shows that header is sent, otherwise remove the rule and ask the host to enable "force HTTPS" in the panel.
  - Check current guidance on HSTS at https://developer.mozilla.org/docs/Web/HTTP/Headers/Strict-Transport-Security before raising the max-age.

### OPS-04 Favicon, app icons and manifest
- **What to change:** Add the brand icon set and wire it into the page. Brand rule: the mark is **a toast as in "cheers", two clinking champagne flutes, never bread**.
  1. `npm i -D sharp` (prebuilt binaries for Windows; check https://sharp.pixelplumbing.com/install if the install fails). Add `scripts/generate-icons.mjs`, adapted from `personal-website/scripts/generate-icons.js` (same SVG and colours, ESM, output folder `public/`). Keep the SVG in a function taking `{ rounded, padding }` so a variant is a small change. Generate: `public/favicon.ico` (32x32; better, a multi-size `.ico` with 16, 32 and 48 px PNG entries: extend the main script's `icoFromPng` to several images), `public/icon.svg` (the SVG itself, for modern browsers), `public/apple-touch-icon.png` (180x180, square corners: iOS rounds them itself), `public/icon-192.png`, `public/icon-512.png`, and `public/icon-maskable-512.png` (full-bleed square, artwork scaled to about 70 percent so it survives the circular mask; check it at https://maskable.app/editor).
  2. `public/manifest.webmanifest`: `name` "Traffic Simulator", `short_name` "Traffic Sim", `description` (reuse OPS-05's text), `start_url` "./", `scope` "./", `display` "standalone", `background_color` and `theme_color` `#121212` (the app's own background, `index.css:2`), and the three icons (`any` for 192 and 512, `maskable` for the maskable one). Do **not** add a service worker; the manifest is only for icons and home-screen shortcuts.
  3. In `index.html`'s `<head>`: `<link rel="icon" href="/favicon.ico" sizes="32x32">`, `<link rel="icon" href="/icon.svg" type="image/svg+xml">`, `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`, `<link rel="manifest" href="/manifest.webmanifest">`, `<meta name="theme-color" content="#121212">`.
  Commit the generated files (the build must not need `sharp`).
- **Files:** `scripts/generate-icons.mjs`, `public/favicon.ico`, `public/icon.svg`, `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `public/manifest.webmanifest`, `index.html`, `package.json`
- **Done when:** `node scripts/generate-icons.mjs` regenerates identical files (re-run, `git status` clean); open each PNG and the `.ico` and look at them (the glasses are recognisable at 16 px: if not, simplify the 16 px version); `npm run preview`, DevTools, Application, Manifest shows the name, colours and icons with no errors and no warnings; the console shows no `favicon.ico` 404; after a deploy `curl.exe -sI https://traffic.seagers.co.za/favicon.ico` returns 200 with a content type of `image/x-icon` or `image/vnd.microsoft.icon`.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Needs Toast (a choice, not a blocker; default is A):**

  | Option | What it looks like | Pros | Cons |
  |---|---|---|---|
  | **A** (default and recommended) | Exactly the main site's icon: two clinking champagne flutes on navy and gold | Instantly the same brand, zero design risk, ready now | Says nothing about traffic |
  | B | A traffic-themed variant: same flutes, with a small three-light signal (red, amber, green) added, or the sparkle replaced by the three lights | Tells people what the site is | Busy at 16 px; the three lights vanish below about 32 px (use A for the 16 px entry) |
  | C | A plain traffic light | Clearest meaning | Off-brand; not recommended |

  If Toast picks B, change only the SVG function and regenerate. If UX-11 (visual refresh) changes the app colours, regenerate and re-check `theme_color`.
- **Notes / pitfalls:** The app's own accent is green (`#4CAF50`, `index.css:5`), while the icon is navy and gold: they are different systems and that is fine for now, UX-11 decides whether to align them. Do not hand-edit generated files; edit the generator.

### OPS-05 Page title, description and share image
- **What to change:** Make the page identify itself properly to browsers, search engines and chat apps.
  1. `index.html` `<head>`: `<html lang="en-ZA">`; `<title>Traffic Simulator | Toast Seagers</title>` (the main site's pattern: `Page | Toast Seagers`, no em-dash); `<meta name="description" content="Draw roads on a real map, set traffic-light timings and watch the queues form. A free, in-browser traffic simulator for testing local road changes.">` (about 140 characters; claim only what works today: **no** "4-way stops", "compare scenarios" or "real demand" until those tasks land, and re-read it when they do); `<link rel="canonical" href="https://traffic.seagers.co.za/">`; `<meta name="color-scheme" content="dark">`.
  2. Open Graph and Twitter: `og:type` `website`, `og:site_name` "Traffic Simulator", `og:title`, `og:description` (same as above), `og:url` `https://traffic.seagers.co.za/`, `og:locale` `en_ZA`, `og:image` `https://traffic.seagers.co.za/og-default.jpg` (**absolute URL**), `og:image:width` 1200, `og:image:height` 630, `og:image:alt`; `twitter:card` `summary_large_image` with matching `twitter:title`, `twitter:description`, `twitter:image`.
  3. `public/og-default.jpg`: **1200x630, JPG, under 300 KB**. Recommended: a branded card generated by `scripts/generate-og.mjs` (same `sharp` setup as OPS-04): the dark app background, the icon, the words "Traffic Simulator" and the line "Draw roads. Time the lights. Watch the queues.", and a simple drawn road with a traffic light. Use generic sans-serif fonts and **look at the output**: `sharp` renders SVG text with system fonts, so the result differs between machines. A real screenshot of the app is the alternative, but it needs a good example map (UX-07) and a finished look (UX-11), and OpenStreetMap tiles in a screenshot need an attribution line. Revisit after UX-11; the main site's project-page image is a separate task (WEB-02). Name it `og-*` so the main site's tooling convention (leave `og-*` as JPG) carries over.
  4. JSON-LD in the head: a `WebApplication` block with `name` "Traffic Simulator", `url`, `description`, `applicationCategory` `UtilitiesApplication`, `operatingSystem` `Any`, `inLanguage` `en-ZA`, `isAccessibleForFree` true, `offers` (price 0, `priceCurrency` ZAR), and `"author": { "@id": "https://www.seagers.co.za/#person" }` (the Person entity the main site already defines, `personal-website/src/components/seo/SEOHead.tsx:8`).
  5. `public/robots.txt`: `User-agent: *` / `Allow: /` (same open policy as the main site, which allows AI crawlers too). No sitemap: it is one page.
  6. A `<noscript>` message inside `<body>`: "Traffic Simulator needs JavaScript to run. Please enable it and reload." (the page is blank without scripts today).
- **Files:** `index.html`, `public/og-default.jpg`, `public/robots.txt`, `scripts/generate-og.mjs`, `package.json`
- **Done when:** `npm run build` then open `dist/index.html` source: the tags above are present once each (no duplicates); `sharp(...).metadata()` or any image viewer shows 1200x630 and the file is under 300 KB; the card looks right (view it); after a deploy `curl.exe -sI https://traffic.seagers.co.za/og-default.jpg` returns 200 `image/jpeg` and `curl.exe -s https://traffic.seagers.co.za/robots.txt` shows the rule; pasting the URL into https://www.opengraph.xyz/ (no login needed) shows the card and text; the JSON-LD parses (paste into https://validator.schema.org/).
- **Size:** S
- **Suggested model:** haiku
- **Also:** the app's footer and help links point at `https://seagers.co.za/...` (no www). Change them to the canonical `https://www.seagers.co.za/...` so they skip a redirect.
- **Depends on:** none
- **Notes / pitfalls:** Chat apps cache previews for days: if a preview is wrong after a fix, add `?v=2` to the shared link rather than waiting. All text must be South African English and contain no em-dashes. `og:image` must be absolute and on `https`.

### OPS-06 Cookie-free analytics
- **What to change:** Add Cloudflare Web Analytics (cookie-free, the same service the main site uses), loaded **only in the production build and only when a token is set**, so `npm run dev` and tests never report.
  1. Toast adds the site in the Cloudflare dashboard (Analytics and logs, Web Analytics, Add a site, host `traffic.seagers.co.za`, JS snippet option) and puts the token he is shown in `.env.local` as `VITE_CF_BEACON_TOKEN`. The token is not a secret (it is visible in the page source), but keep it out of git anyway for parity with the main site. Check https://developers.cloudflare.com/web-analytics/get-started/ for the current steps and whether one token may cover several hostnames: use a separate site entry for this host so its numbers are separate.
  2. `src/app/analytics.ts` (or `src/analytics.js` if REPO-05 and REPO-09 have not landed): export `initAnalytics()` that returns immediately unless `import.meta.env.PROD` is true and `import.meta.env.VITE_CF_BEACON_TOKEN` is non-empty; otherwise appends `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"..."}'>` to `document.head` (build the attribute with `JSON.stringify({ token })`, as the main site's `Analytics.tsx` does). Call it once from the app entry. Vite exposes only variables prefixed `VITE_`; do not read other env values in client code.
  3. Add a short privacy paragraph to `public/help.md` (the Help modal): "This site uses Cloudflare Web Analytics to count visits. It sets no cookies and collects no personal data. Maps you draw stay in your browser and are not uploaded; map tiles are loaded from OpenStreetMap." Keep it true: if autosave (UX-02) or sharing (EXP-06) land, update this paragraph.
  4. If OPS-03 added a Content-Security-Policy, `script-src` must allow `https://static.cloudflareinsights.com` and `connect-src` `https://cloudflareinsights.com`.
  5. Mention the variable in `.env.example` (done in REPO-01) and in the README's deploy section.
- **Files:** `src/app/analytics.ts` (or `src/analytics.js`), the app entry file, `public/help.md`, `.env.example`, `README.md`
- **Done when:** `npm run dev`: no request to `cloudflareinsights.com` in the Network tab. `npm run build` with the token set: `npm run preview` shows the beacon script and a request to `cloudflareinsights.com`; with the token **unset**, no script and no request. After a deploy the Cloudflare dashboard shows a page view for `traffic.seagers.co.za` (it can take a few minutes to an hour). The help modal shows the privacy paragraph.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** OPS-02
- **Needs Toast:** create the site in the Cloudflare dashboard and add the token to `.env.local` (an agent should not log in to his Cloudflare account). He also chooses the service:

  | Option | Notes |
  |---|---|
  | **Cloudflare Web Analytics** (recommended) | Free, no cookies, already used for seagers.co.za, one dashboard. Page views only: no custom events |
  | GoatCounter | Free for non-commercial use, no cookies, supports simple custom events (for example "simulation started") |
  | Plausible | Paid (or self-hosted), no cookies, events and goals |
  | Umami (self-hosted) | Needs a Node server and a database: not possible on shared hosting |

  Recommended: Cloudflare, because it is already in place. Pick GoatCounter instead only if he wants to count how often people start a simulation.
- **Notes / pitfalls:** No consent banner is needed for a cookie-free counter, but the privacy paragraph above is. Do not add Google Analytics (the main site removed it in November 2026). The beacon request is third-party: it is the only external script after REPO-06, so mention it in the README's "what leaves your browser" line if one exists.

### OPS-07 Keep the app's first download under 500 KB (added)
- **What to change:** Since ADV-09 the main bundle (`dist/assets/index-*.js`) is 504 KB and Vite warns on every build. Split off code that is not needed to draw the map and edit it (for example the OpenStreetMap import, the scenario and results code, or the help renderer) with dynamic `import()`, as the analysis panels already are. Then add a check to CI that fails if the entry bundle passes 500 KB, so it cannot creep back.
- **Files:** `src/app/*` (the imports), `vite.config.ts`, a small script under `scripts/`, `.github/workflows/`, `docs/hosting.md`
- **Done when:** the build shows no size warning, the entry bundle is clearly under 500 KB, the app works with the split parts (load an example, Fast run, import, help), and CI fails on a bundle over the limit.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

## Findings outside this brief (for the other briefs)
- **Tile URL and policy (UX-12):** `src/map.js:18` uses the `{s}` subdomain form and the attribution is only `© OpenStreetMap`. OpenStreetMap's tile usage policy asks for proper attribution (a link to https://www.openstreetmap.org/copyright), a descriptive `Referer` (the page's own URL is fine) and no heavy use; a public simulator that gets popular may need a different tile provider. UX-12 should read https://operations.osmfoundation.org/policies/tiles/ first. OPS-03's CSP tile hosts must follow whatever it picks.
- **Version label (`index.html:112`):** the footer says `v0.5 · Last updated: 28 April 2026`, hard-coded. After OPS-02 writes `version.json`, the footer could show the real version and date (Vite `define` or a runtime fetch). Belongs to a UX or DOC task.
- **Orphan files on the server:** the old `README.md` (and anything else uploaded by hand in April) is not in the deploy manifest, so `--prune` will never remove it. Toast can delete it by FTP once the new help file is live.
- **Docs hygiene (DOC-12):** `docs/hosting.md` (OPS-01) becomes the place to record host facts; link it from `AGENTS.md`.
