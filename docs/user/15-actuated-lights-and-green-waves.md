---
title: "Actuated lights and green waves"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "11 min read"
task: DOC-03
---

# Actuated lights and green waves

A traffic light (robot) can run on a clock, or it can watch the road and decide. This page shows how to switch a light to watch the road and how to start lights at different moments. It also shows how to make several lights work as a [green wave](glossary.md#green-wave), and how to read the time-space diagram.

Basic light plans are on [junctions and lights](04-junctions-and-lights.md). The rules behind this page are on [how the simulation works](09-how-it-works.md#traffic-lights). Read [what the numbers mean](11-what-the-numbers-mean.md) before you quote a result.

## Fixed-time or actuated

A **fixed-time** light gives each [phase](glossary.md#phase) the same green every cycle. An [actuated signal](glossary.md#actuated-signal) lets the cars set the length of each green.

Every light is fixed-time until you change it. <!-- verified: src/sim/signalPlan.ts:51 -->

1. In **Edit Mode**, select a junction that is a **Traffic Light**.
2. Under **How this light runs**, choose **Actuated (detectors)**. <!-- verified: src/app/ui/phases.ts:82 -->
3. Each phase now shows **Minimum green**, **Maximum green**, **Extension** and **Recall**, in place of **Green**. Amber and all-red stay.
4. Under **Detectors**, you can move the two detectors. A light that runs on detectors has no **Starts this far into the cycle** box. <!-- verified: src/sim/signals.ts:257 -->

Switching back to **Fixed time** brings back the greens you had.

## Detectors and how a green ends

A [detector](glossary.md#detector) is like a loop cut into the road. It is 4 m long and is occupied while any part of a car is over it. <!-- verified: src/sim/detectors.ts:10, src/sim/detectors.ts:29 -->
Each lane has two. One is 2 m before the stop line and one is 40 m back. You can move them: 1 to 20 m and 10 to 100 m. <!-- verified: src/sim/signalPlan.ts:37, src/sim/validate.ts:35, src/sim/detectors.ts:54 -->

| Setting | What it does | Range | Default |
|---|---|---|---|
| Minimum green | The green always lasts at least this long, even with nobody there. | 3 to 60 s | 7 s |
| Extension | The green can end once no car has been on a detector for this long. | 1 to 10 s | 3 s |
| Maximum green | The longest the green runs once another road is waiting. | 5 to 120 s | 40 s |
| Recall | None skips the phase when nobody is waiting. Minimum always calls it. Maximum calls it and holds it to its maximum. | None, Minimum, Maximum | None |

<!-- verified: src/sim/validate.ts:32, src/sim/validate.ts:34, src/sim/validate.ts:33, src/sim/signalPlan.ts:30, src/sim/signals.ts:331, src/sim/signals.ts:356 -->

The maximum is never below the minimum. <!-- verified: src/sim/signalPlan.ts:41 -->

A green ends like this:

1. It runs for the minimum green.
2. After that, it ends only if another phase is waiting. With nobody waiting anywhere, the green stays. <!-- verified: src/sim/signals.ts:355 -->
3. It then ends when the detectors have been empty for the extension. Traffic engineers call this a [gap-out](glossary.md#gap-out). <!-- verified: src/sim/signals.ts:356 -->
4. Or it ends when the maximum green has run, counted from when another phase started waiting, not from the start of the green. That is a "max-out". <!-- verified: src/sim/signals.ts:352, src/sim/signals.ts:357 -->

A phase with no cars waiting is skipped. A car seen on a detector while its phase is red calls that phase. The call is remembered until the phase next gets green. <!-- verified: src/sim/signals.ts:394, src/sim/signals.ts:312 -->
A phase only looks at the lanes it serves. <!-- verified: src/sim/signals.ts:308 -->

## Offsets

An [offset](glossary.md#offset) makes a fixed-time light start part-way into its cycle. Two lights near each other can then be staggered.

1. Select the light and find **Starts this far into the cycle (s)**.
2. Type a number from 0 to 300. <!-- verified: src/sim/validate.ts:31 -->

At the start of a run, the light is that many seconds into its cycle. An offset of 10 s means the first phase has already used 10 s of its green. <!-- verified: src/sim/signals.ts:255, src/sim/signals.ts:258 -->
An actuated light ignores the offset. <!-- verified: src/sim/signals.ts:257 -->

## Green waves

A green wave is a group of lights on one cycle. Each light starts its main-road green a little after the one before, by the time a car takes to drive between them. A bunch of cars leaving one light then meets green at the next.

The Green waves box works like this:

1. Press **Simulation Mode**. A green wave needs a road with at least two traffic lights. Otherwise the box says so. <!-- verified: src/app/ui/coordinationPanel.ts:129 -->
2. Under **From** and **To**, pick the two ends of the road. Press **Make a group along this route**. <!-- verified: src/app/ui/coordinationPanel.ts:184 -->
3. The lights on the shortest route join the group. They share one cycle, the longest cycle any of them ran, between 20 s and 180 s. All of them start together. <!-- verified: src/sim/coordination.ts:204, src/sim/coordination.ts:226, src/sim/validate.ts:37 -->
4. The box offers a cycle length from Webster's formula for the busiest light, such as "Use 40 s". It is a hint only: it ignores the other lights and the wave. <!-- verified: src/sim/coordination.ts:250, src/app/ui/coordinationPanel.ts:215 -->
5. Choose **Along the route** or **Against the route**, and a **Speed (% of limit)** from 30 to 120. Press **Suggest offsets**. <!-- verified: src/app/ui/coordinationPanel.ts:225, src/app/ui/coordinationPanel.ts:232 -->
6. The box reports the **green band**, in seconds. A platoon that leaves the first light inside the band meets green at every light. If the greens do not overlap it says "No green band". <!-- verified: src/app/ui/coordinationPanel.ts:463, src/sim/coordination.ts:304 -->
7. You can also type a start time for any light under **Green starts at (s)**, or pick which of its phases runs along the road.

Each light's offset is the time the head of a platoon takes to reach it from the first light, counted in the cycle. For each road that time is the road's length at the speed limit times your percentage, plus about 4.6 s to speed up from rest to 50 km/h and 2 s of start-up loss, because a platoon leaving a red light starts from standstill. On 300 m at 50 km/h that is about 28 s a road, not the 21.6 s a free-flowing car needs. (Before 12 December 2026 the app used the free-flow time, which came out 6 to 8 s short.) <!-- verified: src/sim/coordination.ts:86, src/sim/coordination.ts:96, src/sim/coordination.ts:331 -->
"Green starts at" is a time on the group's clock. It is not the same as the plan's **Starts this far into the cycle** box, which the group sets for you. <!-- verified: src/sim/coordination.ts:126 -->

A group is not a separate kind of light. **Apply to lights** writes an ordinary fixed plan into each member: the greens are scaled to fit the cycle and the offset is set. Every change you make in the box is applied at once. <!-- verified: src/sim/coordination.ts:15, src/sim/coordination.ts:106, src/app/ui/coordinationPanel.ts:396 -->
Deleting a group leaves the lights with the plans they have. <!-- verified: src/app/ui/coordinationPanel.ts:419 -->

Two warnings:

- An actuated light does not keep a group's cycle. If you press **Apply to lights**, the group makes it fixed-time again. We tested this. <!-- verified: src/sim/coordination.ts:112, src/sim/coordination.ts:165 -->
- One set of offsets suits one direction. Traffic going the other way gets whatever band is left. <!-- verified: src/sim/coordination.ts:289 -->

Inside a [scenario](glossary.md#scenario), the lights keep their own plans. Make and delete groups on the Base map. <!-- verified: src/app/ui/coordinationPanel.ts:136, src/app/ui/coordinationPanel.ts:143 -->

## The time-space diagram

Press **Time-space diagram** in the group box. It draws what the lights and cars did in a short run.

- **Distance** runs down the side. Each light is a row, named, with its distance along the route.
- **Time** runs along the bottom, in seconds.
- Each light is a bar of green, amber and red.
- Each blue line is a car. A line that runs straight through the green bars did not stop. A flat stretch is a car waiting.
- A dashed green line, shown for **Along the route**, is a car that left the first light as its green began and drove at the speed limit. <!-- verified: src/app/ui/coordinationPanel.ts:494 -->

<!-- TODO screenshot -->
![Time-space diagram of three lights with a green wave](img/15-time-space-diagram.png)

The diagram is drawn from a short run on a copy of your map, using the run number in the box. It leaves out the first 60 s, then draws four cycles, or 180 s if that is longer. <!-- verified: src/sim/timeSpace.ts:75, src/sim/timeSpace.ts:76, src/app/ui/coordinationPanel.ts:482 -->
An actuated light shows the greens it really gave. <!-- verified: src/sim/timeSpace.ts:11 -->
Cars are plotted every half second. <!-- verified: src/sim/timeSpace.ts:115 -->

Under the title, the diagram reports two averages of stops. One is for cars that drove the whole route in the group's direction, which is what a wave is for. The other is for every car that finished a trip, including those that joined or left by a side road. <!-- verified: src/sim/timeSpace.ts:43, src/sim/timeSpace.ts:46 -->
On a map where most cars turn off, the second figure may hardly move. One short run is noisy, so use **Compare scenarios** to decide.

## Worked example 1: an actuated light on two junctions

Use the two-junction test map from [page 12](12-lanes-and-turn-arrows.md#worked-example-two-junctions), with its trips halved. Junction A has the traffic light. Its automatic plan gives 15 s of green to each of two phases, a 40 s cycle. <!-- verified: src/sim/phaseGroups.ts:10, src/sim/signalPlan.ts:27, src/sim/signalPlan.ts:28 -->

1. In **Edit Mode**, make a scenario called "Actuated at Junction A".
2. Select Junction A and choose **Actuated (detectors)**. Keep the defaults of 7 s, 3 s and 40 s.
3. In **Simulation Mode**, tick the scenario in **Compare scenarios** and press **Run comparison** with 10 runs.

In our test:

| Measure | Fixed, 15 s greens | Actuated |
|---|---|---|
| Mean delay at junctions | 52.3 ± 9.3 s | 39.7 ± 8.7 s |
| Stops per car | 2.04 | 1.28 |
| Longest queue on any approach | 40.8 | 36.3 (no clear difference) |

The app said "Better" for the delay, by 12.6 s, with a 95% range of -18.6 to -6.6 s. But the fixed plan here is the untouched default of 15 s greens. A fixed plan with better timings would narrow the gap. Use the [optimiser](16-optimising-signal-timings.md) to find one before you claim actuation is better.

## Worked example 2: a green wave on three lights

Choose **Corridor with three lights** from the example list. It has a main road with three traffic lights 300 m apart, each crossed by a side road, on a 60 s cycle. The two-junction map has only one traffic light, so a wave needs this map instead.

1. In **Simulation Mode**, under **Green waves**, set **From** to **Main road west** and **To** to **Main road east**. The lists start with **Main road east**, so **From** opens on east and **To** on west, the wrong way round for this exercise: change both. Press **Make a group along this route**. The box says the three lights share a 60 s cycle and all start together.
2. Press **Time-space diagram**. This is your "before". In our test the 14 cars that drove the whole route stopped 2.57 times on average, and all cars 1.47 times.
3. Make a scenario called "Green wave". With it open, press **Suggest offsets**. The offsets became 0, 28.2 and 56.4 s, and the box reported a 25 s green band.
4. Open the diagram again. Now the 25 whole-route cars stopped 0.92 times on average, and all cars 0.53 times.
5. Tick the scenario in **Compare scenarios** and run 10 runs.

| Measure | Lights start together | Green wave |
|---|---|---|
| Mean delay at junctions | 34.9 ± 3.2 s | 17.5 ± 3.2 s |
| Journey time, with waiting to enter | 167.3 ± 7.6 s | 127.7 ± 7.6 s |
| Stops per car | 2.11 | 0.90 |
| Cars finishing their trip | 1,787 veh/h | 1,795 veh/h (no clear difference) |

The app gave "Better" for delay, by 17.3 s. The offsets in the first version of this page, 0, 21.6 and 43.2 s, were the free-flow drive time and gave only 12.4 s better, with 1.35 stops per car. The side roads and the cars that turn off the main road still wait, so the all-cars gain is smaller than the whole-route gain.

## What the simulator does not do

- Pedestrian time is not modelled, so there is no walk phase to protect. <!-- verified: AGENTS.md:348 -->
- Real controllers have more features than these three settings and two detectors. Real lights may differ from what you set up here.
- The optimiser handles fixed-time lights only. <!-- verified: AGENTS.md:348 -->
- The offsets are worked out from the speed limit times your percentage, with an allowance for starting from rest. The allowance is the same for every road, so it is only a good fit where the roads are about as long as on this map. Cars that drive slower than that miss the wave. Lower **Speed (% of limit)** if your cars drive slower. <!-- verified: src/sim/coordination.ts:331 -->
- Lights never fail. <!-- verified: src/sim/signals.ts:26 -->

See [limits and known issues](10-limits-and-known-issues.md#known-issues).

## Where to go next

- [Optimising signal timings](16-optimising-signal-timings.md)
- [Lanes, lane changing and turn arrows](12-lanes-and-turn-arrows.md)
- [Taxis, buses, trucks and stops](13-vehicle-types-and-stops.md)
