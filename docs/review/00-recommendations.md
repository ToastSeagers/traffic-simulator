# Traffic Simulator: review and recommendations

> **Superseded for planning:** this review became the hand-off briefs in `docs/handoff/` (start at `00-README.md`), tracked at https://claude.ai/artifact/3RNHhhFxHdppCyTEEARX6Z. Keep these review files as background.

10 December 2026. Reviewed at commit `6bd969f` (28 April 2026).

Detail files:
- [01-live-vs-repo.md](01-live-vs-repo.md): live site vs repo, hosting, headers
- [02-ui-renderer.md](02-ui-renderer.md): editor, rendering, UX, accessibility
- [03-simulation-core.md](03-simulation-core.md): physics, routing, traffic lights, metrics

## Where it stands

- **Git:** the code is on GitHub (`ToastSeagers/traffic-simulator`, public), 2 commits, nothing since April. There was no local clone; it now lives at `Documents\Seagers.co.za\traffic-simulator`.
- **Live:** https://traffic.seagers.co.za is a byte-identical build of `main`, so nothing is missing from Git. The only drift is the live `README.md` (help modal), which lacks the "How to Run" section.
- **What works:** drawing roads on the map, curves, two-way roads, speed limits, JSON save/load, traffic lights grouped into phases with amber and all-red, IDM car-following, a live dashboard.
- **What doesn't yet:** see "The core problem" below. In short, the numbers it shows can't yet be trusted to compare two designs, which is the whole point of the tool.

## The core problem

The project page promises a tool to answer "what if that light was 10 seconds longer?". Today it can't, because:

1. **Vehicles wander randomly.** They pick a random road at every junction and leave at the first exit they reach. There is no "300 cars an hour from Main Road to the M5".
2. **Junctions have no conflicts.** Cars from crossing roads drive through each other, and merges overlap. Only red lights hold anyone up.
3. **Time is wall-clock time.** Pausing breaks the metrics, and you can't run faster than real time. Getting a stable peak-hour number means watching for an hour.
4. **Runs aren't repeatable.** Random numbers, a variable time step, no seed. Two runs of the same map give different answers, so A vs B comparisons are noise.

Everything else (multiple lanes, Hospital Bend merges, pooling for thousands of cars) builds on top of these four. Fix them first.

## Recommendations, in order

### 1. Make it trustworthy (the simulation core)

- **Fixed time step and a sim clock** with speed control (1x, 5x, 20x, "run 30 min instantly"). Every metric uses sim time.
- **Seeded random numbers**, so the same map and seed always give the same result.
- **Trips instead of wandering:** an origin-destination table between spawn/exit points (vehicles per hour), shortest-path routing (Dijkstra; the graph is small), with the route chosen at spawn.
- **Junction conflicts:** look ahead across the node to the next road's queue (no more overlapping), give-way at merges and unsignalised junctions, a working 4-way stop, and right turns yielding to oncoming traffic (we drive on the left).
- **Fix the bugs** in 03 (stale road lengths after import or edit, import overwriting nodes, reset not clearing stats, amber handling, timings shifting when roads change).
- **Better metrics:** delay per approach (actual minus free-flow time), queue length, vehicles waiting to enter, throughput per exit, all averaged over a warm-up-excluded run window.

### 1b. Make the editor safe (from 02)

- **Import wipes your map on a bad file:** `fromJSON` clears the graph before validating (reproduced with `{"foo":1}`). Parse and validate into a new graph, then swap. Add a `version` field to the file format.
- **Editing while the sim runs corrupts it:** switching to Edit doesn't pause, and deleting or dragging doesn't reset the vehicles, caches or lights. Pause and reset on any edit.
- **Undo/redo and autosave** (localStorage). Today one stray Backspace deletes a junction with no way back; Backspace even fires when a button has focus.
- **Drag gets stuck** if you release the mouse over the side panel (`mouseup` only listened for on the map).
- **Sharp on retina and mobile:** the canvas ignores `devicePixelRatio`; vehicles are sized in pixels, not metres, so they don't scale with zoom; two-way roads draw on top of each other (offset them to the left side, as we drive on the left).
- **Touch and small screens:** no touch dragging and no mobile layout. The zoom buttons are switched off.
- **Accessibility:** white text on the green, blue and red buttons fails contrast; the help modal has no dialog role or Escape key.
- **Bundle Leaflet via npm** rather than unpkg (pinned with SRI today, but an unpkg outage breaks the app), and use the current OSM tile URL with proper attribution.

### 2. Make it an experiment tool (the actual product)

- **Scenarios:** save "current timings" and "proposal" side by side, run both with the same seed and demand, and show a comparison table: "average delay on Rosmead Ave approach -18%".
- **Headless runs:** with the core free of the DOM, run it in a Web Worker so a 1-hour peak simulates in seconds without freezing the page.
- **Export results** as CSV, and a shareable link (map + scenario encoded in the URL, or a stored file), so a proposal can be sent to a ward councillor or posted.

### 3. Stop hand-drawing roads

- **Import from OpenStreetMap** via the Overpass API: drag a box over Kenilworth and get real road geometry, one-way tags, speed limits, lane counts and signalised junctions (`highway=traffic_signals`). You'd then only adjust timings and demand. This is the single biggest usability win and makes Hospital Bend realistic.
- Keep the hand editor for proposals (a new slip lane, a closed road).

### 4. Then the "dream" features

- Lanes and lane changing (MOBIL, the usual partner to IDM), turn lanes, merges. This is what Hospital Bend needs.
- Vehicle mix (minibus taxis stopping, trucks with different IDM parameters).
- Actuated or coordinated signals (green waves along Main Road).

### 5. Engineering foundations (do alongside step 1)

- **TypeScript + Vitest**, like the wingsuit project. Tests for the physics are cheap and the main defence when AI is writing the code: queue discharge rate, stopping at red, phase grouping for T and skewed junctions, JSON round-trip.
- **Split the sim core from the UI:** `sim/` (graph, physics, signals, routing, clock, RNG; no DOM) and `app/` (map, renderer, panels). `ui.js` is 21 KB and growing.
- **Swap `GEMINI.md` for `AGENTS.md`/`CLAUDE.md`** and keep its "what's done / what's next" accurate (it says IDM still needs doing, which is partly done).
- **Tidy the repo:** move `test.json` and `traffic_map.json` into `examples/` (and offer a "Load Kenilworth example" button for first-time visitors), keep one README (the help text can live in `public/help.md`), add a LICENSE, fix the package name (`traffic-manager`) and the version (README says 0.5, the site says v1).
- **Deploy script and hosting:** there's no deploy script; the build is uploaded by hand. Reuse the main site's FTPS deploy approach, add an `.htaccess` with http→https redirect, HSTS, and long caching for `/assets/` (hashed), plus a favicon (the toast/cheers glasses).
- **CI:** a GitHub Action running tests and build on push.

### 6. The project page on seagers.co.za

Once the above lands, rewrite it as a "v2" story (it's a good sequel to the wingsuit "AI game studio" post). Meanwhile, a few claims are inaccurate and worth fixing now:

- "4-way stops" are listed as working; they do nothing yet.
- "exit at outflow points" implies trips; they're random walks.
- "No backend, no build step": it uses Vite.
- The page uses em-dashes, which the site's style guide swaps for commas.

## Suggested phasing

| Phase | Scope | Size |
|-------|-------|------|
| 0 | Repo tidy, TypeScript + Vitest, AGENTS.md, deploy script + .htaccess, fix the bugs, editor safety (1b) | Small-medium |
| 1 | Sim clock, fixed step, seed, OD demand + routing, junction conflicts, new metrics | Medium-large |
| 2 | Scenarios + comparison, Web Worker headless runs, CSV/share | Medium |
| 3 | OSM import | Medium |
| 4 | Lanes, MOBIL, vehicle mix, signal coordination | Large |
