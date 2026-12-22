---
title: "Limits and known issues"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-22
needs: []
time: "9 min read"
task: DOC-04
---

# Limits and known issues

This page lists what the simulator leaves out, where it is known to be weak and what it must not be used for. Read it before you rely on a result. It is honest on purpose: a model you understand is safer than one you trust.

## How to read this page

Each table has four columns: the limit, what you will see, its status and a workaround.

| Status | Meaning |
|---|---|
| Open | Known and not fixed. |
| Accepted | Known, looked at and left as it is, by a decision on 12 December 2026. |
| Fixed | A problem in older versions that is gone in version 0.5. |

<!-- verified: docs/decisions.md:67 -->

On this page, "traffic light (robot)" means the signal at a junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi). The page describes version 0.5, which has been running on the web since 12 December 2026. If you are not sure which version produced a result, check the version in its Details box. <!-- verified: docs/hosting.md:14 -->

The terms are in the [glossary](glossary.md). How each part works is in [how the simulation works](09-how-it-works.md). For help with a problem, see [troubleshooting](troubleshooting.md).

## What it must not be used for

Do not use this simulator, or a result from it, for:

- **Safety decisions.** It has no crashes, no near misses, no sight lines and no pedestrians. It cannot tell you that a junction is safe or unsafe.
- **Official traffic studies.** A traffic impact assessment, a tender or a legal case needs a qualified traffic engineer, counted data and methods that the authority accepts. No open Cape Town counts or signal timings were found, so the simulator has not been checked against local data. <!-- verified: docs/calibration.md:217 -->
- **Designing a junction for building.** Lane widths, setbacks, turning paths and signal clearance times need proper design.
- **Telling people what will happen on a given day.** It shows what its rules produce with the inputs you gave it. See [what the numbers mean](11-what-the-numbers-mean.md).
- **Anything that depends on pedestrians, cyclists, emergency vehicles or weather.** They are not in the model.

Good uses are asking "what if" questions, finding out why a queue forms, comparing two ideas fairly, and getting a clear question ready for the people who run the road.

## Limits of the model: what it leaves out

| Limit | What you will see | Status | Workaround |
|---|---|---|---|
| No pedestrians or walking phases | Nobody crosses the road. A light has no walk time. Junctions busy with people look faster than they are. <!-- verified: src/sim/signalPlan.ts:20, AGENTS.md:350 --> | Open | Do not shorten a green below what people need to cross. Judge crossings by hand. |
| No cyclists, motorbikes or scooters | Only six vehicle types exist: car, taxi, bus, articulated bus, light truck and heavy truck. <!-- verified: src/sim/vehicleTypes.ts:69 --> | Open | Count them separately and say they are left out. |
| No weather, darkness, road surface or hills | Cars drive the same on a wet night as on a dry day. Braking figures are for dry tar. <!-- verified: src/sim/params.ts:85 --> | Open | None in the app. Say so when you quote a result. |
| No incidents, breakdowns, road works, emergency vehicles, parked cars or loading | Every car drives perfectly. Only a stopped taxi or bus ever blocks a lane. <!-- verified: src/sim/stops.ts:202 --> | Open | Close a road or lower a speed limit in a scenario to try a rough what-if. <!-- verified: src/sim/scenario.ts:27 --> |
| No driver impatience, red-light running or blocking the box | A car on a side road waits for as long as it takes, which may overstate side-road delay at a busy junction. <!-- verified: src/sim/junctions.ts:550 --> | Open | Compare with queues you saw. |
| One steady rate for each trip | Trips do not build up to a peak and fall away inside one run. Arrivals are random but have no bunching, whereas traffic from an upstream light comes in groups. <!-- verified: src/sim/demand.ts:141 --> | Open | Run one scenario for each period. Put the upstream light on the map. |
| Fixed routes | Every car on a trip takes the one quickest route, found with empty roads. Cars never avoid a jam or use a back street. <!-- verified: src/sim/physics.ts:472 --> | Open | Split a trip into two trips, or ban a turn, to force the routes you believe in. |
| No roundabout rules | An imported roundabout is a ring of one-way roads. A road joining the ring gives way as at any junction with no light, by the automatic main-road rule, which has not been checked for rings. The importer's own warning says the same. <!-- verified: src/osm/convert.ts:425, src/sim/junctions.ts:287 --> | Open | Do not rely on results at a roundabout. |
| A sign works only at a junction with no light | A stop or give way sign on a road gives way to the unsigned roads, and a stop makes cars halt first. At a traffic light or a 4-Way Stop the sign is ignored, and a sign on a road where nothing crosses or joins it does nothing. The main road at other junctions is still picked by speed limit and straightness. <!-- verified: src/sim/junctions.ts:380, src/sim/physics.ts:850 --> | Accepted | Use the sign when you want to say which road is the side road. |
| The stop line is at the junction centre | There is no setback. A wide junction is crossed in a short distance. <!-- verified: src/sim/params.ts:34 --> | Open | Keep this in mind at wide junctions. |
| Up to six lanes each way, no lane rules by vehicle type | No bus lanes. No overtaking on one-lane roads. No use of the oncoming lane. <!-- verified: src/sim/lanes.ts:21, AGENTS.md:253 --> | Open | None. |
| A merge is ticked by you, not guessed | The app does not mark a merge on a map you draw. Only the OpenStreetMap import marks them, and only where motorway or trunk roads join. <!-- verified: src/osm/index.ts:53-58 --> | Accepted | Tick **Roads join side by side** on the junction. See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). |
| A merge needs exactly one road out | A junction with two or more roads out does not work as a merge, and cars give way there. <!-- verified: src/sim/merges.ts:64-73 --> | Accepted | For a merge followed straight by a split, put a short road between them. |
| The loss at a lane drop rests on one guess | Four lanes narrowing to three carry about 7% (kerb side) to 15% (centre side) less than a plain three-lane road, three narrowing to two 14 to 19% less than two lanes, and two plus two lanes merging into three about 18% less than three lanes (the model's own tests, over 10 runs). A slow queue lets fewer cars through, because each one pulls away from a crawl. Measurements in the Netherlands, at a four-to-three drop and at an on-ramp, give 7 to 15% less at the same queue speeds (Yuan 2016), so the size is about right, and up to about 5 points high for the merge and for three lanes into two. How early cars start to open gaps for each other is a guess, and it changes the loss. <!-- verified: tests/sim/merges.test.ts, docs/design/merges.md --> | Open | Treat the loss at a lane drop or at a merge into fewer lanes as indicative, and perhaps a little high for a merge or a road of two or three lanes. |
| An unpainted freeway split has no weave | Where every exit of a split turns less than 30 degrees, as on most freeways, and nobody set its turn arrows, any lane may take any exit. Cars then do not have to weave, and the capacity of the split means little. <!-- verified: src/sim/laneConnections.ts:44, tests/sim/connections.test.ts --> | Open | Set **Turn arrows** on the last road before the split. |
| How a weave flows rests on guesses | Before a split with painted lanes, cars make room for each other from a point of their own, 150 m or more before the line. These distances are not from a source. Changing the 150 m to 300 m lowered the capacity by about 7% in the model's tests. A 600 m weave carries about 13% more than the Highway Capacity Manual's limit with cars only, and a 300 m weave about 9% less. <!-- verified: src/sim/params.ts:211-213, src/sim/physics.ts:1236, docs/design/merges.md --> | Open | Quote the capacity of a weave as a rough figure, and be careful with weaves shorter than 600 m. |
| The weave look-ahead is a guess | Cars look 1,000 m ahead for the lane they need at a split. That distance is not from a source. <!-- verified: src/sim/params.ts:204 --> | Open | None in the app. Compare with a real weave before relying on it. |
| No gradients | The model has no slopes, so a heavy truck climbing a ramp is not slower than on the flat. <!-- verified: src/sim/params.ts:85 --> | Open | None. |
| Heavy vehicles turn and clear like cars | A truck takes a turn at the same speed as a car, and amber and all-red are not longer for it. <!-- verified: AGENTS.md:250 --> | Open | Be careful with results at tight junctions with many trucks. |
| Right-turners do not wait inside the junction | A right-turner waits at the line for a gap, then goes. <!-- verified: AGENTS.md:264 --> | Open | Compare with a real junction. |
| No load-shedding (lights out) | Lights never fail. <!-- verified: src/sim/signals.ts:26 --> | Open | Save a copy of the map with that junction set to a stop sign and run it, to see the effect. |
| The speed limit is the free-flow speed | Real drivers often go faster or slower than the limit. <!-- verified: src/sim/vehicle.ts:31 --> | Open | Calibrate the mean speed factor, which can be 0.8 to 1.2. <!-- verified: src/sim/behaviour.ts:50 --> |
| The signal optimiser handles fixed-time lights only | It does not search actuated or coordinated lights. It refuses a light that is overloaded (flow ratio of 1 or more). <!-- verified: AGENTS.md:350 --> | Open | Optimise the fixed plan first, then switch on actuation and test it as a scenario. |
| Calibration changes cars only | Taxi, bus and truck figures stay at their starting values. <!-- verified: src/sim/behaviour.ts:15 --> | Open | Keep the share of those vehicles small, or treat the result as rough. |
| An imported map is a first draft | Light timings are 15 s defaults with a warning. Light positions and stop signs come from OpenStreetMap and have not been checked by eye. <!-- verified: AGENTS.md:120, AGENTS.md:223, docs/decisions.md:67 --> | Accepted | Check each junction against the street. Enter real timings. |

## Known issues

Here the model is known to be weak, or something in the app is not as it should be. Each row has a source you can check.

| Issue | What you will see | Status | Workaround |
|---|---|---|---|
| A side road joining a busy main road carries less than the published figure | With a main road of 600 veh/h, the simulator's side road carried 325 veh/h against about 505 expected. At 900 it carried 151 against 340. At 150 and 300 it was within 20%: 974 against 902, and 646 against 744. <!-- verified: docs/design/physics-validation.md:25, tests/sim/physics.test.ts:506 --> Side-road queues and delay may be too large. Why (CORE-18, measured 12 December 2026): a side car waits about 2.3 s behind the main car that has just passed as well as for the gap ahead, so the shortest gap it takes is about 7.5 s against the formula's 6.2 s, and main-road cars in the model keep at least about 1.6 s apart, so long gaps are rarer than in a random stream. Asking for a shorter gap would close most of the difference but makes 8 to 11% of main-road cars brake harder than 3 m/s². <!-- verified: docs/review/core-18-gap-acceptance.md --> | Accepted: the model is cautious on purpose | If your question is a side road onto a road with more than about 600 veh/h, say that the model is cautious there. Compare with real queues. |
| Queues leave a green slower than the usual rule of thumb | The default cars discharge at about 1,680 veh/h per lane in a 30 s green and 1,766 in a 60 s green. The usual reference is 1,800 to 1,900. <!-- verified: docs/calibration.md:194, docs/calibration.md:199 --> Short greens lose more. The optimiser therefore prefers longer cycles than the textbook formula. <!-- verified: docs/decisions.md:63 --> | Accepted | Calibrate the car time gap and the start-up reaction against saturation headways you measured. Use "Measure discharge rate". |
| Several starting values are guesses | Turn speeds, many lane-change values, the taxi, bus and truck figures, the Cape Town mix, the hail rate of 1.5 a kilometre and the dwell times are not measured. The gap values are from US tables. <!-- verified: src/sim/params.ts:4, src/sim/vehicleTypes.ts:6, docs/decisions.md:62 --> | Open | Time real stops and counts, and adjust. Report how much your result changes. |
| An overloaded map has no steady state | If trips ask for more than a road can carry, queues keep growing and the numbers depend on how long you run. On the two-junction test map at half its demand, mean delay was 27 s for a 5-minute run, 39 s for 15 minutes, 52 s for 30 minutes and 81 s for 60 minutes (ten runs each, after a 5-minute warm-up). | Open | Lower the trips until the figure stops growing with run length. Watch "waiting to enter". |
| Gridlock | At full demand on the same map, 2 of 10 runs gridlocked and 7 more ended with a large queue waiting to enter. The app leaves such runs out and marks the figure "Unreliable". <!-- verified: src/sim/compare.ts:26 --> | Open | Lower the trips, or fix the junction that jams. |
| "Longest queue" can read "Better" on an overloaded map | Queues fill the road, so the longest one stops growing. <!-- verified: docs/decisions.md:67 --> | Accepted | Read it with delay and "waiting to enter", never on its own. |
| Delay includes slowing for turns and waiting at red | In one run of the two-junction test map at 2% of its demand, approaches to the traffic light still showed 8 to 17 s of delay, and the approaches to the unlit junction up to 4 s, mostly slowing for turns. <!-- verified: src/sim/metrics.ts:34 --> | Open | Compare scenarios on one map. Do not compare delay between maps, or with a textbook figure. |
| A calibrated value is not a measurement | The search recovers known values when the "observations" were made on its own run numbers, but not on others. Run-to-run noise in queues and travel times is large. <!-- verified: docs/calibration.md:162 --> | Open | Fit trips first, calibrate one value, use more than one day of counts and hold some out. See [calibration](28-calibration.md). |
| The all-way stop tie rule is a convention | When two cars stop together, the car on the right goes first. This is a driving-school rule, not a South African regulation. <!-- verified: docs/decisions.md:61 --> | Accepted | Say so if a tie matters. |
| Importing depends on public servers | The OpenStreetMap servers can be busy or return errors. Most import tests use a saved response. A live import of Main Road and Kenilworth Road, Kenilworth, worked on 12 December 2026. <!-- verified: src/app/osmImport.ts:prepareImport --> <!-- verified: docs/handoff/tracker/status.json:220 --> | Open | Try again later. Keep your map in a saved file. |
| The import tidy-up removes fewer points than planned | Imports end with 11 to 19% fewer map points (nodes), not the 30% aimed for, because most of the rest are real junctions. <!-- verified: docs/handoff/tracker/status.json:236 --> | Accepted | Tidy the map by hand if you need to. |
| Print and spreadsheet output is not checked by eye | The printed report and the CSV files follow their tests, but nobody has inspected every page. <!-- verified: docs/decisions.md:67 --> | Accepted | Look at a report before you send it. |

## Fixed in recent versions

These were real problems in the April version and earlier. They are gone in version 0.5.

| Earlier problem | What happens now |
|---|---|
| "Avg Journey" was a random wander in real seconds. | Cars have a trip, a route and a destination. Journey time is in simulated seconds from when the car was made. <!-- verified: src/sim/metrics.ts:16 --> |
| Cars chose a random turn at every junction. | Each trip has a rate and a route. See [trips and routes](09-how-it-works.md#trips-routes-and-arrivals). <!-- verified: src/sim/physics.ts:480 --> |
| Cars passed through each other at junctions. | Give way, all-way stops and right-turn rules, as in [giving way](09-how-it-works.md#giving-way-and-all-way-stops). <!-- verified: src/sim/junctions.ts:550 --> |
| Amber was treated as red, with no start-up delay. | A driver decides once on amber, and a stopped driver waits 0.3 s to move off. <!-- verified: src/sim/physics.ts:553 --> |
| Every car was identical. | Six vehicle types, a speed factor for each driver, and turn and bend speeds. <!-- verified: src/sim/vehicleTypes.ts:69 --> |
| Two runs of one map gave different numbers. | Same run number, same result. <!-- verified: src/sim/simulation.ts:11 --> |
| Inflow was whole vehicles a minute, 0 to 100. | Each trip has a rate in vehicles per hour. <!-- verified: src/sim/params.ts:251 --> |
| Pause then Start restarted every signal. | Pausing keeps each light where it was. Reset restarts them. <!-- verified: src/sim/clock.ts:6, src/sim/simulation.ts:99 --> |
| Editing a map after a run kept the old road lengths. | Lengths belong to the road and are worked out again after an edit. <!-- verified: src/sim/graph.ts:400 --> |
| A bad import wiped your map. | A file is checked first, and the old map is kept if it fails. <!-- verified: docs/design/osm-import.md:124 --> |
| Light timings moved when roads changed. | Timings are stored against each incoming road. <!-- verified: src/sim/phaseGroups.ts:24 --> |
| Only four default timings existed. | Any phase without a timing gets 15 s. <!-- verified: src/sim/phaseGroups.ts:10 --> |
| A hidden browser tab made cars jump. | A long frame is capped at 0.25 s, so the run slows instead. <!-- verified: src/app/loop.ts:25 --> |
| Entry points gave out fewer cars than asked. | A queue forms outside the map and cars enter when there is room. <!-- verified: src/sim/physics.ts:497 --> |
| Queues left a green too slowly (one car every 2.6 s). | One car about every 2.0 s in the validation tests. <!-- verified: docs/design/physics-validation.md:86 --> |
| Vehicles could overlap for a moment where one road joins the next: a vehicle that changed lane just after the join did not check a vehicle still on the road before. On a road with several lanes drawn in pieces, by up to about 20 m behind a heavy truck. | It checks that vehicle, at every join, and none of 10 test runs overlaps. <!-- verified: src/sim/mobil.ts:263-270, tests/sim/stops.test.ts:600 --> |

## Where to go next

- [What the numbers mean and do not mean](11-what-the-numbers-mean.md)
- [Calibration](28-calibration.md)
- [Sanity checks](26-sanity-checks.md)
