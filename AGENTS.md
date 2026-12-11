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
| `npm run typecheck` | `tsc --noEmit` over `src/`, `tests/` and `vite.config.ts`, then again with `tsconfig.sim.json` over `src/sim` alone (no DOM types). Must exit 0 |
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
src/
  sim/                    the simulation core: plain TypeScript, no DOM, runs in Node and a Web Worker
    index.ts              barrel: the only thing src/app imports
    clock.ts              SimClock: whole-step counter, now = step / 10 s (the only source of time)
    simulation.ts         Simulation { graph, trafficLights, physics, clock }: init(), step(), runFor(s), runUntil(), reset(), getMetrics()
    physics.ts            PhysicsEngine: spawning, entry queues, car-following loop, routing choice; calls the metrics hooks
    metrics.ts            MetricsCollector and SimMetrics: delay, queues, stops, travel times, throughput, warm-up, gridlock (CORE-11)
    vehicle.ts            Vehicle (its constructor takes the spawn time)
    following.ts          per-road vehicle lists (EdgeOccupancy) and findLeader: the leader search along the route (CORE-05)
    junctions.ts          giving way where there is no signal (CORE-06) and the all-way stop (CORE-07): movements, ranks, conflicts from geometry, the pure canEnter and canGoAllWayStop checks, the scans for approaching vehicles
    idm.ts                calculateIDM: the IDM car-following formula
    turns.ts              turn and curve speeds (CORE-14): turnSpeed(e, f) from the heading change, curveLimits(edge) from the bend points, TurnLimits cache, accelerationUnderLimit (braking that starts a braking distance out), sampleSpeedFactor (the per-driver desired-speed factor)
    signals.ts            TrafficLightSystem and TrafficLightController: run a signal plan as a state machine (green, amber, all red per phase, plan offset); `getState(edge, outEdgeId?)` is per movement
    signalPlan.ts         signal plans (CORE-10): the automatic plan, reading one from a file, edit helpers (add, remove, reorder phases, add, take out, move movements), `planProblems` (what the editor warns about), movement labels
    phaseGroups.ts        grouping roads into opposite pairs by approach bearing and the per-road green times of plans that were never edited (re-exported by signals.ts)
    runner.ts             runSimulation(request, hooks): one headless run from project text, scenario id and seed, in chunks of 10 simulated seconds, with progress and cancel; the worker message types (EXP-02). The same code runs in Node tests and in the Worker, so results equal a main-thread run
    stats.ts              pure statistics for comparing runs: mean, sample sd, the t quantile (table to df 30, then interpolated), `summarise` (95% interval of the mean), `pairedDifference` (per seed, proposal minus baseline, percentage only when the baseline mean is big enough), `verdictFor` (better, worse or unclear from whether the interval excludes 0) (EXP-03)
    compare.ts            `compareRuns`: finished runs per scenario (same seeds, same order) in, rows of measures out (overall, per approach, per exit) with each scenario's summary and each proposal's paired difference and verdict; `runProblem` leaves out gridlocked runs and runs with a large backlog (25% of cars generated and at least 10 still waiting to enter) and the row verdict becomes `unreliable` (EXP-03)
    scenario.ts           scenarios as pure data: apply overrides to a base, diff a map against its base, read and validate scenarios from a file (EXP-01)
    graph.ts              Graph, Node, Edge; JSON save and load; MapFileError; splitEdge (joins a side road onto a road)
    geometry.ts           distances in metres, bearings (radians anticlockwise from east), edge length and position along an edge
    validate.ts           limits for typed numbers and the editor fields
    params.ts             DEFAULT_PARAMS: tunable values with their sources (look-ahead, braking limit, amber deceleration, start-up reaction time, driving side, junction and gap-acceptance values)
    routing.ts            findRoute (Dijkstra on free-flow time), RouteCache, classifyTurn
    demand.ts             trips: validateDemand/checkDemand, ArrivalGenerator, migrateInflowRates
    rng.ts                seeded random numbers: createRng (mulberry32), named streams (deriveStream, RngStreams), hashSeed
    types.ts              shared types: LatLng, NodeType, LightState, MapView, Bounds and the map file (NodeJSON, EdgeJSON, GraphJSON)
  osm/                    the OpenStreetMap import (OSM-02): plain TypeScript, imports only `../sim`; everything but overpass.ts is pure. Design: docs/design/osm-import.md
    config.ts             every constant with its reason: endpoints (private.coffee first), limits (warn 2 km2, refuse 4 km2 or a 3 km side, confirm above 3000 edges), classes, speed defaults
    types.ts              response, options, context and summary types; OsmImportError
    context.ts            the flat projection centred on the box (same constants as sim-core) and the graph surgery that keeps `ctx` in step: joinAtNode, mergeNodes, splitEdgeAtPoint, removeEdgeAndPair (OSM-03)
    query.ts              roundBox, boxAreaKm2, checkBox, buildQuery, cacheKey
    tags.ts               wayVerdict, parseDirection, parseMaxspeed, speedFor, lanesFor, turnLanesFor, roadName
    convert.ts            validateResponse and convertOverpass: clip to the box, junctions, segments, paired edges, names (deterministic: ways in id order, no map iteration decides anything)
    overpass.ts           fetchOverpass: POST (keeps the Referer), one fallback endpoint, runtime-error remarks and HTML error pages count as failures, one request at a time, 30 s per request and 50 s in all, 5 s between network requests and 30 s after both servers fail (a `wait` error says how long; `resetOverpassState()` for tests), IndexedDB cache (7 days, 20 entries); fetch, cache and clock injectable (browser only)
    simplify.ts           simplifyTopology (drop stubs under 15 m, fold real junctions joined by a road under 20 m into one, join plain degree-2 nodes when name, class, speed, lanes and one-way shape agree, drop cut-off pieces unless they hold a boundary point) and simplifyGeometry (Ramer-Douglas-Peucker, 1.5 m, mirrored on two-way roads). Never merges boundary points or a roundabout. `options.simplify = false` skips both (the tests' `options()` helper does; pass `simplify: {}` to turn it on) (OSM-03)
    controls.ts           applyControls (OSM-04), runs after simplifyTopology on the final junctions and reads the full OSM point lists in `ctx.edgePoints` (geometry thinning leaves them alone). `highway=traffic_signals` on a junction makes it `traffic_light`; one on a road snaps to the nearest junction within 40 m along the road (`traffic_signals:direction` or `direction` = forward|backward, relative to the OSM way, limits it to that travel direction and the junction ahead; with no direction the nearer end wins and a gap under 5 m is reported as ambiguous); further away it is mid-block and ignored; boundary points never light. Lit junctions within 30 m (cluster width capped at 60 m) merge into one node through `mergeNodes`. `crossing=traffic_signals` alone is never read. `highway=stop|give_way` sets `Edge.endControl` on the road that ends at the junction (a sign on a road marks the road that reaches a junction within 40 m ahead; on a junction node with `stop=all` every road, with a direction the matching roads of its own way, with none the roads that end their way there); a junction where every incoming road is `'stop'` (at least two) becomes `stop_sign`. Counts go to `summary.controls`, plus a `signalTimings` warning (default 15 s greens). Config in `CONTROLS` (config.ts)
    index.ts              importOverpass(json, options) -> { graph, summary }: convert, simplifyTopology, applyControls, [restrictions, stops: OSM-09, 08 plug in here], simplifyGeometry, finish
  app/                    the browser app: needs a DOM; may import from ../sim (index.ts) only
    main.ts               app start and the requestAnimationFrame loop (index.html loads this)
    dashboard.ts          renderDashboard(metrics) writes the numbers into the page; DashboardTimer limits it to 4 Hz
    ui/chartScale.ts      pure chart maths: niceTicks, timeTicks, linearScale, downsample (max 300 points a line), rollingRatio, buildChart (scales, ticks, paths), tableRows (EXP-04, tested)
    ui/chartData.ts       pure: MetricSeries or the Fast run points turned into chart specs (cars, queues, delay; delay is a 5-minute rolling ratio of sums)
    ui/chart.ts           ChartSet: draws the specs as SVG figures with legend, dash patterns, pointer readout and a <details> table; colours are --chart-1 to --chart-4 in index.css (no library)
    ui/liveCharts.ts      the Charts box under the Dashboard: redraws on the dashboard's 4 Hz timer, only while open and when sim time moved
    ui/metricsText.ts     the metrics in plain words for the Dashboard and the Fast run list (no DOM, tested)
    history.ts            History (snapshot list, 100 undo steps) and GraphHistory (undo and redo through onChange; snapshots come from an adapter, the app passes the whole project including scenarios; UX-01, EXP-01)
    ui.ts                 UIManager: wires the panel (mode and tool buttons, Export / Import, keyboard) to the modules below
    ui/                   one job per file (UX-10)
      selection.ts        SelectionModel: the selected node or road, the road start while drawing, subscribe(); the renderer reads it
      inspector.ts        the Selection panel: node and road forms that save live on `change` and when a field is left (no Update buttons), message line, deleteSelection() (UX-16)
      contents.ts         mapContents(): the junction and road list items in plain words (no DOM, tested)
      contentsList.ts     the collapsible "Map contents" list: one Tab stop, arrow keys, Enter selects and pans the map
      scenarioPanel.ts    the Scenario box in the panel: picker, New, Duplicate, Rename, Delete, the list of changes (EXP-01)
      phases.ts           the light plan editor in the node panel (CORE-10): a block per phase, the movement lists, offset, warnings; `editPlan` applies one control to a copy of the plan
      demand.ts           "Where do cars from here go?": the trip rows of a spawn/exit point
      fields.ts           number field checks and the messages under them
      mapInput.ts         pointer handling on the map: select, drag, bend points, draw roads (preview line, snapping, joining onto a road: UX-17)
      drawSnap.ts         pure: what a Draw Road click would hit (junction, road or ground) within 12 px
      roadScale.ts        pure: pixels per metre, car and road sizes, and the side-by-side offset of two-way roads (UX-04; drawing only)
      status.ts           showMessage(): the status line under Help (replaces alert); tool hints
      names.ts            junction and road names in words for messages and the Selection line
      startCheck.ts       the warning when Start is pressed on a map with no roads or no spawn point
      help.ts             the Help dialog (loads public/help.md)
      shortcuts.ts        SHORTCUTS: the one table of keys; resolveShortcut() decides what a key press does (UX-13)
      shortcutsDialog.ts  the Keyboard shortcuts dialog (opens with ?), built from the same table
    io/mapFile.ts         export to and import from a map file in the browser
    autosave.ts           Autosave: saves the map and view to localStorage (key trafficSim.autosave.v1, 500 ms after the last edit, view after 1 s), restores it through Graph.fromJSON, pauses on another tab's change (UX-02); pure and tested with a fake storage
    startup.ts            startSession(): what happens when the page opens: autosave restore, the example picker, the welcome, the empty-map start (UX-02, UX-07). Its styles are in ui/startup.css
    io/examples.ts        reads public/examples/index.json and fetches an example map (relative URLs, so a sub-path deploy works)
    ui/welcome.ts         the welcome <dialog> (first visit only, localStorage key trafficSim.welcomeSeen) and its show/seen rules
    ui/notice.ts          showNotice(): a notice with buttons under the Help button (restored map, other tab, autosave off)
    map.ts                Leaflet setup and lat/lng to screen conversion; setRoadCredit() adds the OpenStreetMap road credit while imported roads are on the map (OSM-05)
    osmImport.ts          Import roads (OSM-02), app side, no DOM: size check, fetch (injectable), convert, the summary in words
    ui/importRoads.ts     the Import roads block in the Edit panel: size line, confirm before replacing a map, progress with Cancel, the summary, the ODbL credit (styles in ui/importRoads.css)
    search.ts             Search for a place (OSM-06): Nominatim URL, one request queue (1.1 s gap), cache, 403 or 429 stop; no DOM
    renderer.ts           Canvas drawing only
    loop.ts               pure loop maths: planSteps/planFrame (accumulator, step cap), SpeedMeter
    speedControl.ts       the speed buttons (1x, 5x, 20x, Max) and the achieved-speed line
    scenarios.ts          ScenarioController: base map, scenarios, the open one, where an edit goes, project file text (EXP-01; no DOM, tested)
    headless.ts           runHeadless(request, onProgress) and runSeeds(base, seeds): start the Web Worker, progress, cancel (terminates it), a pool of up to min(4, cores - 1) workers with results in seed order; the worker is injected so tests use a fake (EXP-02)
    headless.worker.ts    the thin worker shell: calls runSimulation, posts progress about 4 times a second, then the result or an error. Vite emits it to dist/assets/ (EXP-02)
    ui/fastRun.ts         the Fast run box: warm-up and run length, Run now (fast), progress bar, Cancel, the result list and, after a run, its charts (EXP-02, EXP-04), plus its download and print buttons (EXP-05)
    compareRun.ts         `runComparison`: baseline then each proposal through `runSeeds` on seeds 1..N, one scenario after another, then `compareRuns`; progress and cancel; `runSeeds` injectable for tests (EXP-03; no DOM)
    ui/comparePanel.ts    the Compare scenarios box: tick scenarios, runs (3 to 50), warm-up and length, Run, Cancel, Show results; opens the results dialog; a change to the project clears the result; the results dialog has the download and print buttons (EXP-05; styles in ui/compare.css)
    ui/compareResults.ts  draws a Comparison into the results dialog: warnings first, one table per proposal (Base, proposal, difference with range, verdict), approaches and exits under `<details>`; text only via textContent
    ui/compareText.ts     the comparison in plain words: figures, plus-or-minus, change, verdict sentences, few-runs and left-out-run warnings (no DOM, tested)
    export/               saving and printing results (EXP-05). `csv.ts` (cells, quoting, number format, formula guard, `csvFile`), `meta.ts` (app version and commit, the "# " comment lines, file names, dates), `runExport.ts` (a Fast run's figures and minute-by-minute CSV), `comparisonExport.ts` (a comparison's summary and every-run CSV), `reportData.ts` (the printable report as plain data: runReport, comparisonReport), all pure and tested; `reportView.ts` + `report.css` draw it into the hidden `#print-report` and call `window.print()`; `context.ts` (build, map name from localStorage `trafficSim.mapName`) and `download.ts` are browser only
    ui/exportActions.ts   the "Map name for downloads and reports" field in the panel (EXP-05)
    seedControl.ts        the run number box and its "Pick random" button (the app may use Math.random, the core may not)
    dom.ts                byId(): getElementById that throws when the element is missing
tsconfig.sim.json         compiles src/sim with no DOM lib, so browser APIs there fail to compile
public/                   copied as is into the build (includes help.md, the in-app Help text)
examples/                 kenilworth-murray-road.json, the map the golden test and boundary test run on
public/examples/          the maps the app offers: index.json (file, title, description, teaches, featured), kenilworth.json (a copy of the test map plus view and meta), and single-light, t-junction, loop, merge written by scripts/make-examples.mjs (anchor, metres east/north); each has an optional top-level meta {title, description} that the loader ignores
tests/                    Vitest tests: sim/ (core, plus boundary.test.ts that runs it headless), app/, fixtures/ (small maps), golden.test.ts with __snapshots__/ (the golden snapshot)
docs/handoff/, docs/review/   the plan (see above)
```

The boundary is one-way: `src/app` imports `src/sim`, never the other way. `tsconfig.sim.json` and the ESLint rules for `src/sim/**` in `eslint.config.js` enforce it.

## Architecture rules

1. **Separation of concerns by module** (table above). Canvas code stays in `renderer.ts`, DOM code in `ui.ts` and `ui/` (panel code), `dashboard.ts` and `main.ts` (all in `src/app/`), maths in `src/sim/` (`physics.ts`, `idm.ts`, `signals.ts`).
2. **The simulation runs independently of the frame rate.** `Simulation.step()` advances exactly 0.1 s (`SimClock`). The app loop (`src/app/loop.ts`) keeps an accumulator: real frame time (clamped to 0.25 s) times the speed (1, 5, 20, or max) gives the steps owed, capped at 200 a frame. Pausing runs no steps. Do not add code that depends on the frame time.
3. **No new objects in the render loop.** Pre-calculate complex maths. Use object pooling for vehicles if counts pass about 1000 (not done yet).
4. **The road network is a directed graph.** Nodes are intersections, edges are road segments. A two-way road is two edges linked by `pairedEdgeId`.
5. **The simulation core is free of the DOM (REPO-09).** Nothing in `src/sim/` touches `document`, `window`, `performance`, Leaflet, `src/app` or bare `Math.random()`: `tsconfig.sim.json` (no DOM lib) and the ESLint rules fail the build if it does. Time is passed in: `Simulation.step(deltaMs, nowMs)` and `PhysicsEngine.update(deltaMs, graph, nowMs)` take the timestamp (the app passes the animation frame timestamp, tests pass simulated time). Randomness is seeded (CORE-03): `new Simulation(graph, { seed })`, and `reset(seed)` reseeds everything. Draws come from named streams in `src/sim/rng.ts` (`RngStreams.get(name)`), one per trip (`demand:<fromId>><toId>` per trip, `routing` reserved, see `STREAMS` in `physics.ts`), so adding a trip elsewhere never changes another trip's draws. Stream names are part of the contract: renaming one changes every seeded result. The seed is saved in the map file as `run.seed`. CORE-02 replaced `nowMs` with the sim clock. `src/app` imports only from `src/sim/index.ts`.

## Data model and JSON format

A saved map is JSON written by `Graph.toJSON()` and read by `Graph.fromJSON()`:

- `version` (currently `7`, `MAP_FILE_VERSION` in `src/sim/graph.ts`; the file's shape is `GraphJSON` in `src/sim/types.ts`), `nodes`, `edges`, `nodeCounter`, `edgeCounter`, an optional `view` (`lat`, `lng`, `zoom`, the saved map view; `Graph` only carries it, the UI reads and writes it) and `run: { seed }` (the run number, an unsigned 32-bit whole number, CORE-03; added in version 3, files without it load with seed 1, a bad seed loads as 1 with a warning) and `demand: DemandEntry[]` (CORE-04, added in version 4: `{ from, to, vehPerHour }`, node ids, 0 to 10000 an hour, fractions allowed; bad entries are skipped with a warning each; `Graph.setDemand` sets them, removing a node removes its trips), and, from version 5 (EXP-01), `scenarios: ScenarioJSON[]` and `activeScenario: string | null`. The top-level nodes, roads and trips are always the **base map**; `Graph` ignores the two scenario keys (see below).
- Node: `id`, `lat`, `lng`, `name`, `type`, `phaseTimings` (an object `{ [incomingEdgeId]: seconds }`, 5 to 120 s per road, default 15 s; BUG-08). A phase uses the value of its first road. Keyed by road, so timings survive roads being added or removed. `phaseTimings` only feeds the **automatic** plan, for a light with no `signalPlan` of its own.
- **Signal plans (CORE-10, version 7).** An optional node field `signalPlan = { offset, phases: [{ id, name, movements: [{ inEdgeId, outEdgeId }], green, amber, allRed }] }` (seconds; green 5 to 120, amber 1 to 10, all red 0 to 10, offset 0 to 300, at most 12 phases). A movement is one road in and one road out; it may be in several phases, and a movement in no phase never gets green. A light with no plan runs the **automatic** plan (`autoPlan`: opposite roads grouped by bearing, every movement of a road in its phase, the node's `phaseTimings` for green, 3 s amber, 2 s all red), which is exactly how lights behaved before plans, so old maps and the golden snapshot are unchanged. The plan is stored on the node the first time someone edits it in the panel (not on first start: the simulation never changes the map). Because it names roads by id, a road added to a planned junction has no movements until placed in a phase (the panel warns, and cars on it wait at red); a removed road is taken out of the plan and a split road keeps its movements. The loader (`readSignalPlan`) drops movements whose roads are not on the node with a warning and falls back to the automatic plan when nothing usable is left. Version 6 and older files have no `signalPlan` and load unchanged. The state of a light is per movement: `trafficLights.getState(edge, outEdgeId)` (without `outEdgeId`: the best any movement of the road has, which is what the renderer shows). Physics asks with the vehicle's next road, so a protected right-turn phase is green for the turn and red for through traffic on the same road. With a single lane per road, a car waiting for its own phase blocks the cars behind it, whatever they want to do.
- Node `type` is one of `none`, `traffic_light`, `stop_sign`, `inflow_outflow`.
- **Imported roads (OSM-02, version 6).** All optional, all carried by `Graph`: edge `name`, `highway` (class, one of `HIGHWAY_CLASSES`), `lanes` (this direction, 1 to 6, absent = unknown), `turnLanes`, `speedSource` (`'tag'` or `'default'`: editing a speed by hand removes it), `osmWayIds`; node `osmIds`; top level `attribution`, `license` and `sources` (one per import: endpoint, OSM data time, fetch time, box, classes). With a valid `sources` list the loader always sets the standard credit (© OpenStreetMap contributors, ODbL 1.0), so editing the file cannot strip it. A split road keeps the details on both halves. An imported map is a derived database under ODbL: sharing it needs the credit and the same licence. The simulation ignores these fields. OSM-04 adds the optional edge field `endControl` (`'stop'` or `'give_way'`, a sign where the road meets its end junction; read and written by `Graph` without a version change, kept on the second half when a road is split). The simulation does not read it: only an all-way stop (`node.type = 'stop_sign'`) changes behaviour, and `give_way` is stored only.
- **The import never touches the live map.** `importOverpass` builds a new `Graph`; the app applies it with `UIManager.loadMapText(graph.toJSON())`, so it is one undo step and replaces the whole project (base map, no scenarios, no trips: cars start once the user adds trips on a boundary point). Network and cache are injected (`fetchImpl`, `cache`, `now`), tests never use the network, and the fixtures `tests/fixtures/overpass-*.json` are frozen.
- Optional `meta: { title, description }` (example maps only; `fromJSON` ignores it and `toJSON` does not write it).
- Edge: `id`, `startNodeId`, `endNodeId`, `speedLimit` (km/h), `controlPoints` (bend points), `pairedEdgeId`.
- `fromJSON` validates everything first and only then replaces the map. A bad file throws `MapFileError` (message safe to show to the user) and leaves the current map untouched. Problems it can repair are returned as `{ warnings }`. Version 1 files (phase timings as a positional array per node) are converted on load. Version 3 and older nodes had `inflowRate` (vehicles per minute, 0 to 100): on load each is spread evenly over the other spawn/exit nodes reachable from it (`migrateInflowRates` in `demand.ts`), with a warning to check the trips; one that reaches none is dropped with a warning.
- **Scenarios (EXP-01).** A scenario is `{ id, name, notes, overrides, run }`. `overrides` holds only changes against the base: `plans` (CORE-10: junction id to a whole signal plan that replaces the base's, or `null` for the automatic plan; absent when empty, so older scenario files are unchanged; `diffAgainstBase` compares the live plan with the base plan minus closed roads, `listChanges` says "Signal plan at A: 3 phases, 45 s cycle", `countChanges` counts one per junction; the plan travels through `applyScenarioJSON` and so through headless runs and Compare scenarios), `lights` (junction id to `{ roadId: green seconds }`, for lights with no plan of their own; ignored where the junction has a plan), `speeds` (road id to km/h), `closed` (road ids, taken out of the network) and `demand` (trips that differ; a rate of 0 removes the base's trip). `run` is `{ seed, warmupSeconds, durationSeconds, runs }`, stored for EXP-02 and EXP-03 and not used yet. `src/sim/scenario.ts` is the only place that knows the format: `applyScenario`/`applyScenarioJSON` (base in, plain map out, base never changed), `diffAgainstBase` (what a live map differs by, or why it is refused), `parseScenarios`/`sanitiseOverrides` (all bad entries dropped with warnings), `listChanges`. A scenario cannot add, move or remove junctions, add roads or change a junction type. Version 4 and older files load as a base map with no scenarios.
- **How the app uses them.** The live `Graph` always holds what is shown: the base map, or base plus the open scenario's overrides, so the renderer and simulation are unchanged. `src/app/scenarios.ts` (`ScenarioController`, no DOM) keeps the base while a scenario is open. After every edit in a scenario it diffs the live map against the base and stores the result as that scenario's overrides; a layout edit is put back and refused. Edits on the base prune overrides that point at something removed. It must be created before `GraphHistory`, so a refused edit is undone before it is recorded. Files, autosave and undo all go through `toProjectText()` and `loadProjectText()`, never `graph.toJSON()`/`fromJSON()` directly. Undo snapshots the whole project (base, scenarios and which is open), so creating, renaming, deleting or switching a scenario is an undo step.
- **Saved maps keep loading.** Never break an existing map file. If the format changes, bump `version` and convert older files on load.

## What the simulation does today (and does not)

- Vehicles follow the Intelligent Driver Model (IDM) in `physics.ts`. Traffic lights run phases with amber and an all-red gap. Phases are grouped from approach geometry. On amber a driver decides once: stop if `v^2 / (2 * 3.7) <= distance to the line - 0.75 m`, otherwise go through (CORE-09). A stopped vehicle that is free to move off waits 0.3 s first, so a queue starts as a wave and loses about 2 to 2.5 s at the start of green.
- Traffic is **trips** (CORE-04): `graph.demand` is a list of `{ from, to, vehPerHour }` between `inflow_outflow` nodes. Each pair has its own Poisson arrivals (`ArrivalGenerator` in `demand.ts`, stream `demand:<from>><to>`). When a trip starts, `findRoute` (`routing.ts`: Dijkstra over roads on free-flow time, small turn penalties, U-turns only at dead ends) gives the vehicle its `route` (road ids) and the vehicle follows it. It despawns only at its destination. Routes are cached in `RouteCache` and dropped when `graph.revision` changes (every `notifyChanged`). A trip with no path, a bad rate or an end that is not a spawn/exit point is reported by `validateDemand`/`checkDemand` and never spawns. A new vehicle joins a FIFO queue per entry road ("Waiting to enter" on the dashboard) and is released, one per step, once the gap to the car ahead is the equilibrium gap for that car's speed (at most `vehicle.entrySpeedFraction`, 0.8, of the limit; only `s0` behind a stopped car, anywhere on an empty road), entering at that speed (CORE-16). A fed lane carries about 1,700 veh/h.
- **Look-ahead (CORE-05):** each road keeps its vehicles in order in a linked list (`following.ts`, `physics.occupancy`; `addVehicle`/`removeVehicle`, never push to `physics.vehicles`). A vehicle's leader is the car ahead on its road or, if it is the front car, the nearest car along its `route` on the next roads, within 150 m (`DEFAULT_PARAMS.lookAhead`, which also sets how far a signal is heeded). Gaps are bumper to bumper across the node. If the next road has a car whose rear is within `s0` of its start and the vehicle could no longer stop short of the line if that gap closed (closer than its braking distance at `maxDecel` plus `s0`), it treats the end of its own road as a stopped obstacle (it waits for room); otherwise the car ahead is its ordinary leader, so a queue leaves a light about 2.0 s apart per car (about 1,790 veh/h at 60 km/h, start-up lost time 2.5 s; CORE-16); a red signal at the end of a later road is also an obstacle. A hard guard (`minEntryGap`, 0.1 m) never lets a vehicle onto a road where it would touch the car already there. Braking is capped at 9 m/s squared (`vehicle.maxDecel`). So queues spill back through nodes and cars joining one road from two roads do not overlap.
- **Giving way (CORE-06, `junctions.ts`):** every node with two or more roads coming in (and a `traffic_light`, see CORE-08 below) gets a table of **movements** (one per road in and road out, no U-turns except at a dead end), rebuilt when `graph.revision` changes (`physics.junctions`). The **main road** is picked automatically: of every pair of arms that carry traffic between them, the one with the higher of the two speed limits, then the straighter (ties by node id); there is no "main road" setting yet (design: `endControl` on edges, not built). A movement from a main arm is `majorThrough`/`majorLeft` (rank 1) or `majorRight` (rank 2); from another arm `minorLeft` (rank 2, which includes any minor movement that only merges), `minorThrough` (3) or `minorRight` (4). Two movements **conflict** by geometry: same road out is a `merge`, and chords between the entry and exit points round the node that interleave are a `cross` (`classifyPair`; the entry point sits just clockwise of its arm for traffic on the left, so a right turn crosses the oncoming through movement, and `drivingSide: 'right'` mirrors it). A front vehicle within braking distance plus 10 m of its line asks `canEnter`: a conflicting vehicle of a smaller rank must arrive at least `requiredLag` seconds after it (`DEFAULT_PARAMS.gap`, HCM critical gaps 4.1 s to 7.1 s; a vehicle following others through one gap needs the gap to last `tc + n * tf` from the first, never under `tc - tf` after itself), conflicting vehicles of the same rank go first come first served (arrival time, then vehicle id), and a crossing vehicle still within 6 m of the junction on its exit road refuses everyone (`occupied`). Refused, the line is a stopped obstacle (the car rests about 2 m back and creeps up on IDM). Allowed, and unable to stop, it is **committed** and never refused again at that line. A stopped head car counts from the stop line (`s0` less distance, plus the 0.3 s start-up, CORE-16), because the critical gap is measured from there, and it commits when told to go. A queue's stopped head is counted as approaching but the cars behind it are not (otherwise two queues wait for each other for ever). A car waiting for a gap behind heavy main-road flow can wait a long time: that is meant, and shows as delay. There is no impatience rule. Vehicles have an `id` (given when they join a road) for tie-breaks.
- **Metrics (CORE-11, `metrics.ts`):** `MetricsCollector` only observes. The physics calls its hooks (`onGenerated`, `onEntered`, `onCrossed` at each road end, `onCompleted`) and `afterStep` once a step; the exact definitions are in the file's header comment and in `public/help.md`. `Simulation.getMetrics()` returns a plain `SimMetrics` (no Maps): totals since the start, a `window` after the warm-up (mean delay, travel times both ways, stops per car, mean speed, throughput), per-approach delay and queues, per-exit throughput, a gridlock flag and the worst approach (the bottleneck). An approach is a road ending at a traffic light, a stop sign or a junction in the conflict table. Warm-up is `SimulationOptions.warmupSeconds` (or 10% of `durationSeconds` up to 300 s, or 300 s when neither is given); `runSimulation` passes the request's values, so Fast run figures leave the warm-up out. `getSeries()` has a one-second series (the latest hour: cars, waiting, completions, speed, delay sum and count, queue per approach) that the charts read (EXP-04). The dashboard (`dashboard.ts`, words in `ui/metricsText.ts`) redraws at 4 Hz through `DashboardTimer`. `Vehicle` carries a few bookkeeping fields for it (`generatedAt`, `enteredAt`, `edgeEnteredAt`, `stops`, `hasMoved`) that never affect driving.
- **Turn and curve speeds (CORE-14, `turns.ts`, `turnAcceleration` in `physics.ts`):** a route that turns at a node is taken at a turn speed set by the heading change between the end of one road and the start of the next (`DEFAULT_PARAMS.turn.speeds`, straight lines between the points: no limit up to 30 degrees, 40 km/h at 30, 35 at 45, 25 at 90, 15 at 135, 10 for a U-turn). A bend point inside a road is a circular arc fitted to its two segments (half the shorter segment over tan of half the heading change), taken at `sqrt(maxLateralAccel * radius)` (2 m/s squared), never below the U-turn speed, ignored under 5 degrees. Every vehicle looks along its route up to `lookAhead` and each limit caps its acceleration at `min(IDM, accelerationUnderLimit)`: nothing happens until the vehicle is its comfortable braking distance (`b`, 2 m/s squared) from the bend, then it brakes just enough to be at the turn speed there, so a 60 km/h car starts slowing about 57 m before a right angle and reaches the node at about 25 km/h. Speeds are cached per road pair in `TurnLimits` (emptied when the junction table is rebuilt). The speed round a bend belongs to the road, so a driver's factor does not scale it. The time to the line used for gap acceptance (`arrivalTimeUnderLimit`, in `giveWayDistance` and `gatherConflicting`) counts the slowing. Each driver also has a `speedFactor` (normal, mean 1.0, sd 0.08, clamped 0.8 to 1.15), drawn once from the stream `driver:<from>><to>` when the trip is made, and `v0 = limit * speedFactor` on every road (`Vehicle.setSpeedFactor`; `new Vehicle` alone has 1). So free traffic is a spread of speeds, not one stream, and tests that watch one engine-spawned vehicle must compare against `limit * speedFactor`.
- The random stream `routing` is reserved and nothing draws from it yet. `entry:` and `turn:` streams are gone: cars no longer wander.
- **All-way stop (CORE-07, `junctions.ts`, `allWayStopDistance` in `physics.ts`):** a `stop_sign` node always gets a junction (movements for every road in and out), even where nothing conflicts. Its front vehicles treat the line as a stopped obstacle until they have **stopped**: speed under 0.3 m/s within 1 m of the line (`stopSign` in `params.ts`; the obstacle sits `s0 - stopTarget` past the line so IDM rests about 0.5 m short of it), **held** for 1 s (`vehicle.stopHoldStart`). Then `canGoAllWayStop` decides: no vehicle on a conflicting movement (cross or merge) may be in the junction (`occupied`), and among vehicles holding at their lines the one whose stop completed first goes. Completions within 1 s are a tie, won by the vehicle on your right (its arm is anticlockwise of yours by less than 180 degrees), and for opposite arms by the lower vehicle id. When the rule goes round in a circle (four arrivals at once), only the lowest id of the circle goes. Non-conflicting movements go together. A vehicle that is allowed is committed. The tie-break is a convention: the official source for a true tie (National Road Traffic Regulations 2000, regulation 301) could not be read, see the comment in `junctions.ts`.
- **Right turns on green (CORE-08):** a `traffic_light` node also gets a junction (`control: 'signal'`), with every road ranked alike (no main road), so a right turn (rank 2, `majorRight`, critical gap 4.1 s) gives way to the through and left-turning movements it conflicts with (rank 1), by the same `classifyPair` and `canEnter`. Only rank 2 movements ask; through and left follow the light as before. The scan counts a conflicting vehicle only if it will go through its own light (`proceedsAtSignal`: green, amber unless it decided to stop, red only if committed or it decided to go on amber), so cars waiting at red are not oncoming traffic. A vehicle the light is stopping does not ask and loses any `committed` flag, so a right turner waiting at red cannot jump the gap check when the green comes. **Clearing:** when a phase goes to amber (`markClearing`), the first up to 2 right turners at the head of the queue (slower than 3 m/s, within `n * (length + s0) + 2` m of the line, in a phase where an oncoming through or left movement conflicts with them) get `vehicle.clearingUntil` (10 s): they ignore amber and red but still need `canEnter`, so they go only when no oncoming vehicle that chose to go is close (`signal.clearingPerCycle` and the others in `params.ts`). A right turn with no oncoming movement in its phase is protected and never clears early. Not done: right turners do not wait inside the box, other phases' conflicts rely on the lights, and the plan editor (CORE-10) is in the node panel. In a **protected** phase (the right turn is in the phase and the oncoming through and left movements are not) nothing conflicts, so right turners go at once and never clear early; the plan editor warns when two through or left movements that cross share a phase.
- Runs are repeatable: the same run number (seed) gives the same traffic. Treat the numbers as indicative only until the rest of brief 04 lands.
- Other gaps (lanes, pooling) live in the task briefs and `docs/handoff/tracker/tasks.json`, not here. Do not describe them as working.

## Testing: the safety net

- Run `npm test` and `npm run build` before every commit. Both must pass.
- Write or update a test with every behaviour change. A simulation change needs a test that shows the behaviour, not just that the code runs.
- `tests/golden.test.ts` pins the whole simulation against `tests/__snapshots__/golden.test.ts.snap`. **The golden snapshot only changes in a commit whose message says `golden: <why>`.** Refactors (REPO-05, REPO-09) must keep it green without editing it.
- Known wrong behaviour is pinned with clearly marked tests, and fixed behaviour is waiting as `it.todo`. A BUG task flips them.
- `src/app/main.ts`, `src/app/ui.ts` and the DOM modules in `src/app/ui/` need a DOM, so Vitest does not import them (the environment is `node`); `ui/selection.ts`, `ui/contents.ts`, `ui/curveGeometry.ts`, `ui/roadScale.ts`, `search.ts`, `ui/names.ts`, `ui/startCheck.ts` and the timing in `ui/status.ts` have none and are tested in `tests/app/`. `tests/app/contrast.test.ts` reads the colours in `index.css` and checks the contrast of the button and text pairs. Test logic by keeping it out of those files, in `src/sim/`. `tests/sim/boundary.test.ts` runs the whole simulation headless.
- Vitest config key names change between majors: check https://vitest.dev/guide/ before editing the `test` block.

## Coding conventions

- **South African English** in code comments and anything a user reads (colour, behaviour, synchronise, centre, metres).
- **No em-dashes** in docs, comments or UI copy. Use commas, colons or brackets.
- **Metric units only**: km/h, metres, seconds.
- **South Africa drives on the left.** Right turns cross oncoming traffic, two-way roads draw on the left, slower traffic keeps left.
- **TypeScript is strict**: no `any`, `@ts-ignore` or `@ts-expect-error`. Use `import type` for types (`verbatimModuleSyntax`), no `.js` extension in imports, `byId()` from `src/app/dom.ts` for DOM lookups, and narrow `unknown` (for example parsed JSON) with checks, not casts. `noUncheckedIndexedAccess` is off on purpose.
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

- **Exports (EXP-05).** Hung off a finished Fast run and a finished comparison, reusing their data and wording (`metricsText.ts`, `compareText.ts`, `chartData.ts`). `compareRuns` now also keeps `Cell.values` (one number per seed, null when left out) and each row's `metric` (name with its unit, `mean_delay_s`) and `item` (approach or exit) so a CSV can list every run; nothing else in `src/sim` changed and the golden snapshot did not.
  - **CSV:** UTF-8 with a byte order mark, comma separated, CRLF, header row, dot decimals with at most 4 decimals and no thousands separators, unit in the metric name. The facts about the file (map, scenarios, run numbers, warm-up, length, app version and commit, ISO 8601 export time) are **comment rows** at the top, each starting with `# `, before the header. Reason: one file cannot lose its provenance, and Excel and Sheets show them as plain rows; read them with `pandas.read_csv(path, comment='#')`. Four files: a run's figures and its minute-by-minute series, a comparison's summary and every run. Text cells starting with `=`, `+`, `-`, `@`, tab or CR get an apostrophe; numbers are never touched.
  - **Report:** "Print report" fills the hidden `#print-report` and calls `window.print()`; `@media print` in `export/report.css` hides the rest of the page (class `printing-report` on `body`) and shows the report on white, black text, A4. The browser's "Save as PDF" makes the PDF; no library. The comparison report has no charts (the comparison has no time series; EXP-04 charts only exist for a Fast run).
  - **Version:** `vite.config.ts` defines `__APP_VERSION__` (package.json) and `__APP_COMMIT__` (`git rev-parse --short HEAD`, "unknown" without git); `export/meta.ts` reads them and falls back to "dev".
  - **Map name:** the map file has no name, so the panel has a field (kept in localStorage, not in the file) that goes into file names and the report title.
