# Multi-lane roads design (ADV-01)

Written 11 December 2026 against `main` at `131336d` ("Merge ADV-04"). This is the design that ADV-01 implements, and it leaves room for ADV-02 (lane changing, MOBIL) and ADV-03 (turn lanes and the lane connection table). It answers the questions in `docs/handoff/08-advanced-modelling.md`, section "ADV-01 Multi-lane roads", against today's TypeScript code (the brief's `.js` paths are now `src/sim/` and `src/app/`). Where this document and the brief differ, this document wins.

The one hard rule behind every choice below: **a map where every road has one lane must give bit-identical results to before**, so the golden snapshot and the `npm run bench` digest (`7add7ff8`) do not move.

## 1. The brief's questions

| Question | Decision | Why |
|---|---|---|
| How lanes sit in the graph | **A**: an `Edge` has a lane count and each vehicle carries a lane index. | Editor, routing, signal plans, banned turns and scenarios all work on roads, and keep doing so. Splitting a road into one edge per lane would touch every one of them. |
| Lane numbering | **Lane 0 is the kerb (left) lane**, numbered towards the centre line. | South Africa drives on the left; slower traffic keeps left and overtakes on the right (ADV-02 builds its bias on this). |
| Vehicle state | `Vehicle.lane` (whole number, 0 by default). `laneFrom`, `laneTo` and `laneProgress` are **not** added yet. | Nothing changes lane in ADV-01, so the fields would be dead. ADV-02 adds them with the change itself (section 9). |
| Per-lane lists | One ordered list per lane: `PhysicsEngine.occupancy` maps a road id to an array of `EdgeOccupancy`, index = lane. | Keeps the CORE-05 linked list exactly as it is for each lane (section 4). |
| Leader search | The car ahead in the same lane, else the last car in the connected lane of the next road (section 5). | CORE-05 extended per lane. A vehicle "in both lanes during a change" is ADV-02's (section 9). |
| Lane width | **3.5 m, one constant** (`LANE_WIDTH_METRES` in `src/sim/lanes.ts`), not a per-road `Edge.laneWidth`. | The renderer has drawn a 3.5 m lane since UX-04, so one-lane maps look the same. Nothing in the physics reads a width, so a per-road field would be a saved number with no effect on results. The brief's 3.3 m is also a normal urban lane; changing it later is one constant. Shoulders are not modelled. |
| Lane changes in this task | **None.** A vehicle picks its lane when it enters the network (the largest gap, section 6), stays in it along each road and goes on in the connected lane at each junction (section 5.2). | ADV-02 adds changes. |
| Edge geometry | One path per directed road, as now (`edgePath`, UX-15). A lane is that path shifted sideways (section 2). | One line for drawing, picking and driving stays one line. |
| Renderer | Offsets in metres turned into pixels, mitred corners clamped (the existing `offsetPath`), road width `lanes * laneWidth`, dashed lane dividers, vehicles at their lane's offset, sized in metres. | Reuses the UX-04 offset code, which already does the mitre clamp. |
| Lane changes visually | Not in this task (no changes happen). ADV-02 interpolates the sideways offset over about 2 s with a smooth step. | |
| Junctions | Until ADV-03: lane `i` of the road in uses lane `min(i, n_out - 1)` of the road out; on a lane gain the top lane in may use any of the extra lanes (section 5.2). | The brief's "same index, clamped" rule alone never fills the extra lanes when a one-lane road feeds a two-lane road, so a widened road would carry one lane's traffic. |
| Save format | A **new** field, `Edge.laneCount` (1 to 4, absent = 1), not the existing `Edge.lanes`. Map file version 10. | `Edge.lanes` already exists (OSM-02): it is OpenStreetMap's own count, 1 to 6, kept as a record, and every imported map saved since OSM-02 has it. Reusing it would make those old files run with several lanes, which breaks "old files load unchanged". Section 8. |

**One correction to the brief's offset formula.** The brief puts a lane `(lane + 0.5) * laneWidth` to the left of the road's line. That puts lane 0 next to the centre line, which contradicts "lane 0 is the kerb". The kerb lane must be the one furthest left, so the offset is measured from the far side (section 2).

## 2. Geometry: where a lane is and how long it is

`edgePath(edge)` (UX-15) stays the only shape of a road. For a two-way road it is the centre line between the two directions; for a one-way road it is the middle of the road. A lane's centre is that path moved sideways to the left of the direction of travel by:

- two-way road (a road runs back between the same two junctions): `(n - lane - 0.5) * w`, so the band of `n` lanes sits wholly on the left of the centre line, lane 0 at the kerb and lane `n - 1` next to the centre line, and the two directions never overlap;
- one-way road: `((n - 1) / 2 - lane) * w`, the band centred on the line, lane 0 still on the left.

`laneOffsetMetres(lane, lanes, twoWay)` in `src/sim/lanes.ts` is the one place that says this. The renderer turns metres into pixels with its pixels-per-metre and shifts the drawn path with `offsetPath` (mitre at each corner, clamped to twice the offset, so a sharp bend does not spike). A one-lane road gets exactly today's offset (`roadStyle` keeps its minimum pixel sizes), so it looks the same.

**Length: the physics uses the centre-line length for every lane.** On a curve an inner lane is shorter and an outer lane longer: a 90 degree bend shifts the length by about `pi / 2 * 3.5 = 5.5 m` per lane width, and a straight road (most roads) not at all. The reasons for one length:

1. `progress` stays comparable across the lanes of a road. The merge rule (section 5.3), the junction scans (which compare distances to the line across lanes and roads) and the metrics all need "how far along the road", and one length gives it with no conversion.
2. A one-lane road's length is unchanged by definition, so the bit-identical rule holds with no special case.
3. The error is small and the same for everyone in a lane, so it shifts journey times by a fraction of a second on a bend and does not change who is ahead of whom.

The turn and curve speeds (CORE-14) are per road, from the centre line, and the same for every lane. A vehicle is drawn at its centre-line `progress`, shifted sideways by its lane's offset at that point (the heading there gives the direction), so it sits on its lane even on a curve.

## 3. The data

- `Edge.laneCount: number`, always set, default 1, 1 to 4 (`LANES.max`). Written to the file only when above 1.
- `Edge.lanes` (OSM-02) keeps its meaning: what OpenStreetMap says, 1 to 6, a record only. The importer reads it to fill `laneCount` (section 8.2).
- `Vehicle.lane: number`, 0 by default.
- `src/sim/lanes.ts`: `LANE_WIDTH_METRES`, `MAX_LANES`, `laneOffsetMetres`, `lanesInto` (the lanes of the next road a lane may enter, section 5.2), `connectedLane`, `entryLanes` and `requiredLane` (hooks for ADV-03 and ADV-02, returning "every lane" and "none" for now). Pure, no DOM, tested directly.

## 4. Per-lane lists and the CORE-12 caches

`PhysicsEngine.occupancy: Map<string, EdgeOccupancy[]>`, one `EdgeOccupancy` (the CORE-05 linked list: `first`, `last`, `count`, and `ahead`/`behind` on each vehicle) per lane. A vehicle is in exactly one list: the one for `vehicle.edge` and `vehicle.lane`. Nobody overtakes within a lane, so each list stays ordered by `progress` without sorting, exactly as before (`Vehicle.length` is still used for every gap). Insert and remove stay O(1); a one-lane road has an array of one list, so the work per step is the same plus one array index.

Everything that walked "the vehicles on a road" now walks each lane: the junction scans (`gatherConflicting`, `gatherAllWayStop`), `markClearing`, the spawn check and the `minEntryGap` guard. Lane 0 is always walked first, so with one lane the order (and the `by` field of a refusal) is the same as before. The metrics' queue count already works per vehicle through `ahead`, so an approach's queue becomes the queued vehicles of all its lanes (in vehicles, not metres).

If an edit changes a road's lane count during a run, a vehicle may sit in a lane the road no longer has. The app resets the run on every map change, so this only matters to code that steps a map it has just edited: the vehicle stays in its own list until it leaves the road, and lane numbers read from a road are always clamped to its count.

**CORE-12 cached fields.** The `hop*` fields (next road, the turn speed onto it, the bends in this road) are per road, not per lane, because turn and curve speeds come from the centre line (section 2). They need no lane key now. ADV-02 must add the lane to the `hop` key only if it caches something per lane.

## 5. Leader search, lane connections and merging

### 5.1 Same road

The leader is `vehicle.ahead`, the next vehicle in its own lane's list, exactly as before. A vehicle never sees a vehicle in another lane of its road as its leader, except in the merge rule below.

### 5.2 Across a junction: which lane of the next road

`lanesInto(lane, nIn, nOut)` gives the lanes of the next road a vehicle in lane `lane` of a road with `nIn` lanes may enter:

- `nOut <= nIn` (same or fewer lanes): only `min(lane, nOut - 1)`. Lanes past the top lane of the next road all lead into its top lane (a lane drop on the right).
- `nOut > nIn` (a lane gain): lane `i` leads into lane `i`, and the top lane in (`nIn - 1`) may use any of lanes `nIn - 1` to `nOut - 1`.

Where there is a choice, the vehicle takes the lane with the **largest gap** at the start of the next road (the rear of its last vehicle, infinite when empty), ties to the lower lane. The front vehicle of a lane works this out every step while it looks across the junction (`entryLaneOnto`), and `routeVehicle` works it out again when it crosses, from the same rule, so the lane it follows is the lane it takes. Because only one lane of a road feeds those extra lanes, two vehicles of one road never pick the same extra lane at once.

Further along the route (the second road on, within `lookAhead`) the search follows lane `min(lane, n - 1)` for speed; the choice is only made for real on the next road.

The `exit-full` rule and the `red` check on later roads are unchanged, applied to that lane. `routeVehicle`'s `minEntryGap` guard checks the lane being entered.

### 5.3 Merging where lanes drop

Where two or more lanes of a road lead into one lane of the next road (`nOut < nIn`), their front vehicles would otherwise both follow the same last vehicle and arrive together. The **zip rule** (`zipLeader` in `following.ts`): every vehicle in such a lane, within `lookAhead` of the line, also looks at the vehicles in the other lanes of its road that lead into the same lane of the same next road, and follows the nearest one that is ahead of it in place of its own leader when that one needs the harder braking (its IDM acceleration behind each; BUG-30, until then simply the closer of the two) (larger `progress`; equal `progress` goes to the lower lane, so the order is total and two vehicles never wait for each other). The gap is measured as if they were in one lane. So the merging lanes leave one by one in order of position, which is what a zip merge is.

Two refinements, found while building it:

- **Every vehicle, not only the front one.** With the front vehicle alone, vehicles arriving in lane 0 never saw the front vehicle of lane 1 waiting beside them, so lane 1 was pushed back by each of them and starved. With every vehicle zipping, a queue at a drop forms staggered, one lane's spacing apart in zip order.
- **A merge zone.** The other lane's gap counts in full only within `DEFAULT_PARAMS.lanes.zipZone` (30 m, unsourced) of the line; further back it is taken as longer by the extra distance. Without it, two vehicles side by side 150 m out would have one brake at the emergency cap. With it, the follower falls in behind gently over the approach. The stretch, one metre of gap for each metre of distance, is a guess too, and it matters more to capacity than the 30 m does (ADV-12, `merges.md` section 10, "The zip"). This is a physics value, so it is in `DEFAULT_PARAMS` and the provenance physics hash changes once with this task (no result on a one-lane map does).

Measured: two queued lanes dropping to one after a light carry 22 vehicles in 60 s of green against 28 for a single lane, because the two queues start side by side; ADV-02 replaces the rule with real lane changes before the drop and ADV-03 with lanes that end. On a one-lane road there are no other lanes, so the rule never runs.

### 5.4 Signals and banned turns

Until ADV-03, **every lane may make every movement its road allows.** A signal plan (CORE-10) is per movement (road in, road out), and the light a vehicle obeys is the one for its own next road, whatever its lane. Banned turns (OSM-09) are per road pair and routing avoids them, so they apply to every lane. Because a vehicle picks its lane by gap and not by its turn, a right turner waiting for its arrow still blocks the vehicles behind it **in its own lane**; the other lanes go. ADV-03 adds the connection table, lane groups in phases and the arrow picker.

### 5.5 Junction conflicts, giving way and stop lines

- **Stop line**: the end of the road, for every lane (no setback, as today).
- **Giving way** (CORE-06, CORE-08): the front vehicle of **each lane** asks `canEnter` for its own movement, so two lanes of a minor road wait for gaps side by side. Vehicles in different lanes of the same road never conflict with each other: their movements share an entry point, and `classifyPair` gives no crossing. Conflicts stay per movement, so two roads that merge into different lanes of the same exit still give way to each other as if there were one lane; that is cautious and ADV-03 can refine it per lane.
- **The follow-up headway** (the platoon run of a movement) is kept per movement and lane, so two lanes taking the same gap do not count as one long platoon.
- **Scans** (`gatherConflicting`): every lane of every feeder road is scanned, and in each lane the first stopped vehicle ends the scan for that lane, as before. Every lane of the exit road is checked for vehicles still in the junction.
- **All-way stop** (CORE-07): the front vehicle of each lane stops, holds and takes its turn. Two lanes of one arm going different ways do not conflict, so they may go together.
- **Clearing right turners** (CORE-08): marked per lane, up to `clearingPerCycle` from the head of each lane.

## 6. Spawning

A trip's vehicle still joins its entry road's FIFO queue. When it is released, it takes the lane of the entry road with the **largest gap** to the rear of that lane's last vehicle (infinite when the lane is empty), ties to the lower lane, among the lanes `entryLanes(edge, nextEdgeId)` allows (every lane until ADV-03). The release check (CORE-16: room to enter at a sensible speed) is made for that lane. Still one release per entry road per step, which is 36,000 an hour and never the limit. With one lane this is the old code path exactly.

## 7. Physics: what stays as it is

IDM, the start-up reaction, the amber decision, the turn and curve speeds and the metrics hooks do not change. No random number is drawn for lanes, so no stream moves. One lane everywhere is bit-identical; this is checked by the golden snapshot, the bench digest and a direct test that runs a map with `laneCount` set to 1 explicitly against the same map without the field.

## 8. Files, import and scenarios

### 8.1 Saving and loading

`MAP_FILE_VERSION` becomes **10**. `toJSON` writes `laneCount` only on a road with more than one lane, so a one-lane map's file is unchanged apart from the version. `fromJSON` reads a whole number from 1 to 4; a number outside that is clamped with a warning, anything else is dropped with a warning (the road gets one lane). Files of version 9 and older have no `laneCount` and load as one lane everywhere, **including imported maps that carry OSM `lanes`**. A split road (`splitEdge`, OSM-07's merge) keeps the lane count on both halves (`copyOsmFields` copies it). `pairEdges` does not copy it: each direction has its own count.

The provenance (EXP-08) hashes the saved map, so the lane counts are in the map hash with no extra work. The zip zone (section 5.3) is in `DEFAULT_PARAMS`, so the physics hash changes once; the figures of a one-lane map do not.

### 8.2 OpenStreetMap import

OSM-02 already reads `lanes`, `lanes:forward` and `lanes:backward` into `Edge.lanes` for each direction (`lanesFor`: a one-way way's `lanes` is its own; on a two-way way `lanes:<direction>` wins, else the total is shared with the extra lane going forward). The import now also sets `laneCount = min(lanes, 4)` on every road at the end of the pipeline (`finish`), and 1 where `lanes` is not tagged. An untagged road is given one lane rather than a guess by road class: OSM's `lanes` often counts turn pockets near a junction, and a wrong guess of more lanes would overstate capacity, which is the worse error for a proposal. The import summary counts the roads with more than one lane. Simplifying (OSM-03) already refuses to join roads whose `lanes` differ, so `laneCount` can be filled after it.

### 8.3 Scenarios

**A scenario may change a road's lane count.** Widening or narrowing a road is one of the most common proposals, and the comparison tools (EXP-03) need it as a scenario. It is a road property like the speed limit, so it is stored the same way: `overrides.lanes` (road id to lane count), **optional and absent when empty**, so older scenario files and their override hashes are unchanged. `applyScenarioJSON` sets it, `diffAgainstBase` records a difference instead of refusing it, `listChanges` says "Main Road: 2 lanes", `countChanges` counts one per road, `sanitiseOverrides` drops bad entries, a closed road drops its lane override, and `carryScenarios` (OSM-07) copies it to the pieces of a road that was cut.

## 9. Out of scope, and what ADV-02 and ADV-03 need

Not done in ADV-01:

- **Lane changes** of any kind (ADV-02: done, see section 12), including the mandatory change before a lane drop or a turn. Hook: `requiredLane(vehicle)` returns `null` until ADV-03.
- **Turn lanes and the lane connection table** (ADV-03): `entryLanes` returns every lane and `lanesInto` is the clamp rule above. `Edge.turnLanes` is stored and not read.
- Per-lane signal groups (arrows for one lane), per-lane conflict geometry at a junction.
- A per-road lane width, shoulders, bus lanes and lanes for some vehicle types only.
- Lane-level metrics (per-lane queues or flows).

Room left for them:

- **ADV-02** (built as recommended here, section 12.3) needs a vehicle to count as a leader in two lanes during a change. The CORE-05 list is intrusive (`ahead` and `behind` live on the vehicle), so a vehicle cannot be in two lists. Recommended: keep the vehicle in its **target** lane's list from the moment the change starts (with `laneFrom`, `laneTo`, `laneProgress` on the vehicle), and keep a small per-lane list of vehicles **leaving** that lane, which the leader search in the old lane also checks (a handful at a time, so O(n) stays). The drawn offset is interpolated between the two lanes' offsets.
- **ADV-03** replaces `lanesInto` and `entryLanes` with the connection table, and `entryLaneOnto`'s choice then picks among the allowed target lanes. The per-lane platoon keys and per-lane scans are already in place for lane groups.

## 10. Editor and renderer

- The road panel gets **Lanes** (1 to 4) for the selected direction and, on a two-way road, **Lanes coming back** for the other one. Saved on change, one undo step (it goes through `graph.notifyChanged`, so `GraphHistory` records it like any edit). In a scenario the change becomes a lane override.
- The renderer draws the road as one band `lanes * 3.5 m` wide on its own side of a two-way road (centred on a one-way road), dashed lane dividers inside it when they are at least a few pixels apart, and each vehicle at its lane's offset with its own length and width. The divider colour is a CSS variable in `index.css`. A one-lane road looks as it does today.

## 11. Tests

Design-driven, in `tests/sim/lanes.test.ts` and next to the code they cover:

1. One lane bit-identical: the golden snapshot unchanged, and a run with `laneCount: 1` written explicitly equals the run without it, vehicle by vehicle.
2. Per-lane leader search never returns a vehicle in another lane (and a stopped vehicle in lane 0 does not block lane 1).
3. The lane offset is to the left of the heading on a north-heading road (lane 0 furthest left), for two-way and one-way roads.
4. Lane connections: clamp on a drop, the choice on a gain, the zip order on a drop.
5. A two-lane approach to a light discharges about twice the one-lane rate (within 25%), with the saturation flow source in a comment (SARTSM and HCM, as CORE-13's tests). Measured: 28 vehicles in 60 s for one lane, 56 for two, 84 for three.
6. Free flow: a two-lane road carries about twice the flow of one lane. Measured: 1,773 and 3,528 veh/h.
7. Save and load of lane counts, bad values, and a version 9 file with OSM `lanes` loading as one lane.
8. Import of `lanes`, `lanes:forward` and `lanes:backward` into `laneCount`, capped at 4; the Kenilworth fixture still imports.
9. Scenarios: a lane override is diffed, applied, listed, sanitised and dropped with a closed road.
10. A 10-minute run on a network with two junctions (one with a light), one- and two-lane roads and a mixed fleet: no overlap within a lane at any step, no gridlock.

## 12. Lane changing, MOBIL (ADV-02)

Written 11 December 2026. Code: `src/sim/mobil.ts` (the decision, pure), `PhysicsEngine.updateLaneChanges`, `startLaneChange`, `endLaneChange` (the change itself), `src/sim/following.ts` (leader search). Tests: `tests/sim/mobil.test.ts`. This section adds to ADV-01's design and changes none of its decisions; where section 9 recommended a way to hold a changing vehicle, section 12.3 is that way, as built.

### 12.1 The rules, exactly

Sources: Kesting, Treiber and Helbing (2007), "General lane-changing model MOBIL for car-following models", *Transportation Research Record* 1999, 86-94, sections 2.1 to 2.3, equations 2 to 7 and table 1 (read from the paper itself); Treiber and Kesting, *Traffic Flow Dynamics* (2013), chapter 13; traffic-simulation.de/info/info_MOBIL.html (parameter values and the "European rules" description; its exact overtaking condition is only in a German reference, so the paper's equation 5 is what is used).

The paper keeps right and passes on the left. South Africa keeps left and passes on the right, so everything is mirrored: **the default lane is lane 0, the kerb lane, and the passing lane of lane k is lane k + 1.** `c` is the changing vehicle, `n` the follower in the target lane, `o` the follower it leaves behind, `a` an IDM acceleration (idm.ts, with the vehicle's own parameters), a tilde means "after the change". A change **towards the kerb** is the paper's left-to-right change, and **away from the kerb** its right-to-left change.

- **Safety (eq. 2):** `a~_n >= -b_safe`, where `a~_n` is the IDM acceleration of the new follower with `c` as its leader. `b_safe` is on the vehicle type (4 for a car, 3 for buses and trucks). Also a physical gap (the brief): the gap to the new leader must exceed `s0 + 0.5 * length` of `c`, and the gap to the new follower must exceed that follower's `s0 + 0.5 * length` of `c`. The new leader's gap is found along the route if the target lane has nobody ahead on this road.
- **Away from the kerb (eq. 7 with a_bias):** `a~_c - a_c(eur) + p * (a~_n - a_n) > a_th + a_bias`. The old follower is not counted, because the new lane has priority (paper, section 2.3).
- **Towards the kerb (eq. 6):** `a~_c(eur) - a_c + p * (a~_o - a_o) > a_th - a_bias`. The new follower is not counted.
- **Passing rule (eq. 5), the no-undertaking rule:** the "eur" values replace the plain ones only when the vehicle is faster than the vehicle ahead in the passing lane and that vehicle is not in congested traffic. For a change towards the kerb: `a~_c(eur) = min(a~_c, a_c)` if `v_c > v_lead > v_crit`, where `v_lead` is the speed of its current leader (which is in the passing lane), else `a~_c`. For a change away from the kerb: `a_c(eur) = min(a_c, a~_c)` if `v_c > v_lead > v_crit`, where `v_lead` is the leader in the target (passing) lane, else `a_c`. This is the paper's equation 5 with left and right swapped.
- **The same rule on the road, not only in the incentive.** In the paper equation 5 replaces the longitudinal dynamics in the default lane. Without that, a car that moved into the kerb lane beside a slower car in the passing lane (the kerb bias makes it want to) would simply drive past it on the left. So each vehicle in a lane that has a lane to its right keeps `passCap`: when `v_c > v_lead > v_crit` for the leader in the lane to its right, and following that leader would give less acceleration than it has now, its acceleration is capped at that lower figure (`laneLimited`, applied every step). It is recomputed every 0.5 s with the evaluation, not every step, so it can be up to 0.5 s old; it is only an extra limit, since its own leader is always obeyed. Vehicles on a one-lane road never have one.
- **Parameters.** `p`, `a_th` (`deltaAth`) and `b_safe` are per vehicle type (vehicleTypes.ts). `a_bias = 0.3 m/s²` (paper table 1: 0.3; the info page says 0.2), `a_th = 0.1`, `b_safe = 4` (paper table 1). `v_crit` is the paper's 60 km/h, **but never more than half the road's speed limit**: at urban limits of 50 or 60 km/h a flat 60 would make all traffic count as congested and the passing rule would never apply. Unsourced; `DEFAULT_PARAMS.lanes.mobil.congestedLimitFraction`.
- **More than two lanes.** The paper says to generalise the same way. Each adjacent pair of lanes is a default lane and a passing lane. A vehicle in a middle lane weighs both neighbours and takes the one with the larger margin (as the paper does for the symmetric rule).
- **Timing (brief).** Each vehicle weighs up a change every 0.5 s of sim time (`evalInterval`), staggered by when it came on the road, and may not start another change within 3 s of the last one starting (`cooldown`). A change does not start within 5 m of the end of the road, or for a vehicle that is committed to a junction, clearing on amber, or holding at a stop sign.
- **What the incentive does not see.** A red or amber light it would stop for counts as a stopped obstacle at the line in both lanes (so a queue at a light is compared with the light in both). Give-way and stop-sign holds are not seen, and the zip merge is not applied to the lane it might move to.

### 12.2 Needed changes (the `requiredLane` hook)

`requiredLane(vehicle)` was null until ADV-03 (it is now a lane mask, section 13.3). When it returns a lane (tests stub `PhysicsEngine.requiredLaneOf`): a vehicle in that lane never changes (no change is worth leaving it for); a vehicle in another lane moves one lane at a time towards it, with **no incentive test and no bias**, only the safety criterion and the physical gaps, at every distance, not only near the line. **Urgency:** within 50 m of the line the safe braking limit rises from the type's `b_safe` towards 6 m/s² (`urgentBSafe`) at the line. **Deviation from the brief:** the brief says "`b_safe` reduced towards 1 m/s² within 50 m", but a lower `b_safe` is a *stricter* safety test, so it would make a needed change harder exactly when it is urgent. The brief's words are "the closer to the junction, the lower the safety threshold", and the intent that is read here is that the check relaxes. 6 m/s² is well under the 9 m/s² of a hard stop and is unsourced. **Slowing to find a gap:** if a needed change is within 50 m of the line and blocked, the vehicle brakes gently (`seekDecelFraction` of its comfortable braking, 0.5) while it is faster than 2 m/s, so the traffic in the lane passes it and a gap opens.

### 12.3 One vehicle in two lanes during a change

The CORE-05 list is intrusive, so a vehicle cannot be in two lists. As ADV-01 recommended: **at the start of a change the vehicle moves to the target lane's list, in its place by `progress`** (`occupancyInsertByProgress`, O(n) in that lane, once per change), `Vehicle.lane` becomes the target and `laneFrom` the lane it is leaving. `PhysicsEngine.changing` lists the vehicles in a change (a handful at a time). Everything that needs "the vehicles in a lane" then reads the list and `changing`:

- **Followers in the target lane** see it as `ahead` in the list, as for any vehicle.
- **Followers in the lane it is leaving** find it in `changing` (`changingLeader` in `findLeader`): a changing vehicle with `laneFrom` equal to their lane that is ahead of them, in place of their own leader when it needs the harder braking.
- **The changing vehicle itself** follows a vehicle ahead in both lanes: its list neighbour in the target lane, and the nearest vehicle ahead in the old lane (a walk of the old lane's list). Of these it brakes for the one that needs the harder braking (the lower IDM acceleration), not the nearer: until BUG-30 it took the nearer, so a vehicle at its own speed just ahead in the old lane hid a slow or standing one in the target lane, and a taxi crossing to the kerb at 80 km/h drove on for the whole 2 s change and overlapped it.
- **Spawning, the entry guard and the leader search over a junction** use `rearInLane`: the end of the list, or a vehicle still changing out of that lane, whichever is further back. (Without it a vehicle that has just entered a road and moved lane left its old lane looking empty and a new vehicle was released into it. Found by the one-hour overlap test.)
- **Neighbours for the incentive** (`neighboursIn`) count a vehicle changing out of a lane as still in it.
- **The junction scans** read the lists, so a changing vehicle is seen in its target lane. Giving way is decided for the front vehicle of a lane as before.

The change lasts `changeDuration` = 2 s (`laneT` runs 0 to 1). The drawn sideways position is `Vehicle.lanePosition`: a smooth step (3t² - 2t³) from `laneFrom` to `lane`, which the renderer feeds to the same lane-offset arithmetic as before (it is linear in the lane number, so a fraction works). The physics does not move the vehicle sideways: it counts as being in both lanes for the whole 2 s and in one lane after. At the end of the road the change is cut short (`leaveEdge` ends it), and the vehicle takes the next road from its target lane. A vehicle that starts a change is never within 5 m of the line, and a change started at speed finishes within about 2 s.

### 12.4 Randomness, and the one-lane rule

No random number is drawn: the decision is a function of the state, in vehicle order, so no stream moves and the same seed repeats. A road with one lane never enters any of this (`laneCount < 2` is skipped before anything is read), the new `Vehicle` fields have no effect on it, and the added terms in the step loop are skipped, so **one lane everywhere is bit-identical: the golden snapshot and the bench digest `7add7ff8` did not change.** The windowed metrics gain `laneChangesPerVehicle` only once a vehicle has changed lane, for the same reason (the bench digest hashes the metrics object).

### 12.5 Measured (seeded)

- 2 km road, 100 km/h, 1,500 veh/h, 5% heavy trucks (80 km/h cap), 30 min, seed 5: mean speed 21.4 m/s on one lane, 25.0 m/s on two lanes with lane changes, 24.4 m/s on two lanes with changes off (vehicles stay in the lane they spawn in, 861 changes with them on, about 1.1 per vehicle).
- 2 km, 60 km/h, 2,800 veh/h, Cape Town mix, 15 min, seed 42: 561 changes with politeness 0 for everyone and 246 with politeness 1, about the same mean speed (13.5 and 13.6 m/s).
- One hour at 3,000 veh/h on a two-lane 2 km road: no pair of vehicles in a lane (counting both lanes of a changing one) ever overlaps, and every list stays ordered.

### 12.6 Not done

Lane changes for a turn are in place but unused until ADV-03 fills in `requiredLane`. No cooperative or forced merging (a car does not make room for another), no lane changes at all on a road edited mid-run, no courtesy to vehicles in the junction ahead, no lane-specific vehicle types. The values marked unsourced above and `a_bias` are for ADV-07 to check against counted traffic.

### 12.7 Two extra rules against flip-flopping (not in the paper)

Found in the browser on `tests/fixtures/two-junctions.json` with the six Main Road roads at two lanes, the Cape Town mix and the default seed (10 minutes): 552 changes, 62 of them back into the lane just left within 4 s, 35 made below 2 m/s. Logging the cases showed two causes, both queues and slow leaders rather than the cooldown being too short:

1. **Queue hopping.** On the approach to a light, each lane's queue is a few cars long and a stopped leader is a long way off. IDM's acceleration is very sensitive to the gap to a stopped or crawling leader, so one car's length of difference between the two queues is a gain well above `a_th` (0.1 m/s²). A car joins the shorter queue, which is then the longer one, and the next car, or the same car 3 s later, swaps back. 35 of the changes were made below 2 m/s, in standing queues.
2. **Returning behind who it left.** A car pulls out of a lane because of a slow or stopped vehicle ahead in it. Three seconds later (the cooldown) that vehicle is still ahead, the car's new lane has a slower leader of its own, and the same criterion says go back, to the same slow vehicle, so the move achieved nothing. The paper has no memory between changes, and its equations are used as published; these two rules only decide when a change is allowed to be considered:

- **No chosen change below `minChangeSpeed` = 2 m/s.** Needed changes (section 12.2) are not held by it.
- **No chosen return to the lane just left until it has passed the vehicle it pulled out for.** At the start of a change the vehicle records the lane it leaves and its leader there (`returnLane`, `returnRef`, `returnEdge`). A chosen change back into that lane is not considered while that leader is still ahead of it (on the same road with a larger `progress`, or already on a later road) and still in the run, and not for more than `returnHoldMax` = 20 s (a cap so a vehicle that never moves cannot hold a car for ever; unsourced). It ends at once when the vehicle takes another road. If it had no vehicle ahead (a light or the end of the route was its leader), there is nothing to pass and there is no hold. Overtaking a truck is unaffected: the return to the kerb lane is exactly the change that waits until the truck is passed.

Same run after: 429 changes, 1 return within 4 s on the same road (7 within 5 s counting cars that changed lane at the end of one road and again on the next, which are not returns), none below 2 m/s, 286 journeys (296 before), no overlaps, no gridlock. The ten fewer journeys is a few per cent and within what changes the run when the traffic shifts: the cars no longer hop to the shorter queue. `tests/sim/mobil.test.ts`, "no flip-flopping", keeps it: fewer than 2% of changes are a return to the previous lane within 5 s on the same road, none below 2 m/s, no overlap, no gridlock.

## 13. Turn lanes and lane connections (ADV-03)

Written 11 December 2026. Code: `src/sim/laneConnections.ts` (the table and the masks), `src/sim/lanes.ts` (arrows, defaults, `turn:lanes` reader), `PhysicsEngine.entryLaneOnto`, `requiredLanes`, the wrong-lane hold in `updateVehicles`, `src/sim/signals.ts` (lane groups), `src/app/ui/laneArrows.ts` (the picker). Tests: `tests/sim/connections.test.ts`. Sections 1 to 12 stand; this one fills in what section 9 left open.

### 13.1 The table and the default rule

The table is **arrows per lane**: `Edge.laneArrows[lane]` is a list of `left`, `through` and `right`, for the junction the road ends at. A movement (this road to a road that leaves the junction) is allowed from the lanes whose arrows include its turn, which `classifyTurn` gives from the headings (a U-turn counts as `right`, since it is made from the right-most lane). So the table is per road and per kind of turn, not per pair of roads: two roads that both turn left have the same lanes. The exception is a painted road whose exits **all** turn less than 30 degrees: they would all be "through", so they are told apart by their order from left to right (`shallowExits`, ADV-13; merges.md section 13.1). The lane the vehicle then takes on the next road stays the rule of section 5.2 (`lanesInto`).

Default (nobody has painted the lane), by position:

| Lane | May do |
|---|---|
| One lane only | everything |
| Lane 0, the kerb lane | left or through |
| A middle lane | through only |
| The top lane | through or right |

The left turn is from the kerb lane because it crosses nothing; the right turn is from the right-most lane because it crosses oncoming traffic.

**What the default does at junctions that do not have all three turns.** Each lane's arrows are cut down to the turns the junction has (`availableArrows`: roads that leave it, minus banned turns, and a U-turn only at a dead end). A lane left with nothing may make every turn the junction has, so no lane is a dead end. Examples: a three-lane approach to a T-junction with only a left and a right road gives lane 0 left, the middle lane left or right, the top lane right. A road that just bends has every lane going round the bend. And a turn that **no** lane is painted for (someone unticked every Right) is open to **every** lane (`laneMaskFor`), so a movement is never closed to all: the editor can make a lane worse, not make a turn impossible. A one-lane road ignores its arrows.

### 13.2 What is stored

Only differences from the default (`laneArrows` entries equal to the default for that lane are null and trailing nulls are dropped; the field is absent when nothing differs). The default is by lane position, not by junction, so a stored table does not depend on what roads happen to leave the junction. Written only on a road with more than one lane. Map file version **12**; older files have none and load with the default. A split road gives the arrows to the part that still ends at the junction.

### 13.3 Lane choice, `requiredLane` and the needed change

`requiredLane(vehicle)` now returns a **lane mask** (bit `i` is lane `i`) or null for "any lane", not a single lane: a turn can be allowed from lanes that are not next to each other (the kerb lane and the top lane, say). ADV-02's `evaluateLaneChange` takes the mask: a vehicle in a lane **inside** it makes only changes that stay inside; a vehicle **outside** it moves one lane at a time towards the nearest lane in it, with no incentive test, by the urgency rules of section 12.2 (distance does not matter, so a car changes as soon as it is safe). The test stubs `requiredLaneOf` with a mask.

The mask is for the next movement **and, where it can, the one after**: `preferredLanes` takes the lanes that allow the next movement and also lead (by `lanesInto`) into a lane of the next road that allows the movement after it; if there are none, the second is dropped. Without that look past the junction a car turning right at the next junction came out of a light in the kerb lane of a two-lane road and could never get across: the queue of right turners filled the other lane, and cars stood in the wrong lane for over 3 minutes (found in the mixed network test). With it the longest wait is 0 s there.

- **At the start of a trip** a vehicle takes the emptiest lane in its `preferredLanes`.
- **Across a junction** (`entryLaneOnto`) it takes, among the lanes the connection rule allows, those that suit the movement after the next, and then the emptiest, as before. The leader search and `routeVehicle` use the same function, so the lane it follows is the lane it takes.
- **The hold.** If the front vehicle of a lane is within reach of the line in a lane its **next** movement does not allow, the line is a stopped obstacle for it, as a red light is, until it has changed lane. No vehicle ever leaves a junction on a movement its lane does not allow: the test wraps `routeVehicle` and checks every multi-lane crossing. A held vehicle standing at the line may start its change even within 5 m of the line (the usual 5 m rule is for moving vehicles). It waits for a gap and merges; it does not drive through, and it does not vanish. There is **no time-out that lets it through**: if a queue beside it never leaves a gap it waits for the queue.

### 13.4 OpenStreetMap `turn:lanes`

The import reads `turn:lanes` (and `:forward`, `:backward`, which `turnLanesFor` already picked per direction) into `laneArrows`, in `finish`, after the lane count. One group per lane separated by `|`, the left-most lane first, which is lane 0; several arrows in a group are separated by `;`. `left`, `slight_left`, `sharp_left` are left, `right`, `slight_right`, `sharp_right` are right, `through` is through and `reverse` is right. Empty groups, `none`, `merge_to_*` and unknown words leave the lane at its default. The text is used only when it has exactly one group for each of the road's `lanes` lanes (the count is capped at 4, so a road with more lanes than that is skipped). Where it paints a lane the same as the default nothing is stored. The import summary says how many roads got arrows.

### 13.5 Signals: lane groups

`PlanMovement` gets an optional `lanes: number[]` (version 12): the lanes of the road in that this movement has green for in this phase. Absent means every lane, which is every plan from before this task, and `planKey` and `clonePlan` keep a plan with no lane group exactly as they were, so fixed plans that do not use them are bit-identical (golden snapshot and bench digest `7add7ff8` did not move). `getState(edge, outEdgeId, lane)` and `RunningPhase.allows(in, out, lane)` take the lane; a movement with a group is red to the other lanes. A right-turn arrow for the right lane alone is the right turn with `lanes: [2]` on a three-lane road. Because the connection table already says which lanes may turn right, a plan that gives green to the right turn only in one phase serves exactly the lanes painted for it; the lane group is for the case where two lanes may make a movement and only one has the arrow. **The plan editor offers lane groups (ADV-09).** In the light's panel, a movement that two or more lanes can make (by the table) shows a row of lane buttons, **Lane 1** being the kerb lane as in the arrow picker; a lit button has green. Only lanes the table lets make that movement are offered, and a movement with one such lane shows no row. Lighting every offered lane stores no `lanes` field, so plans that do not use groups, and their files, are unchanged. The phase list says it in words, for example "Heading North: right, lane 3 only". A group is part of the plan, so Undo and Redo and scenario overrides of plans (which compare `planKey`, and that includes the group) carry it with no new code, and moving a movement to another phase keeps its group.

**When the arrows change after a group was set** the group is not rewritten behind the user's back. At run time (`runPlan`) and in the editor, lanes of the group that can no longer make the movement count for nothing (`effectiveLanes`); a group none of whose lanes can make it any more is ignored, so the movement gets green for every lane that can and never sits red for ever. The plan's warnings list (`planProblems`, kind `lane-group`) names the phase, the movement and the stale lanes, and picking the lanes again clears the group. **Lane choice follows the plan.** A lane counts as allowed for a movement only if the arrows allow it and some phase of the junction's plan gives it green for that movement (no lane group in any phase for the movement means every lane, as before). `LaneConnections.mask` applies this through `planLanes` (the controller's `greenLanes`, remembered with the table and cleared when the lights are rebuilt, `TrafficLightSystem.epoch`). If that leaves no lane, the arrows alone are used, so a mask is never empty. Without it, right turners kept choosing a lane the plan never gave green and queued at a red that never came. A second cause: where lanes merge into fewer lanes, `zipLeader` made each car follow the nearest car ahead in the other lanes taking the same next road, even one waiting at a red its own lane did not have, so the lane with green queued behind it. A car in another lane whose light is red, when the follower's is not, is no longer a leader. The test `tests/sim/laneGroupRun.test.ts` (two-junctions map, edge_0 on three lanes, lanes 2 and 3 may turn right, lane group [2], 900 s, seed 3): 37 right turns from lane 3 against 37 with no group, none from lane 2, none on red, nobody queued in lane 2, longest wait 106 s on a 40 s cycle (before the fixes: 1 turn, 36 cars queued, 778 s). The editor says so under the lane buttons: "Cars making this turn use lane 3 only." Code: `src/sim/laneGroups.ts`, `src/app/ui/phases.ts`.

**Detectors** (ADV-06) now read only the lanes a phase serves: for each road in the phase, the lanes in the movements' lane groups that the table lets make those movements (`RunningPhase.servedLanes`). A car in the right-only lane does not call or extend the through phase. One-lane roads are unchanged.

### 13.6 Conflicts, spawning, metrics

Unchanged from section 5.5: the front vehicle of each lane asks to enter for its own movement. Spawning uses `preferredLanes` of the first two roads of the trip.

### 13.7 Scenarios

**A scenario may change lane arrows.** It is a road property like the lane count, so it is stored the same way: `overrides.arrows` (road id to the road's whole list of arrows, an empty list meaning "all default"), optional and absent when empty, so older scenario files and their hashes are unchanged. `applyScenarioJSON`, `diffAgainstBase` (a difference is recorded, not refused), `listChanges` ("lane arrows changed"), `countChanges`, `sanitiseOverrides` (bad entries dropped, a closed road drops its override) and `carryScenarios` (the last piece of a cut road takes them, since the junction is at its end) all know it. The whole list replaces the base's, as banned turns do.

### 13.8 The editor

Selecting a road with two or more lanes shows **Turn arrows**: a row per lane with **Left**, **Through** and **Right** toggles (pressed means allowed), and **Use the usual arrows**. A lane cannot be left with no arrow. One click is one undo step. Changing the lane count drops arrows for lanes that no longer exist. The map paints the arrows each lane may use (the effective ones, after the junction's roads are taken into account) about 9 m before the stop line, once a lane is at least 9 px wide on screen.

### 13.9 Measured

Seeded. Three lanes in, 300 m, a light with two phases (through and left, 30 s; right arrow, 12 s), 3,000 through and 300 right turns an hour, 20 minutes:

| | Through cars that got across | Right turners |
|---|---|---|
| Top lane right-only, no right turners | 583 | 0 |
| Top lane right-only, with right turners | 581 | 79 |
| Default arrows (top lane through or right), no right turners | 865 | 0 |
| Default arrows, with right turners | 619 | 60 |

Right turners that have their own lane cost the through cars nothing (a 0.3% loss); sharing the top lane with them costs 28%, because the queue waiting for the arrow blocks the through cars behind it in that lane. (A right-only lane has fewer lanes for through traffic, which is why 583 is below 865.)

Mixed network (two junctions, one a light, one- and two-lane roads, Cape Town mix, seed 20261211, 10 minutes): 220 journeys, 244 lane changes, 357 multi-lane crossings, none on a movement the lane does not allow, longest time standing in a lane its next movement does not allow: **0.0 s**, nobody still waiting at the end. At three times the traffic: no wrong-lane crossing and no wait either. The same network before ADV-03 completed 216 journeys; the flip-flop test (two junctions fixture) dropped from 429 chosen changes to 108, since a car now stays in the lanes its turn allows, and journeys went from 286 to 299.

### 13.10 Not done

Per-lane conflict geometry (two lanes that merge into one exit road still give way as one movement), a different exit lane per turn (the rule of section 5.2 still picks it), bus-only or turn-only-at-certain-hours lanes, and a time-out for a vehicle that waits for ever for a gap in a lane it needs (none was seen).

## 14. Taxi and bus stops (ADV-05)

A road may have stops (`Edge.stops`; the file format is in AGENTS.md, version 14). A stop is a place on the kerb lane where a taxi or bus stands for a dwell time. The defaults in `DEFAULT_PARAMS.stops` are guesses, to be tuned by calibration (ADV-07).

### 14.1 Who stops where

- Taxis stop at **marked taxi stops** with chance `pStopTaxi` (0.5, or the stop's own `pStop`) and at **hails**: a count of metres drawn from an exponential distribution with mean `1000 / hailRatePerKm` (1.5 a km), counted down on every road that is not a motorway. When it runs out the taxi wants a stop at once, if it has 3 s and enough road to brake in comfort (and 12 m, or 15 m before the line), otherwise on the next road.
- Buses and articulated buses stop at **marked bus stops** only, with chance `pStopBus` (1). A taxi ignores a bus stop and a bus ignores a taxi stop.
- All draws come from one stream per vehicle, `stops:<id>`. No other stream moves, so a map without taxis or stops gives the same numbers as before.

### 14.2 Approach, dwell, leaving

The vehicle sees the stop from 150 m. It brakes against a stationary obstacle `s0` before the stop line using the usual IDM, so its braking is the comfortable braking of the car-following model (`stopGap`). It dwells for `max(5, N(mean, 0.4 mean))` s with speed and acceleration 0, then pulls away by IDM. A stop is not made at the very start of a road (12 m) or within 15 m of the line, and not at the line itself unless the option `junctionMouth` is on (off; a left turner may then stop 4 m short of the line).

### 14.3 In the lane and in a bay

- **In the lane**: the stopped vehicle is a leader like any other, so followers queue behind it. Where there is a second lane, followers pass on the right through MOBIL (section 12).
- **Bay**: when the vehicle is `bayLead` (10 m) beyond its braking distance it leaves the lane list and is drawn a lane width towards the kerb. Nobody follows it. When it has dwelt it waits for a gap of `s0 + half a vehicle length` on both sides of lane 0 (with the follower able to brake at no more than `bSafe`), rejoins and accelerates by IDM.

### 14.4 Lanes and lane changing

- **ADV-02 rule.** Discretionary changes are blocked below 2 m/s so queues do not swap cars. That would hold a car that has slowed to a stop behind a stopped taxi for the whole dwell. The rule does not apply when the leader is a taxi or bus that is dwelling in the lane (`isDwelling`): a stopped taxi ahead is a reason to go round it, with the normal safety test and incentive.
- **Which lane.** A stop is in lane 0. A taxi in another lane makes the stop only if there is room to get across (`roomPerLane` 50 m a lane, `k * 50` from lane k) and while it approaches, its needed lane mask is lane 0 only.
- **Turn lanes (ADV-03).** A taxi does not pull into lane 0 if lane 0 is not in the lanes its route needs on that road (`hopRequired`), so it never ends in a lane its route cannot use, and it needs no extra lane change after the stop. On a one-lane road this always holds. An earlier version let a hailed taxi stop in the kerb lane when it needed the next one, and a taxi stood for 300 s at a jammed junction in the connections test at three times the traffic. That rule was dropped; the check is strict.

### 14.5 Metrics

`SimMetrics.stops` is present only after a stop: `made`, `hailed`, `byBus`, `dwellSeconds` (time vehicles stood at stops) and `delayCausedSeconds`. **Delay caused** is the time other vehicles spend stopped (below 0.3 m/s) while the vehicle ahead of them is dwelling in the lane or is itself held up by one. It is read, not added to anything else. Stops during warm-up are not counted. The results panel and the CSV show them as "Taxi and bus stops", "Time taxis and buses stood at stops" and "Delay caused by stopped taxis and buses".

### 14.6 Measured

A 1.5 km road, 600 vehicles an hour, 12% taxis, one marked stop at 750 m with a mean dwell of 20 s, every taxi stopping, no hails, seed 5, 1,200 s, no warm-up:

| Road | Stops | Time stood at stops | Delay caused |
|---|---|---|---|
| one lane, stop in the lane | 21 | 509 s | 2,823 s (about 134 s a stop) |
| two lanes, stop in the lane | 24 | 591 s | 313 s (about 13 s a stop) |
| one lane, bay | 24 | 591 s | 0 s |

On one lane a stopped taxi blocks everything behind it. A second lane or a bay takes most or all of that away. The mixed network test (two junctions, a light, one- and two-lane roads, the Cape Town mix, three taxi and one bus stop, hails on, 10 minutes) completes 227 journeys with 41 stops (22 hailed), no overlap and no gridlock.

### 14.7 Not done

A stop is per direction of a road. Stops do not yet appear in the Calibration panel. Pedestrians, passengers and boarding time by load are not modelled: the dwell is a plain random time. Hails are not limited to a taxi route flag on the road: any road that is not a motorway counts.
