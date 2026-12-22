# Hospital Bend case study (ADV-08)

**Illustrative. Not for publication.** Every flow in this study is an estimate built from one published figure. Nobody counted anything, nobody with local knowledge was asked, and the City was not contacted. Written on 12 December 2026; the lane closure was traced on 16 December 2026 (ADV-11), which found a fault in the model at the split. The fault was fixed and the study run again on 22 December 2026 (ADV-13), and once more the same day after a fault in the new weave was found and fixed (ADV-14).

**May the peak be quoted? Only as what the model says, never as a fact about the road.** "In the model, with assumed demand, about 4,700 vehicles an hour get through at peak, and closing a lane cuts that by about a fifth" is fair. The cars now weave as painted, and the capacity is close to the Highway Capacity Manual's. But how they make room for each other rests on guesses, and the demand is assumed. Do not quote queue lengths, travel times or either scenario as a forecast. See "After ADV-13" and "After ADV-14".

## The finding in short

This study was first written on 12 December 2026 and found the simulator was not ready for it: the model treated the bend, a freeway merge, like a side road giving way to a main road, so the M3 got about 1 of its 2,800 vehicles an hour through at peak. ADV-09 (the same day) added freeway merges, where carriageways join side by side and take turns, and the study was run again. This page now reports the second run, repeated after ADV-10 (also 12 December 2026) changed how cars leave a lane that ends and change lane just after a merge, and again after BUG-31 (the same day) made every lane change just past a joint between two roads check the car still on the road before. The first run's figures are kept in the section "Before ADV-09" at the end, and what ADV-10 and BUG-31 changed is in "After ADV-10" and "After BUG-31" below. ADV-11 explained those figures by a fault at the split, and ADV-13 fixed it (22 December 2026). ADV-14 fixed a fault that left cars crawling in the new weave. **The figures in the sections up to "The scenarios" are those of the run after ADV-14.** The sections from "After ADV-10" to "After ADV-13" describe the model as it was then.

With the merges marked and the lanes at the split obeyed:

- **Both roads are served.** At the study's peak the N2 line passes 2,654 vehicles an hour and the M3 line 1,670, where the M3 passed about 1 before ADV-09. Up to 4,000 an hour in all, both roads get everything they are offered, with a few seconds of delay at the merge.
- **The weave is what limits the bend.** About 4,700 vehicles an hour complete their trip at peak. That is about the Highway Capacity Manual's weaving capacity, about 4,600 vehicles an hour once trucks and buses are allowed for (below). It is far short of the published "more than 7,000 an hour", which suggests either that the 7,000 is not the inbound flow alone, or that fewer drivers cross over than this study assumes (both are unknowns, below).
- **10% less demand shortens the wait, not the bottleneck.** The mean journey drops by 79 s (95% range 58 to 100 s) and 394 fewer cars wait to enter, but throughput does not change clearly (-17 an hour, -129 to +94), because the bend is still over capacity.
- **One lane fewer now costs a lot.** Throughput falls by 909 an hour (826 to 992), about 19%, and the mean journey grows by 110 s (99 to 122). All of the loss is the N2's. Before ADV-13 the same closure cost nothing, because of the fault.

All of this stands on one published figure and assumed shares, so it is illustrative, as before. The free flow times and the merge below capacity rest on the least.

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
| Free flow travel time, N2 entry to Foreshore exit | 73.8 s (73.6 to 74.0, 120 veh/h, cars only) | 64.9 s (1,441 m at 80 km/h) | Slow by 14%, as before ADV-09. Not explained; the curve limits and starting at the entry are likely parts. |
| Free flow travel time, M3 entry to Gardens exit | 72.0 s (71.8 to 72.2) | 63.1 s (1,403 m at 80 km/h) | The same, slow by 14%. |
| Throughput at the 7,000 veh/h peak | 4,664 veh/h complete their trip (4,595 to 4,733) | Highway Capacity Manual weaving capacity for this weave: about 5,000 passenger cars an hour, about 4,600 vehicles with this mix (below) | 1% above, from a real weave since ADV-13. Closer than the guesses in the weave can justify, so read it as "about right". |
| Throughput at the 7,000 veh/h peak | 4,664 veh/h | More than 7,000 pass through at peak (published) | **Does not match**, and the HCM figure does not either: see below. |
| Who gets through at peak | N2 line 2,654 (2,612 to 2,697), M3 line 1,670 (1,618 to 1,722), ramp 334 | Lanes at the merge: the M3 has its kerb lane and half of the shared lane, the N2 half of it and two more, so 1.5 to 2.5 | The M3 gets 39% of what passes the merge, against 37.5% of the lanes and 42% of the demand. **Both roads served**, the M3 close to its share of the demand. |
| Carriageway capacity, one road at a time | N2 alone at 6,000 offered: 4,599 (3 lanes); M3 alone: 3,572 (2 lanes) | About 1,700 to 1,800 a lane for a freeway lane (not a figure from this study's sources) | Plausible for the M3, about 1,800 a lane. The N2 passes about 1,530 a lane, because its drivers must sort themselves between the two exits. It was 1,330 before ADV-14, which was a fault, see "After ADV-14". |
| A queue measure | At peak, the M3 approach holds 26 cars on average (56 at most) and the N2 30 (79 at most); 583 more wait to enter on the M3 and 627 on the N2 at the end of 35 minutes | No observed queue exists. Published descriptions are only that the M3 is seldom free flowing from 06:00 to 19:00 (a City notice about Newlands) and that the climb and full capacity slow inbound traffic (City, about the MyCiTi reroute). | **Cannot be compared.** The queue is on both roads, longer on the N2. |

**The weaving capacity.** Between the merge and the split, 868 m, M3 drivers bound for the Foreshore (1,680 an hour in the study's demand) cross N2 drivers bound for Gardens (1,540), plus 140 from the ramp: 3,360 of 7,000, a weaving ratio of 0.48. In the Highway Capacity Manual's weaving method, a weave where two lanes can be used to cross with one lane change has a capacity of 2,400 divided by the weaving ratio, here about 5,000 passenger cars an hour. Its other limit, from the lanes (c_IWL = c_IFL - 438.2(1 + VR)^1.6 + 0.0765 L_S + 119.8 N_WL a lane, with 2,200 a lane at 80 km/h and L_S = 2,848 ft), is about 7,300 for four lanes, so the weaving share is what binds. With 8% heavy vehicles (the mix's trucks and buses) counted as two cars each, 5,000 passenger cars is about 4,600 vehicles. The model passes 4,664. The formula is the legacy method (HCM 2010, as taught from Roess and others; read from lecture slides, not the manual), and HCM 7.1 (2025) revised it, so it was only ever a sanity check. Until ADV-13 the model did not weave at all, so its old agreement with the formula (4,820) said nothing.

**Why not 7,000?** Neither the model nor the HCM formula lets 7,000 vehicles an hour through this weave with this demand. Either the published figure counts both directions or a longer hour, or far fewer drivers cross than assumed here: the City's own figure of 3,000 weaving movements an hour was for before the upgrade, and the pre-selection scheme was built to cut it. With a weaving ratio of 0.3 the HCM's limit would be 8,000. The split of trips is the largest unknown after the 7,000 itself, and a count of where drivers enter and leave would settle it.

What matched: free flow time to within 14%, the M3's capacity, and the bend's capacity, close to the HCM weaving figure. What could not be checked: the published throughput (its meaning is unclear) and the queues (nothing observed).

**What a resident would need to measure to check a queue.** At 07:30, 08:00 and 08:30 on three weekday mornings, the time to drive from a fixed point on the inbound M3 (say the Newlands end of Rhodes Drive) and from a fixed point on the inbound N2 to the split at Hospital Bend, and the position of the back of the queue each time. Also a count of vehicles an hour passing the merge, by minute, and how many leave by each exit from each road. See pages 23 and 25 of the user guide.

## The merge tests

The study map with no ramp traffic, split 40 to 60 at the exits.

**Two roads at chosen flows (veh/h served at the merge):**

| N2 offered | M3 offered | N2 served | M3 served | M3 mean delay |
|---|---|---|---|---|
| 500 | 500 | 489 (465 to 512) | 491 (457 to 526) | 2 s |
| 1,000 | 500 | 998 (972 to 1,025) | 491 (457 to 526) | 2 s |
| 1,000 | 1,000 | 999 (972 to 1,025) | 977 (955 to 999) | 2 s |
| 1,500 | 1,000 | 1,498 (1,462 to 1,534) | 977 (955 to 999) | 2 s |
| 2,000 | 500 | 2,002 (1,969 to 2,036) | 492 (458 to 526) | 2 s |
| 500 | 2,000 | 488 (465 to 512) | 1,975 (1,947 to 2,004) | 3 s |
| 3,000 | 0 | 3,023 (2,996 to 3,051) | 0 | none |
| 0 | 3,000 | 0 | 2,956 (2,909 to 3,004) | 4 s |
| 6,000 | 0 | 4,599 (4,519 to 4,679) | 0 | none |
| 0 | 6,000 | 0 | 3,572 (3,562 to 3,582) | 5 s |

Below capacity each road gets what it is offered, whatever the other does: the opposite of the first run, where the M3 got 129 of 1,000 next to 1,500 on the N2 and waited 990 s.

**Demand sweep (the study's split, all entries scaled together):**

| Offered | Completing trips (veh/h) | N2 line | M3 line | Ramp line | Cars waiting at the end | Mean journey |
|---|---|---|---|---|---|---|
| 2,000 | 1,967 (1,935 to 2,000) | 1,099 | 778 | 93 | 0 | 77 s |
| 3,000 | 2,981 (2,947 to 3,016) | 1,661 | 1,176 | 146 | 0 | 80 s |
| 4,000 | 3,960 (3,916 to 4,005) | 2,202 | 1,574 | 196 | 0 | 85 s |
| 5,000 | 4,817 (4,737 to 4,896) | 2,736 | 1,891 | 239 | 25 | 120 s |
| 6,000 | 4,699 (4,632 to 4,766) | 2,740 | 1,705 | 289 | 610 | 313 s |
| 7,000 | 4,664 (4,595 to 4,733) | 2,654 | 1,670 | 334 | 1,210 | 444 s |

Up to 4,000 everything offered gets through, and at 5,000 nearly everything does. Above that the bend is at capacity, and the completing flow stays at about 4,700 while queues grow on both roads. It falls a little, from 4,817 to 4,664, as demand grows. The mean journey includes the wait to enter the map.

## The scenarios

**Not a forecast.** Both rest on the assumed demand and on the guesses in the weave ("After ADV-13"). What the model says about direction and rough size is below.

Both are stored in `examples/hospital-bend.json` and run in the app. Each was run with the same ten seeds as the base, so the differences are paired. The base is the 7,000 veh/h peak above.

| | Base | 10% less demand | One lane fewer |
|---|---|---|---|
| Completing trips (veh/h) | 4,664 (4,595 to 4,733) | 4,647; -17 (-129 to +94) | 3,755; **-909 (-992 to -826)** |
| N2 line (veh/h) | 2,654 | 2,647; -7 (-80 to +66) | 1,638; **-1,016 (-1,061 to -971)** |
| M3 line (veh/h) | 1,670 | 1,697; +27 (-45 to +98) | 1,778; **+108 (+39 to +176)** |
| Mean journey | 444 s | 365 s; **-79 s (-100 to -58)** | 555 s; **+110 s (+99 to +122)** |
| Mean delay at the approaches | 48.4 s | 47.4 s; -1.1 s (-3.4 to +1.3) | 59.6 s; **+11.2 s (+9.9 to +12.5)** |
| Waiting to enter at the end | 1,210 | 816; **-394 (-446 to -342)** | 1,737; **+528 (+482 to +573)** |
| Gridlock | none | none | none |

The N2 and M3 rows count cars crossing the merge lines during the 30 minutes; "completing trips" counts cars leaving the map. They do not add up to each other, because cars can be stored in the bend between the two. "After ADV-11" has the sum.

**10% less demand.** 6,300 an hour is still well over the bend's capacity in the model, so the bend passes about the same flow and the gain is in the queue: about 390 fewer cars waiting after 35 minutes and 79 s off the mean journey. In the model a 10% cut is not enough to clear the peak; a cut to somewhat under 5,000 would be.

**One lane fewer** (one lane off edge_39, edge_49 and edge_53, so 3, 4 and 4 lanes, with edge_53's arrows trimmed to 2 left and 2 through). Throughput falls by 909 an hour (826 to 992) and the mean journey grows by 110 s. The lane comes off the centre side of edge_39, where the N2's lanes are, so the N2 loses 1,016 an hour and the M3, which keeps its two kerb lanes, gains about 108. There are now fewer lanes to weave in, and the N2's drivers must also leave the lane that ends within the 89 m of edge_13. Before ADV-13 this closure cost nothing, for the reason in "After ADV-11". Where a real closure would be (which lane, coned how far back) would change who loses; the scenario is a sketch.

Both scenarios are what the brief asked for, but do not read either as an answer about the real road.

## Where the model can and cannot be trusted here

**Seems sensible:**
- Free flow times, within 14%.
- Both roads served at the merge in proportion to the lanes they have, at any flow.
- Drivers leave by the lanes painted for their exit, and the weave that causes limits the bend, at about the HCM figure.
- Which way the scenarios point: less traffic shortens the queue, and a closed lane costs throughput.
- No gridlock in any run.

**Not to be trusted:**
- The bend's capacity to better than 10 to 15%. Where drivers start to make room for each other is a guess (`docs/design/merges.md`, section 13).
- The demand: one published figure of unclear meaning and assumed shares. The capacity depends heavily on how many drivers cross, which nobody counted.
- Queue lengths, travel times at peak, and where exactly the queues form: nothing to compare with.
- Lane changing counts: 3.4 changes a car at peak, against 1.8 (N2 to Foreshore) and 0.9 (M3 to Gardens) in free flow.
- Anything to do with the climb: the model has no gradients, and the City names the climb as part of the problem.
- The M3's ending lane, modelled at the merge rather than 89 m later (edit 6).

## What the model would still need

1. **A real weave to compare with.** The lanes count and the weave flows since ADV-13, but where drivers start to make room is a guess. Counts or video of one real weave would replace it.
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
- `node scripts/hospital-bend-study.mjs trace 10` prints the kind of figures in "After ADV-11" (about five minutes), and `trace 10 7200` the same over two hours. It was not run again after ADV-13, so today it gives other numbers than that section.
- `node scripts/hospital-bend-study.mjs probe` is a quick look at one seed at several demand levels.

## Observations for the maintainers

- The first run found that a freeway merge could only be drawn as a give-way junction. ADV-09 added freeway merges (`docs/design/merges.md`); this run used them.
- The Rhodes Drive and Settlers Way approaches used to share a label; that was fixed (What's new, 12 December 2026).
- Still open: the free flow times are 14% slow on both routes, and peak lane changes look high.
- Fixed by ADV-13: at a split whose exits both turn less than 30°, painted lanes did nothing, and with the lanes enforced a busy weave locked up ("After ADV-11", "After ADV-13").

## After ADV-10

ADV-10 (12 December 2026, `docs/design/merges.md` section 10) made cars leave a lane that ends early where the road simply carries on, made that change check the changer's own braking, and made a lane change just after a merge or lane drop check the car still on the road before. On this map the first two rules apply where the ramp narrows from 2 lanes to 1 (edge_59 into edge_62) and, in the lane closure scenario, where edge_13 narrows from 4 to 3; edge_39 to edge_53 otherwise gain lanes and end none. The third applies on edge_13 (out of the merge at node_24), edge_49 (out of the merge at node_34) and, in the scenario, edge_39. Free flow times did not change. Before ADV-10, at the peak: 4,425 completing trips (4,379 to 4,471), N2 line 3,032, M3 line 1,518, 1,093 waiting to enter, mean journey 465 s, 3.6 lane changes a car; N2 alone 4,534 and M3 alone 3,161 at 6,000 offered; 10% less demand +14 (-34 to +62) completing trips and -81 s; one lane fewer -297 (-361 to -234) and +62 s.

## After BUG-31

BUG-31 (12 December 2026, `docs/design/merges.md` section 10, "Every joint") made every lane change just past a joint between two roads check the car still on the road before that will enter that lane (ADV-10 did this only out of a merge or a lane drop), and made a car changing lane just short of a joint brake for a car standing just past it in the lane it is leaving. On this map that adds the check on edge_39 (after edge_13, inside the weave), edge_53 (after edge_49, the last road before the split), the two exits after the split (edge_51 and edge_17) and edge_33; edge_13 and edge_49, out of the merges, already had it. Free flow times did not change. At the peak, completing trips rose by 4%, from 4,634 (4,588 to 4,681) to 4,820, and the M3 got a larger share: before BUG-31, N2 line 3,026, M3 line 1,666, 973 waiting to enter, mean journey 436 s, 2.9 lane changes a car; N2 alone 5,157 and M3 alone 3,567 at 6,000 offered; 10% less demand +66 (+10 to +123) completing trips and -83 s; one lane fewer +209 (+163 to +256) and -18 s.

## After ADV-11

**This section describes the model before ADV-13.** Its figures and its warning not to quote are kept as the record.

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

## After ADV-13

ADV-13 (22 December 2026, `docs/design/merges.md` section 13) made the painted lanes count at a split whose exits all turn less than 30°, and gave the model a weave that flows. On this map the two kerb lanes of edge_53 now lead only to Gardens and the other three only to the Foreshore, and from the merge to the split cars that need each other's lane make room.

| At the 7,000 peak | Before (BUG-31) | After ADV-13 |
|---|---|---|
| Completing trips (veh/h) | 4,820 (4,759 to 4,882) | 4,004 (3,904 to 4,103) |
| N2 line, M3 line | 2,855 and 1,996 | 2,205 and 1,469 |
| Waiting to enter at the end | 882 | 1,573 |
| Mean journey | 419 s | 541 s |
| Lane changes a car | 2.2 | 3.5 |
| 10% less demand, completing trips | +9 (-60 to +79) | -62 (-206 to +81) |
| One lane fewer, completing trips | +24 (-30 to +78) | -750 (-894 to -606) |

Free flow times and everything up to 4,000 an hour did not change clearly. None of the runs locked up: the ten seeds at peak passed between 3,774 and 4,160.

**May the peak be quoted?** As what the model says, with its assumptions, yes: about 4,000 vehicles an hour, and about a fifth less with a lane closed. As a figure for the real road, no. Two things stand between them. The demand and the share of drivers who cross are assumed, and they set the capacity. And the distance at which drivers start to make room (150 m before the line at the latest) is a guess: with 80 m and 300 m instead, short runs gave 4,071 and 4,092 against 3,810 (4 seeds, 5 minutes each), which is within the spread between seeds.

## After ADV-14

ADV-13 left one figure unexplained: with only the N2 loaded, at 6,000 offered, the bend passed 4,001 vehicles an hour where it had passed 5,256. This page guessed that Gardens drivers were crowding into the N2's own kerb lane. **That was wrong.** On the N2 approach the drivers for each exit were spread evenly over its three lanes. The jam was just past the merge, on edge_13 and edge_39, at 15 to 25 km/h, with free flow again by the middle of edge_49.

The cause was a fault in the rule for making room (`yieldForWeave`). A car that waits to move over follows the car ahead in the lane it wants. Where that lane was faster, each car that passed it became the new one to follow, a metre or two ahead, so it braked again and again down to a crawl and jammed its own lane behind it. The clearest case needs no crossing at all: with every N2 driver bound for the Foreshore, its kerb lane stood at 5 km/h beside a lane doing 20 to 25. With the rule switched off that case carried 5,193, against 3,563 with it.

Now such a car falls back no slower than 2 m/s below the lane it wants (`seekMinSpeed`, already the slowest a car looking for a gap goes), and lets that lane pull away.

| At the 7,000 peak | After ADV-13 | After ADV-14 |
|---|---|---|
| Completing trips (veh/h) | 4,004 (3,904 to 4,103) | 4,664 (4,595 to 4,733) |
| N2 line, M3 line | 2,205 and 1,469 | 2,654 and 1,670 |
| Waiting to enter at the end | 1,573 | 1,210 |
| Mean journey | 541 s | 444 s |
| 10% less demand, completing trips | -62 (-206 to +81) | -17 (-129 to +94) |
| One lane fewer, completing trips | -750 (-894 to -606) | -909 (-992 to -826) |
| N2 alone, 6,000 offered | 4,001 (3,889 to 4,113) | 4,599 (4,519 to 4,679) |

The rest of the gap to 5,256 was not traced further. That figure is from when nobody had to change lane for an exit, so some gap is expected.

The 2 m/s is a guess like the others in the weave. Short runs with 1 and 4 m/s gave 4,863 and 4,510 at peak against 4,643 (6 seeds, 20 minutes each).

**One limit remains.** If nearly every N2 driver were bound for the Foreshore, they would still leave the two kerb lanes at once and squeeze into the other two, over 600 m before the split. That case carries about 3,750, less than the road should. It does not arise with a mix of exits like the one assumed here.

**May the peak be quoted?** As before: as what the model says, about 4,700 vehicles an hour with assumed demand, and never as a figure for the real road. It has moved twice in one day as faults were found, which is a fair measure of how firmly to hold it.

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
