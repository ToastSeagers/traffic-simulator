# 08: Advanced modelling

**Goal**
Lanes, lane changing, turn lanes, a realistic South African vehicle mix (minibus taxis, buses, trucks), smarter traffic lights, calibration against real counts, and then a real case study: Hospital Bend.

**Why it matters**
Cape Town's worst bottlenecks are merges and weaves on multi-lane roads, with minibus taxis stopping in the lane and lights that are timed in groups along a corridor. A single-lane model with identical cars cannot show any of that, so it cannot answer "what would a change here do?".

**Current state** (checked against the source at commit 6bd969f)
- One lane per edge. Vehicles on an edge are sorted by `progress` (metres from the start) and each one only sees the single leader on the same edge (`physics.js:160-199`). Edges are directed and have no lane count (`graph.js:25-40`).
- One kind of vehicle. `Vehicle` is a 4.5 m car with IDM parameters `s0 = 2.0 m`, `T = 1.2 s`, `a = 1.5 m/s²`, `b = 2.0 m/s²`, and `v0` taken from the edge's speed limit (`physics.js:304-322`). `calculateIDM` is at `physics.js:229-246`; it caps braking at `2b`.
- The renderer draws every vehicle as a box centred on the road line, 4 m wide (`renderer.js:128-142`: `vWidth = 2` is used as a half-width). Two-way roads draw on top of each other (review 02; UX-04 offsets them).
- Traffic lights are fixed-time: green per phase from `node.phaseTimings` (seconds), 3 s amber and 2 s all-red, opposite arms grouped by bearing (`trafficLights.js:60-100`, `groupEdgesIntoPhases`). No detectors, no offsets between lights.
- Everything here builds on the core rework. It is written in parallel (brief 04, tasks CORE-01 to CORE-13): a simulation clock and fixed step, seeded RNG, trips and routing, look-ahead across junctions and give-way. Read `docs/review/03-simulation-core.md` for why. Names such as `SimClock` and "the seeded RNG" below refer to what CORE-02 and CORE-03 create; check the real names in the repo before coding.
- No tests exist yet (REPO-04 adds Vitest). Every task below needs tests, and the physics ones need numbers to compare against.

## Order of work and a warning

`ADV-01` (design plus the lane model) decides everything else, so do it first and do not let the others start before its design document is merged. ADV-04 to ADV-07 do not need lanes and can proceed once their dependencies are met. ADV-08 needs Toast.

IDM and MOBIL values below are **starting values to verify**, taken from the literature and my own judgement; they are not measurements of Cape Town traffic. The calibration task (ADV-07) exists to tune them.

## Tasks

### ADV-01 Multi-lane roads
- **What to change:** Phase 1 is a design document by an Opus agent, committed before any code: `docs/design/lanes.md`. Phase 2 implements it. The design must decide the following (my recommendation in brackets; challenge it if you find a problem).

  | Question | Options | Recommendation |
  |---|---|---|
  | How lanes sit in the graph | A: an `Edge` has `lanes: n` and vehicles carry a lane index. B: each lane is its own `Edge` with lane-change links. | **A.** The editor, routing and signals keep working on edges; lane count is one number the importer (`lanes` tag, brief 07) can fill in. |
  | Lane numbering | any | Lane 0 is the kerb (left) lane, numbered towards the centre line. South Africa drives on the left; slower traffic keeps left, overtaking is on the right. |
  | Vehicle state | | Add `lane` (integer) and, during a change, `laneFrom`, `laneTo`, `laneProgress` (0 to 1). Keep a per-lane ordered list per edge (`edge.laneVehicles[lane]`, sorted by progress) instead of one list. |
  | Leader search | | Leader is the next vehicle in the same lane on this edge, else the first vehicle in the connected lane on the next edge (CORE-05 does this for one lane; extend it per lane). During a lane change a vehicle counts as a leader in **both** lanes. |
  | Lane width | | 3.3 m (configurable, `Edge.laneWidth`). Shoulders are not modelled. |
  | Lane changes in this task | | None. Vehicles choose a lane on entry (the lane with the largest gap to its last vehicle that is allowed by the next turn) and stay in it. ADV-02 adds changes. |
  | Edge geometry | | One polyline per directed edge, as now. A lane is that polyline offset to the **left of the travel direction** by `(lane + 0.5) * laneWidth`, so a two-way road's two directions sit side by side without overlap and "kerb" is on the left. |
  | Renderer | | Offset in metres in a local flat projection, with mitred corners at control points (clamp the miter length). Draw lane dividers as dashed lines, the road width as `lanes * laneWidth`. Vehicles drawn at their lane offset, with width and length in metres (UX-04), rotated by the heading including the latitude correction (BUG-10). |
  | Lane changes visually | | Interpolate lateral offset over about 2 s with a smooth step. |
  | Junctions | | The lane connection table is ADV-03. Until then, at a junction every incoming lane may use any outgoing lane with the same index (clamped to the target's lane count). |
  | Save format | | `Edge.lanes` already arrives with brief 07. Add it to `toJSON`/`fromJSON` if not there; default 1; old files load unchanged. |

  Phase 2 implementation: add `lanes` and `laneWidth` to `Edge` (editable in the edge panel, 1 to 4); per-lane lists; per-lane leader search; the renderer offset; entry lane choice. With `lanes = 1` the simulation must behave **exactly** as before (same results for the same seed).
- **Files:** `docs/design/lanes.md` (new), `src/graph.js`, `src/physics.js` (or its successors under `src/sim/` after REPO-09), `src/renderer.js`, `src/ui.js`, `index.html`, `test/lanes.test.js` (new)
- **Done when:** the design document is merged first. Then Vitest passes: `lanes: single-lane results identical to the baseline for seed 1 (golden file)`; `lanes: two vehicles in different lanes never see each other as leader`; `lanes: a stopped vehicle in lane 0 does not block lane 1`; `lanes: lane offset is to the left of the heading on a north-heading edge`; `lanes: a 2-lane edge discharges about twice a 1-lane edge from a queue at green over 60 s (within 25%)`. Manually: draw a two-way road with 2 lanes each way, run it, and see cars in four tidy lanes with the lane markings, no overlap.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** CORE-06
- **Notes / pitfalls:** Keep lane maths in one module so the renderer and physics cannot disagree. Do not store pixel offsets; store metres. Remember `Vehicle.length` is used for gaps (`physics.js:~176`): lane lists must still be sorted by progress after every step. Performance: vehicle lookups must stay O(n) (CORE-12).

### ADV-02 Lane changing (MOBIL)
- **What to change:** Implement MOBIL (Minimising Overall Braking Induced by Lane changes) on top of the lane model. Paper: Kesting, Treiber and Helbing (2007), "General lane-changing model MOBIL for car-following models", *Transportation Research Record* 1999, 86-94 (https://journals.sagepub.com/doi/10.3141/1999-10 ). Book chapter: Treiber and Kesting, *Traffic Flow Dynamics* (Springer 2013), chapter 13. Overview and applet: https://traffic-simulation.de/info/info_MOBIL.html . Read the current text rather than relying on this summary.
  Each vehicle, every 0.5 s of simulated time (not every step) and not within a 3 s cooldown of its last change, evaluates a change to the left or right lane. Let `a_c` be its current IDM acceleration and `ã_c` what it would have in the target lane; `n` the new follower in the target lane, `o` the old follower in the current lane (tilde = after the change).
  - **Safety:** `ã_n >= -b_safe`. Start with `b_safe = 4 m/s²` (Kesting uses about 4). Also require a physical gap: the new leader and follower gaps must each exceed `s0 + 0.5 * vehicle length`.
  - **Incentive:** `ã_c - a_c + p * ((ã_n - a_n) + (ã_o - a_o)) > Δa_th + Δa_bias`. Start with politeness `p = 0.2` (0 is purely selfish, 1 weighs others as much as yourself) and `Δa_th = 0.1 m/s²` (stops flip-flopping). Tune later.
  - **Keep left, pass on the right (South Africa):** the standard "European" rules in the book keep right and overtake left; mirror them. Concretely: `Δa_bias` favours the left (kerb) lane (start at 0.3 m/s²: add it as a *bonus* to a change towards lane 0 and subtract it for a change away from lane 0), and a vehicle must not take a faster-moving left lane to overtake on the left: when changing **towards the kerb** limit the gain to `ã_c = min(ã_c, a_c_if_it_stayed_behind_the_slow_leader_on_the_right)` (the book gives the exact form; copy it mirrored), so the incentive to dive into a left lane because it is moving faster only applies when the vehicle is not already faster than the vehicle on its left. Check the exact condition in the book before coding and write it in `docs/design/lanes.md`.
  - **Mandatory changes:** when the vehicle's next turn needs a lane that is not the current one (needs ADV-03; until then leave a hook `requiredLane(vehicle)` returning `null`), the incentive is replaced by urgency: the closer to the junction, the lower the safety threshold (`b_safe` reduced towards 1 m/s² within 50 m), and the vehicle slows to find a gap.
  - **Per vehicle:** `p` and `Δa_th` come from the vehicle type (ADV-04); taxis start at `p = 0` (see ADV-04).
  - Motion: the vehicle belongs to both lanes during the change (see ADV-01); it counts as a leader to followers in both.
- **Files:** `src/sim/mobil.js` (new, under `src/` before REPO-09's final layout), `src/physics.js`, `src/renderer.js`, `test/mobil.test.js` (new)
- **Done when:** Vitest tests pass, all with a fixed seed: `mobil: a car stuck behind a slow truck changes right to overtake and returns left`; `mobil: no overtaking on the left (a car never passes a slower car by moving left)`; `mobil: change refused when the new follower would brake harder than b_safe`; `mobil: no vehicle changes lane twice within 3 s`; `mobil: no overlaps in 1 hour of a busy two-lane road (min gap > 0 for every pair each step)`; `mobil: with p=0 and p=1 results differ and both finish`. Manually: a 2 km two-lane road with 5% slow trucks shows cars moving round the trucks on the right, and the road's average speed is higher with 2 lanes than with 1.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** ADV-01
- **Notes / pitfalls:** Typical failure is oscillation (a car changing back and forth every 0.5 s): the cooldown and `Δa_th` fix it. The other typical failure is rear-end collisions after a change: the safety check must use the **new follower's real acceleration** with the changing vehicle as its leader.

### ADV-03 Turn lanes and lane connections at junctions
- **What to change:** Add a lane connection table per incoming edge at a junction: for each incoming `(edge, lane)` the list of allowed `(outgoing edge, lane)` movements. Defaults come from geometry: classify each outgoing edge by turn angle from the incoming bearing (local metres, BUG-10): left turn, through, right turn, U-turn. In South Africa the **left turn is made from the kerb (lane 0) and does not cross traffic; the right turn is made from the right-most lane and crosses oncoming traffic** (needs CORE-08). Default rule: lane 0 may turn left or go through; the highest lane may go through or turn right; on a one-lane approach everything is allowed from the one lane. Where the OSM import has `turnLanes` (`left|through|through;right`, brief 07) use it. The editor gets an arrow picker per lane on a selected approach. Routing (CORE-04) must respect the table: a route is a path in `(edge, lane)` space or the vehicle must be able to reach a legal lane before the junction (ties to the mandatory change hook in ADV-02). Signals: phases may act on lane groups, so a right-turn arrow (a protected phase for only the right lane) is possible (CORE-10 provides phase data: coordinate on the data shape).
- **Files:** `src/graph.js` (connection table and JSON), `src/sim/routing.js`, `src/physics.js`, `src/trafficLights.js`, `src/ui.js`, `src/renderer.js` (draw arrows), `test/connections.test.js` (new)
- **Done when:** Vitest tests pass: `connections: default left turn leaves from lane 0`; `connections: default right turn leaves from the top lane`; `connections: a vehicle routed to turn right ends up in the right-most lane before the junction (3 lanes, 300 m)`; `connections: turn:lanes from OSM overrides the default`; `connections: save and load keeps the table`. Manually: a 3-lane approach where the right lane is "right turn only" shows a queue of right-turners that does not block through cars in the other lanes.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** ADV-01, CORE-10
- **Notes / pitfalls:** ADV-02's mandatory-change hook is needed for this to work at speed; without lane changing, vehicles choose a lane at entry only: that is enough for a first version but should be said in the Help text.

### ADV-04 Vehicle mix: cars, minibus taxis, buses, trucks
- **What to change:** Add a vehicle-type table `src/sim/vehicleTypes.js` and make `Vehicle` take a type. Each type has: length, width, IDM parameters (`v0Factor` and `vMax`, `s0`, `T`, `a`, `b`), MOBIL parameters (`p`, `Δa_th`, `b_safe`), a colour, and a label. The inflow node (or the OD table from CORE-04) gets a **mix**: fractions per type, for example `{car: 0.82, taxi: 0.12, bus: 0.01, truck: 0.05}`, default all cars. The type is drawn from the seeded RNG at spawn. A driver variation: multiply `v0` by a per-vehicle factor drawn from a normal distribution (mean 1.0, SD 0.08, clamped 0.8 to 1.2) so not every vehicle drives at exactly the limit. Metrics (CORE-11) get a per-type breakdown. The renderer draws width and length in metres (UX-04), with a distinct colour per type.

  Starting values to verify (IDM, per type; sources: Treiber and Kesting, *Traffic Flow Dynamics*, ch. 11, typical car 1.5 s headway, trucks slower and more cautious; South African figures are my judgement and must be checked against observation in ADV-07). The current simulator uses `T = 1.2`, `s0 = 2.0`, `a = 1.5`, `b = 2.0` for everyone.

  | Type | Length (m) | Width (m) | `v0` | `T` (s) | `s0` (m) | `a` (m/s²) | `b` (m/s²) | MOBIL `p` | Note |
  |---|---|---|---|---|---|---|---|---|---|
  | Car | 4.5 | 1.8 | limit × N(1.0, 0.08) | 1.4 | 2.0 | 1.4 | 2.0 | 0.2 | |
  | Minibus taxi (Toyota Quantum) | 5.3 to 5.4 | 1.95 | limit × 1.05, up to 1.15 | 0.9 | 1.2 | 1.8 | 3.0 | 0.0 | short headways, hard braking; check the length against the manufacturer's data sheet |
  | Standard bus | 12 | 2.55 | min(limit, 70 km/h) | 1.6 | 2.5 | 1.0 | 1.5 | 0.4 | |
  | Articulated bus (MyCiTi) | 18 | 2.55 | min(limit, 70 km/h) | 1.6 | 2.5 | 0.9 | 1.5 | 0.4 | MyCiTi vehicles are 12 m and 18 m; check the City's fleet page |
  | Light truck (rigid) | 8 to 10 | 2.4 | min(limit, 80 km/h) | 1.6 | 3.0 | 0.9 | 1.5 | 0.3 | |
  | Heavy truck / interlink | 16 to 22 | 2.6 | min(limit, 80 km/h) | 1.8 | 3.0 | 0.6 | 1.3 | 0.3 | speed cap: check the National Road Traffic Regulations for goods vehicles over 9 000 kg GVM |

  Defaults for the mix when Toast does not set one: leave 100% cars (so existing maps behave the same), and offer a "Cape Town typical" preset (about 80% cars, 12% taxis, 1% buses, 7% trucks) labelled as a guess until ADV-07 replaces it with counted values.
- **Files:** `src/sim/vehicleTypes.js` (new), `src/physics.js`, `src/graph.js` (mix on the node and JSON), `src/ui.js`, `src/renderer.js`, `test/vehicleTypes.test.js` (new)
- **Done when:** Vitest tests pass: `types: 100% cars is identical to the old results for seed 1`; `types: the mix gives fractions within 3 points over 5 000 spawns`; `types: a bus 18 m long keeps at least s0 plus its length from its leader`; `types: free-flow speed of a truck never exceeds its cap on a 120 km/h road`; `types: same seed gives the same mix`. Manually: a road with the "Cape Town typical" mix shows different colours and lengths, and the dashboard lists vehicles per type.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-04
- **Needs Toast:** confirm the "Cape Town typical" preset numbers, or give his own estimate from what he sees on Main Road.
- **Notes / pitfalls:** `Vehicle.length` already exists, but the gap is computed with the *leader's* length (`physics.js:~178`): check it is the leader's, not the follower's. IDM headway `T` and the clamp at `-2b` (`physics.js:~244`) interact: taxis with `b = 3.0` will brake very hard, which is the intent, but make sure the cap scales with the vehicle's own `b`.

### ADV-05 Minibus taxi stopping behaviour
- **What to change:** Model taxis (and buses) stopping to pick up and drop off. Add **stops** to edges: `edge.stops = [{ s: metres, kind: 'taxi' | 'bus', dwellMean: seconds, bay: boolean }]` (JSON, editor tool "Add stop" with a click on the road, drawn as a small marker). Behaviour for a taxi (`type === 'taxi'`):
  1. **Decision:** at each stop along its route the taxi stops with probability `pStop` (default 0.5) and otherwise carries on. Between stops it also hails randomly: a Poisson process with rate `hailRatePerKm` (default 1.5), which makes it stop **anywhere** on a taxi route (`taxiRouteOnly` edges; default all non-motorway edges). Both defaults are guesses; ADV-07 tunes them.
  2. **Approach:** decelerate at its own comfortable `b` to stop at the stop (or at the kerb edge) as if the stop were a stationary leader at distance `d`.
  3. **Dwell:** a random time `dwell = max(5, N(dwellMean, 0.4 × dwellMean))` seconds; default `dwellMean = 15` for taxis, 25 for buses (verify by timing real stops, see ADV-07).
  4. **Where it stops:** `bay = false` (**in the lane**, the common case in Cape Town): the taxi blocks lane 0 and followers queue or, once ADV-02 exists, overtake on the right. `bay = true`: the taxi leaves the lane, stops beside it (render it in the kerb margin), and does not block; to rejoin it needs a gap in lane 0 (acceptable if the follower's deceleration would be under `b_safe`, like ADV-02), else it waits.
  5. **Depart:** accelerate with IDM.
  Buses: same machinery, stops only at marked stops, `pStop = 1`, a longer dwell, and an optional `dwellAtJunctionApproach`. Option, off by default: "taxis may stop at the junction mouth" (a known real behaviour and a cause of blocked junctions): allow a stop within 15 m before a stop line when the taxi's route turns left (kerb side); keep it off unless Toast asks.
  Metrics: count taxi stops, total dwell time, and the **delay caused** to followers (sum over vehicles of time they were stopped with a stopped taxi as leader). That last number is the interesting one for Toast.
- **Files:** `src/graph.js` (stops), `src/sim/stops.js` (new), `src/physics.js`, `src/ui.js`, `src/renderer.js`, `test/stops.test.js` (new)
- **Done when:** Vitest tests pass: `stops: a taxi stops at a marked stop when pStop=1 and dwells at least 5 s`; `stops: followers queue behind an in-lane stopped taxi and flow resumes after it leaves`; `stops: a bay stop does not delay followers`; `stops: hail rate 1.5 per km gives about 1.5 stops per km over 100 taxi trips (within 25%)`; `stops: same seed same stops`; `stops: delay caused is reported`. Manually: a one-lane road with 12% taxis and one in-lane stop shows queues forming and clearing at the stop; the same road with `bay = true` flows.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** ADV-04
- **Needs Toast:** nothing now; later, a few minutes of timing real taxi stops (see ADV-07) to replace the guessed defaults.
- **Notes / pitfalls:** With one lane (before ADV-01/02) a stopped taxi blocks everything, which exaggerates the effect: say so in the Help text. Relevant data from OSM for default stop positions: `highway=bus_stop`, `public_transport=platform`, `amenity=taxi` (taxi ranks); a future importer task.

### ADV-06 Actuated and coordinated signals
- **What to change:** Two extensions to the signal controller (`trafficLights.js`), sitting on CORE-10's phase/plan structure. Check CORE-10's data shapes first.
  **Actuated (per junction):**
  - Detectors: one per approach lane, placed at `detectorDistance` metres before the stop line (default 40 m for a stop-line-plus-advance detector pair: one at 2 m and one at 40 m). A detector is occupied when a vehicle's front is within its zone.
  - Each phase has `minGreen` (default 7 s), `maxGreen` (default 40 s), `extension` (default 3 s, the "gap" a vehicle must be within to extend the green) and `recall` (`none | min | max`). The phase **gaps out** when no detector has been occupied for `extension` seconds after `minGreen`, and **maxes out** at `maxGreen`. A phase with no demand is **skipped** (unless recall is set). Amber 3 s and all-red 2 s stay as now (`trafficLights.js:61-62`; they should become per-junction settings).
  - Configuration lives in the node (`node.signal = { mode: 'fixed' | 'actuated', phases: [...] }`); the fixed mode must behave exactly as today.
  **Coordinated (a group of junctions on one corridor):**
  - A **coordination group** has a common `cycleLength` (seconds), and each member has an `offset` (seconds, relative to a reference clock), a reference phase (the main road's through phase), and a **split** (green time per phase, summing to the cycle minus the lost time). Members run fixed-time on the group clock (`SimClock`, not wall time), so repeated runs line up.
  - Offsets for a green wave: `offset_i = (distance from the first light to light i / progression speed) mod cycleLength`, for the inbound direction; the outbound offsets are the mirror `(cycle - offset) mod cycle` only for equal spacing, otherwise give a compromise. Provide a **"Suggest offsets"** button that sets the offsets for a chosen direction from the distances along a chosen sequence of edges (for example Main Road through Kenilworth) and the speed limit, and shows the expected "green band" in seconds.
  - Sanity check for cycle length: Webster's formula `C0 = (1.5 L + 5) / (1 - Y)` with `L` total lost time and `Y` the sum of critical flow ratios, as a hint only. Source: FHWA Signal Timing Manual (https://ops.fhwa.dot.gov/publications/fhwahop08024/ ; check the URL and use the current edition).
  - Draw a time-space diagram (distance on the vertical axis, time on the horizontal, green bars per junction) in a panel; it is the standard way to see a green wave and it is also a good picture for the project page.
- **Files:** `src/trafficLights.js`, `src/sim/detectors.js` (new), `src/sim/coordination.js` (new), `src/ui.js`, `src/renderer.js`, `index.html`, `test/signals.test.js` (new)
- **Done when:** Vitest tests pass: `actuated: green gaps out after the extension when no vehicles arrive`; `actuated: green is held while vehicles keep arriving within the extension, up to maxGreen`; `actuated: an approach with no demand is skipped`; `actuated: min green is always served`; `coordinated: offsets from distance and speed land the first car of a platoon on green at every light`; `coordinated: all junctions in a group share the cycle length`; `signals: fixed mode matches the old results for seed 1`. Manually: on a three-light corridor, press "Suggest offsets", run, and the average stops per vehicle falls compared with all offsets at zero.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** CORE-10
- **Notes / pitfalls:** I could not confirm how the City of Cape Town's real signals are controlled (fixed time, plans by time of day, or adaptive). Do not claim any particular system in the docs; ask Toast to ask the City (see ADV-08). Detector zones depend on lanes (per-lane detectors need ADV-01): until then use one detector per approach edge.

### ADV-07 Calibrate against real counts
- **What to change:** A method and tooling to make the simulator match a real place: demand (vehicles per hour per origin) and driver behaviour (IDM parameters, speed factor, discharge rate) tuned until simulated queues, flows and travel times match observations.
  1. **Write down what data exists, then get it.** What I found (check each, it changes):
     - City of Cape Town Open Data Portal: https://odp-cctegis.opendata.arcgis.com/ (page: https://www.capetown.gov.za/City-Connect/All-City-online-services/open-data-portal ). Its listed categories are budgets, planning, infrastructure, spatial data and statistical reports. **I could not confirm that it hosts traffic counts**: search the portal for "traffic", "count", "volume", "TMC" and "signals". The page invites data suggestions, which Toast can use to ask.
     - City document centre (https://resource.capetown.gov.za/documentcentre/) has the Comprehensive Integrated Transport Plan and its annual updates (for example https://resource.capetown.gov.za/documentcentre/Documents/City%20strategies%2c%20plans%20and%20frameworks/CITP_2024_Annual_Update.pdf , which I could not open when checking: read it) and a traffic crash report. These give corridor-level figures, not hourly counts at a junction.
     - Hospital Bend specifics: the City's project page says over 7 000 vehicles per hour pass through at peak (https://westerncape.gov.za/news/citys-r263-million-hospital-bend-project-official-opened ), a useful single calibration figure, but it is a press-release number, not a count: treat as an order of magnitude check.
     - National roads (N1, N2): SANRAL publishes traffic information for national roads; I found no download link for Cape Town count stations. Ask SANRAL's regional office (Western Cape).
     - TomTom Traffic Index (https://www.tomtom.com/traffic-index/cape-town-traffic/ ) gives city-level averages (speeds and congestion level), not per-road counts, and its licence limits reuse: use it only as a sanity check.
     - **Most reliable: Toast's own counts.** Manual counts from a safe place: vehicles per 15 minutes per movement (left, through, right) and per class (car, taxi, bus, truck), peak 07:00 to 09:00 and 16:00 to 18:00; queue length at the end of each cycle; travel time along a corridor by timing with a phone GPS track or a stopwatch between two landmarks; signal timings by watching a cycle (green, amber and all-red durations for each phase, with a stopwatch). A count sheet and a CSV format (below) make it easy. Documentation for this is DOC-05; link to it.
  2. **Observation file format** (`observations.csv`, documented in the repo): `site, date, start, end, movement, class, count` for counts; `site, date, time, queue_vehicles` for queues; `route, date, start, seconds` for travel times. A loader `src/sim/observations.js` parses and validates it.
  3. **Demand from counts:** convert movement counts into the OD table (CORE-04) for the peak; use flows per 15 min, set `inflowRate` per origin and the turning proportions. Include a "Fit demand" helper that scales demand so simulated throughput at the count points matches the observed flows.
  4. **Behaviour calibration:** a search over a small set of parameters (cars' `T` 1.0 to 1.8, `a` 1.0 to 2.0, speed factor mean 0.9 to 1.1, start-up lost time 1 to 3 s, and the taxi stopping rates from ADV-05) minimising an error that combines flow, queue length and travel time. Use the headless runner (EXP-02) and several seeds per setting (EXP-03). Report error per measure, **not** one number, and keep part of the data out (validate on a different hour or day). The GEH statistic is the usual way to compare counts: `GEH = sqrt(2 (M - C)² / (M + C))` with `M` the model hourly flow and `C` the observed hourly flow; GEH under 5 for most links is the common target (UK Design Manual for Roads and Bridges guidance; check the current reference before quoting it in docs).
  5. **Discharge rate check:** a queue at a green light should discharge at about 1 800 to 1 900 vehicles per hour per lane for cars (saturation flow, about 1.9 to 2.0 s per vehicle). Taxi-heavy flows are slower. This is the single most informative number to match first.
  6. **Write down the limits:** what was matched, what was not, and which parameters are still guesses, in `docs/calibration.md`.
- **Files:** `src/sim/observations.js` (new), `src/sim/calibrate.js` (new), `docs/calibration.md` (new), `docs/data-collection-sheet.md` (new, or DOC-05's file), `test/calibrate.test.js` (new)
- **Done when:** Vitest tests pass: `observations: csv parses and rejects bad rows with line numbers`; `calibrate: GEH matches hand-computed values`; `calibrate: the search recovers known IDM parameters from synthetic observations generated by the model itself (error under 5%)` (this is the key test: it proves the tooling works before any real data is used); `calibrate: discharge rate for default cars is between 1 600 and 2 000 veh/h/lane`. `docs/calibration.md` lists the data sources found, their URLs and what was checked on the portal on the day.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** CORE-11
- **Needs Toast:** nothing to start; for real calibration he (or someone) needs to do manual counts, and ideally ask the City for signal timings and counts. Ask him which junction first.
- **Notes / pitfalls:** Do not overfit: more free parameters than observations will fit anything. Calibrate few parameters, validate on held-out data, and never present a calibrated model as a prediction beyond the range it was calibrated for.

### ADV-08 Hospital Bend case study
- **What to change:** A worked case study, done **with Toast's go-ahead and local knowledge**. Do nothing until he agrees the scope below. Background (check; I have not verified current layout): Hospital Bend is where the N2 (Nelson Mandela Boulevard, from the Foreshore) and the M3 (Philip Kgosana Drive, from Gardens) come together beside Groote Schuur Hospital on one side and Table Mountain National Park on the other; the City upgraded it (R263 million, pre-selection lanes, widened inbound carriageway) and reports more than 7 000 vehicles an hour at peak. Sources: https://westerncape.gov.za/news/citys-r263-million-hospital-bend-project-official-opened , https://en.wikipedia.org/wiki/Hospital_Bend , https://en.wikipedia.org/wiki/M3_(Cape_Town) . Note it is a **freeway-style merge and weave**, so signals matter little there and lanes, merging and lane changing matter a lot; that is why it depends on ADV-02, not ADV-06.
  Proposed scope (for Toast to approve or cut):
  1. **Network:** import the area with the OSM importer (brief 07), check lane counts and speed limits against what he knows, and edit by hand where OSM is wrong (merge lanes, pre-selection lanes). Needs OSM-03 clean-up for dual carriageways and ramps.
  2. **Demand:** peak inbound (morning) flows per entry (N2 from the east, M3 from the south, ramps), by type (cars, taxis, buses, trucks), from counts or the City's figures if obtainable (ADV-07).
  3. **Validate:** compare simulated travel time through the bend, queue extent and throughput with what he knows (for example "queue from Hospital Bend back to the Newlands intersection takes N minutes at 07:45"). Record what matched.
  4. **Experiments:** two or three scenarios he cares about, run with seeds (EXP-01 to EXP-03): for example the effect of a lane being closed, the effect of 10% fewer cars (a "what if people worked from home on Wednesdays" run), or a change to a merge's priority. Each with a table and a chart.
  5. **Write-up:** a page for the website (WEB-04) with honest limits.
  What Toast must provide or decide: (a) approval to proceed and which question the study answers; (b) his own knowledge of how the merges work in practice (who gives way, where people squeeze in, where taxis stop); (c) any counts, photos or timings he can get; (d) whether to contact the City for data; (e) whether it may be published, with his name on it.
- **Files:** `examples/hospital-bend.json` (new), `docs/case-studies/hospital-bend.md` (new), data files under `examples/data/` (new)
- **Done when:** Toast has signed off the scope (comment on this task); the network file loads and runs; the validation table is in the write-up with at least travel time and one queue measure compared; at least two scenarios are compared over 10 seeds each with the results table.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** ADV-02, OSM-03
- **Needs Toast:** yes, as above. Do not start without him.
- **Notes / pitfalls:** The city's current layout may differ from OSM and from my notes (the City ran roadworks there in 2025: see https://www.capetown.gov.za/Media-and-news/Roadworks along Hospital Bend ). Anything claimed about the real junction must come from Toast or a source he accepts.

### ADV-09 Freeway merges and weaves (added)
- **What to change:** Found by ADV-08 on 12 December 2026 (`docs/case-studies/hospital-bend.md`). At an unmarked merge the model makes one road give way on a 6.2 s gap, so at Hospital Bend the M3 was starved (about 1 of 2,800 veh/h served at peak) and the study could not run its scenarios. The model needs: (1) a merge rule where roads of equal standing zip, with no gap acceptance; (2) lanes that join side by side (3 plus 2 becomes 5) instead of every road's lane 0 feeding lane 0; (3) five or more lanes; (4) acceleration lanes on ramps; (5) possibly gradients. Design it first (a short design note in `docs/design/`), then build it in steps, each with its own tests. This changes behaviour at merges, so the bench digest will change; any change to the golden snapshot goes in its own `golden:` commit.
- **Files:** `src/sim/junctions.ts`, `src/sim/physics.ts`, `src/sim/lanes*`, the graph model and file format (lane count limit), the editor, tests, `docs/design/`, `docs/user/10-limits-and-known-issues.md`, then re-run `scripts/hospital-bend-study.mjs`
- **Done when:** on `examples/hospital-bend.json` both the N2 and M3 are served in proportion at peak, throughput is within about 15% of the lanes' capacity, ordinary junctions and the golden snapshot are unchanged (or changed deliberately), and ADV-08's two scenarios are run and written up.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** ADV-08, CORE-18

### ADV-10 A lane drop costs too much capacity (added)
- **What to change:** Found by ADV-09 on 12 December 2026 (`docs/design/merges.md`, section 10). Four lanes narrowing to three carry about 18% less than a plain three-lane road (4,280 against 5,232 veh/h), against a published drop of up to 10%. Find out why (cars in the ending lane braking to a stop at the end instead of merging earlier, too-cautious gaps for a forced change, or the lane-change rate limit), and tune or fix it with a source for each value. Check both the centre-side drop and the kerb-side drop (acceleration lane).
- **Files:** `src/sim/physics.ts`, `src/sim/mobil.ts`, `src/sim/params.ts`, `tests/sim/merges.test.ts`, `docs/design/merges.md`, What's new
- **Done when:** the 4-to-3 test carries within about 10% of a plain three-lane road, or the PR explains with sources why more is right; maps without a lane drop are unchanged (bench digest); Hospital Bend is rerun and its figures updated if they move.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** ADV-09

### ADV-11 Explain the Hospital Bend lane closure result (added)
- **What to change:** Found by ADV-10 on 12 December 2026. After ADV-10, the "one lane fewer" scenario in `docs/case-studies/hospital-bend.md` completes about 209 more trips at peak instead of about 297 fewer: the N2 loses 536 veh/h and the M3 gains 425. A likely reading is that the closure meters N2 traffic before an overloaded weave (the sweep peaks at 5,000 offered, below the 7,000 peak), but it is not proven. **Update after BUG-31:** the gain is gone, the closure now changes completed trips by +24 (-30 to +78), with the N2 down 394 veh/h, the M3 up 116 and 218 more cars waiting to enter. What still needs explaining is why losing a lane costs no throughput. Trace it (lane changes in the weave, queue positions, flows per lane over time) and either show the metering effect with evidence, or find the model fault behind it and fix it or open a task.
- **Files:** `scripts/hospital-bend-study.mjs`, `docs/case-studies/hospital-bend.md`, `src/sim/*` only if a fault is found
- **Done when:** the case study explains the result with traced evidence (or a fix is merged and the scenario rerun), and says plainly whether a reader can quote it.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** ADV-10

### ADV-12 A zip lane carries about 20% less than a plain lane (added)
- **What to change:** Found by ADV-10 on 12 December 2026 (`docs/design/merges.md`, section 10). Two lanes zipping into one carry about 1,500 veh/h against about 1,890 for one plain lane, and it did not change with a 10 to 100 m zip zone or a shorter zip headway. On narrow roads this is most of the remaining loss. After BUG-31 (plain roads got faster, drops did not) 4 into 3 costs 14.5% centre side and 6.9% kerb side, 3 into 2 costs 18.6% and 13.8%, and the 2 + 2 into 3 merge 18.4%. BUG-31 also loosened the 4 into 3 test from 12% to 16%: tighten it again if this task allows. Find out what holds the zip back (the alternation rule, the following distance behind a vehicle that has just zipped in, or acceleration after the zip) and fix it, with a source for each value.
- **Files:** `src/sim/following.ts`, `src/sim/merges.ts`, `src/sim/physics.ts`, `tests/sim/merges.test.ts`, `docs/design/merges.md`
- **Done when:** a zip lane carries within about 10% of a plain lane, or the PR explains with sources why less is right; maps without lane drops or merges are unchanged (bench digest).
- **Size:** M
- **Suggested model:** opus
- **Depends on:** ADV-10

### ADV-13 Make lanes count at a shallow split, with a weave that flows (added)
- **What to change:** Found by ADV-11 on 16 December 2026 (`docs/design/merges.md`, "The weave is not a weave"). Where every exit of a split turns less than 30 degrees, as on most freeways, all exits count as "through", painted left and right arrows do nothing, any lane may take any exit and nobody weaves. Two parts, both needed: (1) tell the exits apart by their order round the junction when they are all "through", so painted lanes are kept; (2) a weave that does not lock up. With the lanes simply enforced in a scratch copy, cars for both exits stood side by side at the line, each waiting for the lane the other held, and Hospital Bend fell to about 290 trips an hour. Part 1 alone makes results worse, so do not merge it without part 2.
- **Files:** `src/sim/routing.ts`, `src/sim/laneConnections.ts`, `src/sim/physics.ts`, `src/sim/mobil.ts`, `tests/sim/merges.test.ts`, `docs/design/merges.md`, `docs/case-studies/hospital-bend.md`, the limits and lanes pages
- **Done when:** at a split with exits under 30 degrees each car takes its exit from a lane painted for it; the 600 m weave test really weaves, does not lock up over 10 seeds from 2,000 to 6,000 veh/h, and is within about 15% of the Highway Capacity Manual figure or the difference is explained; no overlaps; maps without such a split are unchanged (bench digest); Hospital Bend is rerun and says plainly whether its peak may be quoted.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** ADV-11

### ADV-14 Explain the N2-only drop at Hospital Bend (added)
- **What to change:** Left open by ADV-13. With only the N2 loaded, Hospital Bend passed 4,001 veh/h where it had passed 5,256. Trace why, and fix it if it is a fault.
- **Files:** `src/sim/physics.ts`, `tests/sim/hospitalBend.test.ts`, `docs/design/merges.md`, `docs/case-studies/hospital-bend.md`, the limits and lanes pages
- **Done when:** the cause is shown by switching parts of the model off, not guessed; any fault is fixed with a test that fails without the fix; the weaves do not lock up or overlap; maps without a painted shallow split are unchanged (bench digest); the case study is rerun.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** ADV-13

## Audit notes (things the review and task list miss)
- **ADV-04 and ADV-05 touch the same file as the core rework and should not be started until CORE-04 has landed**, or they will conflict on `Vehicle` and `spawn`.
- **A decision about vehicle width.** `renderer.js:129-142` draws cars 4 m wide (a half-width mistake). UX-04 fixes it; ADV-04 depends on it for taxis and buses to look right. Added to the pitfalls above; no new task.
- **Gap needed in the task list:** nothing blocks the work, but ADV-03 needs OSM `turn:lanes` parsing (brief 07 keeps the raw string on the edge) and ADV-05 would like bus stops and taxi ranks imported from OSM. Those are small follow-ups to OSM-02 once the importer exists: suggested ID if wanted, `OSM-08 Import bus stops and taxi ranks (S, sonnet, depends OSM-02, ADV-05)`.
- **No task checks performance with lanes and mixed vehicles.** CORE-12 does the performance pass before lanes. Per-lane lists and MOBIL checks every 0.5 s increase the work: run a 1 000-vehicle test after ADV-02 and, if the step takes more than 10 ms, open a task.
