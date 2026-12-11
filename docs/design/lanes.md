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

Where two or more lanes of a road lead into one lane of the next road (`nOut < nIn`), their front vehicles would otherwise both follow the same last vehicle and arrive together. The **zip rule** (`zipLeader` in `following.ts`): every vehicle in such a lane, within `lookAhead` of the line, also looks at the vehicles in the other lanes of its road that lead into the same lane of the same next road, and follows the nearest one that is ahead of it if that is closer than its own leader (larger `progress`; equal `progress` goes to the lower lane, so the order is total and two vehicles never wait for each other). The gap is measured as if they were in one lane. So the merging lanes leave one by one in order of position, which is what a zip merge is.

Two refinements, found while building it:

- **Every vehicle, not only the front one.** With the front vehicle alone, vehicles arriving in lane 0 never saw the front vehicle of lane 1 waiting beside them, so lane 1 was pushed back by each of them and starved. With every vehicle zipping, a queue at a drop forms staggered, one lane's spacing apart in zip order.
- **A merge zone.** The other lane's gap counts in full only within `DEFAULT_PARAMS.lanes.zipZone` (30 m, unsourced) of the line; further back it is taken as longer by the extra distance. Without it, two vehicles side by side 150 m out would have one brake at the emergency cap. With it, the follower falls in behind gently over the approach. This is a physics value, so it is in `DEFAULT_PARAMS` and the provenance physics hash changes once with this task (no result on a one-lane map does).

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

- **Lane changes** of any kind (ADV-02), including the mandatory change before a lane drop or a turn. Hook: `requiredLane(vehicle)` returns `null`.
- **Turn lanes and the lane connection table** (ADV-03): `entryLanes` returns every lane and `lanesInto` is the clamp rule above. `Edge.turnLanes` is stored and not read.
- Per-lane signal groups (arrows for one lane), per-lane conflict geometry at a junction.
- A per-road lane width, shoulders, bus lanes and lanes for some vehicle types only.
- Lane-level metrics (per-lane queues or flows).

Room left for them:

- **ADV-02** needs a vehicle to count as a leader in two lanes during a change. The CORE-05 list is intrusive (`ahead` and `behind` live on the vehicle), so a vehicle cannot be in two lists. Recommended: keep the vehicle in its **target** lane's list from the moment the change starts (with `laneFrom`, `laneTo`, `laneProgress` on the vehicle), and keep a small per-lane list of vehicles **leaving** that lane, which the leader search in the old lane also checks (a handful at a time, so O(n) stays). The drawn offset is interpolated between the two lanes' offsets.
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
