# Hospital Bend case study (ADV-08)

**Illustrative. Not for publication.** Every flow in this study is an estimate built from one published figure. Nobody counted anything, nobody with local knowledge was asked, and the City was not contacted. Written on 12 December 2026; the lane closure was traced on 16 December 2026 (ADV-11), which found a fault in the model at the split.

**Do not quote the peak results or either scenario, not even as "what the model says".** At the split the model ignores the painted lanes, so nobody has to weave, and the limit it puts on the bend comes from that fault. See "After ADV-11".

## The finding in short

This study was first written on 12 December 2026 and found the simulator was not ready for it: the model treated the bend, a freeway merge, like a side road giving way to a main road, so the M3 got about 1 of its 2,800 vehicles an hour through at peak. ADV-09 (the same day) added freeway merges, where carriageways join side by side and take turns, and the study was run again. This page now reports the second run, repeated after ADV-10 (also 12 December 2026) changed how cars leave a lane that ends and change lane just after a merge, and again after BUG-31 (the same day) made every lane change just past a joint between two roads check the car still on the road before. The first run's figures are kept in the section "Before ADV-09" at the end, and what ADV-10 and BUG-31 changed is in "After ADV-10" and "After BUG-31" below. ADV-11 changed no figure; it explains them, in "After ADV-11".

With the merges marked:

- **Both roads are served.** At the study's peak the N2 line passes 2,855 vehicles an hour and the M3 line 1,996, where the M3 passed about 1 before. Below capacity both roads get everything they are offered, with a few seconds of delay at the merge.
- **The split is what limits the bend, for the wrong reason.** About 4,800 vehicles an hour complete their trip at peak. The model does not make anyone weave there: every lane may take either exit, and the limit is lanes zipping together at the split line (ADV-11). That it is within 5% of the Highway Capacity Manual's weaving capacity (about 4,600 vehicles an hour once trucks and buses are allowed for, below) is a coincidence. It is well short of the published "more than 7,000 an hour", which suggests either that the 7,000 is not the inbound flow alone, or that fewer drivers cross over than this study assumes (both are unknowns, below).
- **The two scenarios run, but cannot be quoted.** 10% less demand cuts the mean journey by 83 s (95% range 71 to 96 s) and leaves throughput where it was (9 vehicles an hour more, -60 to +79), because the bend is still over capacity. One lane fewer through the bend now makes no clear difference to throughput (24 vehicles an hour more, -30 to +78) or to the mean journey (-3 s, -14 to +8 s): the N2 loses 394 an hour and the M3 gains 116, and more cars wait to enter. Before BUG-31 the same scenario *raised* throughput by 209, and before ADV-10 it cut it by 297. ADV-11 found out why it costs nothing: the limit is at the split, the same with or without the lane, so the closure only moves the queue from the bend to the roads before it. A real bend with a real weave could behave quite differently.

All of this stands on one published figure and assumed shares, so it is illustrative, as before. What does not depend on the fault: the free flow times, and the merge below capacity.

## The question

For the morning inbound peak, how much does 10% less traffic shorten travel time and the queue through Hospital Bend, and what does closing one inbound lane cost?

"Inbound" means towards the city: the N2 (Settlers Way) from the east and the M3 (Rhodes Drive) from the south join and then split to Nelson Mandela Boulevard (the N2 to the Foreshore) and Philip Kgosana Drive (the M3 to Gardens).

## The area and the network

**Import.** The app's OpenStreetMap importer, on 12 December 2026, with Main roads only (motorways, trunk, primary and secondary roads and their slip roads). A first request for a 3.7 square kilometre view failed (the public service said it was busy), so the view was made smaller, 0.9 square kilometres around the hospital, and the second request worked. The raw result is saved in `examples/data/hospital-bend-osm-import.json`: 46 roads, 29 junctions, 20 boundary points. 61 speed limits came from the map and 20 were guessed. OpenStreetMap data, so it carries the credit "OpenStreetMap contributors" and the ODbL licence.

**What the study map keeps.** Only the inbound carriageway, 12 roads, written by `scripts/hospital-bend-build.mjs` into `examples/hospital-bend.json`:

| Road | What it is | Lanes in the map | Limit |
|---|---|---|---|
| edge_50 | Settlers Way, the N2 from the east, 232 m | 3 | 80 km/h |
| edge_44 | Rhodes Drive, the M3 from the south, 245 m | 2 | 80 |
| edge_13, edge_39, edge_49 | Hospital Bend, the merge and the bend, 89 m, 193 m and 362 m | 4, 4, 5 (OpenStreetMap: 5, 4, 5) | 80 |
| edge_53 | Hospital Bend, the approach to the split, 224 m | 5 | 80 |
| edge_17, edge_33 | Philip Kgosana Drive exit, 132 m and 157 m | 2 | 80 |
| edge_51 | Nelson Mandela Boulevard exit, 341 m | 3 | 80 |
| edge_59, edge_62, edge_65 | A ramp from the south that joins the bend at node_34 | 2 then 1 | 80 |

The route from the N2 entry to the Foreshore exit is 1,441 m, and from the M3 entry to Gardens 1,403 m.

**Every manual edit** (each is in the build script):

1. Removed 34 of the 46 roads: the outbound carriageway (from the city), the Anzio Road and hospital link roads, Main Road in Observatory, and a loop at the north edge. This is a choice of scope, not a correction.
2. Renamed the five boundary points so they read as places (for example "Settlers Way (N2 from the east)").
3. Painted explicit turn arrows on edge_53, the approach to the split, as OpenStreetMap tags them: the two kerb lanes go to the M3 exit, the other three to the N2 exit.
4. Took the lane counts from OpenStreetMap's `lanes` tag (the import was made when the app allowed four, so it stored four).
5. Marked the two merges (ADV-09): node_24, where Settlers Way (3 lanes) and Rhodes Drive (2 lanes) join, and node_34, where the ramp joins on the centre side. The app's importer now marks such junctions itself; this import is older.
6. Gave edge_13 four lanes, not OpenStreetMap's five. OpenStreetMap tags its second lane from the kerb `merge_to_right`: the M3's second lane ends 89 m after the merge by joining the N2's kerb lane. With four lanes, 2 plus 3 lanes meet 4 at the merge, and the model's merge lets exactly those two lanes take turns, 89 m earlier. The app has no way to say "this lane merges into the next one" mid-road, and for 89 m it was not worth adding.
7. Set the map view, and added the demand and the two scenarios (below).

Edits not made: lane counts, one-way directions and speed limits were checked only against OpenStreetMap, the Wikipedia article ("a freeway of five lanes in each direction") and the City's statement that an extra lane was built on the inbound N2. They agree with one another. There was no way to check them on the ground. The 80 km/h limit is in OpenStreetMap only (one way notes a sign as its source); no City source for it was found.

**Lanes.** Since ADV-09 the app allows up to six lanes each way, so the five-lane sections are five lanes, except edge_13 (edit 6).

**How the lanes join.** At node_24 the M3 turns 16° left onto the bend and the N2 2° right, so with traffic on the left the M3 takes the two kerb lanes and the N2 the other three. The Gardens exit leaves from the two kerb lanes. So M3 traffic to the Foreshore and N2 traffic to Gardens must cross each other between the merge and the split, 868 m: a weave.

## Demand and its assumptions

**The only published figure used.** A City of Cape Town statement on the opening of the R263 million upgrade estimates that more than seven thousand vehicles an hour pass through Hospital Bend at peak. The same statement says weaving movements, about 3,000 an hour before the upgrade, were the main cause of congestion, and that a pre-selection scheme and an extra inbound N2 lane were built to cut them. The statement does not say which direction, which hour or which year, and it was written at the opening of the project. I could not open the original page address in the brief (it returned an error), and found the same wording through a search result. Treat it as approximate.

**Assumptions, all mine, all labelled:**

| Assumption | Value | Reason |
|---|---|---|
| The 7,000 is the inbound flow in the morning peak | 7,000 veh/h | Most direct reading of "peak" in the morning. If it counts both directions, the inbound flow is lower. This is the largest unknown. |
| Split across entries | N2 55%, M3 40%, ramp 5% | By lanes: the N2 has 3 lanes and the M3 2 (60 to 40), with a small share given to the one lane ramp. No count supports it. |
| Split across exits | M3 (Gardens) 40%, N2 (Foreshore) 60% | By lanes at the split: two lanes to the M3, three to the N2. |
| Entries and exits are independent | Yes | No origin and destination data exists. |
| Vehicle mix | The app's "Cape Town typical": 80% cars, 12% minibus taxis, 1% buses, 4% light trucks, 3% heavy trucks | No source says otherwise. The app labels this mix a guess. |

The six trips (veh/h): N2 to Foreshore 2,310, N2 to Gardens 1,540, M3 to Foreshore 1,680, M3 to Gardens 1,120, ramp to Foreshore 210, ramp to Gardens 140. Total 7,000.

## Checking the model against what can be checked

All runs: the real simulation code, seeds 1 to 10, a 5 minute warm-up and 30 minutes measured (free flow: 2 minutes and 30), the same method as the app's comparison runs (`runSimulation` and the same seeds). Figures are the mean with the 95% range from `src/sim/stats.ts`.

| Check | The model | Reference | Result |
|---|---|---|---|
| Free flow travel time, N2 entry to Foreshore exit | 73.7 s (73.5 to 73.9, 120 veh/h, cars only) | 64.9 s (1,441 m at 80 km/h) | Slow by 14%, as before ADV-09. Not explained; the curve limits and starting at the entry are likely parts. |
| Free flow travel time, M3 entry to Gardens exit | 72.0 s (71.8 to 72.2) | 63.1 s (1,403 m at 80 km/h) | The same, slow by 14%. |
| Throughput at the 7,000 veh/h peak | 4,820 veh/h complete their trip (4,759 to 4,882) | Highway Capacity Manual weaving capacity for this weave: about 5,000 passenger cars an hour, about 4,600 vehicles with this mix (below) | Within 5%, **by coincidence** (ADV-11). |
| Throughput at the 7,000 veh/h peak | 4,820 veh/h | More than 7,000 pass through at peak (published) | **Does not match**, and the HCM figure does not either: see below. |
| Who gets through at peak | N2 line 2,855 (2,789 to 2,921), M3 line 1,996 (1,961 to 2,032), ramp 334 | Lanes at the merge: the M3 has its kerb lane and half of the shared lane, the N2 half of it and two more, so 1.5 to 2.5 | The M3 gets 41% of what passes the merge, against 37.5% of the lanes and 42% of the demand. **Both roads served**, the M3 close to its share of the demand (36% before BUG-31). |
| Carriageway capacity, one road at a time | N2 alone at 6,000 offered: 5,256 (3 lanes); M3 alone: 3,574 (2 lanes) | About 1,700 to 1,800 a lane for a freeway lane (not a figure from this study's sources) | Plausible, about 1,700 to 1,800 a lane with the weave downstream. |
| A queue measure | At peak, the M3 approach holds 19 cars on average (30 at most) and the N2 21 (57 at most); 396 more wait to enter on the M3 and 486 on the N2 at the end of 35 minutes | No observed queue exists. Published descriptions are only that the M3 is seldom free flowing from 06:00 to 19:00 (a City notice about Newlands) and that the climb and full capacity slow inbound traffic (City, about the MyCiTi reroute). | **Cannot be compared.** The queue is on both roads, a little longer on the N2 (before BUG-31 it was longer on the M3, which agreed better with the City's notice). |

**The weaving capacity.** Between the merge and the split, 868 m, M3 drivers bound for the Foreshore (1,680 an hour in the study's demand) cross N2 drivers bound for Gardens (1,540), plus 140 from the ramp: 3,360 of 7,000, a weaving ratio of 0.48. In the Highway Capacity Manual's weaving method, a weave where two lanes can be used to cross with one lane change has a capacity of 2,400 divided by the weaving ratio, here about 5,000 passenger cars an hour. Its other limit, from the lanes (c_IWL = c_IFL - 438.2(1 + VR)^1.6 + 0.0765 L_S + 119.8 N_WL a lane, with 2,200 a lane at 80 km/h and L_S = 2,848 ft), is about 7,300 for four lanes, so the weaving share is what binds. With 8% heavy vehicles (the mix's trucks and buses) counted as two cars each, 5,000 passenger cars is about 4,600 vehicles. The model passes 4,820. The formula is the legacy method (HCM 2010, as taught from Roess and others; read from lecture slides, not the manual), and HCM 7.1 (2025) revised it, so it was only ever a sanity check. ADV-11 then showed that the model's limit is not a weave at all, so the agreement says nothing about the model.

**Why not 7,000?** Neither the model nor the HCM formula lets 7,000 vehicles an hour through this weave with this demand. Either the published figure counts both directions or a longer hour, or far fewer drivers cross than assumed here: the City's own figure of 3,000 weaving movements an hour was for before the upgrade, and the pre-selection scheme was built to cut it. With a weaving ratio of 0.3 the HCM's limit would be 8,000. The split of trips is the largest unknown after the 7,000 itself, and a count of where drivers enter and leave would settle it.

What matched: free flow time to within 14%, and each road's capacity. The bend's capacity is close to the HCM weaving figure, but for the wrong reason. What could not be checked: the published throughput (its meaning is unclear) and the queues (nothing observed).

**What a resident would need to measure to check a queue.** At 07:30, 08:00 and 08:30 on three weekday mornings, the time to drive from a fixed point on the inbound M3 (say the Newlands end of Rhodes Drive) and from a fixed point on the inbound N2 to the split at Hospital Bend, and the position of the back of the queue each time. Also a count of vehicles an hour passing the merge, by minute, and how many leave by each exit from each road. See pages 23 and 25 of the user guide.

## The merge tests

The study map with no ramp traffic, split 40 to 60 at the exits.

**Two roads at chosen flows (veh/h served at the merge):**

| N2 offered | M3 offered | N2 served | M3 served | M3 mean delay |
|---|---|---|---|---|
| 500 | 500 | 489 (465 to 512) | 491 (457 to 526) | 2 s |
| 1,000 | 500 | 999 (972 to 1,025) | 491 (457 to 526) | 2 s |
| 1,000 | 1,000 | 998 (972 to 1,025) | 977 (955 to 999) | 2 s |
| 1,500 | 1,000 | 1,498 (1,462 to 1,534) | 977 (955 to 999) | 2 s |
| 2,000 | 500 | 2,002 (1,969 to 2,036) | 492 (458 to 526) | 2 s |
| 500 | 2,000 | 488 (465 to 512) | 1,975 (1,947 to 2,004) | 3 s |
| 3,000 | 0 | 3,024 (2,996 to 3,052) | 0 | none |
| 0 | 3,000 | 0 | 2,957 (2,909 to 3,004) | 4 s |
| 6,000 | 0 | 5,256 (5,213 to 5,298) | 0 | none |
| 0 | 6,000 | 0 | 3,574 (3,563 to 3,586) | 5 s |

Below capacity each road gets what it is offered, whatever the other does: the opposite of the first run, where the M3 got 129 of 1,000 next to 1,500 on the N2 and waited 990 s.

**Demand sweep (the study's split, all entries scaled together):**

| Offered | Completing trips (veh/h) | N2 line | M3 line | Ramp line | Cars waiting at the end | Mean journey |
|---|---|---|---|---|---|---|
| 2,000 | 1,966 (1,934 to 1,998) | 1,100 | 778 | 93 | 0 | 77 s |
| 3,000 | 2,981 (2,947 to 3,014) | 1,661 | 1,176 | 146 | 0 | 79 s |
| 4,000 | 3,964 (3,922 to 4,005) | 2,203 | 1,574 | 196 | 0 | 83 s |
| 5,000 | 4,771 (4,720 to 4,822) | 2,761 | 1,969 | 239 | 1 | 140 s |
| 6,000 | 4,846 (4,810 to 4,883) | 2,919 | 2,066 | 289 | 305 | 289 s |
| 7,000 | 4,820 (4,759 to 4,882) | 2,855 | 1,996 | 334 | 882 | 419 s |

Up to 4,000 everything offered gets through. Between 4,000 and 5,000 the bend reaches capacity, and above it the completing flow levels off at about 4,800, while queues grow on both roads. Past capacity the M3 keeps about 2,000 an hour and the N2 takes the rest, because the queue from the split reaches back to the merge, where the two roads take turns. The mean journey includes the wait to enter the map.

## The scenarios

**Not to be quoted**: both rest on the limit at the split, which comes from a model fault ("After ADV-11").

Both are stored in `examples/hospital-bend.json` and run in the app. Each was run with the same ten seeds as the base, so the differences are paired. The base is the 7,000 veh/h peak above.

| | Base | 10% less demand | One lane fewer |
|---|---|---|---|
| Completing trips (veh/h) | 4,820 (4,759 to 4,882) | 4,830; +9 (-60 to +79) | 4,844; +24 (-30 to +78) |
| N2 line (veh/h) | 2,855 | 2,867; +12 (-77 to +101) | 2,461; **-394 (-455 to -334)** |
| M3 line (veh/h) | 1,996 | 2,046; +49 (4 to 94) | 2,112; **+116 (+73 to +159)** |
| Mean journey | 419 s | 336 s; **-83 s (-96 to -71)** | 416 s; -3 s (-14 to +8) |
| Mean delay at the approaches | 44.3 s | 39.3 s; -5.0 s (-7.2 to -2.8) | 37.4 s; -6.9 s (-8.2 to -5.5) |
| Waiting to enter at the end | 882 | 486; -396 (-437 to -355) | 1,100; +218 (+200 to +236) |
| Gridlock | none | none | none |

The N2 and M3 rows count cars crossing the merge lines during the 30 minutes; "completing trips" counts cars leaving the map. They do not add up to each other, because cars can be stored in the bend between the two. "After ADV-11" has the sum.

**10% less demand.** 6,300 an hour is still well over the bend's capacity in the model, so the bend passes the same flow (9 more an hour, not a clear change) and the gain is in the queue: about 400 fewer cars waiting after 35 minutes and 83 s off the mean journey. In the model a 10% cut is not enough to clear the peak; a cut to about 4,000 would be.

**One lane fewer** (one lane off edge_39, edge_49 and edge_53, so 3, 4 and 4 lanes, with edge_53's arrows trimmed to 2 left and 2 through). In the model, throughput and the mean journey do not change clearly (+24 an hour, -30 to +78; -3 s, -14 to +8). The lane comes off the centre side of edge_39, where the N2's lanes are: the N2 loses 394 an hour and the M3, which keeps its two kerb lanes, gains 116, and 218 more cars wait to enter. Since ADV-10 the N2 drivers in the lane that ends move over before the end of edge_13 (89 m), which holds the N2 back before the bend. Before BUG-31 that gained 209 an hour (163 to 256) and 18 s; BUG-31 raised the base by 186 an hour (cars no longer cut in just past the joints), and the closure now only shifts flow from the N2 to the M3. Before ADV-10 cars in that lane went to its end and zipped, and the scenario cut throughput by 297 an hour (234 to 361) and added 62 s. A lane closure can help where it meters traffic into a bottleneck, but ADV-11 tested that and it is not what happens here. Where a real closure would be (which lane, coned how far back) would change who loses; the scenario is a sketch.

Both scenarios are what the brief asked for, but do not read either as an answer about the real road.

## Where the model can and cannot be trusted here

**Seems sensible:**
- Free flow times, within 14%.
- A single entry carrying about 1,700 to 1,800 vehicles an hour a lane.
- Both roads served at the merge in proportion to the lanes they have, at any flow.
- No gridlock in any run.

**Not to be trusted:**
- The bend's capacity, about 4,800 an hour, and so everything at peak: who gets through, the queues, and both scenarios. The model does not weave at the split ("After ADV-11").
- The demand: one published figure of unclear meaning and assumed shares. On a real road the capacity depends heavily on how many drivers cross; in the model, at present, it does not.
- Queue lengths and where exactly they form: nothing to compare with.
- Lane changing counts: 2.2 changes a car at peak (2.9 before BUG-31, 3.6 before ADV-10) against 1.8 (N2 to Foreshore) and 0.9 (M3 to Gardens) in free flow. None of them is forced by the weave (ADV-11): they are drivers looking for a faster lane.
- The lane closure scenario in particular: its sign changed with ADV-10, the gain went with BUG-31, and ADV-11 traced what is left to the fault at the split.
- Anything to do with the climb: the model has no gradients, and the City names the climb as part of the problem.
- The M3's ending lane, modelled at the merge rather than 89 m later (edit 6).

## What the model would still need

1. **Lanes that count at a shallow split, and a weave that flows.** Both parts are in "After ADV-11"; the first alone makes the bend lock up. Until then the peak cannot be studied here.
2. **A gradient.** The City names the steep climb as part of the problem. The model has no slope, so loaded trucks and buses cannot slow the inbound flow.
3. **A reading of the published count.** The figure's direction, hour and year are needed before it is used as an inbound demand.
4. **Counts of where drivers enter and leave**, because the weaving share sets the capacity.
5. **A lane that ends mid-road into the lane beside it** (OpenStreetMap's `merge_to_right`), if the exact place matters.

## What local knowledge and counts would improve it

- Where drivers really squeeze in at the merge, and whether the pre-selection signs work.
- Counts at the N2 and M3 entries and at the two exits, by entry and exit, and the vehicle mix (taxis and trucks), at 07:00 to 09:00.
- Travel times from a fixed point on each approach to the split, at several times in the peak.
- The extent of the queue on the M3 and N2 at fixed times.
- The current layout. The City ran roadworks along Hospital Bend in 2025 and the map data may be older or newer than the road.

## How to repeat this

From the repository root:

- `node scripts/hospital-bend-build.mjs` rebuilds the map from the saved import (then `npx prettier --write examples/hospital-bend.json`).
- `node scripts/hospital-bend-study.mjs validate 10`, `sweep 10`, `merge 10`, `queue 10` and `scenarios 10` print the tables above (each a minute or a few at 10 seeds).
- `node scripts/hospital-bend-study.mjs trace 10` prints the figures of "After ADV-11" (about five minutes), and `trace 10 7200` the same over two hours.
- `node scripts/hospital-bend-study.mjs probe` is a quick look at one seed at several demand levels.

## Observations for the maintainers

- The first run found that a freeway merge could only be drawn as a give-way junction. ADV-09 added freeway merges (`docs/design/merges.md`); this run used them.
- The Rhodes Drive and Settlers Way approaches used to share a label; that was fixed (What's new, 12 December 2026).
- Still open: the free flow times are 14% slow on both routes, and peak lane changes look high.
- Open since ADV-11: at a split whose exits both turn less than 30°, painted lanes do nothing, and with the lanes enforced a busy weave locks up ("After ADV-11").

## After ADV-10

ADV-10 (12 December 2026, `docs/design/merges.md` section 10) made cars leave a lane that ends early where the road simply carries on, made that change check the changer's own braking, and made a lane change just after a merge or lane drop check the car still on the road before. On this map the first two rules apply where the ramp narrows from 2 lanes to 1 (edge_59 into edge_62) and, in the lane closure scenario, where edge_13 narrows from 4 to 3; edge_39 to edge_53 otherwise gain lanes and end none. The third applies on edge_13 (out of the merge at node_24), edge_49 (out of the merge at node_34) and, in the scenario, edge_39. Free flow times did not change. Before ADV-10, at the peak: 4,425 completing trips (4,379 to 4,471), N2 line 3,032, M3 line 1,518, 1,093 waiting to enter, mean journey 465 s, 3.6 lane changes a car; N2 alone 4,534 and M3 alone 3,161 at 6,000 offered; 10% less demand +14 (-34 to +62) completing trips and -81 s; one lane fewer -297 (-361 to -234) and +62 s.

## After BUG-31

BUG-31 (12 December 2026, `docs/design/merges.md` section 10, "Every joint") made every lane change just past a joint between two roads check the car still on the road before that will enter that lane (ADV-10 did this only out of a merge or a lane drop), and made a car changing lane just short of a joint brake for a car standing just past it in the lane it is leaving. On this map that adds the check on edge_39 (after edge_13, inside the weave), edge_53 (after edge_49, the last road before the split), the two exits after the split (edge_51 and edge_17) and edge_33; edge_13 and edge_49, out of the merges, already had it. Free flow times did not change. At the peak, completing trips rose by 4%, from 4,634 (4,588 to 4,681) to 4,820, and the M3 got a larger share: before BUG-31, N2 line 3,026, M3 line 1,666, 973 waiting to enter, mean journey 436 s, 2.9 lane changes a car; N2 alone 5,157 and M3 alone 3,567 at 6,000 offered; 10% less demand +66 (+10 to +123) completing trips and -83 s; one lane fewer +209 (+163 to +256) and -18 s.

## After ADV-11

ADV-11 (16 December 2026) asked why closing a lane costs no throughput. **The answer: in the model the bend is limited at the split, at about 4,800 vehicles an hour, and that limit is the same with or without the lane. The limit itself is a fault in the model. So the scenario must not be quoted, and neither must the base it is compared with.** Nothing in the model was changed. Figures are over the same 10 seeds.

**What each figure counts.** The flows in the scenario table are counted in two places, with the bend (868 m) between them:

| Vehicles an hour, 30 minutes | Base | One lane fewer | Difference |
|---|---|---|---|
| Cross the N2 line | 2,855 | 2,461 | -394 |
| Cross the M3 line | 1,996 | 2,112 | +116 |
| Cross the ramp line | 334 | 334 | 0 |
| **Go into the bend** | 5,185 | 4,907 | **-278** |
| Stay there (the bend fills up, and a few on the exits) | 365 | 63 | -302 |
| **Complete their trip** | 4,820 | 4,844 | **+24** |

So the N2's -394 is mostly not lost trips. In the base the N2 pours cars into an empty bend at the start (3,713 an hour in the first five minutes measured), and they are still queueing there at the end; from the tenth minute on, the N2 line passes 2,500 to 2,630 in the base and 2,460 to 2,480 with the lane closed. Counted where they finish, by the road they came from, the differences do add up: N2 -140 (-210 to -69), M3 +128 (94 to 162), ramp +36 (30 to 42), in all +24. Over two hours the filling matters less: N2 line -132, M3 line +131, completing trips +47 (25 to 69), from 4,815 to 4,862.

**Where the queue stands.** In the base the whole bend is one queue, from the merge to the split, at 12 to 19 km/h, with about 345 cars in it; past the split the exits run free. With the lane closed the queue stands at the new narrowing, at the end of edge_13, and behind it on both approaches; the bend after it runs at 28 to 56 km/h with about 120 cars in it, and 218 more wait to enter the map. Three lanes at the narrowing pass about 4,580 an hour and the ramp adds 334, about what the split can take. So the closure moves the queue upstream and leaves the limit where it was.

**It is not metering.** If holding the N2 back helped the bend, doing so with all lanes open would help too. It does not:

| Case, 30 minutes | Completing trips (veh/h) | Against the base |
|---|---|---|
| Base | 4,820 | |
| One lane fewer (the scenario) | 4,844 | +24 (-30 to +78) |
| All lanes, N2 demand held to the 2,461 it passes with the closure | 4,833 | +13 (-48 to 75) |
| The same, and M3 demand held to 2,112 | 4,742 | -77 (-136 to -19) |
| Lane off edge_39 only (the narrowing) | 4,746 | -74 (-125 to -23) |
| Lane off edge_49 and edge_53 only (before the split) | 4,892 | +72 (-8 to 152) |
| Two lanes off edge_49 and edge_53 | 4,409 | -411 (-512 to -310) |
| Two lanes off edge_39 | 3,170 | -1,650 (-1,688 to -1,612) |

The two cases about 75 lower are still filling up: in their last 15 minutes they complete 4,790 to 4,900 an hour like the rest. One lane makes no difference wherever it is taken; only a second one makes the narrowing, or the road before the split, tighter than the split itself.

**The fault: at this split the painted lanes do nothing.** The model calls a turn of less than 30° "through" (`throughAngleDegrees`, `classifyTurn` in `src/sim/routing.ts`). The Gardens exit bends 9.7° left and the Foreshore exit 4.9° right, so both are "through". The "left" painted on the two kerb lanes of edge_53 then has no road to go to, and a lane left with no arrow that works may go anywhere (`effectiveArrows` in `src/sim/laneConnections.ts`). So all five lanes may take either exit, no car ever needs to change lane for its exit, and there is no weave. Instead four lanes lead into the second Gardens lane (lanes 2 to 5 of the bend) and three into the third Foreshore lane (lanes 3 to 5), and they take turns there at the line. That shared zip is the 4,800. It has five lanes feeding it in the base and four with the closure, and it passes the same.

**And a second one behind it.** In a scratch copy (not kept), the lanes were enforced as painted: Gardens from the two kerb lanes only, Foreshore from the others. The weave then locked up. At peak the bend completed about 290 trips an hour in the base and 280 with the closure, at about 4,150 offered it completed anything from 360 to 4,046 depending on the seed, and at 2,250 two seeds of ten began to jam. Cars for both exits reach the line in the wrong lanes and stand there side by side, each waiting for a lane the other is blocking. The four-lane weave of the model's own tests did the same from about 4,000 an hour. So correcting the arrows alone would make this study worse: the weave has to work first. That is a task of its own.

**What can be said.** With the model as it is, nothing about the bend at peak: not its capacity, not who gets through, and not what a lane closure or 10% less traffic would do. The free flow times, and the merge tests below capacity, do not rest on that limit. The two tests of one road alone at 6,000 offered may, in part.

## Before ADV-09

The first run of this study, on the same day, before merges existed. The bend's junction made the M3 give way to the N2 on a 6.2 s gap, there were at most four lanes, and edge_53 had 2 and 2 lanes to the exits. The scenarios were not run then. At peak about 3,870 vehicles an hour completed their trip (3,823 to 3,922), almost all from the N2.

**Two roads at chosen flows (veh/h served at the merge), before:**

| N2 offered | M3 offered | N2 served | M3 served | M3 mean delay |
|---|---|---|---|---|
| 500 | 500 | 489 (465 to 512) | 497 (462 to 532) | 23 s |
| 1,000 | 500 | 998 (972 to 1,025) | 329 (300 to 358) | 427 s |
| 1,000 | 1,000 | 998 (972 to 1,025) | 326 (297 to 355) | 581 s |
| 1,500 | 1,000 | 1,498 (1,462 to 1,533) | 129 (108 to 150) | 990 s |
| 2,000 | 500 | 2,002 (1,969 to 2,036) | 53 (43 to 64) | 933 s |
| 500 | 2,000 | 489 (465 to 512) | 822 (775 to 869) | 242 s |
| 3,000 | 0 | 3,024 (2,996 to 3,052) | 0 | none |
| 0 | 3,000 | 0 | 2,957 (2,908 to 3,005) | 4 s |

The N2 never loses anything. The M3 gets what is left over in the gaps. At 500 each, both roads pass. The M3's served flow at 1,000 offered by the N2 is close to the gap acceptance formula the app's own review calls cautious (`docs/review/core-18-gap-acceptance.md`: side roads pass 18 to 42% fewer cars than the HCM formula, and the critical gap is 6.2 s for a car merging from the side).

**Demand sweep, before:**

| Offered | Completing trips (veh/h) | N2 line | M3 line | Ramp line | Cars waiting at the end |
|---|---|---|---|---|---|
| 2,000 | 1,442 (1,421 to 1,463) | 1,100 | 272 | 66 | 233 |
| 3,000 | 1,789 (1,765 to 1,813) | 1,660 | 95 | 35 | 567 |
| 4,000 | 2,248 (2,216 to 2,280) | 2,203 | 39 | 14 | 844 |
| 5,000 | 2,771 (2,743 to 2,799) | 2,764 | 11 | 4 | 1,121 |
| 6,000 | 3,331 (3,297 to 3,365) | 3,333 | 4 | 1 | 1,390 |
| 7,000 | 3,873 (3,823 to 3,922) | 3,880 | 1 | 0 | 1,650 |

"Completing trips" rises with offered flow only because the N2's own share rises. Even at 2,000 offered, a flow no freeway merge struggles with, the M3 line carries a third of what it was offered. The ramp suffers the same way (it joins as a side road at node_34).

## Sources

All read on 12 December 2026.

- City of Cape Town statement on the R263 million Hospital Bend project (the page address in the brief, `https://westerncape.gov.za/news/citys-r263-million-hospital-bend-project-official-opened`, returned an error when fetched; the wording was read in a search result of the same page): the more than 7,000 vehicles an hour at peak, the 3,000 weaving movements an hour before the upgrade, the pre-selection scheme and the extra inbound N2 lane.
- Wikipedia, Hospital Bend, `https://en.wikipedia.org/wiki/Hospital_Bend`: how the N2 and M3 meet, and the five lane freeway. It gives no traffic volumes or speed limits.
- Wikipedia, M3 (Cape Town), `https://en.wikipedia.org/wiki/M3_(Cape_Town)`: listed in the brief, used only for the names of the roads.
- City of Cape Town consultation notice on the M3 in Newlands (seldom free flowing 06:00 to 19:00) and notice on the MyCiTi buses leaving the N2 climb at Hospital Bend, both from `capetown.gov.za` search results.
- OpenStreetMap contributors, via the Overpass service, under the ODbL (`https://www.openstreetmap.org/copyright`).
