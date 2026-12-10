# 10: Project page on seagers.co.za

**Goal**
An accurate project page now, and a proper "v2" story when the rework lands.

**Why it matters**
- The page is the public face of the project and the target of the app's own "Project Info" and "Get in touch" links (`index.html:114, 118`). People who read it and then open the app should find the app does what the page says.
- Today it lists things that do not work (4-way stops), implies features that do not exist (trips, pathfinding) and says the app has no build step when it uses Vite. A ratepayers' group that believed the page could waste time quoting numbers the tool cannot support.
- The site has strict content rules (no em-dashes, South African English). The page breaks the first one nine times.
- The v2 story (WEB-04) is a good sequel to the wingsuit "AI game studio" write-up and the strongest content the project will produce.

**Current state**
- File: `C:\Users\Toast Seagers\Documents\Seagers.co.za\personal-website\content\projects\traffic-simulator.md` (89 lines). Last commit touching it: `c5cdd93 Updates`. Frontmatter: title `Traffic Simulator - 100% Vibe Coded`, `projectUrl` https://traffic.seagers.co.za, `githubUrl`, `images: ['/images/projects/traffic.webp']` (1600 x 872, exists), `featured: true`, `completedAt: '2026-04-28'`, `relatedInterests: ['ai-exploration']`.
- The Cattleitics project page links to it (`content/projects/cattleitics.md:32`, `[Traffic Simulator](/projects/traffic-simulator)`), so do not change the slug.
- Site rules to follow (read `personal-website\AGENTS.md`): content is Markdown with YAML frontmatter; project fields are in the "Project" table; writing style is commas not em-dashes, South African English, conversational tone; images are WebP, run `npm run compress-media` after adding images (longest side capped at 1600 px, quality 78; files named `og-*` are left alone and must stay JPG); page titles must not include the site name (the layout appends ` | Toast Seagers`); a project's share image is `images[0]` (`src/app/projects/[slug]/page.tsx:46, 50`, via `ogImages()` in `src/components/seo/SEOHead.tsx:21`), otherwise `/images/og-default.jpg`.
- Deploy: `npm run deploy:dry` then `npm run deploy` (builds and uploads changed files over FTPS). **Do not run `npm run deploy` yourself.** It publishes to the live site and asks Toast.
- App facts that the page must agree with come from `docs/handoff/09-user-documentation.md` ("What the app really does today") and the review files `docs/review/00` to `03`. Re-check each against the code before you rely on it.

## Tasks

### WEB-01 Fix inaccurate claims and em-dashes
- **What to change:** Edit `content/projects/traffic-simulator.md` so every claim matches the app at commit `6bd969f`, and remove every em-dash. Work through the two tables below. Keep Toast's voice (first person, light humour). Do not make the page boring, and do not apologise at length: one honest "Where it falls short today" section is enough. Keep status statements in one place (the "Current Status" section) and date it ("as of December 2026"), so later edits touch one section.

**Inaccurate or overstated claims** (line numbers are in the current file; re-check before editing):

| Line | Current wording | Problem (source) | Corrected wording |
|---|---|---|---|
| 5 | "A high-performance traffic simulator ... simulate vehicle flows to test infrastructure changes" | "high-performance" is untested (every frame allocates, review 02 section 2, P1 to P6); the tool cannot yet test a change fairly (review 03: random walk, no conflicts, wall-clock time, not repeatable). | `description: 'A browser-based traffic simulator prototype. Draw roads on a real map, add traffic lights and watch cars queue. Built entirely with AI.'` (about 130 characters, a good length for SEO) |
| 24 | "fully functional traffic simulator" | Overstated. | "a working traffic simulator prototype" |
| 30 | "Not a toy [em-dash] something that uses real physics models and gives you actual metrics like throughput, journey times, and bottleneck identification." | The metrics do not mean that today: Avg Journey is a random walk in wall-clock time, Bottleneck is "most stopped cars this instant" (`physics.js:216-221, 279-301`). | "Not a toy: something built on a real car-following model, with a live dashboard. The aim is trustworthy answers about throughput, delay and bottlenecks. It is not there yet (see Current Status)." |
| 28 and 30 | "A way to actually test the ideas I have" | The comparison tools do not exist yet. | "A way to test the ideas I have while sitting in gridlock instead of just muttering about them, once the numbers can be trusted." Keep the first half of the sentence as it is, it is the charm of the page. |
| 41 | "Traffic Light Phasing ... the result is solid." | Phases only group opposite straight-through approaches. No right-turn arrows. Timings are stored by position, so adding a road can shuffle them (review 03 B10). Amber and all-red are fixed at 3 s and 2 s. | Keep the praise for the geometry grouping, then add: "It only handles simple opposing pairs for now: no turn arrows yet, and the timings can shift if you add a road." |
| 45 | "Vehicle Physics: The Intelligent Driver Model (IDM) ... is partially implemented but still needs work" | IDM car-following *is* implemented (`physics.js:229-249`). What is missing is behaviour at junctions (cars from crossing roads pass through each other, review 03 B4). | "The Intelligent Driver Model (IDM) is in, and cars queue sensibly behind each other and at red lights. What is missing is behaviour at junctions: cars on crossing roads currently drive straight through each other." |
| 46 | "pathfinding decisions at complex junctions, yielding logic" listed as hard edge cases | There is no pathfinding. Cars pick a random road at every junction. | "Vehicles currently wander: at every junction they pick a random road. Proper trips from A to B, and yielding at junctions, are the next big jobs." |
| 50 | "No backend, no build step. Just vanilla JavaScript and a map." | The repo uses Vite (`package.json`, `npm run build`, upload of `dist/`). | "No backend. It is a static site built with Vite, in vanilla JavaScript, on a Leaflet map." |
| 57 | "traffic lights (with phase timing), 4-way stops, or spawn/exit points" | 4-way stops do nothing: `getState` returns green for them (`trafficLights.js:38-41`) and `stop_sign` is only drawn as a pink square (`renderer.js:116-120`). | List "traffic lights (with phase timing) or spawn/exit points", and add one line: "There is a 4-way stop option in the menu, but it does not do anything yet." Remove it from the list of features. |
| 61 | "vehicles spawn at your inflow nodes, navigate the network, and exit at outflow points. The dashboard tracks active vehicles, system inflow/outflow rates, average journey times, and identifies the worst bottleneck intersection." | Cars do a random walk and despawn at the first Spawn/Exit node they hit, which may be the one they started at. Avg Journey is the length of that wander. Bottleneck is the node with the most stopped cars right now. Inflow and outflow are counts over the last 60 s of wall-clock time. | "Hit **Start** and cars spawn at your inflow nodes and drive off along random roads until they reach an exit. The dashboard shows live counts: cars in the network, how many entered and left in the last minute, and where the biggest queue is right now. These are live counts, not yet measures you could compare two designs with." |
| 69 | "Being able to model those intersections and experiment with different light timings is exactly the kind of thing this tool was built for." | True as an aim; today you cannot fairly compare two timings (not repeatable, no real trip demand). | Add after it: "That is the aim. Right now the simulator can show you a queue, but it cannot yet tell you fairly whether one timing beats another. That is the next stage." |
| 71 | "Current Status (v1)" and "This is version 1. The core is all there" | The app footer says v0.5 (`index.html:112`) and the package says 1.0.0. The "core is all there" claim is wrong. | Heading "Current Status (v0.5 prototype, as of December 2026)". "The foundations are there: ..." (see the em-dash table for the rest of the sentence). Confirm the version number with Toast after REPO-01 settles it, and use that one. |
| 75 | "Full IDM Physics: More realistic vehicle behaviour in queues and at stops" | Car following is done. The gap is junction behaviour. | "Junction behaviour: cars that give way, merges, right turns across oncoming traffic (we drive on the left, so this one matters)". |
| 76 | "Pathfinding ... so vehicles make intelligent decisions at junctions" | Accurate as a to-do. Make the real gap explicit. | "Trips and routing: set 'how many cars an hour go from A to B' and let cars find the shortest way, instead of wandering." |
| 79 | "Advanced Metrics: Queue clearance times, lane-specific density, and better bottleneck analysis" | Fine as a to-do. Add the thing that matters most. | Add: "Repeatable runs and a simulation clock, so two designs can be compared fairly." |
| Frontmatter `technologies` | Lists Vanilla JavaScript, HTML5 Canvas, Leaflet.js, OpenStreetMap, AI (Vibe Coding). | Missing Vite. | Add `'Vite'`. |
| (missing) | The app's footer says "Got ideas or suggestions? Get in touch!" and links to this page (`index.html:118`). The page has no contact link. | A dead end for a visitor. | Add near the end: "Got ideas or suggestions? Get in touch via the [contact page](/contact/)." |

**Every em-dash to replace** (the file has the em-dash character at these lines; `grep -n "[em-dash]"`; replace with a comma, colon or brackets, never a hyphen with spaces; re-read so the sentence still scans):

| Line | Replace |
|---|---|
| 5 | "to test infrastructure changes [em-dash] all built without writing a single line of code by hand" becomes the new description above. |
| 24 | "The entire thing [em-dash] the physics engine, the canvas rendering, the map integration, the UI [em-dash] was built" becomes "The entire thing (the physics engine, the canvas rendering, the map integration, the UI) was built". |
| 28 | "Every time I'm sitting in traffic [em-dash] which, living in Cape Town, is often [em-dash] I'm thinking about it." becomes "Every time I'm stuck in traffic, which in Cape Town is often, I'm thinking about it." |
| 30 | See the claims table (rewritten sentence uses a colon). |
| 38 | "from the start [em-dash] separate files for the engine loop" becomes "from the start: separate files for the engine loop". |
| 46 | "yielding logic [em-dash] these are the kinds of things" is rewritten in the claims table. |
| 65 | "The whole network [em-dash] nodes, roads, curves, speed limits, traffic light timings [em-dash] exports to JSON" becomes "The whole network (nodes, roads, curves, speed limits and traffic light timings) exports to JSON". |
| 73 | "The core is all there [em-dash] map integration, network editor, ..." becomes "The foundations are there: map integration, network editor, traffic lights, saving and loading, and a simulation loop with live counts." |
| 81 | "That stretch of highway is pure chaos [em-dash] taxis cutting across three lanes, last-second merges, everyone fighting for position." becomes "That stretch of highway is pure chaos, with taxis cutting across three lanes, last-second merges and everyone fighting for position." |

The title uses a spaced hyphen (`Traffic Simulator - 100% Vibe Coded`), not an em-dash. Leave it (the Cattleitics page links to the slug, not the title). Optional: change to a colon, ask Toast.

- **Also check, while you are in the file:** a "Where it falls short today" subsection under Current Status that lists in four or five bullets: cars wander instead of taking trips; junctions have no conflicts (cars pass through each other); 4-way stops do nothing; the dashboard numbers are live counts, not measures for comparing designs; runs are not repeatable. Link to the repo's issues or docs (the docs link is WEB-03). Use South African English (colour, behaviour, metres). Do not claim features that are only planned. Do not promise dates.
- **Files:** `personal-website\content\projects\traffic-simulator.md`
- **Done when:** (1) `grep -nP "\x{2014}" content/projects/traffic-simulator.md` prints nothing. (2) Every row in the claims table has been applied, or Toast has declined it in the PR. (3) `npm run build` in `personal-website` passes. (4) `npm run dev` shows the page at `/projects/traffic-simulator/` with no console errors. (5) A short diff summary in the PR lists each changed claim. Toast runs `npm run deploy:dry` and `npm run deploy`.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Needs Toast:** approve the new wording; decide the version number to show (v0.5 or v1) once REPO-01 settles the package version; approve the deploy.
- **Notes / pitfalls:** Do not change `slug`. Do not bump `completedAt` (it is a date the sitemap uses, and the project is not "completed" in a new way). Do not put the site name in the title. Keep the "100% Vibe Coded" angle and the Hospital Bend dream, they are the heart of the page. Check the app's footer links back to `https://seagers.co.za/projects/traffic-simulator/`: the canonical site is `https://www.seagers.co.za`, and the non-www address redirects through `.htaccess`. That is fine, but mention to Toast that the app's links could use the www address (REPO-01 or UX-07).

### WEB-02 New screenshot and share image
- **What to change:** After the welcome flow and example maps exist (UX-07), take a new hero screenshot of the app with the example junction running, with traffic lights showing green and red wedges and cars queued. Save it as a high-quality PNG, then put it through `npm run compress-media` to get a WebP (longest side 1600 px). Replace `public/images/projects/traffic.webp` or, better, add `traffic-simulator-hero.webp` and point `images[0]` at it. Add two or three more images to the `images` array and into the page body with captions and size hints (`![A T-junction with the lights on red {half}](/images/projects/...)`; see the "Image features in markdown" section of `personal-website\AGENTS.md`): edit mode with a selected road and its curve points; the dashboard; a before and after comparison once EXP-03 exists. Alt text and captions say what the picture shows. About share images: a project's share image is `images[0]` and it will be a WebP. Some link previews do not show WebP well (the site's rule is that share images stay JPG). Option 1 (no code): keep `images[0]` as the screenshot and accept it. Option 2: add a dedicated `og-traffic-simulator.jpg` (1200 x 630, files named `og-*` are left alone by compress-media) and a small change in `src/app/projects/[slug]/page.tsx` plus the `Project` type and loader to read an optional `ogImage` frontmatter field; ask Toast whether he wants this. Check the new share image with a link-preview checker after deploy.
- **Files:** `personal-website\public\images\projects\*`, `personal-website\content\projects\traffic-simulator.md`; optionally `src/app/projects/[slug]/page.tsx`, `src/types/index.ts`, `src/lib/content/projects.ts`
- **Done when:** the new images are in place, compressed (each under about 300 KB), have alt text; the page builds; the project card on `/projects/` and the homepage shows the new image; the share preview works (test with a share debugger after deploy).
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** UX-07
- **Needs Toast:** choose Option 1 or 2 for the share image; approve the images.
- **Notes / pitfalls:** Do not include personal data in screenshots (browser tabs, bookmarks). Include the OSM attribution in the frame. The map tiles are OpenStreetMap, so a screenshot is fine with the attribution visible; check https://www.openstreetmap.org/copyright. Remember the thumbnails folder is regenerated on `npm run build`.

### WEB-03 Link the project page to the user docs
- **What to change:** Once the docs site exists (DOC-02 and DOC-13), add a short "Using it" section near the top of the project page: a one-sentence pitch and three links: Quick start, "Make it useful: from a junction that annoys you to a proposal for the City", and the full guide. Use the live docs URL chosen in DOC-01 (recommended: `https://traffic.seagers.co.za/docs/`). Add the docs link to the "Try It Out" list at the end. Also check the in-app footer link texts ("Project Info") and ask for the app to link to the docs (DOC-10 handles the in-app side). Mention honestly which docs pages are marked "planned".
- **Files:** `personal-website\content\projects\traffic-simulator.md`
- **Done when:** the three links open the live pages (check after the docs are deployed); no link goes to a page that returns 404; `npm run build` passes.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** DOC-02 (propose adding DOC-13, because the docs must be deployed before you link to them)
- **Notes / pitfalls:** Do not link before the docs are live. Do not paste docs text into the project page: link instead, so there is one source.

### WEB-04 The v2 write-up
- **What to change:** When the new core and experiments exist (at least CORE-04 trips, CORE-11 metrics, EXP-01 scenarios, EXP-03 comparison), write the v2 story as a new section or a new blog post (`content/blog/traffic-simulator-v2.md`; see "Blog Post" in `personal-website\AGENTS.md`), and update the project page to describe the new tool honestly. Outline: (1) Where v1 stood and what was wrong with it. Use the audit honestly: cars wandered, no junction conflicts, wall-clock time, runs not repeatable, and a 4-way stop that did nothing. This is the "what I learned about vibe coding" honesty that made the wingsuit post work. (2) The review: an AI agent audited the whole project and wrote a recommendations file; Toast reacted. (3) How the work was divided between agents and what was delegated to cheaper models. (4) What is new: trips, junction conflicts, a simulation clock and seed, scenarios, fair comparison, results export, OpenStreetMap import, the docs. (5) A real example: the Kenilworth junction study from the worked example (DOC-07) with real numbers, if Toast has counts. (6) What it still cannot do (the Limits page), and what comes next (Hospital Bend). (7) How to use it, linking to the docs. Include two or three new screenshots (WEB-02), a before-and-after comparison, and a link to the repo. Check every claim against the live app on the day you write it. Follow the site's writing style (no em-dashes, South African English, conversational). Add a `relatedPosts` link both ways between the blog post and the project (the site makes related links work in both directions from one side). Update `completedAt` only if Toast says the project is complete; otherwise leave it. Update the `description` and `shortDescription` for the new capability.
- **Files:** `personal-website\content\blog\traffic-simulator-v2.md` (new), `personal-website\content\projects\traffic-simulator.md`, `personal-website\public\images\blog\*`
- **Done when:** the post builds, shows on `/blog/`, has a featured image and excerpt, no em-dashes, every capability claim was checked in the live app by the writer on the date of writing, and Toast has approved the text.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** CORE-11, EXP-03 (propose adding DOC-07 for the real example and OSM-03 if the import is part of the story)
- **Needs Toast:** decide when v2 is "done enough" to write about; supply real data (or say to use illustrative data and label it); approve the draft; run the deploy.
- **Notes / pitfalls:** Do not over-claim. The honest version of "it now compares designs fairly, within these limits" is a stronger story than "it is accurate". Publish dates must be real. Do not name real people or businesses without checking with Toast.

## Audit notes (outside this brief)

- Cross-check the in-app footer links: the app links to `https://seagers.co.za/...` (non-www). The canonical domain of the main site is `https://www.seagers.co.za`. The redirect works, but use the canonical address when the footer is next edited (UX-07 or REPO-01).
- The project's `images[0]` doubles as the link-preview image. This affects other project pages with WebP first images as well. It is a small improvement for the whole site, not just this page: a note for the personal-website backlog.
