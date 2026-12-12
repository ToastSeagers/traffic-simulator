# Hospital Bend case study (ADV-08)

**Illustrative. Not for publication.** Every flow in this study is an estimate built from one published figure. Nobody counted anything, nobody with local knowledge was asked, and the City was not contacted. Written on 12 December 2026.

## The finding in short

The simulator is not ready to answer the question this study set out to answer. The question was how much 10% less morning traffic, or one inbound lane closed, changes travel time and queues through Hospital Bend.

The reason is one thing, and it is easy to see. The bend is a freeway merge, where two carriageways join side by side and drivers take turns. The simulator treats the same place like the junction of a main road and a side road. The side road gives way, and waits for a gap of about 6 seconds in the main stream. At freeway flows there are almost no such gaps. So one of the two roads (the M3 from the south) is starved, while the other (the N2 from the east) runs freely.

What the model does at the bend:

| Offered (veh/h) | N2 gets through | M3 gets through |
|---|---|---|
| 500 on each road | 489 | 497 |
| 1,000 N2 and 500 M3 | 998 | 329 |
| 1,500 N2 and 1,000 M3 | 1,498 | 129 |
| 3,850 N2 and 2,800 M3 (the study's peak split) | about 3,880 | about 1 |

A real merge of 1,500 and 1,000 vehicles an hour is well below the capacity of a five lane freeway and does not starve anyone. A result that says a lane closure or a 10% cut makes this much difference would mostly be telling us about this rule, not about Hospital Bend. So the two scenarios were set up and tested to run, but **their results are not reported**. The brief allows this outcome: a clear "the model is not ready for this" is a valid result.

The sections below give the network, the demand, the checks against what is published, the merge tests, and what the model would need.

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
| edge_13, edge_39, edge_49 | Hospital Bend, the merge and the bend, 89 m, 193 m and 362 m | 4 (OpenStreetMap: 5, 4, 5) | 80 |
| edge_53 | Hospital Bend, the approach to the split, 224 m | 4 (OpenStreetMap: 5) | 80 |
| edge_17, edge_33 | Philip Kgosana Drive exit, 132 m and 157 m | 2 | 80 |
| edge_51 | Nelson Mandela Boulevard exit, 341 m | 3 | 80 |
| edge_59, edge_62, edge_65 | A ramp from the south that joins the bend at node_34 | 2 then 1 | 80 |

The route from the N2 entry to the Foreshore exit is 1,441 m, and from the M3 entry to Gardens 1,403 m.

**Every manual edit** (each is in the build script):

1. Removed 34 of the 46 roads: the outbound carriageway (from the city), the Anzio Road and hospital link roads, Main Road in Observatory, and a loop at the north edge. This is a choice of scope, not a correction.
2. Renamed the five boundary points so they read as places (for example "Settlers Way (N2 from the east)").
3. Painted explicit turn arrows on edge_53, the approach to the split: the two kerb lanes go to the M3 exit, the other two to the N2 exit. OpenStreetMap tags five lanes there (two slight left, three through), but the model allows four at most, so the proportion is changed from 2 and 3 to 2 and 2.
4. Set the map view, and added the demand and the two scenarios (below).

Edits not made: lane counts, one-way directions and speed limits were checked only against OpenStreetMap, the Wikipedia article ("a freeway of five lanes in each direction") and the City's statement that an extra lane was built on the inbound N2. They agree with one another. There was no way to check them on the ground. The 80 km/h limit is in OpenStreetMap only (one way notes a sign as its source); no City source for it was found.

**One thing the model cannot hold.** Three sections are five lanes wide in OpenStreetMap. The app allows one to four lanes in each direction, and the importer cuts five to four. Where it applies, one lane in five is lost.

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

| Check | The model | Reference | Result |
|---|---|---|---|
| Free flow travel time, N2 entry to Foreshore exit | 73.7 s (95% range 73.5 to 73.9, 10 runs, 120 veh/h, cars only) | 64.9 s (1,441 m at 80 km/h) | Close but slow by 14%. Not explained; the curve limits and starting at the entry are likely parts. |
| Free flow travel time, M3 entry to Gardens exit | 72.0 s (71.8 to 72.2) | 63.1 s (1,403 m at 80 km/h) | The same, slow by 14%. |
| Throughput at the 7,000 veh/h peak | About 3,870 veh/h complete their trip (3,823 to 3,922, 10 runs, 30 minutes after 5) | More than 7,000 pass through at peak (published) | **Does not match.** The model passes 55% of the offered flow. The N2 alone passes its 3,850 and the M3 almost nothing (see the merge tests). |
| Carriageway capacity, one road at a time | N2 alone 4,800 veh/h (3 lanes); M3 alone 3,575 (2 lanes) | About 1,700 to 1,800 per lane is typical for a freeway lane (not a figure from this study's sources) | Each road alone is plausible, about 1,600 and 1,800 per lane. |
| A queue measure | M3 approach holds 65 cars (its whole 245 m, two lanes) and 1,550 more wait to enter at the end of 35 minutes; the N2 has none | No observed queue exists. Published descriptions are only that the M3 is seldom free flowing from 06:00 to 19:00 (a City notice about Newlands) and that the climb and full capacity slow inbound traffic (City, about the MyCiTi reroute). | **Cannot be compared.** The model's queue is on the wrong road for a reason that is the model's, not the freeway's. |

What matched: free flow time to within 14%, and each road's capacity on its own. What did not: the throughput at the peak, and where the queue forms.

**What a resident would need to measure to check a queue.** At 07:30, 08:00 and 08:30 on three weekday mornings, the time to drive from a fixed point on the inbound M3 (say the Newlands end of Rhodes Drive) and from a fixed point on the inbound N2 to the split at Hospital Bend, and the position of the back of the queue each time. Also a count of vehicles an hour passing the merge, by minute. See pages 23 and 25 of the user guide.

## The merge tests

All runs: the real simulation code, seeds 1 to 10, a 5 minute warm-up and 30 minutes measured, the same method as the app's comparison runs (`runSimulation` and the same seeds). Figures are the mean with the 95% range from `src/sim/stats.ts`. Tests used the study map with no ramp traffic, split 40 to 60 at the exits.

**Two roads at chosen flows (veh/h served at the merge):**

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

**Demand sweep (the study's split, all entries scaled together):**

| Offered | Completing trips (veh/h) | N2 line | M3 line | Ramp line | Cars waiting at the end |
|---|---|---|---|---|---|
| 2,000 | 1,442 (1,421 to 1,463) | 1,100 | 272 | 66 | 233 |
| 3,000 | 1,789 (1,765 to 1,813) | 1,660 | 95 | 35 | 567 |
| 4,000 | 2,248 (2,216 to 2,280) | 2,203 | 39 | 14 | 844 |
| 5,000 | 2,771 (2,743 to 2,799) | 2,764 | 11 | 4 | 1,121 |
| 6,000 | 3,331 (3,297 to 3,365) | 3,333 | 4 | 1 | 1,390 |
| 7,000 | 3,873 (3,823 to 3,922) | 3,880 | 1 | 0 | 1,650 |

"Completing trips" rises with offered flow only because the N2's own share rises. Even at 2,000 offered, a flow no freeway merge struggles with, the M3 line carries a third of what it was offered. The ramp suffers the same way (it joins as a side road at node_34).

## Scenarios: set up, not reported

`examples/hospital-bend.json` holds two scenarios, "10% less demand" (every trip at 90%) and "One inbound lane closed" (one lane off edge_39, edge_49 and edge_53, with edge_53's arrows trimmed to match). They load and run in the app (a test checks this: `tests/sim/hospitalBend.test.ts`).

They were **not run for results.** With the M3 starved the base peak is dominated by a rule that has nothing to do with the question. Ten seeds of a comparison would give narrow, confident ranges for a difference that is mostly the N2 carrying its own flow. The right order is to fix the merge, repeat the checks above, and only then compare the scenarios.

## Where the model can and cannot be trusted here

**Seems sensible, at moderate flow and on one road at a time:**
- Free flow times, within 14%.
- A single entry carrying about 1,600 to 1,800 vehicles an hour a lane.
- The split into two exits, with the two exits taking about 60 and 40 per cent as asked.
- No gridlock in any run (the model never locked up).

**Not to be trusted:**
- Anything about the M3 or the ramp as soon as the N2 is busy.
- Throughput through the bend at peak (55% of the published figure here).
- Queue lengths and where they form.
- Lane changing counts: 4.4 changes a car at the peak against 0.8 in free flow. Cars on the one road changing lane four times in 1.4 km seems a lot. No observed figure exists, so this is a doubt, not a finding.
- The five lanes. The cut to four lanes lowers capacity by itself.
- Weaving at the split. It looked fine at 3,000 vehicles an hour on one road, but it was never tested with both roads feeding it, because the merge never lets them.

## What the model would need

1. **A merge rule for roads of equal standing.** Two carriageways joining side by side should take turns (a zip), with no 6 second gap. For example a junction setting "merge as equals", or lane by lane joining.
2. **Lanes that join side by side.** Today lane 0 of each road leads into lane 0, and so on, so 3 lanes and 2 lanes squeeze into the first lanes of the road ahead and compete there. A 3 lane and 2 lane carriageway should become 5 lanes in a row.
3. **More than four lanes**, at least five.
4. **Ramp acceleration lanes**, so a ramp merges at speed into a gap in the adjacent lane.
5. **A gradient.** The City names the steep climb as part of the problem. The model has no slope, so loaded trucks and buses cannot slow the inbound flow.
6. **A reading of the published count.** The figure's direction, hour and year are needed before it is used as an inbound demand.

## What local knowledge and counts would improve it

- Which road gives way where, and where drivers really squeeze in: the order of the merge in practice.
- Counts at the N2 and M3 entries and at the two exits, and the vehicle mix (taxis and trucks), at 07:00 to 09:00.
- Travel times from a fixed point on each approach to the split, at several times in the peak.
- The extent of the queue on the M3 and N2 at fixed times.
- The current layout. The City ran roadworks along Hospital Bend in 2025 and the map data may be older or newer than the road.

## How to repeat this

From the repository root:

- `node scripts/hospital-bend-build.mjs` rebuilds the map from the saved import.
- `node scripts/hospital-bend-study.mjs validate 10`, `sweep 10`, `merge 10` and `queue 10` print the tables above (about a minute each at 10 seeds).
- `node scripts/hospital-bend-study.mjs probe` is a quick look at one seed at several demand levels.

## Observations for the maintainers

No simulation code was changed. These are findings, not fixed:

- The give-way rule at unmarked junctions makes the second arm of a freeway merge a side road. There is no way, in the map or in scenarios, to say that two roads merge as equals.
- The Rhodes Drive approach is labelled with the junction's name ("Hospital Bend / Rhodes Drive / Settlers Way, from South"), which is the same text for both roads that join there, so the two approaches look alike in the figures.

## Sources

All read on 12 December 2026.

- City of Cape Town statement on the R263 million Hospital Bend project (the page address in the brief, `https://westerncape.gov.za/news/citys-r263-million-hospital-bend-project-official-opened`, returned an error when fetched; the wording was read in a search result of the same page): the more than 7,000 vehicles an hour at peak, the 3,000 weaving movements an hour before the upgrade, the pre-selection scheme and the extra inbound N2 lane.
- Wikipedia, Hospital Bend, `https://en.wikipedia.org/wiki/Hospital_Bend`: how the N2 and M3 meet, and the five lane freeway. It gives no traffic volumes or speed limits.
- Wikipedia, M3 (Cape Town), `https://en.wikipedia.org/wiki/M3_(Cape_Town)`: listed in the brief, used only for the names of the roads.
- City of Cape Town consultation notice on the M3 in Newlands (seldom free flowing 06:00 to 19:00) and notice on the MyCiTi buses leaving the N2 climb at Hospital Bend, both from `capetown.gov.za` search results.
- OpenStreetMap contributors, via the Overpass service, under the ODbL (`https://www.openstreetmap.org/copyright`).
