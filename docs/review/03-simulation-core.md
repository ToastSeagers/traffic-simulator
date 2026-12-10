# Review 03: simulation core (engine, physics, graph, traffic lights)

Reviewed at commit 6bd969f (28 April 2026). Files: `src/engine.js`, `src/physics.js`, `src/graph.js`, `src/trafficLights.js`.

## Bottom line

The editor and the traffic-light state machine are reasonable. The simulation itself can't yet answer the question the project exists for ("what if that light was 10 seconds longer?"), for four reasons:

1. **Vehicles do a random walk**, not a trip. At each node they pick a random outgoing road (`physics.js:271`) and leave at the first spawn/exit node they reach. There is no origin/destination demand, so "Avg Journey" and "Outflow" measure the random walk, not the network.
2. **Intersections have no conflicts.** Vehicles from different approaches pass straight through each other. The only interaction is car-following on the same road and stopping at red lights. Merges overlap too.
3. **Metrics use wall-clock time** (`performance.now()` in `physics.js:97, 142, 217, 319`). Pausing inflates journey times, the 1-minute throughput window expires while paused, and you can never run faster than real time.
4. **Nothing is repeatable.** `Math.random()` everywhere, a variable time step, no seed. Two runs of the same map give different numbers, so comparing timing A against timing B isn't meaningful.

## Bugs

| # | Where | Problem | Fix |
|---|-------|---------|-----|
| B1 | `physics.js:36-49` | Edge-length cache is keyed by `edge.id` and never cleared. Importing another map reuses ids (`edge_0`...), so the new roads get the **old map's lengths**. Editing a curve after a run does the same. Vehicles jump or stop short. | Store length on the edge and recompute when geometry changes, or clear the cache on import/edit/start. |
| B2 | `trafficLights.js:38-47` | 4-way stop (`stop_sign`) is drawn but `getState()` returns `'green'`, so it does nothing. README and project page say it works. | Implement stop-and-yield (stop at line, then first-come-first-served gap), or remove the option until it exists. |
| B3 | `engine.js:65-72` | Time step is whatever `requestAnimationFrame` gives. Return to a background tab and `dt` is many seconds: vehicles teleport through queues and lights skip phases. | Fixed-step accumulator (e.g. 50 ms steps), clamp the frame delta, and a sim-speed multiplier (1x/5x/20x). |
| B4 | `physics.js:176-196` | Leader search only looks at the same edge. A car about to cross a node ignores the queue on the next road, drives into it, and overlaps. | Pick the next edge when a vehicle *enters* an edge (route known in advance), and look ahead across the node for the leader. |
| B5 | `graph.js:153-158` | `fromJSON` trusts the file. Missing `nodeCounter` gives 0, so the next new node is `node_0` and **overwrites** an existing node in the Map. No shape validation. | Derive counters from the max existing id; validate with a small schema and give a clear message. |
| B6 | `ui.js:473` + `engine.js` | Importing a map while vehicles exist leaves them driving on roads that no longer exist. | Reset the simulation on import and on any edit while paused. |
| B7 | `engine.js:58-63` | Reset clears vehicles but not `totalJourneyTimesMs`, `completedJourneys` or the throughput windows, so "Avg Journey" carries over between runs. | Give `PhysicsEngine` a `reset()` that clears everything, including lights. |
| B8 | `physics.js:188-196` | Amber is treated exactly like red. A car 5 m from the line at 60 km/h is told to stop and brakes at the -4 m/s² cap, so it rolls through anyway, unrealistically. | Dilemma-zone rule: go on amber if you can't stop comfortably (`v²/2b > distance`). |
| B9 | `graph.js:92-103` | Deleting a node leaves `pairedEdgeId` on the surviving reverse edge pointing at a deleted edge. | Clear the partner's `pairedEdgeId` in `removeEdge`. |
| B10 | `trafficLights.js` + `graph.js:17` | Phase timings are stored by index. Add or remove a road at a junction and the grouping reorders, so timings silently move to different approaches. | Key timings by approach (edge ids or bearing), not by position. |

## Accuracy

- **Bearings ignore latitude.** `atan2(dLat, dLng)` (`trafficLights.js:144-146`, `physics.js:72`) treats a degree of longitude as equal to a degree of latitude. At Cape Town (-34°) a longitude degree is ~17% shorter, which skews phase grouping near the 45° tolerance. Project to local metres (`dx = dLng·cos(lat)`) first.
- **Phases only cover opposing through-movements.** No protected right turns (the conflicting turn in South Africa, since we drive on the left), no filter turns, no lead/lag. Real Cape Town junctions need at least a right-turn arrow phase.
- **Spawn placement.** New vehicles appear at 5 m/s (`physics.js:140`) with an 8 m clearance check, even when the first car is crawling. Fine for now, but a queue at the entry point under-counts demand. Count "vehicles waiting to enter" as a metric (it's what a real backed-up feeder road looks like).
- **IDM parameters** (`physics.js:313-318`) are sensible textbook values. Reaction delay, which `GEMINI.md` calls "paramount", isn't modelled; IDM has none. Fine to drop that claim, or add a small actuation delay at green to get realistic queue discharge (~2 s/vehicle).
- **Bottleneck** = node with the most vehicles under 1 m/s. That's "longest queue right now", which flickers. Better: average delay per approach over the run (actual travel time minus free-flow time).

## Performance (only matters past a few hundred vehicles)

- `list.indexOf(v)` inside the vehicle loop (`physics.js:170`) and the `every()` over all vehicles at each spawn (`physics.js:133`) are O(n²).
- `calculateBottleneck` is nodes × vehicles every frame (`physics.js:283-288`).
- `getVehiclePosition` rebuilds the points array and recomputes haversine for every segment, for every vehicle, every frame (`physics.js:54-63`). Pre-compute cumulative segment lengths per edge once.
- `Array.shift()` on the timestamp windows is O(n); a ring buffer or per-second buckets is cheaper.
- `updateDashboard` writes five DOM nodes every frame; 4 times a second is plenty.

None of this needs object pooling yet. Fix the algorithms first.

## Structure

- `engine.js` builds everything and starts itself as a side effect of importing (`engine.js:97`). The physics reads DOM-free state, which is good, but `PhysicsEngine` and `TrafficLightSystem` should take a `SimClock` and a seeded RNG, so the same core can run headless (tests, Web Worker, "run 30 simulated minutes in 2 seconds").
- No tests at all. The physics is the part most worth testing: IDM stops before a red light, queue discharges at a sane rate, phase grouping for a T-junction, crossroads and skewed junction, JSON round-trip.
