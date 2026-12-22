# Freeway merges and weaves (ADV-09)

Written 12 December 2026 against `main` at `827992a`, before any code, and brought up to date with what was built (sections 5 to 7, 9 and 10). The brief is `### ADV-09` in `docs/handoff/08-advanced-modelling.md`; the finding behind it is in `docs/case-studies/hospital-bend.md`. This note adds to `docs/design/lanes.md` and changes none of its decisions for roads and junctions that do not use the new settings.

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
- **`total > n`** (3 plus 2 into 4, `d = total - n` lanes fewer): the kerb-side road keeps its positions and every other road moves down by `d`. So the lanes either side of the seam lead into the same lane and the two roads take turns there (section 5). A first draft dropped the top positions instead, as `lanesInto` does within one road; measured on two 2-lane roads into 3 lanes at saturation, the centre-side road then got 1,434 veh/h against 3,084 for the other, because its own two lanes zipped into one. That is a lane drop inside one road, not two roads taking turns. Positions still past the top lane out lead into the top lane.

One function, `laneSpan(lane, lanesIn, lanesOut, join, kerbDrop, block)` in `lanes.ts`, says this for every road, and returns exactly `lanesInto` when there is no join and no kerb drop. Everything that asks "which lanes of the next road does this lane lead into" uses it: the entry lane (`entryLaneOnto`), the leader search beyond the next road, the lane masks for turns (`lanesLeadingInto`, `preferredLanes`), spawning and lane changing (MOBIL asks the leader search).

At Hospital Bend the M3 turns 16° left onto the bend and the N2 2° right, so the M3 takes lanes 0 and 1 and the N2 lanes 2 to 4. The Gardens exit leaves from the two kerb lanes, so M3 traffic to the Foreshore and N2 traffic to Gardens must cross: about 3,200 veh/h in the study's demand, close to the 3,000 weaving movements the City quotes.

## 5. The merge rule: no gap acceptance

- **The junction has no give-way movements.** With one road out every conflict at a merge is a merge conflict, so `buildJunctions` skips a marked merge altogether (`mergeApplies`): the node is not a junction for `canEnter` and nobody waits for a 6.2 s gap. <!-- verified: src/sim/junctions.ts:489 -->
- **Where two lanes lead into one lane, they zip.** Today's `zipLeader` does this between the lanes of one road at a lane drop. At a merge (and on a road with a kerb drop, or the road before a weave's split) `sharedLaneLeader` in `following.ts` takes its place and works across the roads in: a vehicle within `lookAhead` of the line, in a lane that shares its target lane with other lanes (of any road in), also follows the nearest vehicle ahead of it in those lanes that takes the same road out. "Ahead" is nearer the line, then the lower position `p` on a tie, so the order is total and two vehicles never wait for each other. The gap counts in full within `zipZone` (30 m) of the line and is stretched further back, as today. This is a zip: one from each lane in turn in a queue, first come first served in free flow, with the follower braking at the usual IDM rates (no gap acceptance, no 6.2 s).
- **A lane whose target is its own** (3 plus 2 into 5) needs nothing: it follows its own target lane on the road out.
- **Only lanes that serve the road out count** (`serves` in the following context). On the road before a split, a vehicle still in a lane its exit does not allow is held at the line (ADV-03); it must not be a zip leader for the lanes beside it, or a car bound for the other exit waits behind it for nothing.
- `routeVehicle`'s `minEntryGap` guard stays the last resort.

## 6. Acceleration lanes

An on-ramp is drawn as a merge (main road plus ramp into a road one lane wider), then that wider road leads into a road one lane narrower, with **`laneDrop: 'kerb'`** on the wider road. The ramp's lane becomes the acceleration lane, lane 0 on a left-hand ramp.

- **Kerb drop mapping.** With `d` lanes fewer out, lane `i` leads into lane `max(0, i - d)`: the kerb lanes end and join lane 0 of the road out. A centre-side drop is today's rule.
- **Vehicles leave the ending lane early.** On a road with a kerb drop, the ending lanes are taken out of the lanes a vehicle needs (`requiredLanes`), so MOBIL moves it out as soon as the safety test allows (ADV-02 section 12.2: no incentive test, the urgent braking limit near the end). They are not taken out of the lanes it is *allowed* (`allowedLanes`), so nobody is held at the end of the lane: a vehicle still in it there zips with lane 1 (section 5), as drivers do at a jammed acceleration lane. Since ADV-10 the change also checks the changer's own braking, and a centre-side drop on a road that simply carries on works the same way (section 10).
- **No slowing to find a gap for it.** ADV-02 lets a vehicle that needs a lane slow gently in the last 50 m to find a gap (`seeking`). For a kerb drop that made things worse: ramp vehicles slowed in the acceleration lane, the main road behind them braked, and a ramp of 800 plus 2,600 veh/h on the main road served 2,802 in a first build. Seeking is now kept for the turn the vehicle needs at the end of its road (ADV-03), not for leaving an ending lane or for a weave; it then served 3,390 of 3,400. A vehicle that has not got out zips at the end instead.
- A ramp on the right is drawn the same way; the drop is then on the centre side, today's default.

## 7. Weaving

A weaving section is the stretch between a merge and the next split, where traffic from one road in crosses to the far side for its exit. ADV-03 already moves vehicles into the lanes their next turn needs, but it only looks one junction past the next. At Hospital Bend that is the last 586 m of 868, so every weave would be squeezed into the last two roads.

- **The weave zone.** The roads into a marked merge, and every road reached from its road out through junctions with exactly one road out (more roads may come in, such as a later ramp), up to and including the road that ends at a junction with two or more roads out (the split).
- **Lanes needed for the split, ahead of time.** A vehicle on a road in the weave zone looks along its route through the junctions with one road out to the split, if the split's line is within `weaveReach` (1,000 m, unsourced) of its front. It takes the lanes of the last road that its movement at the split needs (`preferredLanes`, the ADV-03 mask) and carries them back road by road with `lanesLeadingInto` (which knows merges and kerb drops). The result is the lanes it needs on its own road. It is combined with its ordinary needed lanes (the two masks intersected, the ordinary one alone if they do not meet). So the weave happens by ADV-02's needed lane changes, spread over the whole section as gaps allow, not by a new lane-change model.
- **Lanes at the split side by side.** At a split, `lanesInto` maps the lanes of the road in onto each exit from lane 0, so lanes 2 and 3 of a 4-lane road both led into lane 1 of a 2-lane through exit and zipped there; the first weave test jammed at the split even at 1,600 veh/h. On the road that ends a weave zone (`MergeTable.splits`), each exit's block of lanes (lowest to highest lane its arrows allow, `LaneBlock`) now leads into the exit side by side. Only after a merge, so unmarked splits are unchanged.
- **No hold for it.** A vehicle that has not got across by the end of a road carries on and tries again on the next. Only at the split itself does ADV-03's hold apply (the line is an obstacle until it is in a lane its turn allows).
- **The urgency rules** of ADV-02 (stronger braking allowed within 50 m of the line) use the distance to the split for a weave (`needBy` in `evaluateLaneChange`), so a weave far from the split is relaxed and gets urgent only near it. Slowing to find a gap is not used for a weave (section 6).
- **A sharp exit slows the weave.** The test map first had a 45° left exit; cars slowing for it near the line held up the lanes beside them and the weave jammed. A 20° diverge, as freeways are built, flows. The turn speed limit (CORE-14) is right; the map was wrong. **Wrong reading, found by ADV-11**: at 20° the exits are both "through", so the lanes were no longer enforced and nobody had to weave (section 10, "The weave is not a weave (ADV-11)").

A weave zone exists only downstream of a marked merge, so unmarked maps are untouched. (Since ADV-13 a painted shallow split has one too, section 13.)

## 8. Gradients: not in this task

The brief says "possibly gradients". A slope needs a height per road (none in the map, and OpenStreetMap rarely has it), a vehicle power model for trucks and buses, and calibration data. It is left out and listed in the guide's limits; Hospital Bend's climb stays a known gap.

## 9. Tests (as built)

In `tests/sim/merges.test.ts`, on the maps of `tests/sim/mergeMaps.ts` (80 km/h, 400 m approaches), one seed, 5 minutes of warm-up and 10 measured. The list below is the plan; section 10 has what was measured.

1. **Unchanged when unmarked.** The golden snapshot and bench digest do not move; a map with a two-in-one-out junction unmarked gives the same result as before (the give-way test still passes); `laneSpan` equals `lanesInto` for every lane count up to 6 with no join.
2. **Layout.** 3 plus 2 into 5: the kerb-side road takes lanes 0 to 1, the other 2 to 4, on a left-hand map, mirrored on the right; 3 plus 2 into 4 drops the top position.
3. **Merge capacity.** Two 2-lane roads into a 4-lane road, flows rising to above capacity: both roads served in proportion to demand (each within 15% of its share), the total within 15% of four times the model's own one-lane capacity, measured in the same test. Published figure: the capacity of a merge is the capacity of the road downstream (HCM merge and diverge segments), and the per-lane value is the model's (about 1,800 veh/h, SARTSM; sim-core.md section 3).
4. **Zip at a lane drop.** Two 2-lane roads into 3 lanes at saturation: each road gets 40 to 60% of what passes, and the flow is close to three lanes' worth less the small loss a lane drop is known to cause (queue discharge 5 to 10% below capacity: Hall and Agyemang-Duah 1991; Cassidy and Bertini 1999).
5. **Before and after.** The same merge unmarked starves the second road (served flow far below demand), marked serves both: the ADV-08 finding as a test.
6. **Acceleration lane.** Main road of 2 lanes plus a 1-lane ramp into 3 lanes with a kerb drop, then 2 lanes: the ramp is served while the main road is below capacity, nobody is left standing in the acceleration lane, and most ramp vehicles change lane before the end.
7. **Weave.** Two 2-lane roads merge into 4 lanes, 600 m, then split into two 2-lane exits with arrows; flows crossing in both directions. Every vehicle leaves by a lane its exit allows, nobody waits long at the split, weaving vehicles change lane mostly before the last road, and the section's capacity is compared with the HCM weaving capacity (chapter 12/13: lower than a basic section by an amount that grows with the share of weaving traffic), as a ratio to the model's own basic capacity, since the model's lanes carry fewer cars than the HCM's.
8. **File and editor.** Save and load of `merge`, `laneDrop` and 5 to 6 lanes; version 14 files load unchanged; bad values dropped with a warning; the import marks a motorway merge and not a give-way slip road; splitting a road keeps `laneDrop` on the piece that ends where it ended.
9. **No overlap, no gridlock**, at Hospital Bend at peak and in the tests above, with the Cape Town mix.

## 10. What was measured

All with seed 1, 5 minute warm-up, 10 minutes measured, cars only unless said.

| Case | Result | Reference |
|---|---|---|
| Plain road, saturated | 1 lane 1,878 veh/h, 3 lanes 5,232, 4 lanes 6,840 | the model's own capacity |
| 2 + 2 lanes into 4, unmarked, 1,500 + 1,500 | kerb road 72 veh/h | the ADV-08 starving |
| The same, marked | 1,572 and 1,716 | demand served |
| 2 + 2 into 4, marked, saturated | 6,960 (kerb road 48%) | plain 4 lanes 6,840 |
| 2 + 2 into 3, marked, saturated | 4,308 (50% each) | plain 4-to-3 lane drop 4,280; plain 3 lanes 5,232 |
| Ramp 800 + main 2,600, acceleration lane | 3,390 served; unmarked the ramp starves | demand 3,400 |
| 600 m weave, 4 lanes, VR 0.5, saturated | 4,206 (300 m: 4,134), every trip 24 to 27% | HCM c_W = 2,400 / VR = 4,800 |

Two findings beyond the merge itself:

- **A lane drop costs more than published.** The merge into 3 lanes carries what the model's own 4-to-3 lane drop carries, 18% below a plain 3-lane road, where the published queue discharge drop is up to 10% (Cassidy and Bertini 1999). That is the existing lane drop (`zipLeader`), not the merge; listed in the guide's limits. **Fixed by ADV-10**: see "Lane drops (ADV-10)" below.
- **Taxis hailed at 80 km/h can overlap.** On a plain 4-lane 80 km/h road with the Cape Town mix and no merge, a taxi cutting into the kerb lane to stop for a hail, close behind another taxi standing there, overlapped it by up to 15.7 m (seeds 2 and 3). MOBIL's needed change checks the new follower but not the changer's own braking. Not ADV-09's to fix; the merge tests tag their roads as motorway, where taxis do not stop, and it is a follow-up. **Fixed by BUG-30**: the changer now checks its own braking too, slows to look for a gap or misses the stop, and a vehicle with two leaders (during a change, or at a zip) brakes for the one that needs the harder braking. Against the code just before it, that moved the figures above by up to about 3% (seed 1, now: plain 3 lanes 5,262, 4 lanes 6,984, 4-to-3 drop 4,278; 2 + 2 into 4 7,098; 2 + 2 into 3 4,356; ramp 3,498; weave 4,164 at 600 m and 4,218 at 300 m, every trip 22 to 28%). Overlaps at a joint between two roads, from any vehicle changing lane just after the joint, remained (up to about 7 m): the follower still on the road before was not checked. ADV-10 checked it on roads that start where lanes end or roads merge (below); **BUG-31 checks it at every joint** (below).

### Lane drops (ADV-10)

Measured 12 December 2026 on `main` at `b32f38b` (after BUG-30), on the plain road of `tests/sim/merges.test.ts` (4 or 3 lanes for 400 m from the spawn point, then 3 lanes for 1 km, 80 km/h, 8,000 veh/h asked for, cars only), 5 minute warm-up, 10 minutes measured, mean of seeds 1 to 10 (seeds 1 to 5 before the fix):

| Case | Before | After | Plain road it is compared with |
|---|---|---|---|
| 4 into 3, centre side | 4,291 (20% less) | 4,803 (10.6% less) | 3 lanes: 5,393 before, 5,375 after (unchanged code; seeds differ) |
| 4 into 3, kerb side | 5,047, but cars overlapped by up to 19 m | 5,134 (4.5% less), no overlap | 3 lanes |
| 3 into 2, centre side | 2,690 (28% less) | 3,104 (17% less) | 2 lanes: 3,738 |
| 3 into 2, kerb side | 3,428, overlaps up to 26 m | 3,243 (13% less), no overlap | 2 lanes |
| 2 + 2 into 3, marked merge | 4,420 | 4,622 (14% less) | 3 lanes |
| Ramp 800 + main 2,600, acceleration lane | 3,358 | 3,356 | demand 3,400 |

Seed 1 alone (the test): 4 into 3 centre side 4,884 and kerb side 5,442 against 5,262. The spread between seeds is wide: plain 3 lanes runs from 5,226 to 5,604.

**Why it cost so much.** Traced lane by lane on seed 1 (vehicles counted where they crossed from the 4-lane road onto the 3-lane road, and every lane change with where it happened):

1. *Nobody left the ending lane on purpose.* A centre-side drop was not a needed change, only a zip at the end (`zipLeader`). Lane 3 carried 186 veh/h through the end; 666 veh/h changed into lane 2 within 20 m of the line, 31 cars moved from lane 2 into lane 3 there and 31 from lane 1 into lane 2 (MOBIL saw lane 3's own leader but not the cars zipping into it, so a nearly empty ending lane looked better), and each of those changes occupies two lanes for 2 s.
2. *Cars cut in at the joint.* Lanes 0 and 1, which do not end, fell from about 1,700 to about 1,450 veh/h each. Cars that had just zipped into lane 2 moved left (the keep-left bias) a few metres past the joint, and the follower still on the road before was not checked (`neighboursIn` sees only the vehicle's own road), so it braked hard. On the road after the drop there were 348 lane changes in 10 minutes against 175 on a plain road. With lane changing switched off the same drop carried 5,274 against 5,646 for plain 3 lanes.
3. *The zip itself.* Two lanes zipping into one carry about 1,500 veh/h at saturation in this model against about 1,890 for one lane, because the two queues stand side by side and each car must wait for the one ahead to pull a car's length clear before it can move (traced car by car). This is in line with what is seen on real roads (ADV-12 checked it, "The zip" below), so it was left alone: the merging lane alone loses about 20%, which is about 7% of three lanes.
4. *The kerb-side drop only looked better.* Its cars already left the ending lane early (ADV-09), but the needed change checked only the follower, not the changer's own braking. A car moving fast in the empty ending lane cut in just behind a queue and drove into it: overlaps of up to 19 m (4 into 3) and 26 m (3 into 2) at saturation. The same happened at a centre-side drop once it, too, made cars leave early (an 8 cm overlap on the 3-into-1 test, `lanes.test.ts`).

**What changed.** No new parameter and no value changed; three rules, all only on roads where lanes end or roads merge:

- **A centre-side lane drop is a needed change** (`neededLanes`, `onlyRoadOn` in `physics.ts`), as a kerb-side one already was (section 6): on a road whose only road on is narrower (the way back aside), the lanes past the top lane of the next road are taken out of the lanes a vehicle needs, not out of those it is allowed, so a car that cannot get across zips at the end as before. Not at a junction with more than one road out: there the lanes lead into turns and the arrows decide (ADV-03). Drivers move out of a lane that is signed as ending; at a busy drop many go to the end and zip, as here.
- **Leaving a lane that ends checks the changer's own braking** (`checkOwnBraking` in `evaluateLaneChange`): it moves across only if it would brake no harder than its safe limit behind its new leader, the rule BUG-30 gave taxis crossing for a stop, with the same limit (`b_safe` of the vehicle type, Kesting et al. 2007, rising to `urgentBSafe` near the line). This is what fixed the overlaps, and it costs some capacity: without it the figures were higher (centre 4 into 3: 5,464) but cars overlapped by up to 15 m. A weave change counts as leaving too.
- **A lane change just after such a joint checks the follower still on the road before** (`followerBefore` in `physics.ts`, `roadsBeforeDrops` in `merges.ts`): on a road that has a road in with more lanes, or that comes out of a marked merge, a vehicle with nobody behind it in the target lane on its own road looks for the nearest vehicle on the roads before that will enter that lane, and applies the usual safety test to it. Alone this took the centre-side 4 into 3 from 20% to 11% below plain 3 lanes. **The same fault is on every joint**, lane drop or not (it is why plain 3 lanes carried 5,262 on seed 1 with lane changing and 5,646 without, and why plain multi-lane roads still overlapped by up to about 1.8 m at a joint). Checking every joint would change every map with two or more lanes, which this task was not to do; it was left as a follow-up, and **BUG-31 did it** (below). ADV-10 also measured, with the check on every joint (seeds 1 to 3), plain 3 lanes 5,626 and 4 into 3 centre side 5,682; the first is what BUG-31 found (5,626), the second was not repeated (BUG-31: 4,826 on seeds 1 to 3).

**Against the published figure.** Queue discharge at a freeway bottleneck "can be 10% lower" than the flow before the queue formed (Cassidy and Bertini 1999, abstract, read 12 December 2026); other studies report from a few per cent to about 15% (Hall and Agyemang-Duah 1991, about 6%, and Chung, Rudjanakanoknad and Cassidy 2007 are quoted that way in later reviews; not read directly). The 4 into 3 drops cost 4.5% (kerb side) and 10.6% (centre side) after ADV-10, within that range. Since BUG-31 the plain road they are compared with carries more (below), so they cost 6.9% and 14.5%, at the top of that range. Two caveats: the plain road's figure is what the spawn point can feed (about 1,880 veh/h a lane, `entrySpeedFraction`), not the pre-queue maximum the studies use; and 3 into 2 (17% and 13%) and the 2 + 2 into 3 merge seam (14%) cost more, because the zipping lane is a bigger share of the road out. The seam of a merge stays a zip by design (section 5): which of the two seam lanes really ends is not on the map.

At Hospital Bend the M3's second lane ends 89 m after the merge (OpenStreetMap `merge_to_right`, into the N2's kerb lane). The study map gives that road 4 lanes, so 2 + 3 lanes meet 4 at the merge: the seam zip of section 4 is that same lane ending, 89 m earlier. The case study has the results.

### Every joint (BUG-31)

**The fault.** A long multi-lane road drawn as several pieces, the BUG-30 overlap test's road (1,400 m, 4 lanes, 80 km/h, 2,600 veh/h, a taxi stop at 700 m) cut into six pieces of 100 to 400 m (`tests/sim/stops.test.ts`), 10 seeds of 10 minutes, the gap between neighbours measured along the whole road, joints included, a changing vehicle counted in both its lanes. Every seed overlapped. The worst overlap in lanes 0 to 3 was 19.1, 18.1, 19.8 and 14.1 m with the Cape Town mix, and 2.5, 4.5, 2.2 and 0.3 m with cars only. Most came from a vehicle that changed lane a few metres into a piece while the follower in its new lane was still on the piece before: `neighboursIn` sees only the vehicle's own road. With the mix the worst were heavy trucks, whose rear was still 10 to 15 m back over the joint when they changed. (BUG-30 reported up to about 7 m and 3.7 m by a narrower measure.) A few came from the mirror case: a vehicle changing lane just short of a joint, with a vehicle standing just past it in the lane it was leaving.

**What changed.** No parameter and no value changed.

- **ADV-10's check runs at every joint.** `roadsBeforeJoints` (it replaces `roadsBeforeDrops` in `merges.ts`) lists every road with two or more lanes and the roads into it, not only those that start where lanes end or roads merge. A road with one lane is left out, so a map where every road has one lane runs exactly as before (the golden snapshot and the bench digest `7add7ff8` are unchanged).
- **It is cheap.** `followerBefore` is asked only when the vehicle has nobody behind it in the target lane on its own road, and only as far back as the leader search looks ahead: 150 m (`lookAhead`) behind the vehicle's rear, so a vehicle more than about 150 m into its road does no extra work. For each road before it looks at the front vehicle or two of each lane.
- **A vehicle changing out of the lane that feeds the target lane counts too**, as it does on the vehicle's own road (`neighboursIn`).
- **The follower before counts for room and safety only, not for the incentive** (`followerBefore` in `mobil.ts`). Counting it in MOBIL's incentive term, as ADV-10 did, made cars swap lanes back and forth just past a junction on the two-junctions map (`tests/sim/mobil.test.ts`, "no flip-flopping": 26 quick returns in 164 changes, against 2 in 108 before): the follower there was a car on a side road held at the signal, braking for the light, so moving in front of it looked like a kindness, and which lane it would take on the lane gain (the emptiest) changed as the car moved. Counted for safety only: 95 changes, no quick return. This also applies on the roads ADV-10 checked; it moved the lane drop figures by under 2% (below).
- **A changing vehicle with nobody ahead in the lane it is leaving looks past the joint** for the vehicle it would meet there (`changingLeader` in `following.ts`, with `leaderAlongRoute`), and brakes for it if it is the tighter of its leaders (BUG-30's rule).

**After.** The same 10 seeds: no overlap. The worst gap in any lane was 1.2 m with the mix (two taxis standing at a stop) and 4.65 m with cars only. Also no overlap with the road cut into four, five or seven pieces, at up to 6,000 veh/h with the mix and 8,000 with cars only.

**What it changed**, on the plain roads of `tests/sim/merges.test.ts` and the merge maps of `tests/sim/mergeMaps.ts` (cars only, 5 minute warm-up, 10 minutes measured, mean of seeds 1 to 10, measured 12 December 2026 on `main` at `4d48079` and on this change):

| Case | Before (ADV-10) | After BUG-31 | Against |
|---|---|---|---|
| Plain 2 lanes | 3,738 | 3,741 | |
| Plain 3 lanes | 5,375 | 5,623 (+4.6%) | |
| Plain 4 lanes | 6,850 | 7,465 (+9.0%) | |
| 4 into 3, centre side | 4,803 (10.6% less) | 4,805 (14.5% less) | plain 3 lanes |
| 4 into 3, kerb side | 5,134 (4.5% less) | 5,233 (6.9% less) | plain 3 lanes |
| 3 into 2, centre side | 3,104 (17% less) | 3,047 (18.6% less) | plain 2 lanes |
| 3 into 2, kerb side | 3,243 (13% less) | 3,224 (13.8% less) | plain 2 lanes |
| 2 + 2 into 3, marked merge | 4,622 (14% less) | 4,588 (18.4% less) | plain 3 lanes |
| 2 + 2 into 4, marked merge | 7,043 (kerb road 48%) | 7,466 (kerb road 50%) | plain 4 lanes |
| Ramp 800 + main 2,600, acceleration lane | 3,356 (ramp 769) | 3,374 (ramp 775) | demand 3,400 |
| 600 m weave, VR 0.5 | 4,511 (every trip 19 to 32%) | 4,501 (20 to 31%) | HCM 4,800 |
| 300 m weave, VR 0.5 | 4,491 | 4,485 | |

Seed 1 alone (the tests): plain 3 lanes 5,640, 4 into 3 centre side 4,878 (13.5% less) and kerb side 5,742. The spread between seeds narrowed: plain 3 lanes now runs from 5,568 to 5,664 (5,226 to 5,604 before). Before the change the plain roads overlapped by up to 1.75 m (3 lanes) and the 2 + 2 into 3 merge by 2.5 m at some point in the 10 seeds; after it none of these cases overlaps.

**What it means.** The plain roads gained because cars no longer cut in at the joints between the three pieces they are drawn in; they now carry what their spawn point feeds, about 1,870 veh/h a lane (`entrySpeedFraction`), so their true capacity may be higher still. The lane drops and the merge into fewer lanes did not gain: the joint into the narrower road was already checked by ADV-10, and the zip limits them. The 2 + 2 into 4 merge, with no lane lost, gained as plain 4 lanes did. So each drop now costs more against the plain road: the centre-side 4 into 3 by 14.5%, at the top of the published range (a few per cent to about 15%, above), and 3 into 2 and the 2 + 2 into 3 merge seam (both about 18%) above it. ADV-10's test of the 4 into 3 drop now asks for within 16% of plain 3 lanes (it was 12%), with this as the reason. Why a zip of two saturated lanes costs this much in the model, against what is seen on real roads, was the open question; ADV-12 answered it (next).

### The zip (ADV-12)

Measured 16 December 2026 on `main` at `882bb75`. **No rule and no value changed**: the loss is the size that is measured on a real lane drop whose queue moves at the same speed. The figures of "Every joint (BUG-31)" were measured again and came out the same (10 seeds), and the thresholds in `tests/sim/merges.test.ts` stay: the 4 into 3 limit is still 16%.

**What holds the zip back.** Two lanes into one (centre side, 400 m of two lanes, then one; seed 1 unless said), where nothing else is going on: 1,498 veh/h over 10 seeds against 1,884 for one plain lane.

| Distance to the line | Mean speed | Mean acceleration |
|---|---|---|
| 200 to 40 m | 1.8 m/s (6.5 km/h), both lanes | 0 |
| 30 to 20 m | 3.8 m/s | 1.26 m/s squared |
| 20 to 10 m | 6.6 m/s | 1.41 |
| 10 to 0 m | 8.5 m/s | 1.40 |
| 100 m past the line | 17.3 m/s | 0.58 |

The queue stands two abreast up to the start of the 30 m zip zone, where the other lane's gap starts to count in full and the two lanes become one file. Nothing before or after that point limits the flow. A car reaches it at 2.2 m/s and can only pull away once the car beside it has drawn a length and a gap ahead, with the 1.5 m/s squared the car has, so cars pass it every 2.40 s, against 1.91 s on the plain lane. The candidates in the brief, one by one:

- **The alternation rule: no.** The 250 cars traced came from each lane in turn without one exception.
- **The following distance behind a car that has just zipped in: no.** At the 30 m point the gap to it is 4.5 m on average, where `s0 + T v` asks for 4.7 m. Nobody hangs back.
- **Projected gaps and lane changes: no.** With lane changing off the same road carries 1,500. The start-up reaction time makes no difference, as the queue never quite stops.
- **Where the zip happens: no.** With the zone at 10, 60 or 100 m, cars cross the line at 5.6, 12.9 or 15.8 m/s and the flow is 1,494 each time: the same crawl and the same pull-away, somewhere else.
- **Pulling away from a slow queue: yes.** With the car's acceleration `a` at 1.0, 1.5, 2.0 and 3.0 m/s squared the zip carries 1,230, 1,494, 1,716 and 2,010, while the plain lane stays at about 1,890. This is the bounded acceleration explanation of the capacity drop (Hattori and Wada 2025, after Jin 2017). It is one of four that Yuan (2016, section 1.3.3) lists; his own work puts more weight on drivers reacting more slowly as they leave a queue, which this model does not have.

So a drop that has no queue loses nothing, and the loss depends on how slow the queue is. The kerb-side 4 into 3 shows both: in the three seeds whose queue moved at 48 to 56 km/h it carried 5,742 to 5,802 (no loss against plain 3 lanes, 5,623), and in the other seven, at 16 to 24 km/h, 4,692 to 5,340.

**Against a real lane drop.** Yuan (2016, table 3.1 and figure 3.7) measured the discharge of a 4 to 3 lane drop (A4, The Hague) and an on-ramp (A12), three lanes downstream, against the speed in the queue: 5,220 veh/h at 6 to 7 km/h, 5,400 at 13 km/h, 5,700 to 6,000 at about 30 km/h. The line through the points is 5,000 + 29 times the speed in km/h. The thesis compares it with a handbook capacity of 6,300 veh/h for three lanes with 15% trucks, and calls the lowest end "almost a 25% capacity drop".

| Case (10 seeds, saturated) | Queue speed, 100 to 200 m back | Model against its plain road | The Dutch line at that speed against 6,300 |
|---|---|---|---|
| 4 into 3, kerb side | 29 km/h | 6.9% less | 7% less |
| 4 into 3, centre side | 17 km/h | 14.5% less | 13% less |
| 3 into 2, kerb side | 17 km/h | 13.8% less | 13% less |
| 2 + 2 into 3, marked merge | 15 km/h | 18.4% less | 14% less |
| 3 into 2, centre side | 12 km/h | 18.6% less | 15% less |
| 2 into 1, centre side | 6.5 km/h | 20.5% less | 18% less |

The model is within 4 to 5 points everywhere and within 2 on the case that is like for like (4 into 3). Two more checks: the Highway Capacity Manual 2000 gave an average of 1,600 passenger cars an hour a lane for short-term work zones, defined as the mean queue discharge (as reported by the Missouri study below), and a 2 to 1 closure in Missouri discharged 1,199 (narrow lanes, 25% trucks), so 1,498 cars for 2 into 1 is not low. And earlier studies of active bottlenecks found drops of 3 to 18% (Yuan 2016, section 1.3.1, listing eight of them).

**Caveats.** The plain road's figure is what the spawn point feeds, not a measured capacity, and the Dutch capacity is a handbook figure with trucks in it, so the two ratios are not the same thing. The line was fitted to three lanes; using it for one or two is an extrapolation.

**One guess sets the size, and it was not tuned.** Beyond the zip zone the other lane's gap is stretched by one metre for each metre of distance. Nothing published gives that figure. If it were 0.5, cars would start to open gaps earlier and 2 into 1 would carry 1,630, 3 into 2 3,513, 4 into 3 5,375 (centre side) and the 2 + 2 into 3 merge 4,970; at 0.25, 1,741, 3,628, 5,501 and 5,201 (10 seeds each). At 0.5 the 4 into 3 drop would cost 4.4%, about a third of what the A4 shows at such queue speeds, so there is no case for it. Someone with a count of a real zip and the speed of its queue could settle it.

**Overlaps.** Over the same 10 seeds (1 to 4 plain lanes, 2 into 1, 3 into 2, 3 into 1 and 4 into 3 on both sides, the merges and the ramp), no vehicle overlapped another in its lane or across a joint in line with it; the smallest gap was 1.2 m. One thing to know about the 2 + 2 into 3 seam: a car that changes into the seam lane in the last few metres does not look at the other road's seam lane, so it can reach the line beside a car that is just crossing from the other road, up to 3.9 m alongside. It then stops at the line until there is room (`routeVehicle`). It is not new and not fixed here.

Sources, read 16 December 2026: Yuan, K. (2016), *Capacity drop on freeways: traffic dynamics, theory and modeling*, TRAIL thesis, TU Delft, `https://pure.tudelft.nl/ws/files/9248781/thesis_Kai_Yuan.pdf` (chapters 1 to 3 and the conclusions of 5); Hattori and Wada, *A second order model of capacity drop at expressway lane-drop bottlenecks*, `https://arxiv.org/abs/2509.12636` (which also measured an 8% drop at a merge in Osaka; Jin 2017 is quoted from it, not read directly); Missouri work zone capacity report, June 2011, `https://www.intrans.iastate.edu/wp-content/uploads/2018/08/MO_WZcapacity_finalreport_June2011.pdf`.

### The weave is not a weave (ADV-11)

Found 16 December 2026 while tracing the Hospital Bend lane closure (`docs/case-studies/hospital-bend.md`, "After ADV-11"). **Described there, fixed by ADV-13 (section 13).**

- **At a split whose exits both turn less than 30°, the painted lanes do nothing.** `classifyTurn` calls both exits "through" (`throughAngleDegrees`), so a "left" arrow has no road to go to, `effectiveArrows` lets that lane make every movement, and `laneMaskFor` returns every lane for both exits. No vehicle needs a lane at the split, `weaveLanes` asks for nothing, and each exit's block is the whole road, so several lanes zip into each exit's last lane at the line. Freeway diverges are nearly always shallower than 30°, so this is the usual case, after a merge or not.
- **So the weave figures in this section do not measure a weave.** The test map's left exit turns 19.3°: every lane may take either exit. The 4,501 (600 m) and 4,485 veh/h (300 m) are what the zips at the split let through, and being within 15% of the HCM's 4,800 is a coincidence. The test stays, as a check that a merge and a split run together without starving a trip.
- **With the lanes enforced, the weave locks up.** Forcing the masks in a scratch copy (two kerb lanes to the left exit, two to the through exit), the 600 m weave served 2,000 to 3,000 veh/h in most seeds, 936 to 2,598 at 4,000, and at most about 560 at 5,000 and over. The front vehicles stand at the line side by side, each needing a lane the other holds. This is the same jam ADV-09 saw with the 45° exit and put down to the turn speed.

A fix needs both parts: exits told apart by their order round the junction (or by the arrows) when they are all "through", and a weave that does not block itself, for example by letting a vehicle take the wrong exit lane or swap places at the line. The first changes every map with a shallow split and painted lanes.

## 11. Dashboard approaches

The roads into a merge count as approaches (`MetricsCollector.sync`, `mergeRoads`), as the roads into a give-way junction did, so their queue, delay and served flow still show. Only maps with a merge are affected.

## 12. What changes in the guide

Page 4 (junctions: the merge setting), page 12 (lanes: up to 6, lanes joining side by side, where a lane ends, weaving), page 8 (file format, version 15), page 9 (how it works), page 10 (limits: merges are no longer a limit; gradients, weaving lane choice and the 1,000 m are), What's new, and the Hospital Bend case study.

## 13. Painted lanes at a shallow split, and a weave that flows (ADV-13)

Written 22 December 2026 on `main` at `e593d70`. It fixes both parts of "The weave is not a weave (ADV-11)".

### 13.1 Which exit is which

`classifyTurn` still calls any turn under 30° "through", and routing, right of way, turn speeds and signal labels still use it. Only the lane table changes. `shallowExits` (`laneConnections.ts`) names the exits of a road when **its lanes are painted** (`Edge.laneArrows` is set), it has two or more legal exits, and **every** one is "through":

- The exits are put in order from left to right.
- If the lanes carry as many kinds of arrow as there are exits, they pair up in that order. `left|left|through|through` at a fork means the two kerb lanes take the left exit, even where the left exit is the straighter one, and `through|right` or `left|right` work the same way.
- Otherwise the straightest exit is "through", and the others are left or right of it.

A road nobody painted keeps the old rule, any lane to any exit: there is no paint to obey, and the usual arrows (one lane left, the rest through) would be a guess about most freeways. A road painted exactly like the usual arrows is stored as unpainted, so it counts as one too.

### 13.2 Why the weave locked up

With the lanes enforced alone, 600 m of weave at 4,000 veh/h served 1,777 on average (468 to 4,320 over 10 seeds) and at 6,000 served 316. Two cars side by side at the line, each needing the other's lane, can never both move: neither can go forward, and neither can reverse. So the fix has to come before they stand side by side.

### 13.3 Making room

On the roads that lead to such a split (`MergeTable.yields`: back from the split through roads with one way on, up to `weaveReach`), `yieldForWeave` in `physics.ts` adds one rule. **Where a vehicle needs the lane another is in, the one behind follows the one ahead as if they shared a lane.** It falls in behind to move over after it, or opens a gap to let it in. "Ahead" is the larger `progress`, then the lower lane, so the order is total and two vehicles never wait for each other. It is the zip of section 5 without a shared lane ahead, and:

- the gap includes the extra half length, of the vehicle that changes lane, that a lane change asks for (`mobil.ts`);
- it never asks for more than comfortable braking (`b`), so letting someone in is never an emergency stop;
- a vehicle lets in only those between it and its own leader. Further ahead is the leader's job;
- a vehicle in a lane it needs drives on past one that stands, if it is already too near to stop short of the place that one needs. Without this a 22 m truck at the line and the cars stopped beside it waited for each other for good: nobody can reverse to open the gap, so the next one behind has to make it.

**Each vehicle has its own place to start.** If every car asks at the same distance, they all swap at one spot, the two middle lanes become one file there, and the queue pulls away from a crawl as at any zip (ADV-12). In the prototype, asking 300 m out carried 2,652 on the 600 m weave, and spreading the starts nearly doubled it. They are spread evenly from 150 m before the line (`weaveZone`) back to the start of the section. The place comes from the vehicle's number, so no random number is drawn. The section runs from the first merge to the split, or is 400 m (`sortLength`) where no merge comes before the split.

Three smaller changes on the same roads:

- A needed change always checks the changer's own braking (`leaving`, the ADV-10 rule). On the last road before the split it did not, and cars cut in on each other by up to 4 m.
- On a road into a merge, a car whose lanes cannot be reached from there takes the lane that comes out nearest (`weaveLanes`), as signs before a merge ask drivers to. It was worth about 17% on a 300 m weave and little at 600 m.
- The lanes that serve each exit lead into it side by side (`splits`, section 7) with or without a merge before.

### 13.4 What was measured

`tests/sim/mergeMaps.ts`, half the traffic crossing, 5 minute warm-up, 10 minutes measured, seeds 1 to 10 unless said. "Mix" is the Cape Town typical mix.

| Weave | Offered | Served, mean (range) | Lanes enforced alone |
|---|---|---|---|
| 600 m, cars | 2,000 | 2,002 (1,782 to 2,172) | 1,936 |
| 600 m, cars | 3,000 | 3,019 (2,766 to 3,306) | |
| 600 m, cars | 4,000 | 4,051 (3,888 to 4,290) | 1,777 |
| 600 m, cars | 5,000 | 4,924 (4,764 to 5,094) | |
| 600 m, cars | 6,000 | 5,017 (4,878 to 5,262) | 316 |
| 600 m, cars | 8,000 | 5,032 (4,800 to 5,250) | |
| 600 m, cars, 8 seeds, one hour | 6,000 | 5,006 (4,927 to 5,153) | |
| 300 m, cars | 6,000 | 3,887 (3,738 to 4,110) | |
| 600 m, mix | 4,000 | 4,054 (3,876 to 4,314) | |
| 600 m, mix, 40 seeds | 6,000 | 4,267 (3,666 to 4,686) | |
| 600 m, mix, 8 seeds, one hour | 6,000 | 4,267 (4,146 to 4,457) | |

No run locked up, no vehicle left from a lane not painted for its exit, and none overlapped (smallest gap 1.2 m, checked every second).

**Against the Highway Capacity Manual.** Its limit for this weave is 2,400 / VR = 4,800 cars an hour. At 600 m the model is 5% above it, inside the 15% asked for. At 300 m it is 19% below: this limit of the manual does not depend on length, the model does, because a short section has less room to spread the swaps. With the mix's 8% trucks and buses counted as two cars each the manual gives about 4,440, and the model is 4% below.

**A painted shallow split with no merge** (four lanes into two and two, 4 seeds): 3,500 offered is served with a last road of 50, 300 or 600 m, and it saturates at 4,239 at 600 m, 4% below the 4,398 it carried when any lane took any exit.

**How much rests on the guesses.** `weaveZone`, `sortLength` and the even spread have no source. With `weaveZone` at 80, 150 and 300 m the 600 m weave saturates at 5,067, 4,953 and 4,611 (4 seeds, 5 minutes), so a capacity from the model is good to about 10%, not better, before asking whether real drivers behave this way.

**Superseded in part by ADV-14 below:** the saturated figures above are from before it.

**Not solved.** A 300 m weave with the mix carries 3,311 at 6,000 offered: long vehicles need long gaps and short sections do not have them. Whether real short weaves lose as much was not checked. A merge followed by a split with a steep exit (30 degrees or more) keeps the old rules, as this task was to leave such maps alone.

### 13.5 A waiting car no longer crawls (ADV-14)

Written 22 December 2026 on `main` at `6f797e3`. It explains why Hospital Bend with only the N2 loaded fell from 5,256 to 4,001 veh/h after ADV-13 (case study, "After ADV-14").

**The fault.** In `yieldForWeave` a car that needs the next lane follows the car ahead there. When that lane is faster, a car that has just passed is the nearest one ahead, a metre or two away, so the waiting car brakes at up to `b`, is passed by the next one, and brakes again. It ends at a crawl. Cars behind it in its own lane queue, and cars in the lane it wants pass a standing car too close to stop for, so the rule lets them drive on. Nothing lets it in.

**The fix.** A car more than `seekMinSpeed` (2 m/s) slower than the car it would follow does not brake for it, unless that car wants to swap with it. The gap then opens by itself, and the cars behind in that lane see a car nearly at their own speed and make room. No new setting.

**What it changes** (as 13.4; the 5,000 and lower rows of 13.4 did not change clearly):

| Weave | Offered | ADV-13 | ADV-14 |
|---|---|---|---|
| 600 m, cars | 6,000 | 5,017 (4,878 to 5,262) | 5,416 (5,160 to 5,664) |
| 600 m, cars | 8,000 | 5,032 (4,800 to 5,250) | 5,479 (5,280 to 5,616) |
| 600 m, cars, 8 seeds, one hour | 6,000 | 5,006 (4,927 to 5,153) | 5,440 (5,357 to 5,507) |
| 300 m, cars | 6,000 | 3,887 (3,738 to 4,110) | 4,346 (3,990 to 4,506) |
| 600 m, mix, 40 seeds | 6,000 | 4,267 (3,666 to 4,686) | 4,815 (4,458 to 5,208) |
| 600 m, mix, 8 seeds, one hour | 6,000 | 4,267 (4,146 to 4,457) | 4,734 (4,480 to 4,893) |
| 300 m, mix | 6,000 | 3,311 | 3,635 (3,396 to 3,858) |
| Four lanes into two and two, no merge, 600 m, 4 seeds | 6,000 | 4,239 | 4,725 (4,596 to 4,818) |

No run locked up and none overlapped (smallest gap 1.2 m).

**Against the Highway Capacity Manual** the 600 m weave is now 13% above it with cars (it was 5% above) and 8% above with the mix (it was 4% below). The 300 m weave is 9% below (it was 19%), and Hospital Bend 1% above (it was 13% below). The largest error is smaller, but the 600 m case is further out than it was, and single runs reach 18% above. The rule was not tuned to the manual. With `weaveZone` at 80 and 300 m the 600 m weave carries 5,540 and 5,051 (4 seeds).

**Two things looked at and left.** Cars start sorting for the split only on roads that begin within `weaveReach` of it, so at Hospital Bend on neither approach (they begin about 1,100 m before it). Measuring from the car's own front instead gave about 5% more at peak there (4,904 against 4,643, 6 seeds). And where nearly everyone takes the same exit, cars leave the other exit's lanes at once, even hundreds of metres early, and squeeze into the rest. Letting them stay longer jammed the mixed case, so it stays.
