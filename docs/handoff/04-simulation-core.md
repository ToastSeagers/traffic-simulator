# 04: Simulation core

**Goal**
Make the simulation trustworthy enough to answer "is timing B better than timing A?": a fixed-step clock, seeded randomness, real trips (origin to destination), vehicles that respect each other across junctions, and metrics that mean something.

**Why it matters**
The project exists to answer "what if that light was 10 seconds longer?". Today it can't. Vehicles do a random walk, junction conflicts don't exist, time is wall-clock time, and no run is repeatable (see `docs/review/03-simulation-core.md`). Brief 05 (lanes and advanced features) and brief 06 (experiments) sit on top of this one.

**Current state** (checked against the source at commit 6bd969f)
- `src/engine.js` (97 lines): builds everything and starts itself on import (`const engine = new Engine()` on the last line, `engine.js:97`). The loop passes the raw `requestAnimationFrame` delta to the lights and physics (`engine.js:65-72`). No clamp, no speed multiplier. (Line numbers below are as in the real files; the review's numbers differ in places.)
- `src/physics.js` (322 lines): `PhysicsEngine`.
  - `performance.now()` is used for spawn time, journey time and the 1-minute windows (`physics.js:97, 142, 217, 319`).
  - Spawning is a fixed interval per node, not random arrivals: `60 / inflowRate` seconds (`physics.js:123`). `inflowRate` is vehicles per minute and the UI reads it with `parseInt` (`ui.js:379`), so you cannot enter 90 veh/h.
  - Every spawn picks a random outgoing edge (`physics.js:130`); every junction picks a random onward edge (`physics.js:271`); a vehicle despawns at the first `inflow_outflow` node it reaches (`physics.js:254`).
  - The leader search only looks at the same edge (`physics.js:176-181`). A light is treated as a stopped leader at the end of the edge when it is within `min(distanceToLeader, 100)` (`physics.js:188-196`), and amber is treated as red.
  - After `v.progress >= edgeLength` the vehicle is moved to the next edge with the overshoot as new progress (`physics.js:213-215, 273-276`). Nothing checks whether that edge has room, or whether another approach is crossing. Nodes have no size.
  - IDM (`physics.js:229-249`) is the textbook model. Deceleration is capped at `-2b = -4 m/s²` (`physics.js:246`), so the model can overlap vehicles instead of braking harder. Parameters (`physics.js:313-318`): `s0` 2 m, `T` 1.2 s, `a` 1.5, `b` 2.0, length 4.5 m. Every driver has `v0` exactly equal to the speed limit (`physics.js:313, 276`). Speed does not drop for turns or tight curves.
  - Edge length is cached by `edge.id` and never cleared (`physics.js:36-49`, review bug B1). `getVehiclePosition` recomputes haversine for every segment, every vehicle, every frame (`physics.js:54-86`).
  - `list.indexOf(v)` in the vehicle loop (`physics.js:170`) and `vehicles.every()` at each spawn (`physics.js:133`) are O(n²). `calculateBottleneck` is nodes times vehicles every step (`physics.js:279-301`).
- `src/trafficLights.js` (188 lines): a per-node controller cycles green, amber (3 s), all-red (2 s), then the next phase (`trafficLights.js:61-62, 86-99`). Phases are groups of two roughly opposite approaches (`groupEdgesIntoPhases`, `trafficLights.js:131-188`) found with a flat `atan2(dLat, dLng)` bearing (`trafficLights.js:144-146`), which ignores that a degree of longitude is about 17% shorter than a degree of latitude at Cape Town. Green times are looked up by phase index in `node.phaseTimings` (`trafficLights.js:69-74`), defaulting to 15 s. Controllers are rebuilt on every `Engine.start()` (`engine.js:46-51`), so pause then play restarts the signal cycle at phase 0. `Engine.reset()` clears vehicles and spawn timers only (`engine.js:58-63`): not the controllers, not the journey totals, not the throughput windows (review bug B7).
- `stop_sign` nodes return `'green'` (`trafficLights.js:38-47`). 4-way stops do nothing, although the Help text and project page say they work.
- `src/graph.js` (183 lines): `Node` has `inflowRate` and `phaseTimings = [15,15,15,15]` (`graph.js:16-17`). `Edge` has `controlPoints` and `pairedEdgeId`. Two-way roads are two edges with the same geometry. `fromJSON` clears the graph before validating and trusts the counters (`graph.js:153-158`, review bugs B5, B6).
- No tests exist. `package.json` has only `dev`, `build`, `preview`.
- Review bugs B1 to B10 are mostly owned by the BUG and REPO briefs. This brief fixes them only where a CORE task has to touch the same code, and says so.

## Design notes

### Vocabulary
- **Spawn/exit node**: a node with `type === 'inflow_outflow'`. It is both an entry and an exit.
- **Movement**: one way through a junction, `(incoming edge, outgoing edge)`. Priority, conflicts and signal phases are easier if stated per movement.
- **Approach**: an incoming edge at a node. Delay and queues are reported per approach.

### Order the work should land
1. CORE-01 writes the design. Nobody codes the core before it exists.
2. CORE-02 and CORE-03 give a deterministic, headless-capable skeleton.
3. CORE-04 gives real trips. From here the numbers start to mean something.
4. CORE-05 to CORE-08 add vehicle interaction. They are the hard part and must go in order.
5. CORE-09, CORE-10, CORE-11, CORE-12, CORE-13 and CORE-14 hang off those.

### Demand input: OD table or turning proportions?
| Option | Good | Bad |
|---|---|---|
| **Origin-destination table** between spawn/exit nodes (veh/h) | Matches how the tool is described ("300 an hour from Main Road to the M5"). Works for any network size. Shortest-path routing then decides turns. | Nobody can count origin and destination from a street corner. A mis-drawn network sends everyone down one road. |
| **Turning-movement proportions** at junctions (e.g. 60% straight, 25% left, 15% right) plus inflow per entry | What people can actually count at one junction (a 15-minute turning count). Good for calibrating a single junction. | Doesn't scale to a network. Vehicles can loop. Changing one junction changes demand downstream. |

Recommendation: **OD table first** (CORE-04). It is what the review recommends, needs no per-junction input, and Dijkstra is trivial at this graph size. Add turning proportions later as a second input (converted to route-choice weights or an OD table). That is a follow-up, not part of CORE-04. Single-junction counts are what Toast is most likely to calibrate against first, so ADV-07 should reconsider the order.

### Starting values (starting points to verify, not gospel)
Check each against the cited source, and against what the model actually produces in CORE-13.

| Quantity | Starting value | Source to check |
|---|---|---|
| Time step | 0.1 s fixed (0.05 s if tests show instability at 20x) | IDM is well behaved at 0.1 s; Treiber and Kesting, *Traffic Flow Dynamics* (2013) |
| Car-following | IDM with `s0` 2 m, `T` 1.2 to 1.5 s, `a` 1.0 to 1.5, `b` 1.5 to 2.0 | Treiber, Hennecke, Helbing (2000), "Congested traffic states in empirical observations and microscopic simulations", Phys. Rev. E 62 |
| Lane changing (ADV-01 later) | MOBIL | Kesting, Treiber, Helbing (2007), "General lane-changing model MOBIL" |
| Critical gap, right turn across oncoming (left-hand traffic) | about 4 to 5 s | HCM two-way stop-controlled chapter; check the current edition's tables |
| Critical gap, minor road crossing or joining a major road | about 6 to 7 s | same |
| Follow-up headway (extra vehicles using the same gap) | about 2 to 3 s | same |
| Merge gap | about 3 to 4 s | same |
| Saturation flow | about 1,800 to 1,900 veh/h/lane (about 1.9 to 2.0 s per vehicle) | HCM signalised intersections. South African manuals (TRH 26, the SA Road Traffic Signs Manual) may use other figures: check and prefer the local value |
| Start-up lost time | about 2 s per green | HCM |
| Amber / all-red | 3 s / 2 s (current values suit 60 km/h) | local SA practice |
| Dilemma-zone rule | go if you cannot stop at comfortable deceleration: `v²/(2b) > distance to line` | ITE |

Finding from checking the numbers: with the **current** IDM parameters a free-moving lane carries about 2,100 veh/h (headway = `T + (s0 + L)/v` = 1.2 + 6.5/13.9, about 1.67 s at 50 km/h). That is above the 1,800 to 1,900 target. `T` of about 1.5 s gives about 1.97 s, about 1,830 veh/h. CORE-01 must decide whether to change `T`; CORE-13 must test the result.

## Tasks

### CORE-01 Design the new simulation core
- **What to change:** Write `docs/design/sim-core.md` (new). It is a design document, not code. It must answer each question below with a decision and one line of reasoning, and say what changes in `engine.js`, `physics.js`, `trafficLights.js` and `graph.js`. A recommended starting answer is given for each: accept it unless you find a reason not to, and say why if you don't.
  1. **Layout.** Rec: a `src/sim/` folder with no DOM access (`clock`, `rng`, `network` (geometry in metres), `routing`, `vehicles`, `signals`, `junctions`, `metrics`, `simulation`) and `src/app/` for map, renderer and UI. `Simulation` is the only thing the UI and the Worker talk to. Check REPO-09 on the TypeScript question.
  2. **Geometry.** Rec: project lat/lng once to local metres (equirectangular around the network centre: `x = (lng - lng0) * cos(lat0) * 111320`, `y = (lat - lat0) * 110574`). Keep per-edge polylines with pre-computed cumulative segment lengths, and compute bearings in metres. This fixes B1 (stale length cache) and the latitude bearing error. Recompute on any graph change.
  3. **Time step.** Rec: fixed 0.1 s. State what happens on a slow frame (clamp the real frame delta to 0.25 s so a hidden tab can't dump 60 s of steps) and the maximum steps per frame (rec: 200; beyond that the real speed falls below the requested speed and the UI says so).
  4. **Clock API.** Rec: `SimClock` holds an integer `step` count and `dt`; `now = step * dt` (no float drift). Methods: `advance()`, `reset()`. `Simulation` exposes `step()`, `runFor(seconds)`, `runUntil(predicate, maxSeconds)`, `reset(seed)`. Nothing in `src/sim/` may call `performance.now`, `Date.now` or `Math.random` (enforce with a test or lint rule). The app owns the real-time accumulator and the speed multiplier (1x, 5x, 20x, "max").
  5. **Randomness.** Rec: a small seeded generator (mulberry32 or sfc32) with **separate streams** derived from the master seed for demand, routing and driver parameters. Reason: a scenario that changes signal timings must not change the demand stream, or paired comparisons (EXP-03) get noisy.
  6. **Demand and trips.** Rec: Poisson arrivals (exponential headways) per OD pair in veh/h, not a fixed interval. A spawn that finds no room joins a per-origin waiting queue (counted as "vehicles waiting to enter") and enters when there is room, at the leader's speed or the speed limit, not a fixed 5 m/s. See CORE-04.
  7. **Route storage.** Rec: a vehicle holds `route` (array of edge ids, chosen at spawn) and `routeIndex`; the next edge is always known. Routes are cached per `(origin, destination)` and invalidated when the graph changes. Dijkstra weight = free-flow time `length / speedLimit` plus a small penalty per turn and a large one for U-turns (forbidden unless a dead end).
  8. **Junction model.** Rec: nodes get a list of **movements**. A conflict is a pair of movements that cross, merge or oppose (decided by relative bearings in metres). Phase 1 puts every conflict at the node centre (one point per pair) and decides by **time to arrival** at that point; upgrade to separate conflict points on the paths later if needed. Compare with the alternative, **box occupancy** (only one movement group in the box at a time), which is simpler but serialises everything and understates throughput. Say which you chose and what it breaks.
  9. **Priority and gap acceptance.** Rec: each movement has a rank (signal green, protected, major through, minor, yield). A lower-ranked movement may enter only if no conflicting higher-ranked vehicle would reach the conflict point within the critical gap, and the exit edge has room for the vehicle plus `s0` (never block the box). Use the starting values above, held in one named `params` object.
  10. **Look-ahead.** Rec: the leader is the first vehicle ahead **on the route**, found by scanning the current edge and then the route for about 150 m or until a stop condition (red, give way, stop). Edge vehicle lists are kept sorted, so lookup is O(1) per vehicle.
  11. **Signals.** Rec: phases are explicit objects `{ movements[], green, amber, allRed }` keyed by approach edge ids, not by index (fixes B10), with the cycle clock in simulation seconds. Auto-grouped at first (current `groupEdgesIntoPhases` with fixed bearings), then stored on the node so adding a road doesn't reshuffle timings. Right-turn arrow phases come with CORE-10.
  12. **Metrics.** Rec: all in simulation time, sampled every 1 s of sim time into time series. Write down exact definitions:
      - Travel time: exit time minus generation time (waiting to enter counts), and also exit time minus entry time. Report both.
      - Delay per approach: for each vehicle crossing an approach's stop line, time spent on that approach edge minus free-flow time (`length / min(v0, speedLimit)`), floored at zero. Mean over the measurement window.
      - Queue length per approach: vehicles with speed below 5 km/h (1.4 m/s) and within 7 m of the vehicle ahead, counted every second; report mean and maximum.
      - Throughput per exit: vehicles per hour leaving through each exit node.
      - Also: stops per vehicle, mean speed, vehicles in network, vehicles waiting to enter, and an "unfinished" count at the end of a run.
      - Warm-up excluded from every average. Rec default: 10% of the run or 5 minutes, whichever is less, configurable per scenario.
      - Gridlock: no vehicle has left any exit for 5 minutes while vehicles are present. Flag the run `gridlocked` instead of reporting averages as if they were fine.
  13. **State and reset.** One `Simulation.reset(seed)` that clears vehicles, signals, queues, metrics, clock and RNGs. Pause/resume must not re-initialise the lights (`engine.js:46-51` does today).
  14. **Public API for the UI and the Worker.** Plain-data `getSnapshot()` (positions, headings, signal states) and `getMetrics()`, both safe to send through `postMessage` unchanged.
  15. **Compatibility.** Rec: keep the JSON file format readable. Old files have no OD table, so import creates an empty one and the UI shows "no demand set". Coordinate the `version` field with the BUG and REPO tasks.
  Finish with a **task order check**: list any CORE task your design makes bigger, smaller or unnecessary.
- **Files:** `docs/design/sim-core.md` (new). Read first: `src/engine.js`, `src/physics.js`, `src/trafficLights.js`, `src/graph.js`, `docs/review/03-simulation-core.md`, `docs/review/00-recommendations.md`.
- **Done when:** the document exists, answers all 15 questions, names every public function and data shape that CORE-02 to CORE-14 use (so a Sonnet agent can implement them without asking), and has a section "Deviations from the recommended answers" (empty is fine).
- **Size:** M
- **Suggested model:** opus
- **Depends on:** none
- **Notes / pitfalls:** The numbers in the table are starting points. Check them against the HCM, Treiber's papers and any South African source you can find, and record the source (title, year) beside each number you keep. Don't start coding. If you disagree with putting all conflicts at the node centre, say so, because CORE-06 and CORE-08 are built on it.

### CORE-02 Simulation clock, fixed time step, speed control
- **What to change:** Implement the clock as designed in CORE-01. In `engine.js` replace the `lastTime`/`deltaTime` loop (`engine.js:65-72`) with an accumulator: `accumulator += min(realDelta, 0.25) * speedMultiplier; while (accumulator >= dt && steps < maxSteps) { simulation.step(); accumulator -= dt }`. `Simulation.step()` advances the lights and physics by exactly `dt` seconds (convert the lights from milliseconds to seconds). Replace every `performance.now()` in `physics.js` (lines 97, 142, 217, 319) with `clock.now`. The 1-minute inflow/outflow windows use sim time and don't move while paused. Add speed buttons (1x, 5x, 20x, "max") to the sim controls in `index.html` and `ui.js`, wired to `setSpeed(n)`, and show the achieved speed. Don't rebuild the controllers on resume from pause (`engine.js:46-51`): only on first start or after reset. `reset()` also resets lights, clock and metrics (review bug B7). Remove the self-starting `new Engine()` at the end of `engine.js` if CORE-01 says so.
- **Files:** `src/engine.js`, `src/physics.js`, `src/trafficLights.js`, `index.html`, `src/ui.js`, new `src/sim/clock.js` (path per CORE-01)
- **Done when:** (1) A Vitest test steps a simulation 600 times and `clock.now` equals 60.0 s exactly. (2) Manual: press play, wait 10 s, pause for 30 s, resume: the signal phase and the journey average continue where they stopped, and a tab hidden for 60 s doesn't teleport vehicles. (3) At 20x the dashboard shows about 20x progress.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-01, REPO-09
- **Notes / pitfalls:** Cap steps per frame at about 200 and show when the real speed is lower than asked. Don't change IDM yet.

### CORE-03 Seeded random numbers and repeatable runs
- **What to change:** Add `src/sim/rng.js` with `createRng(seed)` returning `{ next(), nextInt(n), exponential(rate), normal(mean, sd), pick(array) }` (mulberry32 or sfc32 over a 32-bit state) and `deriveStream(masterSeed, name)`, which hashes the name into a separate seed. Replace every `Math.random` in `physics.js` (lines 130 and 271) with the right stream. Add a seed field (with a "random seed" button) to the UI and the saved JSON. `Simulation.reset(seed)` reseeds everything.
- **Files:** `src/sim/rng.js` (new), `src/physics.js`, `src/ui.js`, `src/graph.js` (seed in the file), `index.html`
- **Done when:** A Vitest test builds a small network, runs 600 s twice with seed 42 and checks the metrics objects are `toEqual`; with seed 43 they differ. `grep -rn "Math.random" src/sim` returns nothing.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** CORE-02
- **Notes / pitfalls:** Iterate vehicles and nodes in a stable order (`Map` insertion order or sorted by id). Never use `Date.now()` for a seed inside `src/sim`; take the seed from outside.

### CORE-04 Trip demand (origin-destination) and routing
- **What to change:** Replace the random walk with trips (OD table first, see "Demand input").
  - Data: `network.demand = [{ from: nodeId, to: nodeId, vehPerHour: number }]`, saved in the JSON. `Node.inflowRate` (veh/min, `graph.js:16`) is migrated: on import, a node with `inflowRate > 0` gets that rate spread evenly across all other reachable spawn/exit nodes, with a visible warning. Remove the `parseInt` (`ui.js:379`): allow fractions.
  - UI: a "Demand" panel with an OD table (rows origins, columns destinations, veh/h) when there are two or more spawn/exit nodes. Mark a cell red if no path exists.
  - Routing: `findRoute(origin, destination)`, Dijkstra on free-flow time (`length / speedLimit`) over `graph.edges`, returning an array of edges. Cache per pair, drop the cache when the graph changes. Penalise U-turns heavily and turns lightly.
  - Spawning: per OD pair, exponential headways (mean `3600 / vehPerHour` s) from the demand RNG stream. At spawn choose the route and store it on the vehicle (`route`, `routeIndex`). If there is no room (`physics.js:133-136`) the vehicle waits in a per-origin queue; its length is a metric ("waiting to enter"). Enter at the leader's speed or `v0`, not a fixed 5 m/s (`physics.js:140`).
  - Despawn only at the vehicle's own destination, not at the first spawn/exit node it passes. Replace `routeVehicle` (`physics.js:251-277`) with "take the next edge in `route`". Remove the random outgoing-edge choice at spawn (`physics.js:130`).
- **Files:** `src/physics.js` (or the new `src/sim/` files), new `src/sim/routing.js`, `src/graph.js` (save/load, migration), `src/ui.js`, `index.html`, `index.css`
- **Done when:** Vitest: (1) on a 3-node line A-B-C with demand A to C of 600 veh/h and nothing else, after a 1-hour run every completed vehicle's route was `[A→B, B→C]` and the count is within 3 standard deviations of 600 (Poisson: 600 ± 73). (2) Dijkstra picks a 50 km/h detour over a 30 km/h direct road when the detour is faster. (3) An unreachable OD pair is reported by `validateDemand()` and never spawns. Manual: load `traffic_map.json`, set one OD pair, watch cars take one route.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** CORE-02
- **Needs Toast:** nothing now. Later, outside this task: whether to add turning proportions as a second input.
- **Notes / pitfalls:** Two-way roads are two directed edges (`pairedEdgeId`); never use an edge against its direction. A node can be origin for one pair and destination for another.

### CORE-05 Look ahead across junctions (no overlapping)
- **What to change:** Fix review bug B4. In the acceleration step find the leader by following the vehicle's `route`: scan the rest of the current edge, then the next edges, up to about 150 m or the first stop condition. Gap = distance remaining on this edge + the leader's progress on its edge - leader length (bumper to bumper). Keep each edge's vehicle list sorted by progress, updated incrementally (insert on entering an edge, remove on leaving), so there is no per-step sort and no `indexOf` (`physics.js:170`). A vehicle may not enter the next edge unless its first position has room (vehicle length plus `s0`); otherwise it waits at the end of the edge as a stopped leader at gap 0. In the transfer, loop until the leftover progress fits the next edge (today it assumes one hop, `physics.js:273-276`).
- **Files:** `src/physics.js` (`updateVehicles`, `routeVehicle`), new helpers in `src/sim/`
- **Done when:** Vitest: a stream of 40 vehicles through a junction between two roads never overlaps (assert, at every step of a 10-minute run, the gap between consecutive vehicles on a route is above 0 m). Manual: queue back from a red on road 2 through a node onto road 1, and cars on road 1 stop behind it with no overlap.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-04
- **Notes / pitfalls:** The deceleration cap of 4 m/s² (`physics.js:246`) still allows overlap if a leader stops harder. Consider a higher cap (about 9 m/s²) for the emergency case only, and test it doesn't make normal driving jerky.

### CORE-06 Give way at merges and unsignalised junctions
- **What to change:** Implement the CORE-01 junction model for movements with no signal. For each node with two or more incoming edges and no signal, build the movement list once (cached, rebuilt on graph change). Give each movement a rank (higher speed limit or straighter angle is the major road, unless the user marks one) and a list of conflicting movements (crossing, merging, opposing; also two movements to the same exit edge). A vehicle nearing the end of its edge computes its time to the node centre and the arrival times of vehicles on conflicting higher-ranked movements. It may enter only if all of them are outside the critical gap (`params`) and the exit has room (CORE-05). Otherwise the line acts as a stopped leader and it creeps up with IDM. A vehicle already inside the node always continues.
- **Files:** new `src/sim/junctions.js`, `src/physics.js`, `src/graph.js` (optional `priorityEdgeId`), `src/ui.js` (optional "main road" toggle on a node)
- **Done when:** Vitest: (1) a minor road joining a major road with 600 veh/h on the major road: every minor vehicle accepted a gap of at least the critical gap (assert time headways at the conflict point). (2) Two roads merging into one never put two vehicles at the same position on the exit edge. Manual: build a T junction, give the major road demand, watch the minor road yield.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** CORE-05
- **Notes / pitfalls:** Hardest task in the brief. Go in steps: merge first, then crossing, then opposing. Keep the conflict test a pure function (movement, vehicle states, params) so it can be tested alone. A minor-road car waiting for ever behind a heavy major flow is correct; the metrics must show it as delay. Add an "impatience" rule only if tests show gridlock, and record it as a deviation.

### CORE-07 Working 4-way stop
- **What to change:** Replace `stop_sign` returning `'green'` (`trafficLights.js:38-47`, review bug B2). Every approach must stop at the line (speed below 0.3 m/s, within 1 m of the line, held for about 1 s). Right of way is first come first served by arrival time at the line; ties are broken by yielding to the vehicle on your **right** or **left** per the SA rule: check the Road Traffic Regulations and record the source in a comment. A vehicle may go if no conflicting vehicle holds the right and the exit has room. Reuse the CORE-06 conflict table.
- **Files:** `src/sim/junctions.js`, `src/trafficLights.js` (remove the dead branch), `src/physics.js`, `src/renderer.js` if the sign needs a visible state
- **Done when:** Vitest: a 4-way stop with 100 veh/h on every approach, over 1 hour and 3 seeds: no vehicle enters without having been below 0.3 m/s at the line, no two conflicting movements are in the node at the same time, every wait is below 60 s. Manual: a 4-way stop in the editor makes cars stop.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-06
- **Notes / pitfalls:** Say which tie-break you implemented and why. The Help text and project page claim 4-way stops work; correct them (or leave them true) once this lands. Those files are not in this task: mention it in your report.

### CORE-08 Right turns yield to oncoming traffic
- **What to change:** We drive on the left, so a right turn crosses the oncoming through lane. Add this conflict to the CORE-06 table: at an unsignalised junction, or on a permissive green (no right-turn arrow), a right-turning vehicle yields to oncoming through and left-turning traffic using the right-turn critical gap (about 4 to 5 s). On a signalised green it waits at the stop line (or just inside the box) for a gap, and may clear on amber or all-red. Classify movements from the bearing change in metres (within about 30° of straight is through, more to the right is a right turn; write the convention in the code). Vehicles that have started the turn clear the box when the signal changes.
- **Files:** `src/sim/junctions.js`, `src/physics.js`, `src/trafficLights.js` (permissive vs protected flag)
- **Done when:** Vitest: with 400 veh/h oncoming through and 100 veh/h turning right, every right turner's accepted gap is at least the critical gap, and at least 1 to 2 vehicles per cycle clear at the end of a signalised green. Manual: a signalised crossroads, right turners wait for a gap one at a time.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-06
- **Notes / pitfalls:** Mirror trap: most papers and tutorials are written for right-hand traffic (there the left turn crosses). Flip carefully and add a test with mirrored geometry. Clearing at the end of green matters for capacity.

### CORE-09 Amber decision and start-up delay at green
- **What to change:** (1) Fix review bug B8: on amber a vehicle continues if it can't stop at comfortable deceleration, i.e. `v²/(2b) > distanceToLine`; otherwise it stops. On red it always stops (vehicles already past the line clear). (2) Add reaction delay at green: the first queued vehicle starts about 1 s after green, each following one reacts after its leader has begun to move (or add a 0.5 to 1 s per-vehicle reaction timer), giving about 2 s start-up lost time per green and steady discharge of about 1.9 to 2.1 s per vehicle. Put the values in `params`. Decide with the CORE-01 design whether this is a reaction timer on the vehicle or a delay in perceiving the signal.
- **Files:** `src/physics.js`, `src/trafficLights.js`
- **Done when:** Vitest: (1) a car at 50 km/h 10 m before the line when amber starts goes through; at 40 m it stops and never passes the line by more than 1 m. (2) A queue of 10 stopped cars discharges with mean headway between 1.8 and 2.4 s from the 5th car on, and start-up lost time between 1 and 3 s.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** CORE-02
- **Notes / pitfalls:** If this disagrees with the CORE-13 saturation test, change IDM `T` first (see "Starting values").

### CORE-10 Signal plans: turn phases and editable groups
- **What to change:** Replace index-based `phaseTimings` and the opposite-pairs-only grouping (`trafficLights.js:56, 131-188`, review bug B10) with explicit phase objects stored on the node: `signalPlan = { offset, phases: [{ id, name, movements: [{inEdgeId, outEdgeId}], green, amber, allRed }] }`. A node with no plan gets one auto-generated on first start by the (bearing-fixed) grouping, then stored; migrate the old `phaseTimings` into `green` and bump the file `version`. Allow a phase with only right-turn movements (protected right-turn arrow) during which the opposing through movements are red. UI: in the node panel (about `ui.js:340-390`) show each phase as a row with its movements and green, amber, all-red times; add, remove, reorder, move a movement between phases. Keep green between 5 and 120 s. Adding a road to a node must not change existing timings (the new road has no movements until placed; warn in the UI).
- **Files:** `src/trafficLights.js`, `src/graph.js` (save/load and migration), `src/ui.js`, `index.html`, `index.css`
- **Done when:** Vitest: (1) a plan survives `toJSON`/`fromJSON`. (2) Adding a road to a node doesn't change existing phase times. (3) A right-turn-only phase gives green to that movement only. Manual: edit phases in the UI, run, lights follow.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** BUG-08, CORE-08
- **Notes / pitfalls:** Group by bearings in metres. Keep tests for a T, a crossroads and a skewed junction. Make amber and all-red times editable per junction (today fixed at 3 s and 2 s in `trafficLights.js`), and let the user set the phase order explicitly (today it is the order the roads were drawn in).

### CORE-11 Metrics overhaul (delay, queues, warm-up)
- **What to change:** Implement the CORE-01 definitions in `src/sim/metrics.js`, replacing `calculateBottleneck` (`physics.js:279-301`), `getSystemInflow/Outflow` (`physics.js:108-114`) and the journey totals. Per approach: mean delay, mean and max queue, vehicles served. Per exit: throughput (veh/h). Per run: generated, entered, completed, unfinished, mean travel time (both definitions), stops per vehicle, mean speed, waiting to enter. All averaged after warm-up only. A time series sampled every 1 s of sim time. Gridlock flag. The dashboard (`engine.js:81-93`) shows the new numbers at 4 Hz, not every frame; "bottleneck" becomes the approach with the highest mean delay so far. `getMetrics()` returns a JSON-safe plain object.
- **Files:** `src/sim/metrics.js` (new), `src/physics.js`, `src/engine.js`, `src/ui.js`, `index.html`
- **Done when:** Vitest: (1) a single vehicle on an empty 60 km/h road has delay under 0.2 s. (2) One approach with a fixed 30 s red and a longer green: the mean delay over many cycles is within 15% of the HCM uniform delay `d1 = 0.5·C·(1 - g/C)² / (1 - (g/C)·X)` (write the formula in the test and check it against the current HCM). (3) Pausing for 10 minutes changes no metric. (4) A 5 min warm-up plus 10 min run reports different `completed` counts than a 15 min run with no warm-up.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-04
- **Notes / pitfalls:** Write the exact definitions into code comments and the Help text so a user can say what "delay" means.

### CORE-12 Performance pass
- **What to change:** After CORE-05, so the new structure is what gets measured. (1) Pre-compute cumulative segment lengths per edge once and binary-search them in `getVehiclePosition` (`physics.js:54-86`). (2) No `indexOf` or per-step `sort`: use the CORE-05 sorted lists. (3) Replace `vehicles.every()` per spawn (`physics.js:133`) with a look at the last vehicle on the entry edge. (4) Replace the timestamp arrays and `shift()` (`physics.js:31-33, 96-106`) with per-second counters in a ring buffer. (5) Dashboard at 4 Hz. (6) Add `npm run bench`: a fixed 20-road network with about 1,500 vehicles in the system, 600 sim seconds, headless, printing steps per second.
- **Files:** `src/physics.js`, `src/sim/*`, `src/engine.js`, `package.json`, new `scripts/bench.js`
- **Done when:** `npm run bench` before and after numbers appear in the PR description; after is at least 3x before (explain if not); all tests pass with identical seeded results.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-05
- **Notes / pitfalls:** Seeded results must not change from optimisation: that is the regression test. No object pooling (the review says it isn't needed yet).

### CORE-13 Physics test suite against known values
- **What to change:** Vitest tests that check emergent behaviour against published or textbook values, not against the code's own output. Put them in `src/sim/__tests__/physics.test.js` (or `.ts` per REPO-09). Each builds a small network in code, runs headless with a fixed seed, and carries the source of its expected value in a comment.
  1. **Free flow:** a lone vehicle on a 1 km, 60 km/h road reaches within 3% of the speed limit and travel time within 5% of `1000 / (60/3.6)` s.
  2. **Car following:** a platoon behind a braking leader never overlaps (gap above 0 m) and returns to the limit.
  3. **Stopping before red:** vehicles approaching a red from 150 m at 40 and 60 km/h stop between 0.5 and 5 m before the line, never overshoot, and comfortable stops stay within 4 m/s².
  4. **Queue discharge headway:** after green, from the 5th vehicle on, mean headway 1.8 to 2.4 s (about 1,500 to 2,000 veh/h/lane).
  5. **Saturation flow at a green:** a 30-car queue over a 60 s green discharges between 1,500 and 2,000 veh/h/lane after the first 4 vehicles, with the source (about 1,800 to 1,900) in a comment. If the current `T` of 1.2 s gives about 2,100, fix `T` (CORE-01 decision); don't widen the test.
  6. **Start-up lost time:** about 2 s (1 to 3 s).
  7. **Amber dilemma:** as in CORE-09.
  8. **Conflicts:** no two conflicting movements in the node at once, over a 1 hour 4-way stop and signalised crossroads, 3 seeds.
  9. **Conservation:** generated = completed + in network + waiting to enter, at every step.
  10. **Determinism:** same seed gives identical metrics; different seeds differ.
  11. **Phase grouping:** T junction, crossroads, and a skewed junction at latitude -34°; JSON round trip of a node with a plan.
  Make sure `npm test` runs in CI (if the REPO tasks haven't done so).
- **Files:** `src/sim/__tests__/*`, `package.json`, `vitest.config.*`
- **Done when:** `npm test` passes; setting `T` to 3 s, or the critical gap to 0, makes at least two named tests fail (try it once and say so in the report).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-05
- **Notes / pitfalls:** Dependency suggestion: cases 6, 7 and 8 need CORE-09, CORE-06/07/08, so add CORE-09 (and those) as dependencies or land the cases in stages. Cases 1 to 3, 9 and 10 can land after CORE-05. Use `test.todo` for cases that are waiting. Keep each test under 5 s by running headless at the fixed step.

### CORE-14 (new) Slow down for turns and tight curves
- **What to change:** Vehicles keep `v0` equal to the speed limit through every junction and curve (`physics.js:276, 313`), so a right-angle turn is taken at 60 km/h. Add a turn speed: when the route turns at a node, the desired speed approaching it drops to a turn speed that depends on the angle (starting values to verify: through 100% of the limit, 30° to 90° about 25 km/h, U-turn or more than 135° about 10 km/h; keep them in `params`). Do the same for sharp curvature in an edge's control points (lateral acceleration about 2 m/s²: `v = sqrt(2 · radius)`). Treat it as a speed limit that starts a braking distance before the node, not a sudden change. Also give each driver a desired-speed factor from the driver RNG stream (mean 1.0, standard deviation 0.08, clamped 0.8 to 1.15) so traffic isn't a uniform stream.
- **Files:** `src/sim/vehicles.js` or `src/physics.js`, `src/sim/rng.js`
- **Done when:** Vitest: a vehicle on a route with a 90° turn is at most 30 km/h at the node; the mean desired-speed factor over 200 vehicles is 1.0 ± 0.02; the same seed gives identical results.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** CORE-05
- **Notes / pitfalls:** Added by the audit: the review missed it, but without it junction throughput is overstated. It changes every result, so land it before anyone calibrates (ADV-07), and re-check the CORE-13 expected values after.

### CORE-16 (new) Fix the discharge, entry and give-way findings from CORE-13
- **What to change:** Fix the three findings in `docs/design/physics-validation.md` (CORE-13), in this order, one commit each, so their effects can be told apart.
  1. **`exit-full` in `findLeader`** (`src/sim/following.ts`): a follower now brakes for a phantom stopped obstacle at the line whenever the car ahead is less than 6.5 m past it, which makes queues leave a light 2.60 s apart instead of about 2.0 s, and cuts a stream crossing any node by about 25%. Apply the rule only when the follower could not stop short of the line if the gap closed (for example `dist < v² / (2 · maxDecel) + s0`), or drop it and rely on the ordinary leader gap. Keep CORE-05's guarantee: no overlaps, checked by the existing tests.
  2. **The entry rule** (`handleSpawning` in `src/sim/physics.ts`): a car is released at `s0` gap and zero speed, which caps every origin at about 1,130 veh/h. Release once the gap is at least the equilibrium gap for a sensible entry speed (for example the leader's speed or `0.8 · v0`) and enter at that speed.
  3. **Give-way start-up counted twice** (`src/sim/junctions.ts`, `giveWayDistance`/`timeToLine`): a stopped head car is `s0` short of the line, and its time to reach the line plus the reaction time is added to the critical gap, so it needs about 8.1 s instead of 6.2 s. Count from the stop line for a stopped head car.
- **Files:** `src/sim/following.ts`, `src/sim/physics.ts`, `src/sim/junctions.ts`, `src/sim/params.ts`, `tests/sim/physics.test.ts`, `tests/sim/giveway.test.ts`, the golden snapshot
- **Done when:** the `it.fails` tests in `tests/sim/physics.test.ts` for discharge headway, saturation flow, start-up lost time, the join and the entry pass and become ordinary `it` tests; the minor-road capacity tests are within 15% of HCM 7 at major flows up to 600 veh/h (or the remaining gap is explained in the report with the shifted-exponential argument); no test anywhere sees an overlap; the golden snapshot is regenerated in its own commit with `golden: CORE-16 <reason>` and the before and after counts in the message; `docs/design/physics-validation.md` gains an "After CORE-16" table.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-13
- **Notes / pitfalls:** Added after CORE-13. Every result changes (more cars get through lights and side roads), so the example map descriptions and the Kenilworth numbers in docs may need a refresh. Re-run the browser check on the two-junction map: no overlaps over 600 s, and no gridlock. CORE-14 (turn speeds) lowers junction flows again afterwards; do not tune parameters to hit targets here, only remove the three defects.

### CORE-17 Stop and give-way signs on one road (added)
- **What to change:** Found by BUG-17 on 12 December 2026. The OpenStreetMap import reads `stop` and `give_way` signs into each road's `endControl`, and saving, loading, merging and splitting keep it, but nothing in the simulation reads it. Only all-way stops (the `stop_sign` junction type) have an effect, so an imported side road with a stop sign behaves as an ordinary minor road.
  - In `junctions.ts`, give a movement from a signed road its own rank, so it gives way to every conflicting movement. `give_way` is close to today's minor-road rule.
  - In `physics.ts`, make a `stop` approach halt at the line first, reusing the all-way-stop code (`allWayStopDistance`), then wait for a gap as a give-way does.
  - Show the sign on the map, and let the road panel set or clear it.
- **Files:** `src/sim/junctions.ts`, `src/sim/physics.ts`, the road panel, the renderer, tests, `docs/user/` (reference and limits pages)
- **Done when:** on a T-junction whose side road has a stop sign, every side-road vehicle comes to a halt at the line, then enters only in a gap; with a give-way sign it slows but need not stop. The golden snapshot and the bench digest do not change, because neither uses signs.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** CORE-06, CORE-07

### CORE-18 Side roads pass fewer cars than gap acceptance theory (added)
- **What to change:** Found by DOC-16 on 12 December 2026. On the T-junction example set to no control, with 600 veh/h wanting out of the side road, the side road passed 535, 439, 351 and 224 veh/h against main-road flows of 400, 500, 600 and 800, while the HCM-form capacity with the model's own critical gap and follow-up time (6.5 s and 4.0 s, `params.ts`) gives 654, 575, 505 and 388: 18 to 42% below, more as the main road gets busier. Find why before changing anything: likely suspects are the gap being measured to the conflict point rather than as a time headway at the line, cars needing a gap for both main-road directions at once, the follow-up car waiting for a fresh full gap instead of the follow-up time, or no impatience. Then decide whether to bring it closer to theory or document the difference. Keep the golden test and bench digest unless the change is deliberate, in its own `golden:` commit.
- **Files:** `src/sim/junctions.ts`, `src/sim/physics.ts`, `src/sim/params.ts`, tests, `docs/user/40-learning-traffic-engineering.md` and `10-limits-and-known-issues.md`
- **Done when:** the cause is found and written down; either the side-road capacity is within about 10% of the formula across main-road flows of 200 to 800 veh/h, or the difference is explained on pages 10 and 40 with the measured figures.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** none
