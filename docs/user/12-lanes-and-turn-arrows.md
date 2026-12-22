---
title: "Lanes, lane changing and turn arrows"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-22
needs: []
time: "9 min read"
task: DOC-03
---

# Lanes, lane changing and turn arrows

A road can have one to six lanes in each direction. This page shows how to set the lanes and paint turn arrows on them. It also shows how to give green to some lanes only, and what that does to queues. You can try it on a map with two junctions.

A traffic light (robot) is the signal at a junction. Other pages explain the rules in detail: [how the simulation works](09-how-it-works.md#lanes-lane-changing-and-turn-arrows) and [every control](06-reference-controls.md).

## What a lane is here

Each lane is 3.5 m wide. A road has one to six lanes in each direction. <!-- verified: src/sim/lanes.ts:15, src/sim/lanes.ts:21 -->
Lane 1 is the [kerb lane](glossary.md#lane), on the left, because we drive on the left. The lanes are numbered towards the centre line. <!-- verified: src/sim/lanes.ts:6, src/app/ui/laneArrows.ts:13 -->

Each lane carries traffic on its own, so two lanes can carry up to about twice as much as one. In the model's own check, one queued lane leaves a 30 s green at about 1,680 vehicles per hour (veh/h). <!-- verified: docs/calibration.md:194 -->
That figure is a little below the 1,800 to 1,900 often quoted. See [limits](10-limits-and-known-issues.md#known-issues).

## Set the number of lanes

1. Press **Edit Mode**, then choose the **Select** tool.
2. Click a road. Its controls appear in the Selection panel.
3. Under **Lanes this way**, choose 1 to 6. On a two-way road, **Lanes the other way** sets the opposite direction. <!-- verified: index.html#edge-lanes, index.html#edge-lanes-back -->
4. Each change is one undo step.

You should see the road drawn wider, 3.5 m for each lane. Zoom in to see dashed lines between the lanes.

A road inside a [scenario](glossary.md#scenario) can have its own lane count. <!-- verified: src/sim/scenario.ts:93 -->

## Turn arrows

A [turn arrow](glossary.md#turn-arrow) says what a lane may do at the end of its road. There are three: Left, Through and Right. A lane can have more than one.

If you paint nothing, the simulator uses these arrows:

| Lanes on the road | Lane 1 (kerb) | Middle lanes | Right-hand lane |
|---|---|---|---|
| One lane | Everything | | |
| Two or more | Left or through | Through only | Through or right |

<!-- verified: src/sim/lanes.ts:103 -->

A U-turn counts as a right turn. A turn that is banned at the junction, or that has no road to go to, is taken off the arrows. A lane left with nothing may make every turn the junction has. <!-- verified: src/sim/lanes.ts:86, src/sim/laneConnections.ts:34, src/sim/laneConnections.ts:88, src/sim/laneConnections.ts:93 -->
Imported roads take their arrows from OpenStreetMap's turn-lane tags where there are some. <!-- verified: src/sim/lanes.ts:143 -->

### Paint your own arrows

1. Select a road with two or more lanes. The **Turn arrows** picker appears. <!-- verified: src/app/ui/laneArrows.ts:24 -->
2. Each lane has a row with **Left**, **Through** and **Right**. A lit button means the lane may make that turn.
3. Click a button to switch it. A lane must keep at least one arrow, or the panel says "A lane needs at least one arrow." <!-- verified: src/app/ui/laneArrows.ts:75 -->
4. **Use the usual arrows** puts the defaults back. <!-- verified: src/app/ui/laneArrows.ts:56 -->

What cars do with them:

- A new car picks a lane that suits its turn, and the one with the most room. <!-- verified: src/sim/physics.ts:512, src/sim/physics.ts:518 -->
- A car in a lane that cannot make its turn changes lane early. If it cannot get across, it waits at the line for a gap. It never turns from the wrong lane and it does not vanish. <!-- verified: src/sim/mobil.ts:216, src/sim/physics.ts:1396 -->
- Cars behind it wait too. A lane painted for a turn few cars make can cause a queue. <!-- verified: src/sim/physics.ts:1396 -->

## How cars change lanes

On a road with two or more lanes, each car looks at the lane next to it every 0.5 s. <!-- verified: src/sim/params.ts:205 -->
The rule is called [MOBIL](glossary.md#mobil). In plain words, a car moves over when all of these are true:

- there is a gap in the new lane, so the car that would be behind does not have to brake hard;
- the car would do better there, and it leaves a little room for others;
- it has not changed lane in the last 3 s.

<!-- verified: src/sim/mobil.ts:271, src/sim/mobil.ts:295, src/sim/params.ts:216 -->

A change takes about 2 s. The car is drawn sliding across, and it counts as a car in front for both lanes meanwhile. <!-- verified: src/sim/params.ts:218, src/sim/following.ts:148 -->
Cars keep left and pass on the right. A car does not pass on the left, unless the lane ahead is moving slowly. <!-- verified: src/sim/mobil.ts:234, src/sim/mobil.ts:133 -->
Nobody changes lane for a small gain when slower than 2 m/s. That stops cars hopping between queues. <!-- verified: src/sim/params.ts:229, src/sim/mobil.ts:249 -->
A car that must change to reach its turn does so one lane at a time. It accepts a tighter gap within 50 m of the line. <!-- verified: src/sim/mobil.ts:216, src/sim/params.ts:239 -->

Taxis are less polite than cars, and buses and trucks are more careful about what they ask of the car behind. <!-- verified: src/sim/vehicleTypes.ts:81, src/sim/vehicleTypes.ts:95, src/sim/vehicleTypes.ts:109 -->
After a run, the dashboard shows **Lane changes per car**, but only if some car changed lane. <!-- verified: src/app/ui/metricsText.ts:106 -->

## Where lanes drop

Where a road has more lanes than the next one, the extra lanes lead into the top lane of the next road. <!-- verified: src/sim/lanes.ts:54 -->
Where the road simply carries on with fewer lanes, a car in a lane that ends moves over early when there is a safe gap: one where neither it nor the car behind it in the new lane has to brake hard. <!-- verified: src/sim/physics.ts:709-721, src/sim/mobil.ts:280-285 -->
Cars that cannot get across take turns with the lane beside them near the line, like a zip. In heavy traffic most of them do. <!-- verified: src/sim/following.ts:224 -->
At a junction with more than one road out, the lanes lead into turns instead, and the turn arrows decide which lane a car needs (see [Turn arrows](#turn-arrows)). <!-- verified: src/sim/physics.ts:745-750 -->

## Freeway merges

On a freeway, roads join side by side and cars take turns. The simulator does this at a junction you mark as a merge. An unmarked junction still makes the minor road give way. <!-- verified: src/sim/junctions.ts:489 -->

### Mark a merge

1. Select a plain junction, type **None**, where two or more roads come in and one goes out. <!-- verified: src/sim/merges.ts:56-58 -->
2. Tick **Roads join side by side**. <!-- verified: index.html#node-merge, src/app/ui/inspector.ts:167-173 -->
3. If a note appears under the box, the junction cannot be a merge yet. The note says why and ends "Until then cars give way here." <!-- verified: index.html#node-merge-note, src/app/ui/inspector.ts:162 -->

At a merge nobody gives way. The roads in are laid side by side across the road out, kerb side first. With traffic on the left, the road that turns most to the left onto the road out takes the kerb lanes. <!-- verified: src/sim/merges.ts:75-96 -->

If the road out has fewer lanes than all the roads in together, the kerb-side road keeps its lanes and the other roads shift towards the kerb. The two lanes either side of the seam take turns into one lane. <!-- verified: src/sim/lanes.ts:111, src/sim/following.ts:332 -->

A merge needs exactly one road out. For a merge followed straight by a split, put a short road between them. <!-- verified: src/sim/merges.ts:71 -->

### Make an on-ramp with an acceleration lane

1. Draw the ramp and the main road so that both end at the same junction.
2. Draw the road out with one more lane than the main road. A one-lane ramp joining a two-lane main road gives a three-lane road out.
3. Tick **Roads join side by side** on the junction.
4. Select the road out. Set **Where a lane ends** to **Kerb side (end of an on-ramp)**. <!-- verified: index.html#edge-lane-drop, src/sim/lanes.ts:104-105 -->
5. Draw the next road with one lane fewer than the road out, so the kerb lane ends.

Cars in the ending lane move over without slowing down to look for a gap. They join the lane beside them in turn at speed. <!-- verified: src/sim/physics.ts:920-939 -->

### Weaving

On the roads after a merge, up to the next split (a junction with two or more roads out), cars look up to 1,000 m ahead for the lane they need there. They change lane early. <!-- verified: src/sim/params.ts:204, src/sim/physics.ts:758-764 --> At such a split, each exit's block of lanes leads into that exit side by side. <!-- verified: src/sim/lanes.ts:106-108 -->

**Paint the lanes at a freeway split.** Where every exit turns less than 30 degrees, as on most freeways, cars weave only if you set **Turn arrows** on the last road before the split. The arrows are then matched to the exits from left to right, so two **Left** lanes and two **Through** lanes at a fork mean the two kerb lanes take the left exit. Without painted arrows any lane may take any exit, nobody has to weave, and the capacity of the split means little. <!-- verified: src/sim/laneConnections.ts:44, tests/sim/connections.test.ts -->

Before such a painted split, cars make room for each other. Where one needs the lane another is in, the one behind falls back and follows the one ahead, so the change can happen before the split. A car waiting to move over keeps close to the speed of the lane it wants, so it does not hold up its own lane. Each car starts at its own point. How far back they start is a guess, not from a source. <!-- verified: src/sim/physics.ts:1236, src/sim/params.ts:211-213 --> See [limits and known issues](10-limits-and-known-issues.md).

### What to expect

These figures come from the model's own tests at 80 km/h, for 10 minutes after a 5 minute warm-up, with one seed unless it says 10 runs. They show the model works as described. They are not measurements of a real freeway. <!-- verified: tests/sim/merges.test.ts, docs/design/merges.md -->

- Two 2-lane roads into a 4-lane road, each bringing 1,500 veh/h: without the merge mark the kerb road got under 500 veh/h through, because it gave way. With the mark, both got over 90% of what they brought.
- Saturated, two lanes plus two lanes into four carried at least 90% of what a plain 4-lane road carries, and each road had 40 to 60% of it.
- Four lanes narrowing to three, saturated, carried about 15% less than a plain 3-lane road when the lane ends on the centre side and about 7% less on the kerb side, over 10 runs. The slower the queue at the drop, the less it lets through, because each car pulls away from a crawl. Measurements at a four-to-three drop and an on-ramp in the Netherlands give about 13% at the queue speed of the model's centre-side case and about 7% at that of the kerb-side case (Yuan 2016).
- Two plus two lanes into three carried about 18% less than a plain 3-lane road over 10 runs, because the two seam lanes take turns into one. That is a few per cent more than the Dutch figures suggest.
- An on-ramp of 800 veh/h with a kerb-side acceleration lane joined 2,600 veh/h on two lanes. Without the mark the ramp got under 400 veh/h. With it, over 85%.
- A 600 m four-lane road between a merge and a split with painted lanes, half the traffic crossing over, carried about 5,400 veh/h at saturation with cars only, over 10 runs. The Highway Capacity Manual's limit for it is 4,800. With the Cape Town mix it carried about 4,800. A 300 m weave carried about 4,300, less than the manual's figure, which does not depend on length.

A map with no merge marked, and no freeway split with painted lanes, gives exactly the same results as before. Imported motorway and trunk junctions are marked for you. See [importing from OpenStreetMap](14-importing-from-openstreetmap.md). <!-- verified: src/osm/index.ts:53-58 -->

## Green for chosen lanes

A [phase](glossary.md#phase) can give green to one movement for some lanes only. This is a [lane group](glossary.md#lane-group). The other lanes of that road see red for that movement.

1. Select a junction that is a **Traffic Light**.
2. In **Light phases**, find a movement that two or more lanes can make, such as "Heading West: straight on".
3. Under it you see **Green for** and a button for each lane. A lit button has green. <!-- verified: src/app/ui/phases.ts:152 -->
4. Click **Lane 2** to switch it off. The movement now reads "straight on, lane 1 only". <!-- verified: src/sim/laneGroups.ts:55, src/sim/laneGroups.ts:48 -->
5. At least one lane must stay lit. The panel says "Keep at least one lane with green for each movement." <!-- verified: src/sim/laneGroups.ts:73 -->

Only lanes whose arrows allow the turn are offered. <!-- verified: src/sim/laneGroups.ts:17 -->
Cars choose a lane that has green for their turn, so they all use the lit lanes. The panel says so. <!-- verified: src/sim/laneConnections.ts:142, src/app/ui/phases.ts:164 -->
If you later change the arrows so a lit lane can no longer make the turn, the light ignores that lane and the panel warns you. <!-- verified: src/sim/signals.ts:167 -->
On an [actuated](15-actuated-lights-and-green-waves.md) light, a phase only looks at the lanes it serves. <!-- verified: src/sim/detectors.ts:62, src/sim/signals.ts:308 -->

## Worked example: two junctions

The two-junction test map is `tests/fixtures/two-junctions.json` in the project's repository. Download it and use **Import**. It has a traffic light at Junction A and an uncontrolled junction at Junction B, joined by Main Rd. Every road has one lane.

Its trips are heavy, so the map jams. Halve them first. Select each spawn and exit point and type 72 veh/h in each trip box at the two Main Rd ends, 48 at A north and A south, and 36 at B north and B south. That is 1,560 veh/h in all. <!-- verified: tests/fixtures/two-junctions.json -->

1. In **Edit Mode**, press **New** in the Scenario box and name it "Two lanes on Main Rd".
2. Select each of the three Main Rd roads in turn. Set **Lanes this way** and **Lanes the other way** to 2. The scenario box lists "6 changes from the Base map".
3. In **Simulation Mode**, open **Compare scenarios**, tick the scenario, keep 10 runs and press **Run comparison**.

In our test, with run numbers 1 to 10 and a 30 minute run after a 5 minute warm-up, the results were:

| Measure | One lane | Two lanes |
|---|---|---|
| Mean delay at junctions | 52.3 s (runs 24.4 to 68.8) | 27.8 s (runs 16.4 to 47.8) |
| Stops per car | 2.04 | 1.15 |
| Cars not finished at the end | 98.6 | 64.0 |
| Cars finishing their trip | 1,464 veh/h | 1,523 veh/h |

The app gave "Better" for all four, with a 95% range of -31.9 to -17.2 s for the delay. These are one test on one map, so treat them as an illustration. Read [what the numbers mean](11-what-the-numbers-mean.md) before you quote any figure.

Throughput rose only 4%. This is probably because the map was not at capacity, so most cars waited less. Extra lanes should help most where queues fill the road.

Then try the arrows. Select the west road into Junction A, remove **Through** from lane 2 so it is a right-turn lane, and run again. Through traffic now has one lane only, so watch what happens to the queue. (We tested that the picker works. We did not measure the effect on delay.)

![Selection panel for a two-lane road, with the Turn arrows picker](img/12-turn-arrows-picker.webp)

## What the simulator does not do

- Up to six lanes each way, and no lane rules by vehicle type: no bus lanes and no use of the oncoming lane. <!-- verified: src/sim/lanes.ts:21 -->
- Heavy vehicles turn and clear junctions like cars. <!-- verified: AGENTS.md:250 -->
- Several lane-changing values are guesses, not measurements. <!-- verified: src/sim/params.ts:4, src/sim/params.ts:223, src/sim/params.ts:235 -->

See [limits and known issues](10-limits-and-known-issues.md#known-issues) for the full list.

## Where to go next

- [Taxis, buses, trucks and stops](13-vehicle-types-and-stops.md): a stopped taxi blocks a lane.
- [Actuated lights and green waves](15-actuated-lights-and-green-waves.md)
