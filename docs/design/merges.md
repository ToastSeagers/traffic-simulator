# Freeway merges and weaves (ADV-09)

Written 12 December 2026 against `main` at `827992a`, before any code. The brief is `### ADV-09` in `docs/handoff/08-advanced-modelling.md`; the finding behind it is in `docs/case-studies/hospital-bend.md`. This note adds to `docs/design/lanes.md` and changes none of its decisions for roads and junctions that do not use the new settings.

## 1. The problem

At an unmarked junction where two roads join (two in, one out), CORE-06 picks one road as the main road and makes the other give way on a 6.2 s critical gap (`chooseMajorArms`, `canEnter`). That is right for a side street. At a freeway merge it is wrong: the two carriageways run on side by side and drivers take turns where lanes really do join. At Hospital Bend the M3 got about 1 of 2,800 veh/h through at peak while the N2 ran freely.

A second problem sits under the first. Lanes join by index: lane 0 of each road leads into lane 0 of the road ahead (`lanesInto`), so a 3-lane road and a 2-lane road crowd into the first lanes of a 5-lane road instead of becoming lanes 0 to 4 side by side. And a road may have only 4 lanes.

## 2. The one rule that keeps everything else unchanged

**Nothing changes unless the map says so.** A merge is marked on the junction, by hand or by the OpenStreetMap import on motorway and trunk roads. CORE-18 decided to keep the cautious give-way rule because lowering the gap makes 8 to 11% of main-road cars brake harder than 3 m/s². An automatic "two roads in, one out is a merge" rule would quietly change every unmarked Y-junction in every saved map, which CORE-18 rules out. So:

- a map with no merge marked and no lane-drop setting runs exactly as before, step for step (golden snapshot and the `npm run bench` digest `7add7ff8` unchanged, checked by the tests);
- the code paths for unmarked junctions are the old functions, not a generalised version that happens to agree.

## 3. Marking a merge

- **`Node.merge: true`** ("Roads join side by side"). Saved as `"merge": true` on the node, only when set. It takes effect on a junction of type `none` with **two or more roads in and exactly one road out**. Elsewhere it is kept but does nothing, and the editor says why. A light, a stop sign or a boundary point is never a merge.
- **`Edge.laneDrop: 'kerb'`** ("Where a lane ends: the kerb side"). Absent means the centre side, today's rule. It matters only where the road leads into a road with fewer lanes. Saved only when set. This is the end of an acceleration lane (section 6).
- **Five or six lanes.** `MAX_LANES` goes from 4 to 6 (Hospital Bend has five; six covers the widest Cape Town freeways). Lane masks are bit fields and already hold six.
- **Map file version 15.** Older files have neither field and lanes of 4 or fewer, so they load and run unchanged. The OpenStreetMap import now keeps up to 6 lanes instead of cutting to 4, so a road of 5 or 6 lanes imported from now on is wider than before; files already saved keep their own `laneCount`.
- **Import.** A junction where every road in and the road out are `motorway`, `motorway_link`, `trunk` or `trunk_link`, with two or more roads in, one road out, no light and no sign on any road in, is marked as a merge. That is how OpenStreetMap draws a freeway merge; a trunk slip road with a give-way sign keeps giving way.
- **Scenarios** do not override either setting. They are map settings, like a road's name. The merge rule changes the layout of a junction, not a proposal people compare, and a scenario that needs it can be a copy of the map. (Lane counts up to 6 work in scenarios with no change.)

## 4. Lanes that join side by side

At a merge, the roads in are put side by side across the road out, **kerb side first**. The order comes from the turn each road makes onto the road out (`classifyTurn`'s heading change): with traffic on the left, the road that turns most to the left arrives from the left, so its lanes take the lowest numbers. Ties go to the road id. On the right-hand side it is mirrored (`DEFAULT_PARAMS.drivingSide`).

Each road in gets an **offset** (the lanes of the roads to its kerb side) and the junction a **total** (all lanes in). Lane `i` of a road is at position `p = offset + i`. Then, with `n` lanes out:

- **`total <= n`** (3 plus 2 into 5, or into 6): position `p` leads into lane `p`. The top position may also use the extra lanes, as a lane gain does today.
- **`total > n`** (3 plus 2 into 4): positions past the top lane out all lead into the top lane (the centre-side drop, as `lanesInto` does today). Those lanes zip (section 5).

One function, `laneSpan(lane, lanesIn, lanesOut, join, kerbDrop)` in `lanes.ts`, says this for every road, and returns exactly `lanesInto` when there is no join and no kerb drop. Everything that asks "which lanes of the next road does this lane lead into" uses it: the entry lane (`entryLaneOnto`), the leader search beyond the next road, the lane masks for turns (`lanesLeadingInto`, `preferredLanes`), spawning and lane changing (MOBIL asks the leader search).

At Hospital Bend the M3 turns 16° left onto the bend and the N2 2° right, so the M3 takes lanes 0 and 1 and the N2 lanes 2 to 4. The Gardens exit leaves from the two kerb lanes, so M3 traffic to the Foreshore and N2 traffic to Gardens must cross: about 3,200 veh/h in the study's demand, close to the 3,000 weaving movements the City quotes.

## 5. The merge rule: no gap acceptance

- **The junction has no give-way movements.** At a marked merge, `buildJunction` drops the `merge` conflicts between movements into the same road out. With one road out every conflict is a merge, so the node is not a junction for `canEnter` at all: nobody waits for a 6.2 s gap.
- **Where two lanes lead into one lane, they zip.** Today's `zipLeader` does this between the lanes of one road at a lane drop. At a merge it is extended across the roads in: a vehicle within `lookAhead` of the line, in a lane that shares its target lane with other lanes (of any road in), also follows the nearest vehicle ahead of it in those lanes that takes the same road out. "Ahead" is nearer the line, then the lower position `p` on a tie, so the order is total and two vehicles never wait for each other. The gap counts in full within `zipZone` (30 m) of the line and is stretched further back, as today. This is a zip: one from each lane in turn in a queue, first come first served in free flow, with the follower braking at the usual IDM rates (no gap acceptance, no 6.2 s).
- **A lane whose target is its own** (3 plus 2 into 5) needs nothing: it follows its own target lane on the road out.
- `routeVehicle`'s `minEntryGap` guard stays the last resort.

## 6. Acceleration lanes

An on-ramp is drawn as a merge (main road plus ramp into a road one lane wider), then that wider road leads into a road one lane narrower, with **`laneDrop: 'kerb'`** on the wider road. The ramp's lane becomes the acceleration lane, lane 0 on a left-hand ramp.

- **Kerb drop mapping.** With `d` lanes fewer out, lane `i` leads into lane `max(0, i - d)`: the kerb lanes end and join lane 0 of the road out. A centre-side drop is today's rule.
- **Vehicles leave the ending lane early.** On a road with a kerb drop, the ending lanes are taken out of the lanes a vehicle needs (`requiredLanes`), so MOBIL moves it out as soon as the safety test allows (ADV-02 section 12.2: no incentive test, the urgent braking limit near the end). They are not taken out of the lanes it is *allowed* (`allowedLanes`), so nobody is held at the end of the lane: a vehicle still in it there zips with lane 1 (section 5), as drivers do at a jammed acceleration lane.
- A ramp on the right is drawn the same way; the drop is then on the centre side, today's default.

## 7. Weaving

A weaving section is the stretch between a merge and the next split, where traffic from one road in crosses to the far side for its exit. ADV-03 already moves vehicles into the lanes their next turn needs, but it only looks one junction past the next. At Hospital Bend that is the last 586 m of 868, so every weave would be squeezed into the last two roads.

- **The weave zone.** The roads into a marked merge, and every road reached from its road out through junctions with exactly one road out (more roads may come in, such as a later ramp), up to and including the road that ends at a junction with two or more roads out (the split).
- **Lanes needed for the split, ahead of time.** A vehicle on a road in the weave zone looks along its route through the junctions with one road out to the split, if the split's line is within `weaveReach` (1,000 m, unsourced) of its front. It takes the lanes of the last road that its movement at the split needs (`preferredLanes`, the ADV-03 mask) and carries them back road by road with `lanesLeadingInto` (which knows merges and kerb drops). The result is the lanes it needs on its own road. It is combined with its ordinary needed lanes (the two masks intersected, the ordinary one alone if they do not meet). So the weave happens by ADV-02's needed lane changes, spread over the whole section as gaps allow, not by a new lane-change model.
- **No hold for it.** A vehicle that has not got across by the end of a road carries on and tries again on the next. Only at the split itself does ADV-03's hold apply (the line is an obstacle until it is in a lane its turn allows).
- **The urgency rules** of ADV-02 (stronger braking allowed within 50 m of the line, slowing to find a gap) apply to the vehicle's own line, as now. A weave far from the split is therefore relaxed and gets urgent only on the last road.

A weave zone exists only downstream of a marked merge, so unmarked maps are untouched.

## 8. Gradients: not in this task

The brief says "possibly gradients". A slope needs a height per road (none in the map, and OpenStreetMap rarely has it), a vehicle power model for trucks and buses, and calibration data. It is left out and listed in the guide's limits; Hospital Bend's climb stays a known gap.

## 9. Tests (planned)

In `tests/sim/merges.test.ts`, seeded, with the 95% range over several seeds where a number is compared:

1. **Unchanged when unmarked.** The golden snapshot and bench digest do not move; a map with a two-in-one-out junction unmarked gives the same result as before (the give-way test still passes); `laneSpan` equals `lanesInto` for every lane count up to 6 with no join.
2. **Layout.** 3 plus 2 into 5: the kerb-side road takes lanes 0 to 1, the other 2 to 4, on a left-hand map, mirrored on the right; 3 plus 2 into 4 drops the top position.
3. **Merge capacity.** Two 2-lane roads into a 4-lane road, flows rising to above capacity: both roads served in proportion to demand (each within 15% of its share), the total within 15% of four times the model's own one-lane capacity, measured in the same test. Published figure: the capacity of a merge is the capacity of the road downstream (HCM merge and diverge segments), and the per-lane value is the model's (about 1,800 veh/h, SARTSM; sim-core.md section 3).
4. **Zip at a lane drop.** Two 2-lane roads into 3 lanes at saturation: each road gets 40 to 60% of what passes, and the flow is close to three lanes' worth less the small loss a lane drop is known to cause (queue discharge 5 to 10% below capacity: Hall and Agyemang-Duah 1991; Cassidy and Bertini 1999).
5. **Before and after.** The same merge unmarked starves the second road (served flow far below demand), marked serves both: the ADV-08 finding as a test.
6. **Acceleration lane.** Main road of 2 lanes plus a 1-lane ramp into 3 lanes with a kerb drop, then 2 lanes: the ramp is served while the main road is below capacity, nobody is left standing in the acceleration lane, and most ramp vehicles change lane before the end.
7. **Weave.** Two 2-lane roads merge into 4 lanes, 600 m, then split into two 2-lane exits with arrows; flows crossing in both directions. Every vehicle leaves by a lane its exit allows, nobody waits long at the split, weaving vehicles change lane mostly before the last road, and the section's capacity is compared with the HCM weaving capacity (chapter 12/13: lower than a basic section by an amount that grows with the share of weaving traffic), as a ratio to the model's own basic capacity, since the model's lanes carry fewer cars than the HCM's.
8. **File and editor.** Save and load of `merge`, `laneDrop` and 5 to 6 lanes; version 14 files load unchanged; bad values dropped with a warning; the import marks a motorway merge and not a give-way slip road; splitting a road keeps `laneDrop` on the piece that ends where it ended.
9. **No overlap, no gridlock**, at Hospital Bend at peak and in the tests above, with the Cape Town mix.

## 10. What changes in the guide

Page 4 (junctions: the merge setting), page 12 (lanes: up to 6, lanes joining side by side, where a lane ends, weaving), page 8 (file format, version 15), page 9 (how it works), page 10 (limits: merges are no longer a limit; gradients, weaving lane choice and the 1,000 m are), What's new, and the Hospital Bend case study.
