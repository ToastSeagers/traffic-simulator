---
title: "Glossary"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-22
needs: []
time: "10 min read"
task: DOC-09
---

# Glossary

Every term used in the guide, in plain words, with a South African example where it helps. The terms are in alphabetical order. Other pages link here with `glossary.md#term-in-lower-case`, for example `glossary.md#cycle-length`.

In this guide "traffic light (robot)" means the signal at a junction. "Taxi" means a [minibus taxi](#minibus-taxi). Figures are for version 0.5.

## 85th percentile speed

The speed that 85 out of 100 free-flowing drivers stay at or below. Traffic engineers often use it to judge whether a speed limit suits a road. The simulator does not report it. It gives each driver their own speed factor around the limit instead. <!-- verified: src/sim/behaviour.ts:50 -->

## 95% range

The span in which the true average probably lies, worked out from several runs. If one scenario's mean delay is "35 s, 95% range 32 to 38 s", then ranges worked out this way would contain the true average about 95 times in 100. Compare shows it for every figure and for the difference between scenarios. See [reading results](31-reading-results.md). <!-- verified: src/sim/stats.ts:185-198 -->

## Acceleration lane

The extra lane at the start of a freeway on-ramp, where cars speed up before they join the main road. In the app, set **Where a lane ends** to **Kerb side** on the road after the merge, and the kerb lane ends there. See [freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). <!-- verified: index.html#edge-lane-drop, src/sim/lanes.ts:104-105 -->

## Actuated signal

A traffic light whose green length depends on the cars it sees, through [detectors](#detector), instead of a fixed timetable. In the app, choose **Actuated (detectors)** under **How this light runs**. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md). <!-- verified: src/app/ui/phases.ts:82 -->

## All-red

The short moment after amber when every direction at the junction has red. It lets the last car clear before the next [phase](#phase) starts. The app's default is 2 s and you can change it for each phase. <!-- verified: src/sim/signalPlan.ts:28 -->

## Amber

The yellow light between green and red. The app's default is 3 s. A driver decides once, at the start of amber, whether to stop or to go through. See [how it works](09-how-it-works.md#traffic-lights). <!-- verified: src/sim/signalPlan.ts:27, src/sim/params.ts:142 -->

## Approach

One road coming into a junction. A four-way crossing has four approaches. The dashboard names the worst one, for example "Light 1, from East". <!-- verified: src/sim/metrics.ts:72 -->

## Baseline

The version you compare against, usually how the road works today. In the app the **Base map** is the baseline and every [scenario](#scenario) is a change to it. See [changing one thing](29-changing-one-thing.md). <!-- verified: index.html#scenario-select -->

## Bay

A cut-out beside the road where a bus or taxi can stop without blocking the lane, like a lay-by. In the app a stop has a **Bay beside the road** tick box. See [taxis, buses, trucks and stops](13-vehicle-types-and-stops.md). <!-- verified: docs/user/13-vehicle-types-and-stops.md:67 -->

## Calibration

Adjusting the model until what it shows matches what you counted and timed on the street. It checks the model against your data, so the result is only as good as the counts. See [calibration](28-calibration.md). <!-- verified: index.html#calibration-file -->

## Capacity

The most vehicles a road or an approach can pass in an hour. For a lane at a traffic light it is the [saturation flow](#saturation-flow) multiplied by the share of the cycle that is green. The app does not show it as a number. It shows queues and delay instead.

## Car following

How a driver keeps a safe distance from the car in front. The simulator uses the [Intelligent Driver Model](#intelligent-driver-model) for this. A driver speeds up on an open road, slows as the gap shrinks and stops behind a stopped car. <!-- verified: src/sim/params.ts:81 -->

## Common random numbers

Giving every scenario the same sequence of random events, so the same cars turn up at the same moments in each. A difference between two scenarios then comes from your change and not from luck. Compare does this for you. See [a fair comparison](30-fair-comparison.md). <!-- verified: src/sim/optimise.ts:45-48 -->

## Control point

A bend point you add to a road to make it curve. It changes the road's shape and length, not its rules. This is not the same as a [spawn and exit point](#spawn-and-exit-point). Add one by double-clicking a road in Edit Mode, or drag a "+" handle. See [building a network](03-building-a-network.md). <!-- verified: index.html#btn-add-curve-point -->

## Critical flow ratio

The sum, over the phases of a light, of the busiest movement's flow divided by its [saturation flow](#saturation-flow). Webster's formula calls it Y. If it is 1 or more, no timing can serve the traffic. The optimiser refuses such a light. <!-- verified: src/sim/optimise.ts:293-301 -->

## Critical gap

The smallest gap in oncoming traffic that a waiting driver will accept to turn or cross. A driver turning right across a busy road may wait for a gap of about 4 seconds or more. The app's starting values come from US tables, not South African measurements. See [give way](#give-way). <!-- verified: src/sim/params.ts:54-60, docs/decisions.md:62 -->

## Cycle

One full round of a traffic light: every [phase](#phase) gets its green, amber and all-red once, then it starts again. At a robot you see it as green, then amber, then red, and back to green.

## Cycle length

The time for one [cycle](#cycle), in seconds. It is the sum of every phase's green, amber and all-red. The optimiser searches 40 to 120 s. <!-- verified: src/sim/signalPlan.ts:174, src/sim/webster.ts:50-52 -->

## Degree of saturation

How full an approach is: the flow it must serve divided by what it can serve. At 1.0 it is full, and above that a queue grows every cycle. The app does not show it directly. Use **Waiting to enter** and the queue figures to see overload. <!-- verified: src/app/ui/metricsText.ts:96 -->

## Delay

The extra time a car takes to reach the stop line at a junction, compared with driving that road with nobody in the way. The dashboard's **Mean delay** is the average over every crossing. It does not count time waiting to enter the map. See [what the numbers mean](07-reference-numbers.md#delay). <!-- verified: src/app/ui/metricsText.ts:97, src/sim/metrics.ts:28 -->

## Demand

How many vehicles want to travel, as opposed to how many actually get through. In the app it is the list of [trips](#trip) and their rates. When demand is higher than the road can carry, queues grow and **Waiting to enter** rises. <!-- verified: src/sim/params.ts:249-254 -->

## Density

How many vehicles are on a stretch of road, for example cars per kilometre. A queue has high density. The app does not report it as a figure, but the charts show cars on the map over time. <!-- verified: src/app/ui/chartData.ts:39 -->

## Detector

A sensor that tells an [actuated signal](#actuated-signal) a car is there. In the app it is a 4 m long loop in each lane, one 2 m before the stop line and one 40 m back, and you can move them. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md#detectors-and-how-a-green-ends). <!-- verified: src/sim/detectors.ts:10, src/sim/signalPlan.ts:37 -->

## Discharge

Cars leaving a queue when the light turns green. The first cars take longer to get going. Later ones leave about every 2 seconds. The app's **Measure discharge rate** button times this for your map's drivers. <!-- verified: index.html#btn-calibration-discharge, docs/design/physics-validation.md:86 -->

## Dwell time

How long a bus or taxi stays stopped at a stop while people get on and off. The starting guesses are 15 s for a taxi and 25 s for a bus, and they are not measured. See [taxis, buses, trucks and stops](13-vehicle-types-and-stops.md). <!-- verified: src/sim/params.ts:289-291 -->

## Effective green

The part of the green and amber that cars actually use. It is shorter than the signal shows, because the first car needs time to start. See [lost time](#lost-time). Webster's formula works with it. <!-- verified: src/sim/webster.ts:40-44 -->

## Filter turn

A turn made through a gap in oncoming traffic while the light is green, with no arrow of its own. In South Africa this is usually a right turn across oncoming cars. Cars keep left here. See [give way](#give-way) and [lanes and turn arrows](12-lanes-and-turn-arrows.md). <!-- verified: src/sim/params.ts:18, src/sim/params.ts:142 -->

## Flow

How many vehicles pass a point in a given time, for example 600 veh/h (vehicles per hour). It is what you count at a junction. The app's trips are set as a flow in vehicles per hour. See [counting vehicles](23-counting-vehicles.md). <!-- verified: src/sim/params.ts:249-254 -->

## Flow ratio

For one movement or phase, its flow divided by its [saturation flow](#saturation-flow). Adding up the largest of each phase gives the [critical flow ratio](#critical-flow-ratio). Webster's formula uses it to pick a cycle length. <!-- verified: src/sim/webster.ts:64-67 -->

## Follow-up time

The time between two cars that turn through the same gap in oncoming traffic, one after the other. It is the second number in each pair of gap values. <!-- verified: src/sim/params.ts:54-60 -->

## Free-flow speed

How fast a car drives when nothing is in its way. In the simulator it is the road's speed limit, multiplied by each driver's own speed factor. Real drivers often go faster or slower than the limit. <!-- verified: src/sim/vehicle.ts:31, src/sim/behaviour.ts:50 -->

## Gap

Two things, and the guide says which. In car following it is the space between one car's front and the next car's back. In turning it is the opening in oncoming traffic that a driver waits for. See [critical gap](#critical-gap) and [headway](#headway).

## Gap-out

When an [actuated signal](#actuated-signal) ends a green because no car has arrived for a set time. The road's green then goes to the next phase. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md#detectors-and-how-a-green-ends). <!-- verified: src/sim/detectors.ts:29 -->

## GEH statistic

A number that compares a modelled flow with a counted flow, fair to both small and large flows. In the calibration box, under 5 counts as a match for a flow. See [calibration](28-calibration.md). <!-- verified: src/sim/calibrate.ts:59, src/sim/calibrate.ts:68 -->

## Give way

A rule that makes one road yield to another. In South Africa it is a sign, or the rule for a right turn across oncoming cars. In the app a give way or stop sign on a road makes its cars yield to the unsigned roads, but only at a junction with no light. <!-- verified: src/sim/junctions.ts:380, src/sim/physics.ts:850 -->

## Green

The phase of a traffic light when cars may go. The app's default is 15 s for any phase that has no timing set. In the app you set it in the light's panel, for each phase. <!-- verified: src/sim/phaseGroups.ts:10 -->

## Green wave

Lights timed one after another so that a platoon leaving one light meets green at the next. It needs the same [cycle length](#cycle-length) and the right [offsets](#offset). See [actuated lights and green waves](15-actuated-lights-and-green-waves.md#green-waves). <!-- verified: src/app/ui/coordinationPanel.ts -->

## Gridlock

A jam in which nothing moves. In the app it is flagged when cars are on the road but none has crossed a junction or finished a trip for 5 minutes. The figures are then marked with care. See [troubleshooting](troubleshooting.md#the-app-reports-gridlock-or-queues-only-grow). <!-- verified: src/sim/params.ts:271, src/app/ui/metricsText.ts:75-78 -->

## Hail

A person on the roadside waving a minibus taxi to stop. In the app, taxis on a taxi route are hailed at a starting rate of 1.5 a kilometre. That figure is a guess. Buses are never hailed. <!-- verified: src/sim/params.ts:287, src/sim/physics.ts:1151 -->

## Headway

The time between one car's front and the next car's front passing a point. At a green light, queued cars discharge at a headway of about 2 s. A shorter headway means more cars per hour. The calibration box can adjust the car's time headway. <!-- verified: docs/design/physics-validation.md:86, src/sim/calibrate.ts -->

## Held-out rows

Rows in your observations file that you mark `check`. The calibration search never sees them. It uses them afterwards to test whether the fit holds on data it did not learn from. See [calibration](28-calibration.md#validate-on-a-second-period). <!-- verified: src/sim/observations.ts:24 -->

## Intelligent driver model

The rule by which each simulated car sets its speed from the speed, gap and speed of the car ahead. It is a published model (often called IDM) that gives smooth braking and acceleration. See [how it works](09-how-it-works.md#a-car-and-the-car-in-front). <!-- verified: src/sim/params.ts:81 -->

## Lane

A strip of road for one line of traffic. In the app a road has one to six lanes each way. See [lanes and turn arrows](12-lanes-and-turn-arrows.md). <!-- verified: src/sim/lanes.ts:21 -->

## Lane change

A car moving from one lane to another. The simulator checks every 0.5 s whether a change is safe and worth it, using [MOBIL](#mobil). Cars keep left and pass on the right. <!-- verified: src/sim/mobil.ts:180 -->

## Lane group

A set of lanes on one road that share a green. A [phase](#phase) can give green to one turn on some lanes only, for example the right-turn lane. The other lanes see red for that movement. <!-- verified: docs/user/12-lanes-and-turn-arrows.md:92 -->

## Level of service

A letter grade from A to F for how well a road or junction works, from the Highway Capacity Manual. The simulator does not report it. Read delay, queues and "waiting to enter" instead. <!-- verified: src/app/ui/metricsText.ts:95-102 -->

## Load-shedding (signals out)

Scheduled power cuts. A traffic light without power goes dark, and drivers treat the junction as a four-way stop. The simulator does not model lights failing. Save a copy of the map with that junction set to a stop sign to see the effect. See [timing the lights](24-timing-the-lights.md). <!-- verified: src/sim/signals.ts:26 -->

## Lost time

Time in the cycle that is not used by cars, mainly the start-up of the first cars at the start of green. The standard figure is 2 s for each phase. <!-- verified: src/sim/webster.ts:42-43 -->

## Merge (freeway)

A junction where two or more roads join side by side into one road, and cars take turns instead of giving way. In the app you tick **Roads join side by side** on a plain junction. See [freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). <!-- verified: index.html#node-merge, src/sim/junctions.ts:489 -->

## Minibus taxi

The shared 15-seat vans that carry most South African commuters. In the app a taxi is one of the six vehicle types. It stops where it is hailed or at a marked stop, and it can block a lane while it does. See [taxis, buses, trucks and stops](13-vehicle-types-and-stops.md). <!-- verified: src/sim/vehicleTypes.ts:69 -->

## MOBIL

The rule the simulator uses to decide a lane change. In plain words, a car changes lane only if it is safe, if it gains enough speed and if it does not make the cars behind brake too hard. See [how it works](09-how-it-works.md#changing-lanes). <!-- verified: src/sim/mobil.ts:180 -->

## Node

A point on the map where roads meet, start or end. In the app each node is one of four types: plain, traffic light, stop sign (the 4-Way Stop) or spawn/exit. See [building a network](03-building-a-network.md). <!-- verified: src/sim/graph.ts:33 -->

## Observation

One counted or timed fact that you give the calibration, as a row in a CSV file: a count, a queue or a travel time. See [entering your data](27-entering-your-data.md). <!-- verified: src/sim/observations.ts:213-216 -->

## Offset

How far into its cycle a light starts, set so lights along a road turn green one after another. In the app the box reads "Starts this far into the cycle". A light that runs on detectors has no offset. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md#offsets). <!-- verified: src/sim/signals.ts:257 -->

## Optimiser

The **Signal timings** search that tries many cycle lengths and green splits and tests the best on fresh traffic. It saves a scenario only if the gain is clear. See [finding better signal timings](16-optimising-signal-timings.md). <!-- verified: index.html#btn-optimise-run, src/sim/optimise.ts:589 -->

## Origin-destination

Where a trip starts and where it ends. In the app a [trip](#trip) is an origin and a destination spawn point with a rate. It is the number the optimiser, Fit demand and the dashboard all depend on. See [building a network](03-building-a-network.md#trips). <!-- verified: src/sim/params.ts:249-254 -->

## Over-fitting

A result that looks excellent on the data it was tuned to, but is worse on fresh data. The optimiser and calibration both re-test on traffic they did not use, to guard against it. See [finding better signal timings](16-optimising-signal-timings.md). <!-- verified: src/sim/optimise.ts:100, src/sim/optimise.ts:397 -->

## Paired runs

Run number 3 of one scenario with run number 3 of another, which have the same traffic. Compare works out the difference run by run, then averages. See [common random numbers](#common-random-numbers). <!-- verified: src/sim/stats.ts:185-198 -->

## Peak hour

The four consecutive 15-minute periods with the most traffic. It is the hour that decides whether a road copes, for example 07:15 to 08:15 on Main Road in Kenilworth. See [counting vehicles](23-counting-vehicles.md#find-the-peak-hour-and-the-peak-hour-factor).

## Peak-hour factor

The peak-hour volume divided by four times the busiest 15 minutes. A value near 1 means traffic was even through the hour. A low value means the hour had a short surge. See [counting vehicles](23-counting-vehicles.md#find-the-peak-hour-and-the-peak-hour-factor).

## Pedestrian phase

A part of the light cycle in which people cross. The simulator has no pedestrians and no walking phases, so a green it suggests may be too short for people to cross. See [limits and known issues](10-limits-and-known-issues.md). <!-- verified: src/sim/signalPlan.ts:20, AGENTS.md:350 -->

## Personal information

Anything that can identify a person, such as a face or a number plate. In South Africa POPIA governs it. Count vehicles without recording faces or plates. See [safety, ethics and privacy](22-safety-ethics-privacy.md#what-counts-as-personal-information).

## Phase

A group of movements that get green together. A four-way crossing often has two phases: north and south, then east and west. See [junctions and lights](04-junctions-and-lights.md#read-a-phase). <!-- verified: src/sim/phaseGroups.ts:24 -->

## Platoon

A bunch of cars travelling close together, typically released by a light upstream. A green wave works by sending a platoon through the next light on green. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md). <!-- verified: src/sim/demand.ts:141 -->

## POPIA

The Protection of Personal Information Act, South Africa's privacy law. It matters if you film a junction, because faces and number plates are personal information. See [safety, ethics and privacy](22-safety-ethics-privacy.md#the-information-regulator).

## Protected turn

A turn with its own arrow, so oncoming traffic is stopped while it goes. It needs no gap. The opposite is a [filter turn](#filter-turn). In the app you add a turn arrow to a phase. See [lanes and turn arrows](12-lanes-and-turn-arrows.md#turn-arrows). <!-- verified: src/sim/signalPlan.ts:20 -->

## Queue

Cars waiting in line. In the app a queued car is one going slower than 5 km/h and within 7 m of the car ahead. That is this simulator's own definition, not a standard. The dashboard shows queues now and the longest reached. See [what the numbers mean](07-reference-numbers.md#queue). <!-- verified: src/sim/metrics.ts:37, src/sim/params.ts:259-261 -->

## Residual queue

Cars still waiting when a green ends, so they must wait for the next cycle. If an approach has one every cycle, your count is what got through, and the real demand was higher. See [calibration](28-calibration.md#when-it-will-not-fit).

## Right-turn arrow

A green arrow that lets right-turners go while oncoming traffic waits. In South Africa cars drive on the left, so a right turn crosses the oncoming lane. In the app you add one to a phase. See [lanes and turn arrows](12-lanes-and-turn-arrows.md#turn-arrows). <!-- verified: src/sim/params.ts:18, src/sim/signalPlan.ts:20 -->

## Road (edge)

A one-way road between two nodes. A two-way road is a pair of them. The file format and the code call it an edge. See [building a network](03-building-a-network.md). <!-- verified: src/sim/graph.ts:334 -->

## Run

One simulation from the start to its end, with one [seed](#seed). A Fast run is one run. A comparison is many runs of each scenario. See [running a simulation](05-running-a-simulation.md). <!-- verified: index.html#btn-fast-run, index.html#compare-seeds -->

## Saturation flow

The most cars a lane can discharge in an hour while the light stays green. The textbook figure is about 1,800 to 1,900 vehicles an hour. The app's default cars give about 1,680 to 1,770, depending on the green length. <!-- verified: docs/calibration.md:194, docs/calibration.md:199 -->

## Scenario

A named variation of your map, for example "Longer green on Main Road". It changes the Base map in a few ways and can be compared with it. See [changing one thing](29-changing-one-thing.md). <!-- verified: index.html#btn-scenario-new -->

## Seed

A number that fixes the random choices in a run. The app calls it the run number. The same map and run number give the same result. Change it to see run-to-run variation. See [running a simulation](05-running-a-simulation.md#the-run-number). <!-- verified: index.html#seed-input, index.html#btn-random-seed, src/sim/simulation.ts:11 -->

## Service request

A report to the City about a fault, such as a robot that is out or stuck. It is the right route for a broken signal, whereas a timing change goes to the ward councillor and subcouncil. See [talking to the city](33-talking-to-the-city.md).

## Spawn and exit point

A node where cars enter or leave the map. The app calls it a Spawn/Exit Point. Each one has a list "Where do cars from here go?". See [building a network](03-building-a-network.md#trips). <!-- verified: src/app/ui/startCheck.ts:startWarning -->

## Start-up lost time

The delay as the first cars react and accelerate when a light turns green. The app's stopped drivers wait 0.3 s to move off, and the standard figure used in Webster's formula is 2 s per phase. <!-- verified: src/sim/params.ts:149, src/sim/webster.ts:42-43 -->

## Steady state

The condition when queues and delay stop trending up or down and only vary a little. The [warm-up](#warm-up) skips the empty start so figures describe a steady state. A map asked to carry more than it can has none. <!-- verified: src/sim/params.ts:257-271 -->

## Subcouncil

The local committee in a City of Cape Town area that hears community matters on roads and other issues. Your [ward councillor](#ward-councillor) can put your item on its agenda. See [talking to the city](33-talking-to-the-city.md).

## Throughput

Cars that finish their trip per hour, counted after the warm-up. It shows what the map actually carried. Compare it with your trips. See [what the numbers mean](07-reference-numbers.md). <!-- verified: src/app/ui/metricsText.ts:101, src/sim/metrics.ts:49 -->

## Time step

The small slice of simulated time that the model moves forward each time, 0.1 s here. Ten steps make one simulated second. <!-- verified: src/sim/clock.ts:1 -->

## Time-space diagram

A chart with distance along the road one way and time the other. A car is a sloping line, and a stopped car is a flat one. It shows whether a green wave works. In the app open it from the Green waves box. See [actuated lights and green waves](15-actuated-lights-and-green-waves.md#the-time-space-diagram). <!-- verified: index.html#btn-timespace-close -->

## Travel time

How long a trip takes between two points. The app shows journey time, with and without the wait to enter the map. The calibration box compares it with a travel time you measured. See [what the numbers mean](07-reference-numbers.md#journey-time). <!-- verified: src/app/ui/metricsText.ts:102, src/sim/metrics.ts:46 -->

## Trip

A flow of cars from one spawn point to another at a rate in vehicles per hour, for example 600 veh/h from Main road west to Main road east. Cars take the quickest route. See [building a network](03-building-a-network.md#trips). <!-- verified: src/sim/params.ts:249-254, src/sim/physics.ts:472 -->

## Turn arrow

A painted arrow on the road that says which way a lane may go: left, straight, right. The app draws the arrows and cars follow them. You can paint your own. See [lanes and turn arrows](12-lanes-and-turn-arrows.md#turn-arrows). <!-- verified: src/app/ui/laneArrows.ts -->

## Turning movement

One way through a junction: from one approach to a given exit, for example from the west, turning right. A four-way junction has 12 and a T has 6. See [counting vehicles](23-counting-vehicles.md#what-a-turning-movement-count-is).

## Validation

Checking the calibrated model against data it was not tuned to, such as a second day. If it holds, you can say it was checked. See [calibration](28-calibration.md#validate-on-a-second-period). <!-- verified: src/sim/observations.ts:24 -->

## Vehicle mix

The share of each vehicle type on a trip, for example 70% cars, 25% taxis and 5% trucks. See [taxis, buses, trucks and stops](13-vehicle-types-and-stops.md#set-a-vehicle-mix-on-a-trip). <!-- verified: src/sim/vehicleTypes.ts:69 -->

## Volume

How many vehicles pass a point in a stated period, as a count, for example 450 vehicles in the peak hour. It is the number you write on a count sheet. [Flow](#flow) is the same thing as a rate. See [counting vehicles](23-counting-vehicles.md).

## Ward councillor

Your elected representative for your ward. The City advises that you tell them first about a road problem. They can raise it at the [subcouncil](#subcouncil). See [talking to the city](33-talking-to-the-city.md).

## Warm-up

The first minutes of a run, before the roads have filled with traffic, which are left out of the figures. The default is 5 minutes. The dashboard shows "None yet" until it ends. See [running a simulation](05-running-a-simulation.md). <!-- verified: src/sim/params.ts:269, src/sim/runner.ts:27 -->

## Weaving

Cars changing lane to reach the lane they need at the next split, for example after joining a freeway from a ramp and leaving it soon after. In the app, cars after a merge look up to 1,000 m ahead and change early. At a split where every exit turns less than 30 degrees they do so only if its lanes are painted. See [how it works](09-how-it-works.md#merges-acceleration-lanes-and-weaving). <!-- verified: src/sim/params.ts:204 -->

## Webster's formula

A textbook rule for the best cycle length of a fixed-time light. It uses the [lost time](#lost-time) and the [critical flow ratio](#critical-flow-ratio). The optimiser shows Webster's plan as a baseline. See [finding better signal timings](16-optimising-signal-timings.md). <!-- verified: src/sim/webster.ts:64-67 -->
