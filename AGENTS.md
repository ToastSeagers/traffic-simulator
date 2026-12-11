# AGENTS.md: Traffic Simulator

<!-- Keep this file accurate. Update it in the same commit that moves files, adds scripts or changes behaviour (see DOC-12). -->

## Overview

A browser-based 2D traffic simulator on a real map. You draw a road network over OpenStreetMap, set up junctions (traffic lights, spawn and exit points), run vehicles through it and read throughput, journey times and bottlenecks. The purpose is to test local infrastructure changes (for example the junctions near Murray Road, Kenilworth, Cape Town) and back a proposal with numbers. Accuracy of vehicle reaction and queue clearance is what matters most.

Live at https://traffic.seagers.co.za. Owner: Toast Seagers, who directs the work. GitHub: `ToastSeagers/traffic-simulator`, branch `main`.

## Where the plan lives

- `docs/handoff/00-README.md`: **start here.** Ground rules for every agent, the list of briefs and the suggested order. Each brief (`01-*.md` to `10-*.md`) holds tasks with IDs (REPO, OPS, BUG, CORE, UX, EXP, OSM, ADV, DOC, WEB), each with "Done when", size, suggested model and dependencies.
- `docs/handoff/tracker/`: the task tracker source (`tasks.json`, `status.json`). Do not edit it unless your task says so.
- `docs/review/`: the review notes behind the briefs. The briefs win where they differ.
- Do one task per session, on a branch named `task/<ID>-short-name`. Never commit to `main` directly. Ask Toast before pushing, merging, deploying or deleting anything.

## Tech stack

| Layer | Technology |
|---|---|
| Language | TypeScript 7 in strict mode, ES modules (REPO-05). Vite compiles it; `tsc` only checks (`noEmit`) |
| Rendering | HTML5 Canvas drawn over a Leaflet 1.9.4 map (OpenStreetMap tiles). Leaflet comes from npm and Vite bundles it, not a CDN (REPO-06) |
| Build | Vite 8 (`vite.config.ts`) |
| Tests | Vitest 5, `node` environment |
| Hosting | 1-grid shared hosting, static files |

No UI framework, no backend. Keep it that way unless a task says otherwise.

## Commands

Run from the repo root. Needs Node.js 22.12 or newer in the 22 line, or Node.js 24 (see `engines` in `package.json`).

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm test` | Run Vitest once (`vitest run`) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run typecheck` | `tsc --noEmit` over `src/`, `tests/` and `vite.config.ts`. Must exit 0 |
| `npm run lint` | ESLint over the repo (flat config in `eslint.config.js`). Must exit 0 |
| `npm run format` | Prettier, writes changes (4-space indent, single quotes, 100 columns; Markdown is not formatted) |
| `npm run format:check` | Prettier check only. Must exit 0 |
| `deploy:dry`, `deploy` | Not added yet (OPS-02) |

Only the commands marked as existing are real: do not claim others run.

**CI** (`.github/workflows/ci.yml`, REPO-08) runs on pushes to `main` and on pull requests: `npm ci`, lint, format:check, typecheck, test and build on Node 24, then uploads `dist/` for 7 days. It never deploys. On pull requests a separate job prints a warning (it never fails) when `src/` changed without any change under `docs/`. Run the same five checks locally before pushing. Dependabot opens weekly update pull requests (`.github/dependabot.yml`).

**Tooling notes:** typescript-eslint needs the TypeScript JS API that TypeScript 7 lacks, so `eslint.config.js` redirects it to `@typescript/typescript6`, and `.npmrc` sets `legacy-peer-deps=true`. Once typescript-eslint supports TypeScript 7, remove both. After cloning, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` so `git blame` skips the Prettier reformat.

## Project structure

```
index.html, index.css     the page and its styles
src/                      the simulator (TypeScript modules)
  engine.ts               app start and the requestAnimationFrame loop; needs a DOM
  ui.ts                   DOM, panels and event listeners; needs a DOM
  map.ts                  Leaflet setup and lat/lng to screen conversion
  renderer.ts             Canvas drawing only
  graph.ts                Graph, Node, Edge; JSON save and load; MapFileError
  physics.ts              IDM car-following, spawning, entry queues, routing choice, metrics
  trafficLights.ts        signal controllers and phase grouping
  geo.ts                  bearings (latitude-corrected, radians anticlockwise from east) and distances in metres
  loopTiming.ts           frame-time clamp (100 ms)
  validate.ts             limits for typed numbers and the editor fields
  types.ts                shared types: LatLng, NodeType, LightState, MapView, Bounds and the map file (NodeJSON, EdgeJSON, GraphJSON)
  dom.ts                  byId(): getElementById that throws when the element is missing
public/                   copied as is into the build (includes help.md, the in-app Help text)
examples/                 sample maps to import (kenilworth-murray-road.json)
tests/                    Vitest tests; fixtures/ holds small maps; __snapshots__/ holds the golden snapshot
docs/handoff/, docs/review/   the plan (see above)
```

REPO-09 (split the simulation from the UI into `src/sim/`) will move these files. Update this map in the same commit that moves them.

## Architecture rules

1. **Separation of concerns by module** (table above). Canvas code stays in `renderer.ts`, DOM code in `ui.ts` and `engine.ts`, maths in `physics.ts` and `trafficLights.ts`.
2. **Target: the simulation runs independently of the frame rate.** Today the loop passes the frame time to the physics, capped at 100 ms by `clampFrameDelta` in `src/loopTiming.ts` (the BUG-09 stopgap). There is no fixed step, so results still depend on how fast the browser draws. CORE-02 adds the fixed time step. Do not add new code that depends on the frame time.
3. **No new objects in the render loop.** Pre-calculate complex maths. Use object pooling for vehicles if counts pass about 1000 (not done yet).
4. **The road network is a directed graph.** Nodes are intersections, edges are road segments. A two-way road is two edges linked by `pairedEdgeId`.
5. **Target: the simulation core is free of the DOM.** Once REPO-09 lands, nothing in `src/sim/` touches `document`, Leaflet, `performance.now()` or bare `Math.random()`. Time comes from the sim clock, randomness from the seeded generator. Today `physics.ts` still uses `performance.now()` and `Math.random()`: do not add more.

## Data model and JSON format

A saved map is JSON written by `Graph.toJSON()` and read by `Graph.fromJSON()`:

- `version` (currently `2`, `MAP_FILE_VERSION` in `graph.ts`; the file's shape is `GraphJSON` in `types.ts`), `nodes`, `edges`, `nodeCounter`, `edgeCounter`, and an optional `view` (`lat`, `lng`, `zoom`, the saved map view; `Graph` only carries it, the UI reads and writes it).
- Node: `id`, `lat`, `lng`, `name`, `type`, `inflowRate` (vehicles per minute, 0 to 100), `phaseTimings` (an object `{ [incomingEdgeId]: seconds }`, 5 to 120 s per road, default 15 s; BUG-08). A phase uses the value of its first road. Keyed by road, so timings survive roads being added or removed.
- Node `type` is one of `none`, `traffic_light`, `stop_sign`, `inflow_outflow`.
- Edge: `id`, `startNodeId`, `endNodeId`, `speedLimit` (km/h), `controlPoints` (bend points), `pairedEdgeId`.
- `fromJSON` validates everything first and only then replaces the map. A bad file throws `MapFileError` (message safe to show to the user) and leaves the current map untouched. Problems it can repair are returned as `{ warnings }`. Version 1 files (phase timings as a positional array per node) are converted on load.
- **Saved maps keep loading.** Never break an existing map file. If the format changes, bump `version` and convert older files on load.

## What the simulation does today (and does not)

- Vehicles follow the Intelligent Driver Model (IDM) in `physics.ts`. Traffic lights run phases with amber and an all-red gap. Phases are grouped from approach geometry.
- `inflow_outflow` nodes spawn vehicles at their rate; a blocked entry puts the vehicle in an entry queue ("Waiting to enter" on the dashboard) instead of stacking cars.
- Vehicles pick a **random** outgoing edge at each junction. There is no routing or trip planning yet (tracked in brief 04).
- `stop_sign` is stored and drawn but **never read** by the physics: a 4-way stop does nothing. Junctions have no conflict handling (cars can drive through each other).
- Metrics use wall-clock time, and runs are not repeatable (no seed). Treat the numbers as indicative only until brief 04 lands.
- Other gaps (lanes, advanced metrics, pooling) live in the task briefs and `docs/handoff/tracker/tasks.json`, not here. Do not describe them as working.

## Testing: the safety net

- Run `npm test` and `npm run build` before every commit. Both must pass.
- Write or update a test with every behaviour change. A simulation change needs a test that shows the behaviour, not just that the code runs.
- `tests/golden.test.ts` pins the whole simulation against `tests/__snapshots__/golden.test.ts.snap`. **The golden snapshot only changes in a commit whose message says `golden: <why>`.** Refactors (REPO-05, REPO-09) must keep it green without editing it.
- Known wrong behaviour is pinned with clearly marked tests, and fixed behaviour is waiting as `it.todo`. A BUG task flips them.
- `src/engine.ts` and `src/ui.ts` need a DOM, so Vitest does not import them (the environment is `node`). Test logic by keeping it out of those files.
- Vitest config key names change between majors: check https://vitest.dev/guide/ before editing the `test` block.

## Coding conventions

- **South African English** in code comments and anything a user reads (colour, behaviour, synchronise, centre, metres).
- **No em-dashes** in docs, comments or UI copy. Use commas, colons or brackets.
- **Metric units only**: km/h, metres, seconds.
- **South Africa drives on the left.** Right turns cross oncoming traffic, two-way roads draw on the left, slower traffic keeps left.
- **TypeScript is strict**: no `any`, `@ts-ignore` or `@ts-expect-error`. Use `import type` for types (`verbatimModuleSyntax`), no `.js` extension in imports, `byId()` from `src/dom.ts` for DOM lookups, and narrow `unknown` (for example parsed JSON) with checks, not casts. `noUncheckedIndexedAccess` is off on purpose.
- Small, modular functions. JSDoc on physics formulas: say what the inputs and outputs are and their units.
- Brand imagery is a toast as in "cheers" (clinking champagne glasses), never bread.
- LF line endings.

## UI and design work

Any task that changes how something looks or is laid out (editor, panels, dashboard, charts, help pages, icons, share images) **starts by invoking the `frontend-design:frontend-design` skill** (ground rule 12 in `docs/handoff/00-README.md`). Write the short design plan first. Until UX-11 sets a visual direction, keep to the current look and make no theme-wide changes. Docs move with the code: see Documentation below.

## Documentation

Any change a user can see, or that changes what a number means, must update `docs/user/` in the same pull request: the reference page, the guide page, `docs/user/whats-new.md`, the page's `applies_to` and `last_verified`, its `_sources.json` entry, and any `<!-- verified: ... -->` comment whose line changed. If a limit is fixed, update the limits page and its `status`. If you add a feature that is not documented yet, add the page or mark it `planned`. Use plain words, South African English and no em-dashes. If nothing user-visible changed, say so in the pull request. `.github/pull_request_template.md` has the checklist.

`docs/user/` is not set up yet (DOC-01, the documentation plan, waits on Toast's decision), so `whats-new.md` is the only page for now. The in-app Help text in `public/help.md` is updated in the same branch.

## Git and secrets

- Commit as the repo-local git identity. **Do not change git config.**
- **Never commit `.env*` files** (`.env.local` will hold deploy credentials). `.env.example` is the only one that may be tracked.
- Never push, merge or force anything without Toast's say-so.
- Commit messages end with the `Co-Authored-By` line for the model that did the work.

## Deployment

The site is uploaded by hand to 1-grid today. OPS tasks will add `npm run deploy` (and `deploy:dry`). Once that exists, deploy only through it, never by dragging files. **Never deploy without the owner's go-ahead.**

## Known issues

Fixes are tracked as BUG tasks in `docs/handoff/03-bugs-and-safety.md`. Check the tracker before "fixing" something that is already planned. When you notice a new problem, report it as a suggested task rather than fixing it inside an unrelated branch.
