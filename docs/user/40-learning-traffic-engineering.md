---
title: "Learning traffic engineering with the simulator"
audience: [student]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "30 min read"
task: DOC-16
---

# Learning traffic engineering with the simulator

You can learn a lot of traffic engineering by trying an idea and watching what happens. This page has eight short exercises. Each one takes a textbook idea, shows you how to test it in the simulator, and tells you what we got.

The exercises cover free-flow speed, how a queue leaves a green light, the capacity of an approach, delay against demand, Webster's cycle length, green waves, gap acceptance and lanes. Every exercise ends by saying how the simulator differs from the textbook formula, and where to read more.

You do not need to know the formulas first. Each exercise explains the one it uses. The page assumes you can load an example map, edit a number and press **Run now (fast)**. If not, start with the [quick start](01-quick-start.md) and [running a simulation](05-running-a-simulation.md).

On this page, "traffic light (robot)" means the signal at a junction. A "taxi" is a [minibus taxi](glossary.md#minibus-taxi), and none of the exercises use one.

## How to use this page

Every number below comes from a real run of version 0.5.0. We checked that the app's **Run now (fast)** button gives the same figures as the scripts we used to repeat each test many times. For two maps we ran both and the figures matched to the last digit. <!-- verified: src/sim/runner.ts:139 -->

- **Defaults.** Unless we say otherwise, a run has a 5 minute [warm-up](glossary.md#warm-up) and 30 minutes of measuring. These are the **Fast run** defaults. <!-- verified: index.html#fast-warmup, index.html#fast-duration -->
- **Averages.** The tables show the average of ten runs, run numbers 1 to 10. One run you do yourself with run number 1 will differ. Where it matters we show the spread (sd, the standard deviation) between runs, so you can see how far one run can stray. The [run number](glossary.md#seed) is the box under the speed buttons in Simulation Mode.
- **Several runs at once.** To average runs in the app, make a [scenario](glossary.md#scenario) that holds the changed setting and use **Compare scenarios**. It shows the average and a [95% range](glossary.md#95-range) for the Base map and the scenario. See [a fair comparison](30-fair-comparison.md).
- **Not a real street.** These are lessons about ideas, on toy maps. Read [what the numbers mean and do not mean](11-what-the-numbers-mean.md) before you quote any figure.

### Setup A: a crossing with two streams

Exercises 3, 4, 5 and 8 use one small map. Build it once.

1. Press **Edit Mode**. Open **Example maps**, choose **One crossing with a light** and press **Load**.
2. Choose the **Select** tool. Click the West arm. Under **Where do cars from here go?**, empty the boxes **To North arm** and **To South arm**. Type `500` in **To East arm**.
3. Click the North arm. Empty **To East arm** and **To West arm**. Type `500` in **To South arm**.
4. Click the East arm, then the South arm. Empty every box.

You now have two streams of 500 vehicles per hour (veh/h): west to east and north to south. An empty box means no cars. <!-- verified: src/app/ui/demand.ts:61 -->
The light has two [phases](glossary.md#phase), **East/West** and **North/South**. Each has 15 s of green, 3 s of [amber](glossary.md#amber) and 2 s of [all-red](glossary.md#all-red), so the [cycle length](glossary.md#cycle-length) is 40 s. <!-- verified: src/sim/phaseGroups.ts:10, src/sim/signalPlan.ts:27, src/sim/signalPlan.ts:28, src/sim/signalPlan.ts:129 -->

A check: **Run now (fast)** with run number 1 should give a mean delay of 38.9 s and a throughput of 1,000 veh/h. We got exactly that.

To change a green, select the traffic light in the middle. Type a new number in each **Green (s)** box. The allowed range is 5 to 120 s. <!-- verified: src/sim/validate.ts:28 -->

## Exercise 1: free-flow speed is not the speed limit

**The idea.** [Free-flow speed](glossary.md#free-flow-speed) is how fast drivers go when nothing is in their way. The speed limit is a rule. On a real road the two differ, and engineers often look at the [85th percentile speed](glossary.md#85th-percentile-speed): the speed that 85% of free-flowing drivers do not exceed. The FHWA Speed Concepts guide defines it this way and calls it the most common measure of operating speed.

**Set up.** Draw a straight road about 1 km long between two Spawn/Exit points. Make it one-way, or two-way and use only one direction. Select the road and set **Speed Limit (km/h)**. Select the first point and type `200` in the trip to the second. See [building a network](03-building-a-network.md).

**Do.** Run **Run now (fast)** with the limit at 30, 50, 60 and 80 km/h. Read **Average speed** and **Journey time, on the roads**.

**What to expect.** If drivers obeyed the limit exactly, the average speed would equal it.

**What we got** on a 1,000 m road, 200 veh/h:

| Speed limit | Average speed | Time on the road | Time at exactly the limit |
|---|---|---|---|
| 30 km/h | 28.8 km/h | 125.0 s | 120.0 s |
| 50 km/h | 48.1 km/h | 74.8 s | 72.0 s |
| 60 km/h | 57.6 km/h | 62.4 s | 60.0 s |
| 80 km/h | 76.5 km/h | 47.0 s | 45.0 s |

The average sits about 4% under the limit. Here the road is empty, so the loss is not queueing. It comes from the way cars enter. A car joins at no more than 80% of the limit and then speeds up. <!-- verified: src/sim/params.ts:99, src/sim/physics.ts:517 -->

In a separate test, we recorded every car as it passed the 700 m mark on the 60 km/h road. Speeds had a mean of 58.6 km/h and an sd of 4.5 km/h, ranging from 48 to 69 km/h. The 85th percentile was 63.5 km/h, about 6% above the limit. The app does not show this spread. We read it from the cars directly.

**How the simulator differs from the textbook.**

- Each driver has a personal speed factor. On average it is 1.0. About two thirds are within 8% of it, and none is below 0.8 or above 1.15. <!-- verified: src/sim/params.ts:138, src/sim/params.ts:139, src/sim/params.ts:140 -->
- A driver's wanted speed is the limit times that factor. <!-- verified: src/sim/vehicle.ts:31 -->
  So the only thing that sets free-flow speed here is the limit. On a real road it also depends on the road width, bends, friction and enforcement. If you measured a real 85th percentile speed, you cannot enter it directly. Change the limit to match it instead.
- The five limits you can type run from 10 to 120 km/h. <!-- verified: src/sim/validate.ts:26 -->

**Source.** FHWA, [Speed Concepts: Informational Guide, chapter 2](https://highways.dot.gov/safety/speed-management/speed-concepts-informational-guide/chapter-2-terminology-and-notation) (checked 12 December 2026).

## Exercise 2: how a queue leaves a green light

**The idea.** When a light turns green, the first car takes a moment to react and speed up. The next cars follow, one after another, with a shrinking gap. After a few cars the gap settles. That steady gap is the [saturation headway](glossary.md#headway). Dividing 3,600 s by it gives the [saturation flow](glossary.md#saturation-flow): the most cars per hour that one lane can pass while the light stays green. The time lost at the start is the [start-up lost time](glossary.md#start-up-lost-time).

Textbooks quote a saturation flow of about 1,800 to 1,900 cars per hour of green per lane. The FHWA Signal Timing Manual gives 1,900 as the ideal value, 1,800 as a planning value, and about 2 s as the usual start-up lost time.

**Set up.** None. The app has a test for this. Open **Open calibration**, find **Discharge rate check** and press **Measure discharge rate**. It builds a road in the background, with more cars waiting than one green can clear, and times the cars. <!-- verified: src/sim/discharge.ts:64, src/sim/discharge.ts:119, src/app/ui/calibrationPanel.ts:246 -->
The button uses a 30 s green. The check needs at least 5 cars to cross in a green, so it has one gap to time after the first 4, and that takes a green of about 15 s. Until 12 December 2026 a short green (we tried 15 s) made it show NaN, which means "not a number". Now it says the green is too short to measure and how long it needs to be. <!-- verified: src/sim/discharge.ts:70, src/app/ui/calibrationText.ts:239 -->

**What to expect.** About 1,800 veh/h per lane and about 2 s of lost time.

**What we got.** The app said **1,680 veh/h per lane**, measured over 7 greens of 30 s at 60 km/h: 2.14 s between cars from the fourth in the queue, and a start-up lost time of 1.9 s. <!-- verified: docs/calibration.md:194 -->

The app gives only the averages. To see each car, we ran the same test road in a script and noted when each car's front crossed the stop line, counted from the start of green, in 7 cycles:

| Car in the queue | Crosses at (s after green starts) | Gap since the car before (s) |
|---|---|---|
| 1 | 1.8 | 1.8 |
| 2 | 5.1 | 3.3 |
| 3 | 7.9 | 2.8 |
| 4 | 10.4 | 2.5 |
| 5 | 12.7 | 2.3 |
| 6 | 15.0 | 2.3 |
| 7 | 17.2 | 2.2 |
| 8 | 19.4 | 2.2 |
| 9 | 21.5 | 2.1 |
| 10 | 23.6 | 2.1 |
| 11 | 25.6 | 2.0 |
| 12 | 27.7 | 2.0 |
| 13 | 29.7 | 2.0 |

This is the curve in the textbooks: long gaps for the first cars, then a steady gap near 2 s. With a longer queue the gaps fall further, so a 60 s green gives 1,766 veh/h, because cars further back in a long queue move off faster. <!-- verified: docs/calibration.md:195 -->
With a 15 s green, 5 cars crossed during green and 1 more crossed during amber, so 6 cars per cycle.

You can check by eye. At 1x speed, watch a queue leave a green and count the cars. A stopwatch gives you the gap.

**How the simulator differs from the textbook.**

- The simulator's saturation flow is about 7% under Webster's 1,800. It does not read a number from a table. It comes out of the car-following rule (the [Intelligent Driver Model](glossary.md#intelligent-driver-model)), its time gap and acceleration, and a reaction delay of 0.3 s for a driver who has been stopped. <!-- verified: src/sim/params.ts:155, src/sim/physics.ts:553, docs/calibration.md:194 -->
- A driver who can stop at amber stops. One who cannot carries on. That decision uses a braking rate of 3.7 m/s squared, the figure the South African Road Traffic Signs Manual uses for yellow times. <!-- verified: src/sim/params.ts:149, src/sim/physics.ts:540 -->
- Heavy vehicles, turning traffic and a slope all cut real saturation flow. The test road has only cars going straight on.
- If your own counts show queues clearing faster or slower, see [calibration](28-calibration.md) for how to compare them with the model.

**Sources.** FHWA, [Traffic Signal Timing Manual (2008), chapter 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm), sections 3.3.1, 3.3.2 and 3.4.3 (checked 12 December 2026). The app's own check is documented in [calibration notes](https://github.com/ToastSeagers/traffic-simulator/blob/main/docs/calibration.md).

## Exercise 3: the capacity of an approach

**The idea.** A light only passes cars while it is green. So the [capacity](glossary.md#capacity) of one lane at a light is:

`capacity = s x g / C`

where `s` is the saturation flow, `g` the [effective green](glossary.md#effective-green) and `C` the cycle length. The effective green is the green you can really use, after the start-up loss and the use of the amber. The ratio of demand to capacity is the [degree of saturation](glossary.md#degree-of-saturation), also called the volume-to-capacity ratio. Above 1 the queue grows without end.

**Set up.** Setup A. Raise both trips to `1000` veh/h, so each approach has more cars than it can pass.

**Do.** Give both phases the same green, G, of 10, 15, 25 and 40 s. For each, press **Run now (fast)**. Half the **Throughput** is the cars passed per hour by one approach, because two streams share it.

**What to expect.** With the textbook values `s` = 1,800 and `g` = G, capacity per approach is 600, 675, 750 and 800 veh/h.

**What we got:**

| Green G | Cycle C | Cars passed per cycle | Passed per hour, per approach | Textbook, `s` = 1,800 | Textbook, `s` = 1,680 |
|---|---|---|---|---|---|
| 10 s | 30 s | 4.0 | 480 | 600 | 560 |
| 15 s | 40 s | 6.0 | 540 | 675 | 630 |
| 25 s | 60 s | 11.0 | 660 | 750 | 700 |
| 40 s | 90 s | 18.6 | 742 | 800 | 747 |

The 40 s green fits the formula, if you use the model's own saturation flow of 1,680. Short greens do not. At 15 s, 6 cars cross, and 6 cars at a 2.14 s gap is 12.9 s of effective green. So this model loses about 2 s of every short green. <!-- verified: docs/calibration.md:194 -->

**How the simulator differs from the textbook.**

- The textbook default says the start-up loss (about 2 s) is paid back by cars that use the amber. In this model, only the car or two that cannot stop use the amber. At a 15 s green it was one car. The payback is smaller, so short greens lose more. <!-- verified: src/sim/webster.ts:40, src/sim/physics.ts:540 -->
- The lesson: a short cycle wastes a larger share of its time. Exercise 5 uses that.

**Source.** FHWA, [Traffic Signal Timing Manual (2008), chapter 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm): equations 3-1 to 3-3, and section 3.3.5 on the v/c ratio (checked 12 December 2026).

## Exercise 4: why queues blow up near capacity

**The idea.** Delay does not grow in a straight line with demand. At low demand a car mostly waits for red. As the degree of saturation nears 1, the chance that a queue has not cleared by the next green rises fast. Past 1 the queue never clears. Engineers rate this as [level of service](glossary.md#level-of-service), from A to F, by delay. The FHWA gives: A up to 10 s, B up to 20 s, C up to 35 s, D up to 55 s, E up to 80 s, and F above 80 s.

A [queue](glossary.md#queue) in this simulator is a car under 1.4 m/s and within 7 m of the car ahead or the stop line. That is the app's own choice, not a standard. <!-- verified: src/sim/params.ts:250, src/sim/params.ts:252, src/sim/metrics.ts:530, src/sim/metrics.ts:537 -->

**Set up.** Setup A, with both greens at 15 s. Capacity from Exercise 3 is about 540 veh/h per approach.

**Do.** Set both trips to 100, 200, 300, 400, 450, 500, 550, 600, 650 and 700 veh/h. Press **Run now (fast)** each time. Read **Mean delay at junctions**, **Stops per car**, **Journey time, with waiting to enter**, and **Still waiting to enter at the end**.

**What to expect.** A flat start, a knee near 85% to 90% of capacity, then a climb.

**What we got:**

| Demand per approach | v/c (540) | Mean delay (sd) | Stops per car | Journey with waiting | Cars waiting at the end | Textbook delay |
|---|---|---|---|---|---|---|
| 100 | 0.19 | 9.1 s (0.8) | 0.41 | 30 s | 0 | 10.5 s |
| 200 | 0.37 | 10.9 s (0.7) | 0.46 | 32 s | 0 | 12.4 s |
| 300 | 0.56 | 13.2 s (1.3) | 0.51 | 35 s | 0 | 15.2 s |
| 400 | 0.74 | 18.3 s (3.1) | 0.67 | 40 s | 0 | 20.8 s |
| 450 | 0.83 | 23.6 s (4.3) | 0.83 | 46 s | 0 | 26.3 s |
| 500 | 0.93 | 39.5 s (14.1) | 1.33 | 63 s | 0 | 36.7 s |
| 550 | 1.02 | 67.5 s (17.0) | 2.24 | 102 s | 10 | 56.1 s |
| 600 | 1.11 | 93.8 s (13.2) | 3.09 | 169 s | 49 | 85.0 s |
| 650 | 1.20 | 105.7 s (7.4) | 3.46 | 238 s | 97 | 120.2 s |
| 700 | 1.30 | 110.4 s (3.4) | 3.60 | 303 s | 152 | 158.3 s |

Three things to notice.

1. **The knee.** Delay is level up to about 0.74, then climbs. By level of service it runs A, B, B, B, C, D, E, F, F, F. The textbook says 0.85 is where queues start to carry over from one cycle to the next. The sd, the spread between runs, grows with delay (0.7 s, then 14 s) so a single run near capacity tells you little.
2. **Delay stops rising, but the problem does not.** Past 650 veh/h, delay levels off near 110 s. The cars have not stopped suffering. The approach road holds only about 17 cars, so the extra cars wait outside the map. The journey time, and the count waiting to enter, keep rising. <!-- verified: src/sim/metrics.ts:425, src/sim/metrics.ts:426 -->
3. **A check you can do by arithmetic.** At 700 veh/h, 160 more cars arrive each hour per approach than can pass. Over 35 minutes, two approaches pile up about 190 cars. The app showed 152 waiting to enter, and cars on the map made up most of the rest.

**How the simulator differs from the textbook.**

- The last column is the Highway Capacity Manual form, the uniform delay plus the random delay, with the model's measured capacity (about 542 veh/h and an effective green of 12.9 s). It tracks the simulator to within about 3 to 5 s from 100 to 500 veh/h. Feed in the textbook capacity of 675 instead and it falls well short: 18.0 s at 500 veh/h, against 39.5 s here. Most of the gap is the capacity, not the formula. See Exercise 3.
- The formula for the oversaturated rows assumes a 15 minute period. These runs measure 30 minutes, so do not read those rows closely.
- **Delay is counted only on the last road before the line.** The clock starts when a car enters that road. A car waiting outside the map adds nothing. <!-- verified: src/sim/metrics.ts:425, src/sim/metrics.ts:426, src/sim/metrics.ts:52 -->
  So watch journey time and cars waiting once demand passes capacity.

**Sources.** The uniform and random delay equations: Wikibooks, [Fundamentals of Transportation, Traffic Signals](https://en.wikibooks.org/wiki/Fundamentals_of_Transportation/Traffic_Signals); and MIT OpenCourseWare 1.225J, [Lecture 10, Control of Isolated Traffic Signals](https://ocw.mit.edu/courses/1-225j-transportation-flow-systems-fall-2002/a5af7b699200b5f52f39d6cae247378e_lecture10intera.pdf). Level of service limits: FHWA Signal Timing Manual, chapter 3, Table 3-3 (all checked 12 December 2026).

## Exercise 5: Webster's cycle length

**The idea.** A short cycle wastes time on lost time. A long cycle makes everyone wait for a long red. Somewhere between, delay is lowest. In 1958, F. V. Webster gave a formula for that best cycle:

`C = (1.5 L + 5) / (1 - Y)`

`L` is the total lost time per cycle in seconds. `Y` is the sum, over the phases, of the critical flow ratio: the busiest flow in that phase divided by the saturation flow. This is "Webster's formula". The best splits give each phase green in proportion to its flow ratio.

**Set up.** Setup A. Both trips at `500` veh/h.

**Do.** Give both phases the same green, G, so that the cycle is 2 x (G + 5). Try G of 7, 10, 12, 15, 18, 20, 25, 30, 40 and 55 s. Read **Mean delay at junctions** and **Stops per car**.

**What to expect.** With the textbook values, `L` = 10 s and `s` = 1,800 veh/h, each phase has `y` = 500 / 1,800 = 0.28. So `Y` = 0.56 and `C` = 20 / 0.44 = 45 s. That is a green of 17.5 s for each phase.

**What we got:**

| Green G | Cycle | Mean delay (sd) | Stops per car | Textbook delay, model's capacity |
|---|---|---|---|---|
| 7 s | 24 s | 225.7 s (4.9) | 10.03 | 218 s |
| 10 s | 30 s | 83.1 s (19.5) | 3.46 | 89 s |
| 12 s | 34 s | 46.4 s (14.8) | 1.77 | 56 s |
| 15 s | 40 s | 39.5 s (14.1) | 1.33 | 36 s |
| 18 s | 46 s | 35.3 s (12.4) | 1.10 | 29 s |
| 20 s | 50 s | 26.8 s (8.1) | 0.81 | 27 s |
| 25 s | 60 s | 20.0 s (2.1) | 0.60 | 25 s |
| 30 s | 70 s | 20.4 s (1.9) | 0.57 | 25 s |
| 40 s | 90 s | 21.7 s (1.9) | 0.55 | 27 s |
| 55 s | 120 s | 26.0 s (1.2) | 0.55 | 32 s |

The simulator's lowest delay is at a cycle of 60 to 70 s, not 45 s. At 45 s it was about 35 s of delay, against 20 s at 60 s.

The reason is in Exercise 3. This model loses about 6 to 7 s of every phase, not the textbook 5, and its saturation flow is 1,680. Feed in `L` = 13 s and `s` = 1,680. Then `Y` = 1,000 / 1,680 = 0.60 and `C` = 24.5 / 0.40 = about 60 s. That matches the simulator.

The curve is also lopsided. Past the best cycle, delay rises slowly: 20.0 s at 60 s, 26.0 s at 120 s. Below it, delay climbs steeply: 83.1 s at 30 s, and 225.7 s at 24 s, where demand is above capacity.

**How the simulator differs from the textbook.**

- The app has its own Webster calculation, with `L` of 5 s per phase and `s` of 1,800. The optimiser uses it as a starting point. <!-- verified: src/sim/webster.ts:40, src/sim/webster.ts:64, src/sim/webster.ts:85 -->
  It then runs the simulation to see whether a different plan does better. That is because the formula cannot see start-up losses that depend on how long the green is, turning cars, or the effect of one light on the next. See [optimising signal timings](16-optimising-signal-timings.md).
- This exercise keeps the two greens equal because the two streams are equal. In general, Webster shares the green in proportion to the flow ratios.
- The formula is for one isolated light. A light that sits in a [green wave](glossary.md#green-wave) must share its cycle with its neighbours.
- No pedestrians are modelled, so a real light needs a longer minimum green for people to cross. <!-- verified: src/sim/signalPlan.ts:20 -->

**Sources.** MIT OpenCourseWare 1.225J, Lecture 10, which gives the formula, `L` as the sum of lost times plus all-red, and a typical `L` of about 10 s; Wikibooks, Fundamentals of Transportation, Traffic Signals (both checked 12 December 2026). The original is F. V. Webster, Traffic Signal Settings, Road Research Technical Paper No. 39, HMSO, London, 1958. We did not open the original. Several university pages give the same formula.

## Exercise 6: platoons and green waves

**The idea.** A light releases cars in a bunch, a [platoon](glossary.md#platoon). Two lights 300 m apart on a road do not have to stop that bunch if the second light turns green as it arrives. The delay between the two greens is the [offset](glossary.md#offset). Engineers draw this on a [time-space diagram](glossary.md#time-space-diagram). The width of the window of green that a platoon can use all the way along is the bandwidth.

The textbook rule is that the offset between two lights is the time to drive between them. The FHWA Signal Timing Manual notes that the real travel time also depends on stops, acceleration and queue departures.

**Set up.** Load **Corridor with three lights**. It is a main road with three lights 300 m apart, each crossed by a side road, on a 60 s cycle. In **Simulation Mode**, under **Green waves**, choose From **Main road west** and To **Main road east**. Press **Make a group along this route**. The lights all start together. <!-- verified: src/sim/coordination.ts:204, src/sim/coordination.ts:289 -->

![The time-space diagram for the Corridor map, before and after suggested offsets](img/40-green-wave-diagram.webp)

**Do.**

1. Press **Time-space diagram**. This is your "before".
2. Leave **Speed (% of limit)** at 100 and press **Suggest offsets**. Read the offsets and the green band. Press **Time-space diagram** again.
3. Set **Speed (% of limit)** to 72. Press **Suggest offsets** and the diagram again.

**What to expect.** The textbook drive time for 300 m at 50 km/h is 21.6 s. A wave should cut stops for cars that drive the whole road.

**What we got:**

- Step 2: the offsets became 0, 28.2 and 56.4 s, and the box said the green band was 25 s wide. Each step is the 21.6 s drive time plus about 4.6 s to speed up from rest and 2 s of start-up loss. <!-- verified: src/sim/coordination.ts:86, src/sim/coordination.ts:96, src/sim/coordination.ts:331 -->
- Step 3: the offsets became 0, 35.3 and 10.6 s (70.6 s, wrapped round the 60 s cycle). The band was still 25 s. This is too long for these roads, so it is a worse wave: 1.40 stops per through car.
- The diagram is one short run. It showed the cars that drove the whole route stopping 2.57 times on average before, and 0.92 times after step 2. All cars together stopped 1.47 times before and 0.53 times after.

Before 12 December 2026 the app used the plain drive time, so step 2 gave 0, 21.6 and 43.2 s, and step 3 (72%) was the way to get close to 30 s. The rest of this exercise explains why that was short.

To get firmer numbers, we ran each set of offsets ten times, with run numbers 1 to 10:

| Offsets of lights 1, 2, 3 | Stops per through car (trace) | Mean delay at the lights | Stops per car | Delay at lights 2 and 3, going east |
|---|---|---|---|---|
| 0, 0, 0 (all together) | 2.98 | 34.9 s | 2.11 | 37.5 s |
| 0, 21.6, 43.2 (the plain drive time, the app's old suggestion) | 1.49 | 22.5 s | 1.35 | 15.2 s |
| 0, 28.2, 56.4 (the app's suggestion now) | 1.03 | 17.5 s | 0.90 | 5.6 s |
| 0, 30, 0 (30 s steps) | 1.01 | 17.3 s | 0.88 | 6.7 s |

We also tried offset steps from 0 to 50 s. Through stops fell from 2.98 at 0 s to a low of about 1.0 at 28 to 32 s, and rose again to 3.01 at 50 s. So a wrong offset is as bad as none.

**Why 30 s, not 21.6?** The plain drive time is the time to cover 300 m at the limit, for a car that is already moving. A platoon leaving a red light starts from rest. It loses about 2 s starting up, and then needs about 4.6 s more to reach 50 km/h at the cars' acceleration of 1.5 m/s squared. That is 28.2 s a road. We found the best offset at 28 to 32 s, so the app now adds those two allowances. It is a simple estimate that does the same on every road, so check the diagram for roads much longer or shorter than 300 m. <!-- verified: src/sim/coordination.ts:86, src/sim/coordination.ts:96, src/sim/coordination.ts:331 -->
Lowering **Speed (% of limit)** still changes the suggestion: slower cars need a longer offset, and at 72% it is 35.3 s a road, too long here.

**Another surprise.** At 30 s steps, which is half the 60 s cycle, both directions do well: the westbound approaches at lights 2 and 1 had a delay of 6.6 s, against 37.4 s with all lights together. Page 15 warns that one set of offsets suits one direction. The half-cycle steps are a case where it works both ways, because the lights are the right distance apart for it.

**How the simulator differs from the textbook.**

- Platoon spread: real platoons spread out as they travel, because drivers differ. Here they spread too, through each driver's own speed factor. We did not measure how much.
- The wave is only as good as the speed you assume. Cars that drive slower than the limit miss it. <!-- verified: src/sim/coordination.ts:93 -->
- The model has no pedestrians, no parked cars pulling out and no taxis stopping unless you add stops. Real corridors do. See [vehicle types and stops](13-vehicle-types-and-stops.md).

**Sources.** FHWA, [Traffic Signal Timing Manual (2008), chapter 6, Coordination](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter6.htm), sections 6.2 to 6.4 (we read the first part of the page and checked 12 December 2026). The app's own pages: [actuated lights and green waves](15-actuated-lights-and-green-waves.md).

## Exercise 7: gap acceptance at a priority junction

**The idea.** Where there is no light, a car on the side road waits for a gap in the main road traffic. A driver needs a minimum gap, the [critical gap](glossary.md#critical-gap). Cars that follow through the same gap need a shorter extra time, the [follow-up time](glossary.md#follow-up-time). The busier the main road, the fewer big gaps appear, and the side road's capacity falls.

If main road arrivals are random (Poisson), the capacity of the side road, in veh/h, is:

`c = v e^(-v tc / 3600) / (1 - e^(-v tf / 3600))`

where `v` is the main road flow in veh/h, `tc` the critical gap and `tf` the follow-up time, both in seconds.

**Set up.** Load **T-junction with a light**. In **Edit Mode**, select the junction and set **Type** to **None**. It keeps the name "Junction (lights)", so rename it if you like. Set the trips like this:

- **Main road east**, trip to **Main road west**: `300`. Empty its trip to **Side road**.
- **Side road**, trip to **Main road west**: `600`. Empty its trip to **Main road east**.
- **Main road west**: empty both trips.

The side road is to the south. A side car turning left merges with the west-bound stream only. <!-- verified: src/sim/params.ts:56 -->

**Do.** Change the trip from Main road east to Main road west to 100, 200, 300, 400, 500, 600 and 800. For each, read **Throughput** (main plus side cars passed), **Worst approach by delay** and **Cars waiting**. The side road is the worst approach, so its delay shows there.

**What to expect.** The simulator uses the gap values for this move: 6.2 s and 3.3 s. <!-- verified: src/sim/params.ts:56 -->
The formula then gives a side road capacity of 961, 846, 744, 654, 575, 505 and 388 veh/h.

**What we got.** The side road has 600 veh/h wanting to go. We counted the cars it passed, and its delay:

| Main road flow | Side cars passed per hour | Formula | Side road delay | Longest side queue |
|---|---|---|---|---|
| 100 | 584 | 961 | 5 s | 0.3 |
| 200 | 582 | 846 | 12 s | 1.0 |
| 300 | 585 | 744 | 35 s | 3.6 |
| 400 | 535 | 654 | 92 s | 10.6 |
| 500 | 439 | 575 | 143 s | 14.7 |
| 600 | 351 | 505 | 193 s | 16.8 |
| 800 | 224 | 388 | 325 s | 19.3 |

(The "queue" column is the mean queue.) The side road passed almost everything it was asked to up to 300 veh/h, and then its delay shot up. At 300 veh/h on the main road, its delay was 35 s, while the formula's capacity of 744 is well above 600 veh/h. The main road never noticed: its delay stayed between 0.2 and 1.2 s.

**How the simulator differs from the textbook.**

- At the higher flows, the simulator passes fewer side cars than the formula: 82% of it at 400, 70% at 600 and 58% at 800 veh/h. The model uses the same critical gap and follow-up time as the formula, so the difference comes from two other things (we measured both, see [the CORE-18 write-up](https://github.com/ToastSeagers/traffic-simulator/blob/main/docs/review/core-18-gap-acceptance.md)). First, the car behind a main-road car waits about 2.3 s for it to clear, so the shortest gap a side car actually takes is about 7.5 s, not 6.2 s; that alone costs 24 to 28% at the busier flows. Second, main-road cars in the model never follow closer than about 1.6 s, so long gaps are rarer than in the random stream the formula assumes. Asking for a shorter gap would close most of the difference, but then 8 to 11% of main-road cars brake harder than 3 m/s², which is a worse model, so the app keeps the cautious rule. <!-- verified: src/sim/junctions.ts:61, src/sim/params.ts:56 -->
  The main road is also not truly random, because spawning and car-following shape the gaps, and a car also needs room to move off. Treat the formula as an upper guide.
- The values are from the 2010 Highway Capacity Manual and were not measured in South Africa. They are not "calibrated" for your road. <!-- verified: src/sim/params.ts:48 -->
- A driver waits as long as it takes. Real drivers grow impatient and accept shorter gaps. The model has no impatience rule, so a busy main road may hold the side road longer here than in life. Adding one does not close the difference above: in the CORE-18 test it lifted the side road from 224 to 268 veh/h at a main flow of 800.
- Where a junction has no signs set, the simulator picks the main road for you: the pair of roads with the higher speed limit, then the straighter pair. <!-- verified: src/sim/junctions.ts:287 --> You can also set a Stop or Give way sign at the end of a road. See [junctions and lights](04-junctions-and-lights.md).

**Sources.** The gap values and the formula's form: the Highway Capacity Manual, chapter on two-way stop-controlled intersections (the 2010 edition's chapter 19 is the one the app cites). We checked the follow-up and critical gap values against a summary of the HCM 2010 table. We did not open the formula in the HCM itself, so check the equation number before you quote it. Gap acceptance also has [a short lecture note](https://sboyles.github.io/teaching/ce391f/class19.pdf) from the University of Texas at Austin that defines both gaps (checked 12 December 2026).

## Exercise 8: a second lane, and lane changing

**The idea.** Each lane at a light passes its own cars. So two lanes should pass about twice as many. But the road after the light must take them. Where two lanes become one, cars take turns, and the narrow road is the bottleneck. A chain of roads is only as strong as its weakest link.

Cars also change lanes: to get past slower cars, or to reach a turn. The simulator uses a rule called [MOBIL](glossary.md#mobil) to decide when. A car considers a change every 0.5 s. <!-- verified: src/sim/mobil.ts:155, src/sim/params.ts:205 -->

**Set up.** Setup A, with both greens at 15 s. Set the west trip to `1000` veh/h and the north trip to `300`. Select the road from the West arm to the crossing. Its title says "Two-way road between West arm and Crossing (lights)", so **Lanes this way** is the approach to the light. Set it to 2.

![The One crossing example map with two lanes on the west arm](img/40-two-lane-approach.webp)

**Do.** Run three cases and press **Run now (fast)** each time.

1. One lane in, one lane out (the map before you change anything).
2. Two lanes in, one out: lanes on the approach set to 2.
3. Two lanes in, two out: also select the road from the crossing to the East arm and set the lane count for the direction away from the crossing to 2. Read the road's title to see which direction **Lanes this way** means.

**What to expect.** Case 2 should help, and case 3 should about double the west capacity.

**What we got** with the West arm at 1,000 veh/h, North arm at 300 veh/h:

| Lanes in / out | Throughput | Mean delay | Longest queue | Waiting at the end | Journey with waiting | Lane changes per car |
|---|---|---|---|---|---|---|
| 1 / 1 | 838 veh/h | 78.2 s | 17 | 241 | 370 s | 0.00 |
| 2 / 1 | 838 veh/h | 155.4 s | 37 | 222 | 370 s | 0.61 |
| 2 / 2 | 1,276 veh/h | 28.1 s | 22 | 0 | 50 s | 0.62 |

Two lanes in and one out did nothing for throughput. It stayed at 838 veh/h. West passed 540 veh/h in cases 1 and 2, the same as one lane. <!-- verified: src/sim/lanes.ts:54, src/sim/following.ts:124 -->
With two lanes out as well, the west approach passed 977 veh/h, 90% of the 1,080 that two lanes at 540 would give. The waiting cars fell from 241 to 0.

The mean delay of case 2 looks twice as bad as case 1, and it is a trap. Two lanes hold twice as many cars on the approach road. Those cars are inside the map, so the delay clock counts them. In case 1, the cars wait outside. Journey time, which includes the waiting outside, is the same in both: 370 s. <!-- verified: src/sim/metrics.ts:52, src/sim/metrics.ts:425 -->
So the extra lane moved the queue, and did not shorten it.

Cars change lanes about 0.6 times each when there are two lanes to choose from. Those with a lane drop ahead must merge. <!-- verified: src/sim/metrics.ts:157, src/sim/metrics.ts:679 -->

**How the simulator differs from the textbook.**

- The textbook cuts the capacity of a multi-lane group a little, because drivers do not share the lanes evenly. The simulator gets a similar 90% from the cars' own choices, not from a factor. We did not check the textbook factor, so we do not quote it.
- Where lanes drop, the extra lanes lead into the top lane of the next road. Cars in a lane that ends move over early where there is a safe gap, and the rest take turns where they meet. <!-- verified: src/sim/lanes.ts:54, src/sim/physics.ts:696-708, src/sim/following.ts:124 -->
- Real drivers merge early and late in ways that depend on signs and habits. Here every driver follows one rule.
- Several lane-changing values are unsourced guesses. See [limits and known issues](10-limits-and-known-issues.md#known-issues). <!-- verified: src/sim/params.ts:4 -->

**Sources.** Kesting, Treiber and Helbing, "General lane-changing model MOBIL for car-following models", Transportation Research Record 1999, 2007. The app mirrors it for driving on the left. <!-- verified: src/sim/params.ts:198 -->
You can also play with car-following and lane-changing rules on Martin Treiber's [traffic-simulation.de](https://traffic-simulation.de/). It has sliders for time gap, acceleration and politeness (checked 12 December 2026). More in [lanes and turn arrows](12-lanes-and-turn-arrows.md).

## Check your answers

Use the tables above. Cover the right-hand column and try these first.

1. **A light has a 30 s green and a 70 s cycle, and the model's saturation flow is 1,680 veh/h. What is the capacity of one lane?** Textbook: 1,680 x 30 / 70 = 720 veh/h. The simulator's own result for a 25 s green on a 60 s cycle was 660 veh/h, so with short greens expect a little less than the formula.
2. **Demand on one approach is 450 veh/h and the capacity is 540. What is the degree of saturation, and what delay does the table suggest?** 450 / 540 = 0.83, and about 24 s, level of service C.
3. **Demand is 700 and capacity is 540. How fast does the queue grow?** By 160 veh/h per approach. That is about 2.7 cars per minute.
4. **Why does delay in Exercise 4 stop rising near 110 s?** The approach road is full. Cars wait outside the map, and the delay clock does not run there.
5. **Webster says 45 s and the simulator's minimum is near 60 s. Which is right?** Neither, for a real street. Webster's formula used the textbook lost time. The simulator's start-up loss is larger. Use the one that matches your own measurements, and see [calibration](28-calibration.md).
6. **You add a second lane on one approach and nothing improves. Why?** The road beyond may still have one lane. Look for the bottleneck downstream.

## What this page cannot teach

- **Pedestrians and cyclists.** The model has neither, so no walk time is kept. <!-- verified: src/sim/signalPlan.ts:20 -->
- **Random events.** No breakdowns or crashes. A light does not fail by itself, so load-shedding is not modelled. <!-- verified: src/sim/signals.ts:26 -->
- **Route choice.** A car keeps the route it was given. It does not avoid a queue. Textbook ideas about equilibrium between routes cannot be tried here. <!-- verified: src/sim/physics.ts:459 -->
- **Roundabouts.** A ring of one-way roads has no roundabout rules of its own yet. See [limits and known issues](10-limits-and-known-issues.md).
- **Real calibration.** The exercises use the model's default drivers. A real study fits them to counts and timings. See [calibration](28-calibration.md).

## Going further

Free or open sources, all of which we opened on 12 December 2026:

- FHWA, [Traffic Signal Timing Manual (2008)](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm). Chapter 3 covers saturation flow, lost time and level of service. Chapter 6 covers coordination.
- MIT OpenCourseWare, 1.225J Transportation Flow Systems, [Lecture 10, Control of Isolated Traffic Signals](https://ocw.mit.edu/courses/1-225j-transportation-flow-systems-fall-2002/a5af7b699200b5f52f39d6cae247378e_lecture10intera.pdf). Short slides with Webster's delay and cycle formulas and a worked example. The text of the PDF is readable.
- Wikibooks, [Fundamentals of Transportation, Traffic Signals](https://en.wikibooks.org/wiki/Fundamentals_of_Transportation/Traffic_Signals). Webster's formula and the delay equations.
- FHWA, [Traffic Flow Theory: A State-of-the-Art Report](https://www.fhwa.dot.gov/publications/research/operations/tft/). Ten chapters, including car following, unsignalised intersections and signalised intersections. The PDFs are scanned pages, and we checked the contents list only.
- Martin Treiber, [traffic-simulation.de](https://traffic-simulation.de/). Interactive car-following and lane-changing demonstrations.
- The South African Road Traffic Signs Manual, Volume 3, Traffic Signals (May 2012), published by the national Department of Transport. A [digitised copy](https://www.transport.gov.za/wp-content/uploads/2023/02/V3-CoverIntro.pdf) opens. The file is a scan, so we read only that it is the digitised May 2012 version. The app uses its amber and right-turn figures.
- The Highway Capacity Manual, 7th edition (2022), from the Transportation Research Board. It is not free. The [committee page](https://www.hcqstrb.org/hcm) describes it. The exercises use its delay equations and gap acceptance method.

Next, see [changing one thing at a time](29-changing-one-thing.md) to turn an exercise into a fair test. [A fair comparison](30-fair-comparison.md) and [reading results honestly](31-reading-results.md) show how to judge it. The rules behind the model are in [how the simulation works](09-how-it-works.md). Its limits are in [limits and known issues](10-limits-and-known-issues.md).
