---
title: "Junctions and traffic lights"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "10 min read"
task: DOC-02
---

# Junctions and traffic lights

What happens where roads meet, and how to set up a traffic light (robot). A junction can be controlled in three ways, and which one you pick changes how cars behave.

| Junction type in the panel | What controls it |
|---|---|
| **None** | Nothing. The main road has priority and the side road gives way. <!-- verified: src/sim/junctions.ts:104 --> |
| **Traffic Light** | A set of phases that take turns. <!-- verified: src/sim/junctions.ts:105 --> |
| **4-Way Stop** | Every road stops, then cars take turns. <!-- verified: src/sim/junctions.ts:105 --> |

**Spawn/Exit Point** is the fourth type in the list. It is where cars enter and leave the map, not a way of controlling traffic. See [Building a network](03-building-a-network.md#trips).

## A junction with no sign or light

Leave **Type** on **None** and the app picks a main road for you. Cars on it do not stop. Cars on the side road wait for a gap and then go. <!-- verified: src/sim/junctions.ts:365 --> <!-- verified: src/sim/junctions.ts:424 -->

How the main road is chosen: of every pair of roads that carry traffic between them, the app takes the pair with the higher speed limit, and if the limits tie, the straighter pair. <!-- verified: src/sim/junctions.ts:287 --> To change which road is the main road, change a speed limit or move a junction so one road is straighter. You cannot mark a main road by hand.

A car on the side road needs a gap in the main road traffic of roughly 6 to 7 seconds to go straight on, a little less to turn left. Turning right across the main road needs a little more. These are values from the Highway Capacity Manual, mapped to driving on the left. They are indicative, not measured in South Africa. <!-- verified: src/sim/params.ts:55 --> <!-- verified: src/sim/params.ts:58 --> Where the main road is busy, the side road queue grows. This is what a "give way" does. <!-- verified: src/sim/physics.ts:809 -->

You can also put a sign at the end of one road. Select the road and set **Sign at the end** to **Stop** or **Give way**. The sign is drawn on the map beside the end of the road (a pink square for a stop, a yellow triangle for give way). A road with a sign gives way to every road at that junction that has none, even if the app would otherwise have picked it as the main road. <!-- verified: src/sim/junctions.ts:548 --> A car at a **Give way** sign slows and waits for a gap, but does not have to stop if the way is clear. A car at a **Stop** sign always comes to a halt at the line for a moment first, then waits for a gap in the same way. <!-- verified: src/sim/physics.ts:822 --> <!-- verified: src/sim/physics.ts:879 --> Signs from OpenStreetMap are set the same way. A sign has no effect at a traffic light or a 4-Way Stop. A roundabout imports as a ring of one-way roads. There are no roundabout rules yet, so cars joining the ring give way as at any other junction. <!-- verified: src/osm/convert.ts:425 --> See [Limits and known issues](10-limits-and-known-issues.md).

Try it: load the example **Merge**. Two one-way roads join into one, and its junction is marked **Roads join side by side**, so the two roads take turns and nobody gives way. <!-- verified: public/examples/index.json:40, public/examples/merge.json --> Untick **Roads join side by side** on that junction to see the difference: the north road becomes the main road, and cars from the south road wait for a gap in its traffic. With the 30 minute Fast run and run number 1, the merge moves about 1,500 vehicles an hour with almost no queue; unticked, it moves about 1,000, and nearly 300 cars are still waiting to enter at the end. <!-- verified: index.html#node-merge, src/sim/junctions.ts:489 --> See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges).

## A 4-way stop

Set **Type** to **4-Way Stop**. The junction shows a small pink-red square. <!-- verified: src/app/renderer.ts:440 --> It works with any number of roads, so a T-junction can be one. The name says "4-Way" and means "every road stops". <!-- verified: src/sim/junctions.ts:106 --> <!-- verified: src/sim/junctions.ts:466 -->

What cars do:

1. Each car stops at the line and holds for about 1 second. <!-- verified: src/sim/params.ts:71 -->
2. The car that stopped first goes first. <!-- verified: src/sim/junctions.ts:788 -->
3. If two cars stopped within about 1 second of each other, the car on the right goes first. <!-- verified: src/sim/params.ts:73 --> <!-- verified: src/sim/junctions.ts:791 -->
4. Cars whose paths do not cross can go together. <!-- verified: src/sim/junctions.ts:766 -->

A 4-way stop fits low traffic. With heavy traffic it holds up every road, because every car must come to a halt. Try it by changing the T-junction from the quick start and watching the queues. See also [Running a simulation](05-running-a-simulation.md).

## A traffic light

Set **Type** to **Traffic Light**. The panel shows **Light phases**. A [phase](glossary.md#phase) is one stretch of time when some roads have green and the rest wait. The lights run through all the phases in order, then start again. One full round is a [cycle](glossary.md#cycle). <!-- verified: src/app/ui/phases.ts:227 -->

You do not have to build the phases. Until you change something, the app builds a plan for you: it groups the roads by direction, with opposite roads together, and gives each group a phase. The panel says "Set automatically from the roads." <!-- verified: src/sim/signalPlan.ts:129 --> <!-- verified: src/app/ui/phases.ts:228 -->

### Read a phase

Each phase block shows:

- **A name.** For example "North" or "North-West/South-East". The name is the direction cars are heading when they reach the stop line. <!-- verified: src/sim/signalPlan.ts:104 -->
- **Green (s)**, **Amber (s)** and **All red (s)**. The green is 5 to 120 s. Amber is 1 to 10 s, with a default of 3. All red is 0 to 10 s, with a default of 2. <!-- verified: src/sim/validate.ts:28 --> <!-- verified: src/sim/validate.ts:29 --> <!-- verified: src/sim/validate.ts:30 --> <!-- verified: src/sim/signalPlan.ts:27 --> <!-- verified: src/sim/signalPlan.ts:28 -->
- **A list of movements** that have green. A movement is a road and the way it goes, such as "Heading North: right". <!-- verified: src/sim/signalPlan.ts:119 -->

Hover over a block and the roads that have green in it light up on the map. <!-- verified: src/app/ui/phases.ts:208 -->

Amber is the time the light stays amber after green. All red is a gap where every road is red, to let the junction clear. Together with the green they make up the phase's time. The sum over all phases is the cycle, which the panel states ("A cycle takes 52 s"). <!-- verified: src/app/ui/phases.ts:227 -->

### Change the greens

Click a **Green (s)** box, type a number and press Tab or click elsewhere. It saves at once. A number outside the allowed range is moved to the nearest allowed one, and a message says so. <!-- verified: src/sim/validate.ts:28 --> Changing a light while a run is going resets the run. <!-- verified: src/app/main.ts:131 -->

Lengthen the green of the busiest road and shorten the others, and watch **Worst approach** in the dashboard change. A longer green for one road is a longer wait for the rest. That trade-off is what signal timing is about.

### Rebuild the plan

- **Add a movement** gives a movement green in this phase. **Take out** removes it. **Move to** puts it in another phase. <!-- verified: src/app/ui/phases.ts:341 --> <!-- verified: src/app/ui/phases.ts:367 -->
- **Earlier** and **Later** change the order of the phases. **Remove** deletes a phase. **Add phase** makes a new one. <!-- verified: src/app/ui/phases.ts:246 --> <!-- verified: src/app/ui/phases.ts:391 -->
- **Use automatic plan** throws your plan away and goes back to the automatic one. <!-- verified: src/app/ui/phases.ts:395 -->
- **Starts this far into the cycle (s)** delays the light's start, so two lights near each other can be staggered. 0 to 300 s. <!-- verified: src/sim/validate.ts:31 --> <!-- verified: src/app/ui/phases.ts:437 -->

**A right-turn arrow.** Right turns usually cross the oncoming traffic, because we drive on the left. To give them their own phase, make a phase that holds only the right turns, take them out of the phase they were in, and put the new one before or after the through phase. While it shows, the oncoming traffic is red, so the turners do not wait for a gap. <!-- verified: src/sim/junctions.ts:107 --> See [Glossary: right-turn arrow](glossary.md#right-turn-arrow).

**What the panel warns about.** It warns when a movement is in no phase, since cars that need it would wait forever. It warns when a phase has no movements, so every road stays red. It warns when two movements in one phase cross each other and neither gives way, since cars would drive through each other. <!-- verified: src/sim/signalPlan.ts:538 --> <!-- verified: src/sim/signalPlan.ts:545 --> <!-- verified: src/sim/signalPlan.ts:579 --> A road you draw into a junction that already has your own plan has no green until you add its movements. <!-- verified: src/sim/signalPlan.ts:527 -->

### What a green light does not guarantee

A green does not clear the junction for everyone. A right turn on green still gives way to oncoming traffic that also has green. <!-- verified: src/sim/junctions.ts:107 --> A few waiting right turners may clear on amber and all red when the green ends. <!-- verified: src/sim/physics.ts:1109 -->

The model does not include pedestrians, so no time is kept for people to cross. A real light may need longer greens than the model shows. <!-- verified: src/app/ui/optimiseText.ts:11 --> See [Limits and known issues](10-limits-and-known-issues.md).

### Lights from OpenStreetMap

If you import roads, signals come in as lights. Real timings are not in the map data, so every imported light gets the same plan: 15 s of green per road, 3 s amber and 2 s all red. Check the ones that matter and set their plans. <!-- verified: src/sim/phaseGroups.ts:10 --> <!-- verified: src/sim/signalPlan.ts:27 --> Stop signs and give-way signs also come in, as signs on the roads that reach a junction, and a junction where every road has a stop sign becomes a 4-Way Stop. <!-- verified: src/osm/controls.ts, src/sim/junctions.ts:548 --> See [Importing from OpenStreetMap](14-importing-from-openstreetmap.md).

## Two junctions, one road

The example **Corridor with three lights** is a main road with three lights, 300 m apart, each crossed by a side road, on a 60 s cycle. <!-- verified: public/examples/index.json:26 --> Open it from **Example maps**, go to Simulation Mode and press **Start** at 20x.

**What to watch:**

- The dashboard names the **Worst approach**, such as "40.9 s: Light 1, from East", with the delay first. <!-- verified: src/app/ui/metricsText.ts:51 --> <!-- verified: public/examples/corridor.json:24 -->
- A queue at one light can back up towards the one before it. Each light has its own phases and its own queue, but the cars are the same cars.
- Cars leave one light in a bunch. If the next light shows red when the bunch arrives, they stop again. The **Stops per car** figure counts this.

**What to try:**

1. Select the second light. Find **Starts this far into the cycle (s)**. Type `10`. The light starts 10 s later in its cycle than the first. <!-- verified: src/app/ui/phases.ts:437 -->
2. Run again. Does **Stops per car** change?

One run is not proof. Two runs of the same map can differ by more than the change you made. To test an offset fairly, make a [scenario](glossary.md#scenario) and use **Compare scenarios**. See [Changing one thing at a time](29-changing-one-thing.md). To set offsets for a whole road at once, use **Green waves**. See [Actuated lights and green waves](15-actuated-lights-and-green-waves.md).

## Banned turns

Select a junction and look for **Banned turns**. A banned turn is one that no car may make here. Choose a turn in **Ban a turn**, and press **Allow** to let cars make it again. Cars find another way round if there is one. If there is none, the trip is flagged as having no route. <!-- verified: src/app/ui/bans.ts:49 --> <!-- verified: src/sim/bannedTurns.ts:1 -->

## Going deeper

- Lights that react to cars (actuated) and lights that work together (green waves): [Actuated lights and green waves](15-actuated-lights-and-green-waves.md). <!-- verified: src/app/ui/phases.ts:85 -->
- Lane arrows and lane groups, so some lanes get green and others do not: [Lanes and turn arrows](12-lanes-and-turn-arrows.md). <!-- verified: src/app/ui/phases.ts:151 -->
- Letting the simulator search for better green times: [Optimising signal timings](16-optimising-signal-timings.md).
- How the junction rules work, with the numbers: [How it works](09-how-it-works.md) and [Reference: numbers](07-reference-numbers.md).
