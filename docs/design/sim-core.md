# Simulation core design (CORE-01)

Written 11 December 2026 against `main` at `a565306` ("Merge BUG-02 + BUG-03"). This is the design that CORE-02 to CORE-14 implement. It answers the 15 questions in `docs/handoff/04-simulation-core.md` (CORE-01), names every public function and data shape those tasks need, and records where it departs from the brief's recommended answers.

How to use it: read sections 1 to 4 once, then the section for your task (each section starts with the task that builds it). Section 19 holds every number in one `params` object, with its source. Where this document and a brief disagree, this document wins for the simulation core; say so in your report if you think it is wrong rather than quietly doing something else.

## Contents

1. Summary of decisions
2. Starting point (the code today)
3. Findings that correct the brief
4. Conventions: units, angles, ids, determinism
5. Q1 Module layout
6. Q2 Geometry and the compiled network
7. Q3 and Q4 Time step, clock and the app loop
8. Q5 Randomness
9. Q6 Demand, trips and entering the network
10. Q7 Routes
11. The step pipeline
12. Q10 Car following and look-ahead (plus turn speeds)
13. Q8 Junction model
14. Q9 Priority, gap acceptance and the 4-way stop
15. Q11 Signals
16. Q12 Metrics
17. Q13 State and reset
18. Q14 Public API
19. Q15 Compatibility and the file format
20. Parameters (`params`) with sources
21. Sources and what was verified
22. What changes in engine.js, physics.js, trafficLights.js and graph.js
23. Tests and the golden snapshot
24. Deviations from the recommended answers
25. Task order check

---

## 1. Summary of decisions

| # | Question | Decision | Reason in one line |
|---|---|---|---|
| 1 | Layout | `src/sim/` (no DOM) and `src/app/`, in TypeScript as REPO-09 leaves it; `Simulation` is the only entry point for the app and the Worker | REPO-09 already creates this split; CORE files extend it rather than invent a second one |
| 2 | Geometry | Project lat/lng once to local metres (equirectangular around the network centre); compile a read-only `Network` with polylines, cumulative lengths, bearings and stop lines; rebuild on every graph change | One place for lengths and angles fixes B1 and the latitude error and makes positions a binary search |
| 3 | Time step | Fixed 0.1 s; the app clamps a frame's real time to 0.25 s and runs at most 200 steps per frame, and shows the achieved speed | IDM discharge results are the same at 0.05, 0.1 and 0.2 s (section 3), so 0.1 s is safe and cheap |
| 4 | Clock | `SimClock` counts integer steps; `now = step / stepsPerSecond`; `Simulation.step()`, `runFor()`, `runUntil()`, `reset(seed)`; the app owns the accumulator and speed | Dividing an integer gives exact times (600 steps is exactly 60 s); `600 * 0.1` is not exact in general |
| 5 | Randomness | mulberry32 generators; one stream per purpose and per OD pair, derived from the master seed by hashing a name | A signal change cannot shift the arrivals, so paired A/B runs (EXP-03) stay paired |
| 6 | Demand | Poisson arrivals per OD pair in veh/h; arrivals wait in per-entry FIFO queues ("waiting to enter", the BUG-13 name); a vehicle enters when there is room, at the speed the gap allows | Matches the brief, and the release rule lets a lane reach its real capacity instead of capping it at the entry |
| 7 | Routes | Edge-based Dijkstra on free-flow time plus turn penalties; U-turns only at dead ends; route stored on the vehicle; cache per OD pair, cleared on rebuild | Turn penalties need the previous edge, so the search runs over edges, not nodes |
| 8 | Junctions | Movements per node; conflicts are `cross` or `merge`, found from the order of arm entry and exit points around the node (handedness aware); one conflict zone per node, from the stop line to just past the centre, used per conflicting pair | Same as the brief's "node centre" phase 1, made concrete; better than whole-box occupancy, which serialises non-conflicting movements |
| 9 | Priority | HCM ranks 1 to 4 mapped to left-hand traffic; lag acceptance with HCM critical and follow-up headways; never enter without exit room; committed vehicles always clear | HCM values are the best published set; mapping by geometry keeps the mirror trap in one function |
| 10 | Look-ahead | Leader is the first vehicle ahead on the route within 150 m, or the first stop condition; per-edge linked lists give O(1) leader lookup | Fixes B4 and the O(n squared) `indexOf` together |
| 11 | Signals | Seconds and integer steps; phases become explicit `{ movements[], green, amber, allRed }` objects keyed by edge ids (CORE-10), auto-grouped once then stored on the node; permissive versus protected is derived, not stored | Fixes B10; a stored flag could contradict the phase contents |
| 12 | Metrics | Sim-time only; definitions in section 16; sampled every 1 s; warm-up default `min(10% of run, 300 s)`; gridlock flag | As the brief, with exact formulas |
| 13 | Reset | `Simulation.reset(seed)` clears vehicles, queues, signals, metrics, clock and streams; pause is an app concern and never re-initialises anything | One reset path, so B7 cannot come back |
| 14 | API | `getSnapshot()`, `getMetrics()`, `getSeries()` return plain JSON-safe objects | Same objects work for the renderer, the Worker and tests |
| 15 | Compatibility | Chain of numbered migrations; every format change bumps `version` by one; old files without demand get their `inflowRate` converted, otherwise an empty demand list and a "no demand set" message | Lets BUG-08, CORE-03, CORE-04, CORE-06 and CORE-10 each bump the version without pre-agreeing numbers |

Two decisions depart from the brief's numbers: **keep IDM `T` at 1.2 s** (the brief suggested raising it to about 1.5 s) and **use 3.7 m/s squared, not `b`, for the amber decision**. Both are explained in sections 3 and 24.

---

## 2. Starting point (the code today)

Checked at `a565306`:

- `src/engine.js`: builds everything and starts itself (`const engine = new Engine()` on the last line). `loop()` passes the raw `requestAnimationFrame` delta in milliseconds to `trafficLights.update()` and `physics.update()`. `start()` still calls `trafficLights.init()` on every start (BUG-12). `reset()` calls `physics.reset()` and `trafficLights.reset(graph)` (BUG-03). `uiManager.onGraphReplaced` resets on import.
- `src/physics.js`: `PhysicsEngine` with `vehicles[]`, `spawnTimers`, **`entryQueues`** (node id to a count, BUG-13), journey totals, `spawnTimestamps` / `despawnTimestamps` (wall clock). `getEdgeLength()` caches on **`edge.lengthMetres`** (BUG-02). `handleSpawning()` releases one vehicle per node per step when the nearest vehicle on a randomly chosen entry edge is more than 8 m in, at speed `min(v0, sqrt(vLeader^2 + 2*b*gap))`. `updateVehicles()` sorts per edge and uses `indexOf`; leader only on the same edge; a red or amber light within `min(distanceToLeader, 100)` is a stopped leader at the end of the edge. `calculateIDM()` caps deceleration at `-2b`. `routeVehicle()` picks a random onward edge and despawns at the first `inflow_outflow` node. `performance.now()` is used for timestamps and journey times; `Math.random()` for edge choices.
- `src/trafficLights.js`: `TrafficLightSystem` with `init`, `reset(graph)`, `update(deltaTimeMs)`, `getState(edge)`; `TrafficLightController` with amber 3000 ms and all-red 2000 ms; `groupEdgesIntoPhases()` pairs opposite approaches with a flat `atan2(dLat, dLng)`; green times from `node.phaseTimings[index]`.
- `src/graph.js`: `MAP_FILE_VERSION = 1`, `MapFileError`, validated `fromJSON()` with warnings, `view`, `invalidateEdge()` and `invalidateNode()`.
- Tests: Vitest 5; `tests/golden.test.js` steps the Kenilworth example at 50 ms with `Math.random` and `performance.now` mocked; `tests/fixtures/two-junctions.json` holds a signalised and an unsignalised crossroads.

Planned before brief 04 lands (so this design assumes them): REPO-05 (TypeScript), REPO-09 (the `src/sim/` and `src/app/` split, with `Simulation`, `PhysicsEngine.update(deltaMs, graph, nowMs)` and an injected `random`), BUG-04 (`graph.onChange`), BUG-08 (`phaseTimings` keyed by edge id, file version 2), BUG-10 (bearings corrected for latitude), BUG-12 (pause does not restart the lights). If one of these has not landed when your CORE task starts, read the code as it is and adapt the file names; the data shapes here still apply.

---

## 3. Findings that correct the brief

I checked the capacity numbers with a small single-lane study (the same IDM and the same update order as `physics.js`: speed first, then position with the new speed). Results, with `s0` 2 m, `b` 2.0 m/s squared, length 4.5 m, `delta` 4:

| Case | 50 km/h | 60 km/h |
|---|---|---|
| Maximum equilibrium flow, `T` 1.2 s, `a` 1.5 (IDM steady state, not the naive formula) | 1,742 veh/h | 1,853 veh/h (31 veh/min) |
| Queue discharge at a green (30 stopped cars, headway from the 5th on), `T` 1.2, `a` 1.5, time step 0.1 s | 2.11 s, **1,708 veh/h** | 2.03 s, **1,778 veh/h** |
| Start-up lost time in the same run (HCM method: first four headways minus four saturation headways) | 1.7 s | 2.0 s |
| Same discharge with `T` 1.5 s | 1,496 veh/h | 1,553 veh/h |
| Same discharge with `T` 1.0 s (Treiber and Kesting city value) | 1,885 veh/h | 1,964 veh/h |
| Today's code, one 3 km lane fed at 60 veh/min, flow measured downstream (entry limited) | 1,640 veh/h | 1,670 veh/h (28 veh/min) |

The discharge numbers changed by less than 0.5% between time steps of 0.05, 0.1 and 0.2 s.

What this means:

1. **The brief's "about 2,100 veh/h, raise `T` to 1.5 s" is wrong, and so is BUG-13's "about 38 veh/min".** Both used the headway `T + (s0 + L) / v`, which leaves out IDM's free-road term `(v/v0)^4`. With that term the steady state at 60 km/h tops out at about 1,850 veh/h, and a queue discharging at a green runs at about 1,780 veh/h. Raising `T` to 1.5 s would drop saturation flow to about 1,550 veh/h, well below every published value.
2. **Keep `T` = 1.2 s, `a` = 1.5 m/s squared, `b` = 2.0 m/s squared.** At 60 km/h this gives 1,778 veh/h, within 2% of the SA Road Traffic Signs Manual's typical 1,800 veh/h per lane for straight-through movements (SARTSM Vol 3, 2001 digitised 2012, section 6.13.5), and a start-up lost time of 2.0 s, which is the value SARTSM and the HCM both use. It is below the HCM base of 1,900 pc/h/ln, which is a US passenger-car figure; the brief says to prefer the local value. `a` 1.5 and `b` 2.0 are exactly Treiber and Kesting's corrected city values; their city `T` of 1.0 s gives about 1,960 veh/h, which is too high for SA practice.
3. **The 50 km/h case is 5% low** (1,708 veh/h). That is acceptable: speed affects real saturation flow too, and CORE-13 tests a range, not a point. Do not tune `T` per speed limit.
4. **Today's entry caps a lane at about 1,670 veh/h**, below the lane's own capacity, because of the 8 m clearance and the entry-speed rule. CORE-04's entry rule (section 9) removes that cap.
5. **Start-up reaction must be small.** IDM with `a` 1.5 already produces the 2 s lost time. Adding a 1 s reaction per vehicle (the brief's suggestion for CORE-09) pushes lost time to 3.3 s at 60 km/h; 0.3 s gives 2.3 s. CORE-09 uses 0.3 s (section 15).
6. **The Kenilworth example asks for more than a lane can carry.** `node_3` has `inflowRate` 60 veh/min (3,600 veh/h) on one lane that carries at most about 1,850 veh/h, so "waiting to enter" grows without limit there. That is correct behaviour, but the example should get realistic demand when CORE-04 migrates it (a follow-up for UX-07's example maps, not a CORE change).

---

## 4. Conventions: units, angles, ids, determinism

- **Units inside `src/sim/`:** seconds, metres, m/s, m/s squared. Km/h appears only in the file format and the UI (`speedLimit`, turn speed table in `params`), converted once when the network is compiled (`/ 3.6`). Demand is veh/h in the file and in the API.
- **Angles:** radians, counter-clockwise from east, in the projected metre frame (x east, y north). `bearing = Math.atan2(dy, dx)`. This is also the on-screen angle in Web Mercator, so the renderer's `ctx.rotate(-heading)` stays right. Normalise differences with `wrapAngle(a)` to `(-PI, PI]`. A **positive turn is to the left**.
- **Left-hand traffic:** `params.drivingSide = 'left'`. The only code that reads it is the arm-point ordering in `junctions.ts` (section 13) and the turn classification names. Right turns cross oncoming traffic.
- **Ids:** nodes and edges keep their string ids from the graph (`node_3`, `edge_12`). Movements use `"${inEdgeId}>${outEdgeId}"`. OD pairs use `"${from}>${to}"`. Vehicles get integer ids from a counter in generation order, starting at 1 after every reset.
- **Determinism rules** (CORE-03 enforces, everyone keeps):
  - No `Math.random`, `performance.now`, `Date.now`, `Date` or `crypto` in `src/sim/` (REPO-09's boundary checks plus a text-scan test, section 23).
  - Iterate nodes and edges in network order (the graph's insertion order, frozen when the network is compiled; `toJSON` writes in that order so a round trip keeps it). Iterate vehicles in id order. Never iterate a `Set` or `Map` keyed by objects to make a decision.
  - Prefer `x * x * x * x` to `Math.pow(x, 4)`. `Math.sqrt` is exact; `Math.exp`, `Math.log`, `Math.atan2` and trig may differ in the last bit between JavaScript engines, so results are repeatable on one engine (main thread and Worker in the same browser, or Node in tests), not guaranteed across browsers. Say this in the user docs when EXP lands.
  - Within a step, compute every acceleration from the state at the start of the step, then integrate (as today). Junction decisions are made in a fixed order (section 11).

---

## 5. Q1 Module layout

**Decision:** keep REPO-09's split and file names, in TypeScript. Add the new modules below. `src/app/` may import `src/sim/index.ts` only; `src/sim/` imports nothing from `src/app/`, Leaflet or the DOM. The app and the Worker talk only to `Simulation` (the renderer reads `getSnapshot()`, the dashboard reads `getMetrics()`; the editor still edits the `Graph`, which lives in `src/sim/graph.ts`).

TypeScript question: REPO-09 depends on REPO-05, and CORE-02 depends on REPO-09, so every CORE file is `.ts`. If REPO-05 is ever dropped, use the same names with `.js` and JSDoc types; nothing else changes.

| File | Introduced or changed by | Holds |
|---|---|---|
| `src/sim/index.ts` | REPO-09; every CORE task adds exports | Barrel. The only import path for `src/app/` and the Worker |
| `src/sim/types.ts` | REPO-05/REPO-09; extended by CORE-03, CORE-04, CORE-06, CORE-10, CORE-11 | Shared types: `LatLng`, `NodeType`, `LightState`, file JSON types, snapshot and metrics types |
| `src/sim/params.ts` | CORE-02 (new); every CORE task adds its block | `DEFAULT_PARAMS`, `SimParams`, `resolveParams(partial)` |
| `src/sim/clock.ts` | CORE-02 (new) | `SimClock` |
| `src/sim/rng.ts` | CORE-03 (new; replaces REPO-09's `random.ts`) | `createRng`, `hashSeed`, `deriveStream`, `Rng` |
| `src/sim/graph.ts` | REPO-09 (moved); CORE-03, CORE-04, CORE-06, CORE-10 add fields | Editable model, `toJSON`, `fromJSON`, `onChange` |
| `src/sim/migrations.ts` | First task after REPO-09 that bumps the file version (BUG-08 if it lands later, else CORE-03) | `MIGRATIONS`, `migrateMapData(data, warnings)` |
| `src/sim/geometry.ts` | REPO-09 (moved); CORE-15 adds projection | `getDistanceInMetres` (UI still uses it), `createProjection`, `wrapAngle`, `circumradius` |
| `src/sim/network.ts` | CORE-15 (new, see section 25) | `buildNetwork`, `NetNode`, `NetEdge`, `Network`, `positionAt` |
| `src/sim/demand.ts` | CORE-04 (new) | `DemandEntry`, `validateDemand`, `migrateInflowRates`, `ArrivalGenerator` |
| `src/sim/routing.ts` | CORE-04 (new) | `findRoute`, `RouteCache` |
| `src/sim/vehicle.ts` | REPO-09 (moved); CORE-04, CORE-05, CORE-09, CORE-14 add fields | `Vehicle`, `createVehicle` |
| `src/sim/idm.ts` | REPO-09 (moved); CORE-04 and CORE-14 add functions | `idmAcceleration`, `equilibriumGap`, `equilibriumSpeedForGap` |
| `src/sim/following.ts` | CORE-05 (new) | `EdgeOccupancy`, `findLeader` |
| `src/sim/junctions.ts` | CORE-06 (new); CORE-07, CORE-08 extend | `buildJunctions`, `classifyTurn`, `classifyPair`, `arrivalTime`, `canEnter` |
| `src/sim/signals.ts` | REPO-09 (moved from `trafficLights.ts`); CORE-02, CORE-08, CORE-09, CORE-10 | `TrafficLightSystem`, `TrafficLightController`, `groupEdgesIntoPhases`, `compileSignalPlan` |
| `src/sim/physics.ts` | REPO-09 (moved); every CORE task | `PhysicsEngine`: the step pipeline (section 11) |
| `src/sim/metrics.ts` | CORE-11 (new; CORE-02 adds a stopgap) | `MetricsCollector` |
| `src/sim/simulation.ts` | REPO-09 (new); CORE-02 reshapes | `Simulation` |
| `src/sim/worker.ts`, `src/sim/runner.ts` | EXP-02 | Headless runs |
| `src/app/main.ts` | REPO-09; CORE-02 | Creates `Simulation`, map, renderer, UI; owns the loop |
| `src/app/loop.ts` | CORE-02 (new) | `planSteps()` (pure, testable), achieved-speed meter |
| `src/app/renderer.ts` | REPO-09; CORE-02 switches it to `getSnapshot()` | Canvas drawing |
| `src/app/dashboard.ts` | REPO-09; CORE-02, CORE-11 | Writes metrics to the DOM at 4 Hz |

Tests live in `tests/sim/` (REPO-09's convention), not `src/sim/__tests__/` as CORE-13 suggests: one test tree is easier to find. CORE-13's physics checks go in `tests/sim/physics/`.

---

## 6. Q2 Geometry and the compiled network

**Built by:** CORE-15 (proposed new task; if it is not on the tracker, CORE-04 does it first). **Used by:** every later task.

**Decision:** keep the `Graph` (lat/lng, editable) as the saved model. Each time the simulation is built or the graph changes, compile a read-only `Network` in metres. Nothing in the sim reads lat/lng after that, except `unproject()` for the snapshot.

Projection (equirectangular around the centre of the node bounding box; at the scale of a suburb the error against haversine is far below 0.1%):

```ts
// geometry.ts
export interface Projection {
  lat0: number; lng0: number;               // degrees, centre of the node bounds
  project(lat: number, lng: number): { x: number; y: number };     // metres
  unproject(x: number, y: number): { lat: number; lng: number };   // degrees
}
export function createProjection(lat0: number, lng0: number): Projection;
// x = (lng - lng0) * cos(lat0 * PI / 180) * 111320
// y = (lat - lat0) * 110574
export function wrapAngle(a: number): number;            // to (-PI, PI]
export function circumradius(ax, ay, bx, by, cx, cy): number; // metres, Infinity when collinear
```

Network shapes:

```ts
// network.ts
export interface NetNode {
  id: string; index: number;          // index = position in network order
  name: string; type: NodeType;
  x: number; y: number;               // metres
  inEdges: string[]; outEdges: string[];   // in network order
  isEndpoint: boolean;                // type === 'inflow_outflow'
  hasJunction: boolean;               // true when CORE-06 builds a Junction for it (section 13)
}

export interface NetEdge {
  id: string; index: number;
  from: string; to: string;           // node ids
  speedLimit: number;                 // m/s (graph km/h / 3.6)
  xs: Float64Array; ys: Float64Array; // polyline in metres: start node, control points, end node
  cum: Float64Array;                  // cumulative length at each polyline point; cum[0] = 0
  length: number;                     // metres = cum[cum.length - 1]
  startBearing: number;               // rad, direction of travel on the first segment
  endBearing: number;                 // rad, direction of travel on the last segment
  pairedEdgeId: string | null;
  endControl: 'stop' | 'give_way' | null;  // CORE-06 (section 14); null until then
  stopLine: number;                   // progress (m) of the stop line; = length when the end node has no junction
  clearDistance: number;              // progress (m) on this edge that a vehicle's rear must pass to leave the start node's conflict zone; 0 when the start node has no junction
  curveLimits: { at: number; speed: number }[]; // CORE-14: progress of a tight bend and its speed (m/s); [] until then
}

export interface Network {
  projection: Projection;
  nodes: Map<string, NetNode>; edges: Map<string, NetEdge>;
  nodeList: NetNode[]; edgeList: NetEdge[];   // network order
  junctions: Map<string, Junction>;           // CORE-06; empty map before
  version: number;                            // increments on every build; caches compare it
}

export function buildNetwork(graph: Graph, params: SimParams): Network;
/** Position and heading of a point `progress` metres along `edge`; binary search on `cum`. Clamps to [0, length]. */
export function positionAt(edge: NetEdge, progress: number): { x: number; y: number; heading: number };
```

Rules:

- Lengths come from the projected polyline, not haversine. This replaces `PhysicsEngine.getEdgeLength` and the `edge.lengthMetres` cache (BUG-02). Keep `Graph.invalidateEdge` and `invalidateNode` as no-ops that call `notifyChanged()` (BUG-04) so the UI code does not change; delete `lengthMetres` once nothing reads it.
- **Stop lines.** A node "has a junction" when it is a `traffic_light` or `stop_sign`, when any incoming edge has an `endControl`, or when CORE-06 finds at least one conflicting movement pair there. Before CORE-06, only signalised and stop nodes count. For each incoming edge of such a node, `stopLine = length - min(params.junction.setback, 0.4 * length)`; for each outgoing edge, `clearDistance = min(params.junction.setback, 0.4 * length)`. Elsewhere `stopLine = length` and `clearDistance = 0`. The setback is 5 m: nodes have no size, so this gives each junction a small box and puts the stop line where a driver would stop.
- Rebuild on every graph change: `Simulation.rebuild()` (section 18) is called from the `graph.onChange` hook (BUG-04). Rebuilding also resets the run; edits under live traffic have no meaningful result (BUG-04's decision).
- Bearings: `startBearing` from the first two polyline points, `endBearing` from the last two, in metres. `groupEdgesIntoPhases` and the junction code use these, which also covers BUG-10 for the sim.

---

## 7. Q3 and Q4 Time step, clock and the app loop

**Built by:** CORE-02.

**Decision:** fixed step `dt = 0.1 s` (`params.stepsPerSecond = 10`). The speed multiplier changes how many steps run per frame, never `dt`, so 20x cannot be less stable than 1x. The brief's fallback to 0.05 s is not needed (section 3), but keep `stepsPerSecond` a parameter so a test can try 20.

```ts
// clock.ts
export class SimClock {
  readonly stepsPerSecond: number;    // integer, default 10
  readonly dt: number;                // 1 / stepsPerSecond
  step: number;                       // integer, steps since reset
  constructor(stepsPerSecond: number);
  get now(): number;                  // this.step / this.stepsPerSecond (exact for whole tenths)
  advance(): void;                    // this.step += 1
  reset(): void;                      // this.step = 0
}
```

`Simulation` (full API in section 18):

```ts
step(): void;                                         // advances everything by exactly dt
runFor(seconds: number): void;                        // Math.round(seconds * stepsPerSecond) steps
runUntil(predicate: (sim: Simulation) => boolean, maxSeconds: number): boolean; // checks after each step; true if met
reset(seed?: number): void;                           // section 17
```

The app loop (`src/app/loop.ts`, pure so it can be tested):

```ts
export type Speed = 1 | 5 | 20 | 'max';
export interface LoopState { accumulator: number }           // seconds of sim time owed
export interface LoopLimits { dt: number; maxFrameDelta: number; maxStepsPerFrame: number } // 0.1, 0.25, 200
/** How many steps to run this frame. realDelta in seconds. */
export function planSteps(state: LoopState, realDelta: number, speed: Speed, limits: LoopLimits): { steps: number; limited: boolean };
// clamped = min(max(realDelta, 0), maxFrameDelta)   (NaN or negative counts as 0)
// speed 'max': steps = maxStepsPerFrame, accumulator = 0
// otherwise: accumulator += clamped * speed; steps = floor(accumulator / dt + 1e-9);
//            if steps > maxStepsPerFrame: steps = maxStepsPerFrame, accumulator = 0, limited = true
//            else accumulator -= steps * dt
```

- For `'max'`, `main.ts` also stops early when 12 ms of real time have been spent in the frame (it may use `performance.now()`: it is app code).
- Achieved speed = sim seconds advanced over real seconds, smoothed over the last second; the UI shows it next to the speed buttons and marks it when it is below the requested speed ("running at 7x").
- A hidden tab: the browser stops `requestAnimationFrame`; on return the first delta is clamped to 0.25 s, so nothing jumps.
- Pause stops calling `step()`. Resume continues. Neither touches the signals (BUG-12).
- Remove the self-starting `new Engine()` once `main.ts` exists (REPO-09 should already have done it; if not, CORE-02 does).

---

## 8. Q5 Randomness

**Built by:** CORE-03.

```ts
// rng.ts
export interface Rng {
  next(): number;                       // [0, 1)
  nextInt(n: number): number;           // 0 .. n-1
  exponential(rate: number): number;    // mean 1/rate; -Math.log(1 - next()) / rate
  normal(mean: number, sd: number): number; // Box-Muller, always consumes exactly two draws, no caching
  pick<T>(items: readonly T[]): T;
}
export function createRng(seed: number): Rng;                   // mulberry32 over a 32-bit state (same as tests/helpers.js seededRandom)
export function hashSeed(seed: number, name: string): number;   // 32-bit: FNV-1a of the UTF-16 code units of name, xor Math.imul(seed >>> 0, 0x9e3779b1), then the murmur3 fmix32 finaliser
export function deriveStream(masterSeed: number, name: string): Rng; // createRng(hashSeed(masterSeed, name))
```

Streams (names are part of the contract: changing one changes every seeded result):

| Stream name | Used for | Drawn when |
|---|---|---|
| `demand:${from}>${to}` | Inter-arrival times of that OD pair | Each arrival of that pair |
| `drivers:${from}>${to}` | Desired-speed factor (CORE-14) and any later driver attributes | Once per generated vehicle of that pair, at generation |
| `routing` | Reserved for stochastic route choice (none yet; Dijkstra ties break by edge id) | Never, for now |

Because every draw for a vehicle happens at generation, per OD pair, the k-th vehicle of a pair has the same arrival time and the same driver in scenario A and scenario B, whatever the signals do. Adding or removing one OD pair does not change any other pair. That is what EXP-03's paired comparison needs.

Seeds are unsigned 32-bit integers. The "random seed" button lives in the app and may use `Math.random()`. The seed is saved in the file as `run.seed` (section 19). `Simulation.reset(seed)` re-derives every stream.

---

## 9. Q6 Demand, trips and entering the network

**Built by:** CORE-04.

```ts
// demand.ts
export interface DemandEntry { from: string; to: string; vehPerHour: number }  // from/to are inflow_outflow node ids
export type DemandProblem = { from: string; to: string; reason: 'same-node' | 'not-an-endpoint' | 'no-path' | 'bad-rate' };
export function validateDemand(network: Network, routes: RouteCache, demand: DemandEntry[]): { usable: DemandEntry[]; problems: DemandProblem[] };
/** File migration (graph level, no geometry): turns node.inflowRate (veh/min) into DemandEntry rows. */
export function migrateInflowRates(nodes: NodeJSON[], edges: EdgeJSON[], warnings: string[]): DemandEntry[];

export class ArrivalGenerator {
  constructor(usable: DemandEntry[], masterSeed: number);
  /** Arrivals with time in (tStart, tEnd], sorted by (time, then the pair's index in `usable`). */
  generate(tStart: number, tEnd: number): { time: number; od: DemandEntry; odIndex: number }[];
  reset(masterSeed: number): void;
}
```

- Arrivals: for each usable pair, `nextTime = previous + rng.exponential(vehPerHour / 3600)`, starting from 0. A pair with `vehPerHour` 0 never arrives. Range check: 0 to 10,000 veh/h; fractions allowed (remove the `parseInt` at the inflow input).
- `migrateInflowRates`: a node with `inflowRate > 0` (veh/min) becomes `inflowRate * 60` veh/h spread evenly over the other `inflow_outflow` nodes reachable from it by a breadth-first search over directed edges (no geometry needed). If none is reachable, drop it with a warning. Always add one warning: "Demand was converted from the old per-node inflow rates; check the Demand table." `inflowRate` is then removed from `Node` and from `toJSON`.
- Old files with no `inflowRate > 0` load with `demand: []`; the dashboard shows "No demand set: add trips in the Demand panel".

### Generating and entering

At generation a vehicle record is created (id from the global counter, route from the cache, driver attributes drawn) and appended to the FIFO for its **first edge**: `entryQueues: Map<edgeId, Vehicle[]>`. The BUG-13 name `entryQueues` stays; the key changes from node id to entry edge id because an endpoint with two outgoing roads has two separate queues. `getVehiclesWaitingToEnter()` stays and sums all queues; `getWaitingToEnterByNode()` sums per origin node for the dashboard row "Waiting to enter".

Release rule, once per step for each entry edge in network order, at most one vehicle per edge per step:

```
last  = rear-most vehicle on the entry edge (occupancy.last), or none
gap   = last ? last.progress - last.length : Infinity     // entering front is at progress 0
if gap < s0: stay queued
vEnter = min( v0,
              equilibriumSpeedForGap(gap, driver),                 // IDM steady-state speed for this gap
              last ? sqrt(last.speed^2 + 2 * b * max(0, gap - s0)) : Infinity )   // can still stop behind it
place the vehicle at progress 0 with speed vEnter; enteredAt = now (end of step)
```

```ts
// idm.ts
/** IDM steady-state gap (m) at speed v (m/s): (s0 + v*T) / sqrt(1 - (v/v0)^4); Infinity at v >= v0. */
export function equilibriumGap(v: number, p: { s0: number; T: number; v0: number }): number;
/** Inverse of equilibriumGap by bisection on [0, v0], 30 iterations; returns 0 when gap <= s0. */
export function equilibriumSpeedForGap(gap: number, p: { s0: number; T: number; v0: number }): number;
```

This rule lets an entry discharge like a queue at a green, so a lane fed above capacity carries its full capacity (about 1,850 veh/h at 60 km/h) and the excess waits. Keep BUG-13's guarantee: never two vehicles closer than `s0` on the entry edge.

When the origin node also has through traffic onto the same first edge (an endpoint in the middle of a road), the release is a minor merge: it also needs CORE-06's `canEnter` with the `minorLeft` gap values (section 14). Before CORE-06, ignore through traffic as today.

Despawn: a vehicle leaves when its front reaches the end of the last edge of its route (its destination), never at an endpoint it only passes. Exits have unlimited capacity.

---

## 10. Q7 Routes

**Built by:** CORE-04.

```ts
// routing.ts
export interface Route { from: string; to: string; edgeIds: string[]; freeFlowTime: number }   // seconds, without penalties
export function findRoute(network: Network, from: string, to: string, params: SimParams): Route | null;
export class RouteCache {
  constructor(network: Network, params: SimParams);
  get(from: string, to: string): Route | null;   // memoised per `${from}>${to}`
  clear(): void;                                  // on rebuild
}
```

- Search state is an **edge**, so the cost of a turn can depend on the edge you came from. Start: every outgoing edge of `from`, cost `length / speedLimit`. Relax `e -> f` (where `f.from === e.to`): `cost + turnPenalty(e, f) + f.length / f.speedLimit`. Stop when popping an edge whose `to === destination`. Priority queue: a small binary heap; ties break by edge index so the result is deterministic.
- `turnPenalty` uses `classifyTurn` (section 13): through 0 s, left 1 s, right 2 s, U-turn 30 s (`params.routing`). These are tie-breakers, not calibrated values.
- U-turns: `f.to === e.from` is allowed only when `e.to` has no other outgoing edge (a dead end).
- Never use an edge against its direction; two-way roads are two edges already.
- A vehicle holds `route: string[]` and `routeIndex` (the index of its current edge). The next edge is `route[routeIndex + 1]`, or none at the destination.
- CORE-04's test (2) needs the turn penalties to be smaller than the time saved by the detour; build the test so it is.

---

## 11. The step pipeline

`PhysicsEngine` keeps the pipeline; `Simulation.step()` calls it.

### The vehicle record and the shared state

Fields are added by the task named in the comment; a task never removes another task's field.

```ts
// vehicle.ts
export interface Vehicle extends DriverParams {      // DriverParams: section 12
  id: number;                                        // CORE-04: global counter in generation order
  origin: string; destination: string; odKey: string; // CORE-04: node ids, `${from}>${to}`
  route: string[]; routeIndex: number;               // CORE-04: edge ids; route[routeIndex] is the current edge
  edge: NetEdge; progress: number;                   // m, front bumper along the current edge
  speed: number; acc: number;                        // m/s, m/s^2
  generatedAt: number; enteredAt: number | null;     // s; enteredAt null while waiting to enter
  edgeEnteredAt: number;                             // s, when the front entered the current edge
  gapAhead: number;                                  // m, from the last leader search (metrics)
  ahead: Vehicle | null; behind: Vehicle | null;     // CORE-05: occupancy list links
  junction: {                                        // CORE-06 (CORE-07, CORE-09 add fields)
    nodeId: string; movementId: string;
    status: 'approaching' | 'allowed' | 'refused' | 'committed';
    stoppedSince: number | null; stopCompletedAt: number | null; // CORE-07
    amber: 'go' | 'stop' | null;                     // CORE-09
    clearing: boolean;                               // CORE-08
  } | null;
  reactionTimer: number;                             // CORE-09, s left before it may accelerate
  stops: number; movingSinceStop: boolean;           // CORE-11
  distanceInWindow: number;                          // CORE-11, m
}
export function createVehicle(id: number, od: DemandEntry, route: Route, driver: DriverParams, generatedAt: number): Vehicle;

// physics.ts: the read-only view handed to pure helpers (findLeader, canEnter callers, metrics)
export interface SimState {
  clock: SimClock; params: SimParams; network: Network;
  vehicles: readonly Vehicle[];                      // id order
  occupancy: Map<string, EdgeOccupancy>;             // edge id -> list (CORE-05)
  entryQueues: Map<string, Vehicle[]>;               // entry edge id -> FIFO (CORE-04)
  junctionStates: Map<string, JunctionState>;        // node id -> state (CORE-06)
  trafficLights: TrafficLightSystem;
}
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export function resolveParams(partial?: DeepPartial<SimParams>): SimParams;   // params.ts; deep merge over DEFAULT_PARAMS
```

### Order of one step

One step goes from `t = clock.now` to `t + dt`. Order (this order is part of the golden contract):

1. **Signals.** `trafficLights.advance()`: every controller moves one step; returns stage-change events (used by CORE-08's clearing rule).
2. **Arrivals.** `arrivals.generate(t, t + dt)`: new vehicle records join their entry queue, in the returned order.
3. **Releases.** One release attempt per entry edge (section 9).
4. **Car following.** For every vehicle in id order, compute `acc` from state at `t`: leader on the route (section 12), stop conditions known from the last step, speed limits. Store `vehicle.gapAhead` (metres to the leader or obstacle) for metrics.
5. **Junction decisions** (CORE-06 on; before that, only signal checks inside step 4). Each node with a junction collects the vehicles that are inside its decision zone and not committed, sorts them by (time to reach the stop line, then vehicle id), and evaluates `canEnter` one by one. An accepted vehicle is registered immediately, so later vehicles in the same step see it. A refused vehicle gets a stopped obstacle at its stop line and its `acc` becomes `min(acc, idmAcceleration(... obstacle ...))`.
6. **Integrate.** For every vehicle: `speed = max(0, speed + acc * dt)`; `progress += speed * dt` (today's update; keep it). Clamp `acc` to `-params.vehicle.maxDecel` first.
7. **Transfers.** Vehicles with `progress >= edge.length` move along their route, looping while the leftover is longer than the next edge (CORE-05). Process transfers in order of decreasing leftover so the front-most vehicle joins the next edge first. Update occupancy lists, junction occupancy, per-edge entry times, and record events (`entered-edge`, `crossed-stop-line`, `completed`).
8. **Clock.** `clock.advance()`. Events in step 7 carry the new `clock.now`.
9. **Metrics.** `metrics.afterStep(sim)`: update counters; when `clock.step % stepsPerSecond === 0`, take the 1 s sample.

---

## 12. Q10 Car following and look-ahead (plus turn speeds)

**Built by:** CORE-05 (look-ahead, lists, emergency braking); CORE-14 (turn and curve speeds, desired-speed factor).

```ts
// idm.ts
export interface DriverParams { length: number; s0: number; T: number; a: number; b: number; delta: number; v0Factor: number }
/** IDM acceleration (m/s^2). v, vLead in m/s; gap bumper to bumper in m (floored at 0.01); v0 the desired speed now (m/s). */
export function idmAcceleration(v: number, vLead: number, gap: number, v0: number, d: DriverParams): number;
// free = v <= v0 ? a * (1 - (v/v0)^4) : -b * (1 - (v0/v)^(a*delta/b))     (CORE-14 adds the v > v0 branch: Treiber and Kesting's IIDM free-road term; before CORE-14 use the first branch only)
// sStar = s0 + max(0, v*T + v*(v - vLead) / (2*sqrt(a*b)));  acc = free - a * (sStar/gap)^2
// (with no leader and no obstacle, gap = Infinity and the interaction term is 0)
```

The cap changes from `-2b` (4 m/s squared) to `-params.vehicle.maxDecel` = 9 m/s squared (CORE-05). Normal driving never needs more than about 4; the higher cap only stops overlaps in emergencies. CORE-13 checks that comfortable stops stay within 4 m/s squared.

### Occupancy lists (CORE-05)

```ts
// following.ts
export interface EdgeOccupancy { first: Vehicle | null; last: Vehicle | null; count: number } // first = front-most (largest progress)
// Vehicle fields: ahead: Vehicle | null (next vehicle in front on the same edge), behind: Vehicle | null
export function occupancyInsertAtStart(occ: EdgeOccupancy, v: Vehicle): void;   // joins as the new `last`
export function occupancyRemove(occ: EdgeOccupancy, v: Vehicle): void;          // O(1), any position
```

A single-lane edge never reorders, so the list stays sorted without sorting. (ADV-01 will need one list per lane.)

### Leader search (CORE-05)

```ts
export interface LeaderResult {
  gap: number;            // metres, bumper to bumper (or to the obstacle)
  speed: number;          // m/s of the leader (0 for an obstacle)
  kind: 'vehicle' | 'red' | 'amber-stop' | 'give-way' | 'stop-sign' | 'exit-full' | 'none';
  nodeId: string | null;  // the node of the obstacle, if any
}
export function findLeader(v: Vehicle, sim: SimState, params: SimParams): LeaderResult;
```

1. If `v.ahead` exists: leader = `v.ahead`, `gap = ahead.progress - ahead.length - v.progress`.
2. Otherwise walk the route: `dist = edge.length - v.progress`; for each next edge (up to `params.lookAhead` = 150 m): if it has vehicles, the leader is its `last`, `gap = dist + last.progress - last.length`; stop.
3. While walking, at each node end crossed, check stop conditions **before** looking past it. The obstacle sits at the stop line: `gap = distToStopLine - params.junction.restMargin + s0`, `speed = 0`, so IDM brings the front to rest `restMargin` (0.75 m) before the line. Stop conditions:
   - the vehicle's movement shows red, or amber with a "stop" decision (section 15);
   - a junction decision refused (`give-way`), or the vehicle has not yet completed a stop at a stop control (`stop-sign`);
   - CORE-05 only: the next edge has no room (`exit-full`), when its `last` is within `length + s0` of the start and the vehicle is closer to the line than `v^2 / (2 * maxDecel) + s0` (CORE-16: a vehicle that can still stop short follows the car ahead as an ordinary leader).
   The nearest of the leader and the obstacle wins.
4. A committed vehicle (section 13) ignores signal and give-way obstacles at that node but still follows vehicles.

### Desired speed (CORE-14)

`v0 = v0Factor * edge.speedLimit`, with `v0Factor` from `drivers:` (`normal(1.0, 0.08)` clamped to 0.8 to 1.15). Approaching a slower point ahead (a turn at a node, a lower speed limit on the next edge, a tight bend), the vehicle uses

```
v0Now = min(v0, min over limits c within lookAhead of sqrt(c.speed^2 + 2 * params.speed.anticipationDecel * c.distance))
```

with `anticipationDecel` 1.5 m/s squared. Turn speed at a node comes from the turn angle (`params.speed.turnSpeeds`, linear interpolation by absolute angle: 30 degrees no limit, 45 degrees 35 km/h, 90 degrees 25 km/h, 135 degrees and above 10 km/h). The turn limit applies from the stop line to the node centre, and the vehicle returns to `v0` on the next edge. Curve limits: at each interior polyline point with circumradius `R` of its neighbours, `speed = sqrt(params.speed.curveLateralAccel * R)` (2 m/s squared), stored in `NetEdge.curveLimits` when below the speed limit. A sudden lower `v0` (entering a slower road) uses the IIDM branch, so it slows gently instead of braking at the cap.

---

## 13. Q8 Junction model

**Built by:** CORE-06 (movements, conflicts, priority junctions); CORE-07 (all-way stop); CORE-08 (right turns at signals).

### Movements

```ts
// junctions.ts
export type Turn = 'through' | 'left' | 'right' | 'uturn';
export type MovementClass = 'majorThrough' | 'majorLeft' | 'majorRight' | 'minorLeft' | 'minorThrough' | 'minorRight' | 'uturn';
export interface Movement {
  id: string;                  // `${inEdgeId}>${outEdgeId}`
  nodeId: string; inEdgeId: string; outEdgeId: string;
  turn: Turn; turnAngle: number;   // rad, wrapAngle(out.startBearing - in.endBearing); positive = left
  major: boolean;              // approach is on the major road (section 14)
  cls: MovementClass;
  rank: 1 | 2 | 3 | 4;         // section 14
  criticalGap: number; followUp: number;   // seconds, from params.gap[cls]
  conflicts: { movementId: string; kind: 'cross' | 'merge' }[];   // phase 2 may add distances here
}
export interface Arm { key: string; angle: number }   // angle (rad) from the node towards the road; key = neighbour node id
export interface Junction {
  nodeId: string;
  control: 'priority' | 'allWayStop' | 'signal';
  arms: Arm[];
  movements: Movement[]; byId: Map<string, Movement>;
  upstream: Map<string, string[]>;   // in-edge id -> edges within params.lookAhead upstream that feed it (for scanning approaching vehicles)
}
export function classifyTurn(inEndBearing: number, outStartBearing: number, params: SimParams): { turn: Turn; angle: number };
// |angle| <= 30 deg: through; 30 < angle <= 150: left; -150 <= angle < -30: right; otherwise uturn (params.junction.throughAngle, uturnAngle)
export function classifyPair(a: Movement, b: Movement, junction: Junction, drivingSide: 'left' | 'right'): 'none' | 'diverge' | 'merge' | 'cross';
export function buildJunctions(network: Network, params: SimParams): Map<string, Junction>;
```

A node gets a `Junction` when it has at least two incoming edges, or a signal, or a stop sign, or any `endControl`. Movements exist for every (incoming edge, outgoing edge) pair, except U-turns at nodes that are not dead ends. Node types `none` with one incoming edge (bends, diverges) get no junction and no stop line.

### Conflicts from geometry (the handedness lives here only)

Each arm is a neighbouring node direction. Its `angle` is the bearing from the node towards the road (for an incoming edge, `endBearing + PI`; for an outgoing edge, `startBearing`; a two-way road's two edges share one arm). Put two points per arm on a circle around the node:

- left-hand traffic: the **entry point** (where incoming traffic arrives) sits just **clockwise** of the arm, the **exit point** just counter-clockwise. Sort all points by `(angle, entry before exit)`.
- right-hand traffic: the reverse (exit before entry). This one line is the mirror switch for CORE-08's mirrored test.

A movement is a chord from its in-arm's entry point to its out-arm's exit point. For two movements `a` and `b`:

- same in-edge: `diverge` (car following handles it; not a conflict);
- same out-edge: `merge`;
- otherwise `cross` if their chords interleave around the circle (exactly one endpoint of `b` lies strictly between `a`'s endpoints), else `none`.

Check with a crossroads in left-hand traffic: a right turn from the south arm to the east arm interleaves with the opposing through (north to south), so it is `cross`; a left turn from the south to the west crosses nothing; two opposing right turns pass each other (`none`). These three cases must be unit tests, with the right-hand mirror of each.

### The conflict zone (the brief's "node centre", made concrete)

Each junction has one conflict zone: from each approach's stop line to `clearDistance` metres into each exit edge. A vehicle **occupies** the zone from the step its front passes its stop line until its rear passes `clearDistance` on the exit edge. Two vehicles on conflicting movements (`cross` or `merge`) may never occupy the zone together; non-conflicting movements may (opposing throughs, left turns). Timing uses arrival at the stop line, so "time to arrival at the conflict point" is "time to reach the zone".

```ts
/** Earliest time (s) to cover `distance` (m) from speed v, accelerating at `accel` up to vMax. Pure. */
export function arrivalTime(distance: number, v: number, vMax: number, accel: number): number;

export interface JunctionState {
  occupants: Map<number, string>;                 // vehicle id -> movement id, vehicles in the zone
  lastEntry: Map<string, { time: number; vehicleId: number }>; // per movement, for follow-up headways
  clearing: Set<number>;                          // vehicle ids allowed to clear after green (CORE-08)
}
```

**My view on putting every conflict at one point per node.** I agree for phase 1, for these junctions (urban, one lane per direction, 10 to 20 m across), with the zone above instead of a point, applied per conflicting pair rather than to the whole box. Compared with box occupancy (one movement group in the box at a time), it lets opposing throughs and left turns run together, which is most of a signalised crossroads' capacity; box occupancy would understate throughput badly. What it breaks, and how this design covers it:

1. **Right-turners cannot wait inside the box.** In reality the first one or two wait past the stop line, clear of the oncoming lane, and go on amber. With one zone, a right-turner in the zone would block oncoming traffic. Covered by the clearing rule (section 15): at the end of a green the first permissive right-turners at the line are marked `clearing` and go during amber and all-red. This is what produces SARTSM's 1 to 3 right turns per cycle.
2. **Crossing time does not grow with junction size** (the box is always about 10 m plus the vehicle). Fine for Kenilworth; wrong for very wide junctions. Upgrade path: give each `conflicts` entry the distances from each movement's stop line to the real crossing point of their paths, and time the check to that point. The data shape already has room for it, so CORE-06 to CORE-08 do not change.
3. **Two conflicts of one movement at different points** (a right turn crossing two oncoming lanes) are treated as one. That serialises slightly more than reality and lowers capacity a little; it matters only with lanes (ADV-01), which should take the upgrade above.

---

## 14. Q9 Priority, gap acceptance and the 4-way stop

### Which road is major (CORE-06)

- `NetEdge.endControl` marks an approach: `'stop'` or `'give_way'` (minor), or `null`. It is saved on the edge (section 19). This replaces CORE-06's optional `priorityEdgeId` and matches the OSM brief's proposed `endControl`, so one field serves the editor and the import.
- A node of type `stop_sign` is an **all-way stop**: every approach behaves as `'stop'`, whatever the edges say.
- When no approach at a priority junction is marked, rank automatically: for each pair of arms, score `(lower of the two speed limits, then straightness = PI - |deflection|)`; the best pair is the major road (ties by arm key). Approaches from other arms are minor (`'give_way'`). A Y-merge (two incoming arms, one outgoing) uses the same rule: the faster and then straighter incoming road is major.
- The node panel gets a "main road" toggle that writes `endControl` on the other approaches (CORE-06, optional UI).

### Classes, ranks and gaps (left-hand traffic)

The HCM numbers are for right-hand traffic. Mapped by geometry, not by name:

| Class | What it is in SA | HCM (right-hand) equivalent | Rank | Critical gap `tc` | Follow-up `tf` |
|---|---|---|---|---|---|
| `majorThrough` | Major road straight on | Major through | 1 | n/a | n/a |
| `majorLeft` | Major road, left turn (nearside) | Major right turn | 1 | n/a | n/a |
| `majorRight` | Major road, right turn across oncoming | Major left turn | 2 | 4.1 s | 2.2 s |
| `minorLeft` | Minor road, left turn joining the major road (merge) | Minor right turn | 2 | 6.2 s | 3.3 s |
| `minorThrough` | Minor road crossing the major road | Minor through | 3 | 6.5 s | 4.0 s |
| `minorRight` | Minor road, right turn across both major streams | Minor left turn | 4 | 7.1 s | 3.5 s |
| `uturn` | Dead-end U-turn | none | 4 | 7.1 s | 3.5 s |

Values: HCM 2010 Exhibit 19-10, two-lane major street (see section 21 for how far this was verified). A movement yields to every conflicting movement with a **smaller** rank number. Conflicting movements of the same rank go first come, first served (time to the stop line, then vehicle id). The brief's separate "merge gap 3 to 4 s" is not needed: a merge at a priority junction is a `minorLeft` (6.2 s), and two equal roads never merge without one being ranked major.

### The entry check

```ts
export interface EntryRequest {
  vehicle: Vehicle; movement: Movement; now: number;
  timeToLine: number;            // s, arrivalTime(distToStopLine, v, v0Now, a)
  followsSameGap: boolean;       // the previous vehicle on this movement entered less than tf + 1 s ago and this one was directly behind it
}
export type EntryVerdict = { allowed: true } | { allowed: false; reason: 'red' | 'occupied' | 'gap' | 'exit-full' | 'not-stopped' | 'stop-order' };
/** Pure: reads the junction, its state and the approaching vehicles; changes nothing. */
export function canEnter(req: EntryRequest, junction: Junction, state: JunctionState, approaching: ApproachingVehicle[], signal: MovementSignal | null, params: SimParams): EntryVerdict;
export interface ApproachingVehicle { id: number; movementId: string; timeToLine: number; stopped: boolean; stopCompletedAt: number | null; clearing: boolean; willStop: boolean }
export interface MovementSignal { state: LightState; permissive: boolean }
```

`canEnter` checks, in order:

1. **Signal** (signal junctions): red, or amber without a "go" decision, refuses (`red`) unless the vehicle is `clearing`.
2. **Exit room:** the exit edge's `last` vehicle has its rear at least `vehicle.length + s0` from the start, or the exit edge is empty (`exit-full`). Never block the box. A vehicle whose movement ends at its destination has unlimited exit room.
3. **Occupancy:** no vehicle on a conflicting movement is in the zone (`occupied`).
4. **Stop control:** at `'stop'` approaches and all-way stops, the vehicle must have completed a stop: speed below 0.3 m/s within 1.0 m of the stop line, held for 1.0 s (`not-stopped`).
5. **Priority:** for every approaching vehicle on a conflicting movement that this vehicle must yield to (smaller rank; or a protected movement during a permissive green; or any `clearing` vehicle) and that is not `willStop` (it faces red, or decided to stop on amber, or must stop at its own stop line), require `other.timeToLine - req.timeToLine >= requiredLag`, where `requiredLag = movement.criticalGap`, or `criticalGap - followUp` when `followsSameGap` (`gap`). Vehicles already committed on conflicting movements count with their real `timeToLine` too.
6. **All-way stop order** (CORE-07, replaces 5): among vehicles that completed their stop on conflicting movements, the earliest `stopCompletedAt` goes. Two completions within 1.0 s are a tie, broken by giving way to the vehicle **on your right** (its arm is counter-clockwise of yours by less than 180 degrees), then by vehicle id (`stop-order`). Non-conflicting movements may go together.

Which vehicles count as approaching: those whose route uses a conflicting movement and whose front is within `params.lookAhead` (150 m) of that movement's stop line, found by scanning the in-edge and the edges in `junction.upstream`.

When a vehicle asks: once its distance to the stop line is at most `v^2 / (2b) + params.junction.decisionMargin` (10 m), every step until it is committed. **Commitment:** when it is allowed and either its stopping distance `v^2 / (2b)` exceeds its distance to the line, or it is within 1 m of the line, it becomes committed for that node and is never refused again. A vehicle past the stop line is always committed. Committed vehicles still follow the vehicle ahead.

Why the follow-up rule: with only the critical gap, a long gap admits one minor vehicle where the HCM expects `1 + floor((gap - tc) / tf)`. CORE-06 should add a capacity test against the HCM potential capacity `c = q * exp(-q*tc/3600) / (1 - exp(-q*tf/3600))` (q = conflicting flow in veh/h), within plus or minus 20%. CORE-06's test (1) changes accordingly: each minor vehicle's measured lag is at least `tc`, or at least `tc - tf` when it followed a vehicle through the same gap (allow 0.2 s for the step size).

A minor vehicle waiting a very long time behind heavy major traffic is correct and shows as delay. No impatience rule unless a test shows gridlock (record it as a deviation if added).

---

## 15. Q11 Signals

**Built by:** CORE-02 (seconds, integer steps), CORE-08 (movement states, permissive right turns, clearing), CORE-09 (amber decision, start-up reaction), CORE-10 (stored plans).

### Runtime (CORE-02, unchanged in shape later)

```ts
// signals.ts
export type Stage = 'green' | 'amber' | 'allRed';
export interface CompiledPhase { id: string; name: string; movementIds: Set<string>; greenSteps: number; amberSteps: number; allRedSteps: number }
export class TrafficLightController {
  readonly nodeId: string; phases: CompiledPhase[];
  phaseIndex: number; stage: Stage; stepsLeft: number;
  advance(): SignalEvent | null;          // one step; returns an event when the stage changes
  movementState(movementId: string): LightState;   // section below
  approachState(inEdgeId: string): LightState;     // most permissive over the edge's movements (for drawing)
  reset(offsetSteps: number): void;       // phase 0, green, then advance offsetSteps silently
}
export interface SignalEvent { nodeId: string; phaseIndex: number; from: Stage; to: Stage; time: number }
export class TrafficLightSystem {
  constructor(network: Network, params: SimParams);
  controllers: Map<string, TrafficLightController>;
  advance(): SignalEvent[];
  movementState(nodeId: string, movementId: string): MovementSignal;
  getState(edge: { id: string }): LightState;      // kept for compatibility: approachState of the edge's end node
  reset(): void;
}
```

- Durations are converted once to whole steps: `Math.round(seconds * stepsPerSecond)`, so there is no drift. Green 5 to 120 s (the UI limit; warn below SARTSM's safety minimum of 7 s for a main phase), amber default 3 s, all-red default 2 s.
- Before CORE-10, each phase's `movementIds` are all movements from the approaches in today's group (`groupEdgesIntoPhases`, sorted and with metre bearings), with BUG-08's per-edge green times.
- `movementState`: green or amber when the movement is in the current phase during that stage; red in all-red and for movements not in the phase. A movement that is in both the ending phase and the next one stays green through amber and all-red (overlap).
- **Permissive** (CORE-08) is derived when a phase is compiled: a movement is permissive in a phase when another movement of the same phase conflicts with it (`classifyPair` gives `cross` or `merge`) and has a smaller rank, treating every approach as major for ranking. In practice: right turns are permissive when the opposing through runs in the same phase, protected when it does not (a right-turn arrow phase). No stored flag.

### Clearing right turns (CORE-08)

When a phase goes from green to amber, each permissive right-turn movement of that phase marks up to `params.signal.clearingPerCycle` (default 2, SARTSM's "average" junction) vehicles as `clearing`: the vehicles at the head of that movement, provided each is within `n * (length + s0) + 2` m of the stop line (n = its place in the queue) and slower than 3 m/s. Clearing vehicles ignore red for that node, still check occupancy and opposing vehicles that chose "go" on amber, and have priority over the next phase's movements (rank 0). The flag is cleared when the vehicle leaves the zone, or after 10 s.

### Amber decision (CORE-09)

On the first step a vehicle within `params.lookAhead` sees its movement amber (and is not committed), it decides once and keeps the decision until it passes the line or the light turns green again:

```
stop  if  v^2 / (2 * params.signal.amberDecel) <= distToStopLine - restMargin
go    otherwise (the vehicle becomes committed)
```

`amberDecel` = 3.7 m/s squared, the deceleration SARTSM uses to set yellow times (section 6.12.2). Check against CORE-09's test: at 50 km/h (13.9 m/s) the stopping distance is 26 m, so 10 m before the line it goes and 40 m before the line it stops. Using `b` = 2 m/s squared as the brief suggested gives 48 m, and the 40 m car would run the amber, failing the test. Red: always stop unless committed or clearing.

### Start-up reaction (CORE-09)

A reaction timer on the vehicle, not a delay in perceiving the signal: when a vehicle is stopped (speed below 0.1 m/s) and its computed acceleration first rises above 0.1 m/s squared, it starts `vehicle.reactionTimer = params.signal.startReactionTime` (0.3 s); until the timer runs out its acceleration is `min(acc, 0)`. This applies to every stopped vehicle (first in the queue after green, and each follower when its leader moves), so the start wave travels back through the queue. With 0.3 s: saturation headway 2.02 s and lost time 2.3 s at 60 km/h; 2.11 s and 2.0 s at 50 km/h (section 3). Both inside CORE-09's test ranges.

### Stored plans (CORE-10)

```ts
// types.ts (file format, saved on the node)
export interface SignalPlanJSON {
  offset: number;                          // s, 0 .. cycle length
  phases: {
    id: string; name: string;              // id 'p1', 'p2', ... unique within the node
    movements: { inEdgeId: string; outEdgeId: string }[];
    green: number; amber: number; allRed: number;   // s; green 5..120, amber 3..6, allRed 0..6
  }[];
}
export function compileSignalPlan(plan: SignalPlanJSON, junction: Junction, params: SimParams, warnings: string[]): CompiledPhase[];
export function autoSignalPlan(junction: Junction, phaseTimings: Record<string, number>): SignalPlanJSON; // from groupEdgesIntoPhases and BUG-08 timings
```

A node with no `signalPlan` gets `autoSignalPlan` on first build, and it is written to the node (so adding a road later cannot reshuffle it). Movements in a plan that no longer exist are dropped with a warning; new movements belong to no phase (always red) until the user places them, with a warning in the node panel. The migration converts BUG-08's `phaseTimings` object into a plan and removes `phaseTimings`.

---

## 16. Q12 Metrics

**Built by:** CORE-11. CORE-02 makes today's dashboard numbers use sim time (inflow and outflow per minute from per-second counters, journey average in sim seconds) and nothing more.

Definitions (write them into code comments and the Help text as they are here):

- **Warm-up:** `warmupSeconds = run.warmupSeconds ?? (run.durationSeconds ? min(0.1 * durationSeconds, 300) : 300)`. Every average below uses only the measurement window `[warmupSeconds, now]`. Totals since the start are kept separately for the conservation check.
- **Travel time** (two numbers): for vehicles that complete in the window, `completedAt - generatedAt` (includes waiting to enter) and `completedAt - enteredAt` (in the network only). Means over those vehicles.
- **Approach:** an incoming edge of a node that has a junction (section 13).
- **Delay per approach:** for each vehicle whose front crosses the approach's stop line in the window, `delay = max(0, (tCross - tEnterEdge) - stopLine / min(v0, speedLimit))`, where `tEnterEdge` is when its front entered that edge (its entry time for a first edge) and `v0` is that driver's desired speed. Mean over vehicles served. The free-flow time does not include turn slowing (CORE-14), so a turning approach always shows a few seconds; it is the same in both scenarios of a comparison, so it cancels out.
- **Queue per approach:** every 1 s, count vehicles on the approach edge with speed below 1.4 m/s (5 km/h) and `gapAhead` at most 7 m (to a vehicle or to a stop-line obstacle, so the first car at a red counts). Report the mean and the maximum of the counts in the window. These thresholds are this project's definition, not a standard.
- **Throughput per exit:** vehicles completing at each destination node in the window, times `3600 / windowSeconds`.
- **Stops per vehicle:** a stop is counted when a vehicle's speed falls below 0.3 m/s after having been at least 1.4 m/s since its last stop (entering at speed 0 is not a stop). Mean over vehicles completing in the window.
- **Mean speed:** distance travelled by all vehicles in the window divided by vehicle-seconds spent in the network in the window (space-mean speed), m/s; the UI shows km/h.
- **Vehicles in network, waiting to enter, generated, entered, completed:** counts. **Unfinished** at the end = in network + waiting to enter.
- **Conservation (must hold every step):** `generated = completed + inNetwork + waitingToEnter`.
- **Gridlock:** set `gridlocked = true` (and `gridlockedAt`) when for 300 s of sim time vehicles are present in the network and **no vehicle has crossed any node or completed**. This differs slightly from the brief's "no exit for 5 minutes", which would flag long trips at the start of a run. A gridlocked run's averages are reported but flagged.
- **Bottleneck:** the approach with the highest mean delay in the window, among approaches that served at least 5 vehicles; `null` before that.

```ts
// metrics.ts
export class MetricsCollector {
  constructor(network: Network, params: SimParams, run: RunConfig);
  onEvent(e: SimEvent): void;           // entered-network, entered-edge, crossed-stop-line, completed, stopped
  afterStep(sim: SimState): void;       // counters; 1 s samples when clock.step % stepsPerSecond === 0
  getMetrics(): SimMetrics;
  getSeries(): MetricSeries;
  reset(run: RunConfig): void;
}
export type SimEvent =
  | { type: 'entered-network'; t: number; vehicleId: number; edgeId: string }
  | { type: 'entered-edge'; t: number; vehicleId: number; edgeId: string }
  | { type: 'crossed-stop-line'; t: number; vehicleId: number; edgeId: string; movementId: string | null }
  | { type: 'completed'; t: number; vehicleId: number; nodeId: string }
  | { type: 'stopped'; t: number; vehicleId: number; edgeId: string };
```

Shapes (all numbers in SI units; `null` instead of `NaN`; no `Map`, no class instances):

```ts
export interface SimMetrics {
  t: number; warmupSeconds: number; measuring: boolean;          // measuring = t >= warmupSeconds
  totals: { generated: number; entered: number; completed: number; inNetwork: number; waitingToEnter: number };
  window: {
    seconds: number; generated: number; entered: number; completed: number;
    meanTravelTime: number | null;           // s, completedAt - generatedAt
    meanTravelTimeInNetwork: number | null;  // s, completedAt - enteredAt
    stopsPerVehicle: number | null; meanSpeed: number | null;    // m/s
  };
  unfinished: number;
  gridlocked: boolean; gridlockedAt: number | null;
  approaches: { edgeId: string; nodeId: string; label: string; served: number; meanDelay: number | null; meanQueue: number | null; maxQueue: number }[];
  exits: { nodeId: string; name: string; completed: number; perHour: number | null }[];
  waitingByNode: { nodeId: string; name: string; waiting: number }[];
  bottleneck: { edgeId: string; nodeId: string; label: string; meanDelay: number } | null;
}
export interface MetricSeries {          // one entry per sim second, struct of arrays (cheap to post)
  t: number[]; inNetwork: number[]; waitingToEnter: number[]; completed: number[];   // completed in that second
  meanSpeed: (number | null)[];          // m/s over vehicles present in that second
  queue: Record<string, number[]>;       // approach edge id -> queue count each second
}
```

Approach labels: `"${node.name}, from ${cardinal}"`, with `getCardinalDirection` of the arm angle. The dashboard reads `getMetrics()` at 4 Hz, not every frame.

---

## 17. Q13 State and reset

`Simulation.reset(seed = this.seed)`:

- clears vehicles, occupancy lists, entry queues, junction states (occupants, last entries, clearing), the vehicle id counter;
- resets every signal controller to phase 0, green, then applies its offset;
- resets the clock to step 0;
- re-derives every RNG stream from `seed` and restarts the arrival generator;
- resets metrics and series.

It keeps the compiled network and the route cache (the graph has not changed). `Simulation.rebuild()` recompiles the network, junctions, signals and routes from the graph, re-validates demand, then calls `reset()`. Pause and resume are app state only and call neither.

---

## 18. Q14 Public API

```ts
// simulation.ts
export interface RunConfig { warmupSeconds?: number; durationSeconds?: number }
export interface SimulationOptions {
  seed?: number;                          // default graph.run?.seed ?? 1
  params?: DeepPartial<SimParams>;        // merged over DEFAULT_PARAMS by resolveParams
  run?: RunConfig;                        // default graph.run
  demand?: DemandEntry[];                 // default graph.demand (EXP-01 passes a scenario's demand)
}
export class Simulation {
  constructor(graph: Graph, options?: SimulationOptions);
  readonly graph: Graph; readonly params: SimParams; readonly clock: SimClock;
  seed: number; network: Network;
  readonly physics: PhysicsEngine; readonly trafficLights: TrafficLightSystem;  // REPO-09 names kept
  step(): void;
  runFor(seconds: number): void;
  runUntil(predicate: (sim: Simulation) => boolean, maxSeconds: number): boolean;
  reset(seed?: number): void;
  rebuild(): void;                        // after any graph change (wired to graph.onChange by the app)
  getSnapshot(): SimSnapshot;
  getMetrics(): SimMetrics;               // CORE-02: the interim shape below; CORE-11: the full shape
  getSeries(): MetricSeries;              // CORE-11
  getDemandProblems(): DemandProblem[];   // CORE-04, for the Demand panel's red cells
  getVehiclesWaitingToEnter(): number;    // BUG-13 name kept
}

export interface SimSnapshot {
  t: number; step: number;
  vehicles: { id: number; lat: number; lng: number; heading: number; speed: number; length: number; queued: boolean }[];
  approachSignals: Record<string, LightState>;    // in-edge id -> state (what the renderer draws today)
  movementSignals: Record<string, LightState>;    // movement id -> state (CORE-08 on; {} before)
  waitingByNode: Record<string, number>;          // node id -> vehicles waiting to enter
}
// Interim getMetrics() from CORE-02 until CORE-11 (keeps REPO-09's fields, sim time only):
export interface InterimMetrics { vehicles: number; inflowPerMin: number; outflowPerMin: number; avgJourneySeconds: number; waitingToEnter: number; bottleneck: string }
```

- Positions in the snapshot are lat/lng (from `projection.unproject`) and heading in radians counter-clockwise from east, so the renderer changes from `physics.getVehiclePosition(vehicle)` to reading the snapshot, and nothing else. CORE-02 switches the renderer to `getSnapshot()` so later tasks can change vehicle internals freely.
- Everything returned is plain data, safe for `postMessage` and `toEqual`. If profiling (CORE-12) shows the snapshot is costly at 2,000 vehicles, switch `vehicles` to parallel `Float64Array`s in one change.
- The Worker (EXP-02) sends `graph.toJSON()`, seed, run and demand, builds `new Simulation(Graph.fromJSON(...))`, and calls `runFor` in chunks of about 10 sim seconds between progress messages.

---

## 19. Q15 Compatibility and the file format

**Rule:** each change to the saved format adds one migration and bumps `MAP_FILE_VERSION` by one, whatever number is next when the task lands. Do not reserve numbers in advance.

```ts
// migrations.ts
/** MIGRATIONS[n] turns version n data into version n+1. Files with no version are version 1 (today's files). */
export const MIGRATIONS: ((data: Record<string, unknown>, warnings: string[]) => Record<string, unknown>)[];
export function migrateMapData(data: Record<string, unknown>, warnings: string[]): Record<string, unknown>;
// fromJSON: parse -> migrateMapData -> validate the current shape -> build -> swap in (BUG-01's all-or-nothing rule stays)
```

Expected sequence (the numbers are illustrative):

| Task | Change | Migration |
|---|---|---|
| BUG-08 | `phaseTimings` becomes `{ [inEdgeId]: seconds }` | array to object by grouping (as BUG-08 specifies) |
| CORE-03 | top-level `run: { seed: number, warmupSeconds?: number, durationSeconds?: number }` | add `run: { seed: 1 }` |
| CORE-04 | top-level `demand: DemandEntry[]`; `inflowRate` removed from nodes | `migrateInflowRates` (section 9) |
| CORE-06 | edge `endControl?: 'stop' \| 'give_way' \| null` | none needed (absent means null); bump anyway so an older app refuses the file instead of dropping priorities |
| CORE-10 | node `signalPlan?: SignalPlanJSON`; `phaseTimings` removed | `autoSignalPlan` needs geometry, so the migration only marks the node, and the plan is generated on the first `rebuild()` and saved from then on |
| EXP-01 | `scenarios` | as EXP-01 |

`Graph` carries `demand` and `run` the way it carries `view` today: it validates and stores them; the sim reads them. The app's "no demand set" state is `graph.demand.length === 0`.

---

## 20. Parameters (`params`) with sources

One object, `DEFAULT_PARAMS` in `src/sim/params.ts`, frozen. Tests and scenarios override parts of it through `resolveParams`. Units in the names' comments. "Unsourced" means a reasoned starting value that CORE-13 or ADV-07 must check.

```ts
export const DEFAULT_PARAMS = {
  stepsPerSecond: 10,                 // dt 0.1 s. Checked here: discharge results identical within 0.5% at 0.05, 0.1, 0.2 s
  drivingSide: 'left',                // SA
  lookAhead: 150,                     // m. Brief's value; IDM brakes gently for an obstacle this far
  vehicle: {
    length: 4.5,                      // m. Today's value; unsourced (Treiber and Kesting use 5 m)
    s0: 2.0,                          // m. Treiber, Hennecke, Helbing 2000; Treiber and Kesting 2013 (errata 2017)
    T: 1.2,                           // s. Calibrated here to SARTSM's 1,800 veh/h/lane (section 3)
    a: 1.5,                           // m/s^2. Treiber and Kesting 2013, city cars, as corrected in the errata
    b: 2.0,                           // m/s^2. Treiber and Kesting 2013, city cars
    delta: 4,                         // Treiber, Hennecke, Helbing 2000
    maxDecel: 9.0,                    // m/s^2. Physical limit on dry tar; unsourced (brief's suggestion)
    desiredSpeedFactor: { mean: 1.0, sd: 0.08, min: 0.8, max: 1.15 }, // CORE-14; unsourced
  },
  junction: {
    setback: 5,                       // m, stop line before the node centre; unsourced
    restMargin: 0.75,                 // m, where vehicles come to rest before a stop line; unsourced
    decisionMargin: 10,               // m, added to the braking distance to start asking for entry
    throughAngle: 30,                 // deg, |turn| up to this is through (brief)
    uturnAngle: 150,                  // deg, |turn| above this is a U-turn
    stop: { speed: 0.3, distance: 1.0, hold: 1.0, tieWindow: 1.0 }, // m/s, m, s, s (brief; tie window unsourced)
  },
  gap: {                              // s. HCM 2010 Exhibit 19-10, two-lane major street, mapped to left-hand traffic
    majorRight:   { criticalGap: 4.1, followUp: 2.2 },
    minorLeft:    { criticalGap: 6.2, followUp: 3.3 },
    minorThrough: { criticalGap: 6.5, followUp: 4.0 },
    minorRight:   { criticalGap: 7.1, followUp: 3.5 },
    uturn:        { criticalGap: 7.1, followUp: 3.5 },     // no published value; uses minorRight
  },
  signal: {
    defaultGreen: 15,                 // s, today's default
    minGreen: 5, maxGreen: 120,       // s, today's UI limits; SARTSM safety minimum is 7 s for a main phase, 4 s for a turn phase (warn below)
    defaultAmber: 3.0,                // s. SARTSM Vol 3 s6.12.2: minimum 3.0 s at 60 km/h or less (3.5 s at 70, 4.0 s at 80)
    defaultAllRed: 2.0,               // s. SARTSM Vol 3 s6.12.3: minimum 2 s (1 s after a leading right-turn phase)
    amberDecel: 3.7,                  // m/s^2. SARTSM Vol 3 s6.12.2 yellow-time formula
    startReactionTime: 0.3,           // s. Calibrated here to a 2 s start-up lost time (SARTSM s6.13.5, HCM)
    clearingPerCycle: 2,              // vehicles. SARTSM s6.13.5: 1 narrow, 2 average, 3 wide junction
  },
  speed: {
    anticipationDecel: 1.5,           // m/s^2; unsourced
    turnSpeeds: [[30, null], [45, 35], [90, 25], [135, 10], [180, 10]], // [deg, km/h]; brief's values, unsourced
    curveLateralAccel: 2.0,           // m/s^2; brief's value, unsourced
  },
  routing: { leftTurnPenalty: 1, rightTurnPenalty: 2, uturnPenalty: 30 },  // s, tie-breakers only
  metrics: {
    sampleInterval: 1,                // s
    queueSpeed: 1.4, queueGap: 7,     // m/s, m (brief; project definition)
    stopSpeed: 0.3, restartSpeed: 1.4,// m/s
    warmupFraction: 0.1, warmupMax: 300, // brief
    gridlockSeconds: 300,             // brief
    bottleneckMinServed: 5,
  },
} as const;
```

The app's loop limits (`maxFrameDelta` 0.25 s, `maxStepsPerFrame` 200, 12 ms frame budget at "max") live in `src/app/loop.ts`, not in sim params.

Published values that the model is checked against rather than fed with (for CORE-13):

| Quantity | Value | Source |
|---|---|---|
| Saturation flow, straight or left, separate lanes | 1,800 veh/h/lane (range 1,000 to 2,000) | SARTSM Vol 3 (2001, digitised 2012) s6.13.5 |
| Saturation flow, right turn in its own phase | 1,600 veh/h/lane | same |
| Base saturation flow (US, passenger cars) | 1,900 pc/h/ln (1,750 where population is under 250,000) | HCM 7th edition (2022) Exhibit 19-11, via McTrans; not read directly |
| Start-up (starting) lost time | 2 s | SARTSM Vol 3 s6.13.5; HCM uses the same default |
| Yellow used as green | 3 s | SARTSM Vol 3 s6.13.5 |
| Right turns clearing in the intergreen | 1 to 3 per lane per cycle | SARTSM Vol 3 s6.13.5 |
| Uniform delay | `d1 = 0.5 * C * (1 - g/C)^2 / (1 - min(1, X) * g/C)` | HCM 2000 Chapter 16 (Equation 16-11 from memory; the form is confirmed by an NPTEL course module) |
| Potential capacity of a minor movement | `c = q * exp(-q*tc/3600) / (1 - exp(-q*tf/3600))` | HCM TWSC method (HCM 2010 Chapter 19); from memory, not verified this session |

---

## 21. Sources and what was verified

Read directly during this task:

- Treiber, M., Hennecke, A., Helbing, D. (2000). "Congested traffic states in empirical observations and microscopic simulations". Physical Review E 62, 1805 (arXiv cond-mat/0002177). Freeway IDM set: `v0` 120 km/h, `T` 1.6 s, `s0` 2 m, `a` 0.73 m/s squared, `b` 1.67 m/s squared, `delta` 4, length 5 m.
- Treiber, M., Kesting, A. (2013). *Traffic Flow Dynamics*, Springer, Table 11.2, as corrected in the authors' errata (traffic-flow-dynamics.org, 2017). City cars: `v0` 54 km/h, `T` 1.0 s, `s0` 2 m, `delta` 4, `a` 1.5 m/s squared (corrected from 1.0), `b` 2.0 m/s squared.
- Committee of Transport Officials / National Department of Transport (2001, 2nd print 2004, digitised May 2012). *South African Road Traffic Signs Manual, Volume 3: Traffic Signal Design*, Chapter 6. Yellow formula and minimums (s6.12.2), all-red minimums and Table 6.1 (s6.12.3), cycle length 30 to 120 s (s6.13.2), safety minimum green (s6.13.3), Webster's method (s6.13.4), typical capacity parameters: lost time, yellow effective green, saturation flows, right turns per cycle (s6.13.5).

Corroborated by secondary sources only (the primary text was not available):

- Transportation Research Board (2010). *Highway Capacity Manual 2010*, Chapter 19, Exhibit 19-10 (base critical and follow-up headways). The values 4.1, 6.2, 6.5, 7.1 and 2.2, 3.3, 4.0, 3.5 s match a PTV Visum help page and a published case study listing site-adjusted HCM values (6.53, 6.21, 7.10 s and 4.03, 3.31, 3.50 s). HCM 6th and 7th editions keep this method in Chapter 20; I did not confirm whether the numbers changed.
- HCM base saturation flow 1,900 pc/h/ln and 1,750 for small areas (HCM 7th edition, 2022, Exhibit 19-11), from McTrans pages.
- HCM 2000 uniform delay formula: form confirmed by an NPTEL course module; equation number from memory.
- Department of Transport (2012). *Manual on Road Traffic Signs* v1.00 (learner's manual), quoted in search results: at a three- or four-way stop you may not move off before all vehicles that stopped before you have moved off. The PDF link returned 404, so not read directly.

Not verified (starting values to check in CORE-13 or ADV-07): vehicle length 4.5 m, `maxDecel` 9 m/s squared, setback 5 m, rest margin, all turn and curve speed values, lateral acceleration 2 m/s squared, anticipation deceleration, desired-speed spread, routing penalties, the stop-sign tie window, the queue thresholds, and **the 4-way stop tie-break** (no official SA text on simultaneous arrivals was found; "give way to the vehicle on your right" is a common driving-school convention, and informal sources disagree about it). CORE-07 should keep looking (National Road Traffic Regulations, 2000) and record what it finds in a code comment.

---

## 22. What changes in engine.js, physics.js, trafficLights.js and graph.js

After REPO-09 these are `src/app/main.ts`, `src/sim/physics.ts`, `src/sim/signals.ts` and `src/sim/graph.ts`.

**`engine.js` / `app/main.ts`**
- CORE-02: the `lastTime`/`deltaTime` loop becomes `planSteps` plus `simulation.step()` calls; speed buttons (1x, 5x, 20x, max) and the achieved speed; `start()` no longer re-initialises lights; `reset()` calls `simulation.reset()`; the dashboard updates at 4 Hz from `getMetrics()`; the renderer reads `getSnapshot()`; BUG-09's `clampFrameDelta` is replaced by `planSteps`' clamp.
- CORE-03: seed field and "random seed" button feed `simulation.reset(seed)` and `graph.run.seed`.
- CORE-04: `graph.onChange` calls `simulation.rebuild()`; the Demand panel edits `graph.demand` and shows `getDemandProblems()`.
- CORE-11: the dashboard shows the new metrics and the gridlock flag.

**`physics.js` / `sim/physics.ts`**
- CORE-02: takes the clock; every `performance.now()` becomes `clock.now`; the 1-minute windows become per-second counters in sim time; `update(deltaMs, graph, nowMs)` becomes `step()` with fixed `dt`.
- CORE-15: `getDistanceInMetres`, `getEdgeLength`, `getVehiclePosition` and `edge.lengthMetres` give way to the compiled network and `positionAt`.
- CORE-03: the injected `random` goes; `Math.random` is gone from `src/sim/`.
- CORE-04: `handleSpawning` becomes arrivals plus releases (section 9); `routeVehicle` becomes "take the next route edge"; despawn only at the destination; `spawnTimers` removed; `entryQueues` keyed by entry edge.
- CORE-05: `updateVehicles`' per-step grouping, sort and `indexOf` go; occupancy lists, `findLeader`, transfer loop, deceleration cap 9 m/s squared.
- CORE-06 to CORE-09: junction decisions (step 5), commitment, stop controls, amber latch, reaction timer.
- CORE-11: `calculateBottleneck`, the journey totals and the inflow/outflow windows move to `metrics.ts`.
- CORE-14: desired-speed factor, turn and curve limits, IIDM branch.

**`trafficLights.js` / `sim/signals.ts`**
- CORE-02: milliseconds to seconds and whole steps; `update(deltaMs)` becomes `advance()`; `reset()` takes no graph (the network is compiled already).
- CORE-07: the `stop_sign` case no longer returns `'green'`; stop control lives in `junctions.ts`.
- CORE-08: `movementState`, derived permissive flags, clearing events.
- CORE-10: `compileSignalPlan`, `autoSignalPlan`, overlaps, offset; `groupEdgesIntoPhases` only seeds new plans.

**`graph.js` / `sim/graph.ts`**
- CORE-03: `run` field; migration.
- CORE-04: `demand` field; `inflowRate` removed with `migrateInflowRates`.
- CORE-06: `endControl` on edges.
- CORE-10: `signalPlan` on nodes, `phaseTimings` removed.
- Any task: `fromJSON` runs `migrateMapData` first; `invalidateEdge`/`invalidateNode` become change notifications.

---

## 23. Tests and the golden snapshot

- **Golden snapshot.** It pins whatever the simulation does. Each CORE task that changes behaviour regenerates it in its own commit with `golden: <task and why>`, after the task's new tests pass. Expected: CORE-02 (0.1 s step, sim clock), CORE-04 (trips replace the random walk; the Kenilworth example's rates are migrated to demand), CORE-15, CORE-05, CORE-06 to CORE-09 and CORE-14. From CORE-02 on, the golden test builds `new Simulation(graph, { seed: 20261210 })` and calls `runFor`; it no longer mocks `Math.random` or `performance.now`. Tasks that only refactor (CORE-12) must leave it untouched: that is CORE-12's regression test.
- **Purity test** (CORE-02 adds, CORE-03 extends): `tests/sim/purity.test.ts` reads every file in `src/sim/` as text and fails on `Math.random`, `performance.`, `Date.now`, `new Date`, `document.`, `window.`. This works without ESLint.
- **Determinism test** (CORE-03): same seed gives `toEqual` metrics and snapshots after 600 s; seed 43 differs.
- **Conservation** (CORE-04 adds, CORE-13 keeps): at every step `generated = completed + inNetwork + waitingToEnter`.
- **Pure-function tests** for `classifyTurn`, `classifyPair` (both driving sides), `arrivalTime`, `equilibriumGap`/`equilibriumSpeedForGap`, `planSteps`, `hashSeed` (pin a few values).
- Use `tests/fixtures/two-junctions.json` for integration tests: node_1 is a signalised crossroads, node_2 an unsignalised crossroads, so it exercises CORE-06, CORE-08 and CORE-10 on one map.
- Keep each test under 5 s by running headless at the fixed step (a 1-hour run is 36,000 steps).

---

## 24. Deviations from the recommended answers

1. **IDM `T` stays at 1.2 s** (brief: "`T` of about 1.5 s gives about 1,830 veh/h", "CORE-01 must decide whether to change `T`"). The brief's figure leaves out IDM's free-road term; simulated discharge with `T` 1.5 s is about 1,550 veh/h, while `T` 1.2 s gives 1,778 veh/h at 60 km/h against SARTSM's 1,800 (section 3).
2. **Amber decision uses 3.7 m/s squared, not `b`** (brief: `v^2 / (2b) > distance`). SARTSM sets yellow times with 3.7 m/s squared, and with `b` = 2 CORE-09's own test (stop from 40 m at 50 km/h) would fail.
3. **Start-up reaction 0.3 s, not 0.5 to 1 s** (CORE-09). IDM already produces 2 s of lost time; 1 s more gives 3.3 s, outside the test range (section 3).
4. **No separate merge gap.** A merge at a priority junction is a `minorLeft` movement with HCM's 6.2 s; the brief's "3 to 4 s" has no source I could find and no movement that needs it.
5. **Follow-up rule in gap acceptance**, so CORE-06's test (1) becomes "lag at least `tc`, or `tc - tf` for a vehicle following through the same gap", plus a capacity test against the HCM formula. Without it, capacity at priority junctions is understated.
6. **Priority is marked per approach with `endControl`**, not with a node-level `priorityEdgeId` (CORE-06). It matches the OSM brief's proposal, so imported stop and give-way signs and the editor's "main road" toggle use one field.
7. **Gridlock is "no vehicle crossed any node or exited for 300 s"**, not "no exit for 5 minutes", to avoid flagging long trips at the start of a run.
8. **Entry release uses the IDM equilibrium speed for the gap** (CORE-04 said "at the leader's speed or `v0`"). It lets an entry discharge at the lane's capacity and never inserts a vehicle closer than it would follow.
9. **Stop lines are set back 5 m from the node centre** at junction nodes. Not in the brief, but the conflict zone needs a box, and vehicles stopping on the node centre looked and behaved wrong.
10. **Tests go in `tests/sim/`**, not `src/sim/__tests__/` (CORE-13), to follow REPO-09.
11. **Turn penalties** in routing are 1 s (left) and 2 s (right), U-turn 30 s and only at dead ends; the brief said "small" and "large" without numbers.
12. **Ranks for permissive and protected signal movements are derived**, not stored as a flag (CORE-08 mentions a flag in `trafficLights.js`).

---

## 25. Task order check

| Task | Effect of this design |
|---|---|
| **CORE-15 (proposed new, S, sonnet)** | "Compile the network in metres": `geometry.ts` projection, `network.ts` (`buildNetwork`, `positionAt`, stop lines, bearings), replace `getEdgeLength`/`getVehiclePosition`/`lengthMetres`, golden update. Depends on CORE-02; CORE-04, CORE-05 and CORE-09 depend on it. If it is not added to the tracker, CORE-04 does it as its first commit. |
| CORE-02 | Slightly bigger: also `getSnapshot()` and switching the renderer to it, `runFor`/`runUntil`, the pure `planSteps`, the interim sim-time metrics, the purity test. Still M. |
| CORE-03 | Unchanged (S); adds `run.seed` and the first migration if BUG-08 has not added `migrations.ts`. |
| CORE-04 | Same size (L); the entry release rule and per-pair streams are specified here, so less to decide. Bigger if it has to absorb CORE-15. |
| CORE-05 | Unchanged (M). |
| CORE-06 | Still the hardest (L). Suggest splitting: **CORE-06a** movements, arms, `classifyTurn`, `classifyPair`, ranks and `endControl` (pure functions and tests, no behaviour change); **CORE-06b** `canEnter`, decisions in the step, commitment, follow-up rule, capacity test. |
| CORE-07 | Smaller: reuses the conflict table, the zone and `canEnter`; adds stop completion and ordering. S. |
| CORE-08 | Smaller: the right-turn conflict already falls out of CORE-06's geometry; CORE-08 adds derived permissive states and the clearing rule. S to M. |
| CORE-09 | Unchanged (S), values fixed here. Add a dependency on CORE-15 (stop line positions). |
| CORE-10 | Unchanged (M); plan shape fixed here. Still depends on BUG-08 and CORE-08. |
| CORE-11 | Unchanged (M); definitions fixed here. |
| CORE-12 | Smaller: segment lengths and binary search (item 1) come with CORE-15, sorted lists without `indexOf` (item 2) with CORE-05, the spawn check (item 3) with CORE-04. Left: per-second ring buffers (if CORE-11 did not), the 4 Hz dashboard (done in CORE-02), the benchmark. S. |
| CORE-13 | Unchanged in size. Test 5's premise changes: keep `T` 1.2 s, expect about 1,700 to 1,800 veh/h; add an equilibrium-capacity check (about 1,850 veh/h at 60 km/h). Stage the cases as the brief says. |
| CORE-14 | Bigger: also the anticipation of lower speed limits ahead and the IIDM branch for `v > v0` (without it, entering a slower road brakes at the cap). S to M. |

Other notes for the tracker (not CORE tasks): BUG-13's brief and `tests/spawning.test.js` say a lane carries about 38 (or 35) veh/min; the model's lane capacity is about 31 veh/min at 60 km/h and today's entry delivers about 28. Correct those comments when convenient. The Kenilworth example's 60 veh/min entry exceeds a lane's capacity; give it realistic demand when the examples are reworked (UX-07).
