---
title: "Taxis, buses, trucks and stops"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-03
---

# Taxis, buses, trucks and stops

Real roads carry more than cars. This page shows how to set a [vehicle mix](glossary.md#vehicle-mix) on a trip. It also shows how to put bus and taxi stops on a road, and what a stopped vehicle does to the traffic behind it.

In this guide "taxi" means a [minibus taxi](glossary.md#minibus-taxi). A traffic light (robot) is the signal at a junction. The rules behind this page are on [how the simulation works](09-how-it-works.md#taxis-buses-trucks-and-stops). The numbers you will see are explained in [what the numbers mean](11-what-the-numbers-mean.md).

## The six vehicle types

| Type | Length | Time gap | Speeding up (m/s every second) | Speed |
|---|---|---|---|---|
| Car | 4.5 m | 1.2 s | 1.5 | the limit |
| Minibus taxi | 5.3 m | 0.9 s | 1.8 | 5% over the limit |
| Bus | 12 m | 1.6 s | 1.0 | no more than 70 km/h |
| Articulated bus | 18 m | 1.6 s | 0.9 | no more than 70 km/h |
| Light truck | 9 m | 1.6 s | 0.9 | no more than 80 km/h |
| Heavy truck | 22 m | 1.8 s | 0.6 | no more than 80 km/h |

<!-- verified: src/sim/vehicleTypes.ts:69, src/sim/vehicleTypes.ts:104, src/sim/vehicleTypes.ts:146 -->

Every driver also has a personal speed factor. A heavy vehicle never wants to go faster than its cap, whatever the limit. <!-- verified: src/sim/vehicleTypes.ts:258 -->
These figures are starting values and judgement, not local measurements. <!-- verified: src/sim/vehicleTypes.ts:6 -->
On the map each type has its own colour. A key in the corner names them once the run has more than cars. <!-- verified: index.html#vehicle-legend -->

## Set a vehicle mix on a trip

Every trip is all cars until you say otherwise. <!-- verified: src/sim/vehicleTypes.ts:240 -->

1. In **Edit Mode**, select a spawn and exit point with the **Select** tool.
2. Under **Where do cars from here go?**, type a rate in veh/h for a trip. The mix boxes stay greyed out until the trip has a rate. <!-- verified: src/app/ui/demand.ts:120 -->
3. Open **Vehicle mix** under that trip.
4. Type a percentage for each non-car type. Cars are the rest. <!-- verified: src/app/ui/demand.ts:228 -->
5. Or press **Cape Town typical (a guess)**, or **All cars** to clear it.

If the other types add up to more than 100%, the box is marked and nothing is saved. <!-- verified: src/app/ui/demand.ts:216 -->
Each vehicle's type is chosen at random from the mix, so a 12% share of taxis is 12% on average, not every eighth vehicle. <!-- verified: src/sim/vehicleTypes.ts:239 -->
The Cape Town typical mix is 80% cars, 12% taxis, 1% buses, 4% light trucks and 3% heavy trucks. It is a guess. <!-- verified: src/sim/vehicleTypes.ts:190, src/app/ui/demand.ts:240 -->
Inside a [scenario](glossary.md#scenario), a changed mix counts as a change to that trip. <!-- verified: src/sim/scenario.ts:259 -->

## Put a stop on a road

A stop is a place on one direction of a road where a taxi or bus pulls up.

1. In **Edit Mode**, choose the **Add stop** tool. It has no keyboard shortcut. <!-- verified: src/app/ui/shortcuts.ts:51 -->
2. Click a road. Each click adds one stop, in the direction of the road under the pointer. <!-- verified: src/app/ui/mapInput.ts:116 -->
3. On a two-way road, click on the side for the direction you want. In our test, a click on each side added a stop to each direction.
4. The road is selected. Under **Taxi and bus stops** you see one row for each stop. A new stop starts as a taxi stop. <!-- verified: src/app/ui/stopsPanel.ts:45 -->

For each stop you can change:

| Field | Range | Default |
|---|---|---|
| **Kind** | Taxi stop or Bus stop | Taxi stop |
| **Metres from the start of the road** | Kept clear of both ends | Where you clicked |
| **Average time stopped (s)** | 5 to 300 | 15 (taxi), 25 (bus) |
| **Chance a vehicle stops (%)** | 0 to 100 | 50 (taxi), 100 (bus) |
| **Bay beside the road** | Ticked or not | Not ticked |

<!-- verified: src/app/ui/stopsPanel.ts:92, src/sim/stops.ts:82, src/sim/params.ts:274, src/sim/params.ts:280 -->

The road must be about 30 m long. A stop needs 8 m to the next stop, 12 m from the start of the road and 15 m from its end. A road holds up to 40 stops. <!-- verified: src/app/ui/stopsPanel.ts:37, src/sim/stops.ts:73, src/sim/stops.ts:112, src/sim/stops.ts:79 -->
Stops are saved with scenarios, so you can test "what if we add a stop" without touching the Base map. <!-- verified: src/sim/scenario.ts:104 -->

![A road with a taxi stop in the lane and a bus stop in a bay](img/13-stops-on-road.webp)

## Who stops, and when

- A bus stops at every bus stop, with the stop's chance (100% to start). An articulated bus does the same. <!-- verified: src/sim/stops.ts:177, src/sim/params.ts:276 -->
- A taxi stops at a marked taxi stop with the stop's chance (50% to start). <!-- verified: src/sim/params.ts:274, src/sim/physics.ts:1049 -->
- A car or truck never stops. <!-- verified: src/sim/stops.ts:175 -->
- A driver decides once about each stop, when within 150 m of it. <!-- verified: src/sim/physics.ts:1043 -->

### Hailing

A taxi is also hailed. A [hail](glossary.md#hail) is a passenger flagging the taxi down at a random place. On average there are 1.5 hails for every kilometre a taxi drives, on any road that is not a motorway. <!-- verified: src/sim/params.ts:278, src/sim/stops.ts:170, src/sim/physics.ts:1096 -->

This happens on every map with taxis, even if you marked no stops. <!-- verified: src/sim/physics.ts:1068 -->
A hailed taxi stops as soon as it can brake comfortably. It stops in the kerb lane and not in the last 15 m of a road. A hail is never in a bay. Buses are never hailed. <!-- verified: src/sim/physics.ts:1113, src/sim/physics.ts:1121, src/sim/physics.ts:1068 -->
A taxi creeping along in a queue does not act on a hail until it is moving faster than 2 m/s. <!-- verified: src/sim/physics.ts:1105 -->

A vehicle only stops where the kerb lane suits its route. On a road with several lanes, a vehicle in another lane needs room to cross to the kerb. <!-- verified: src/sim/physics.ts:1077, src/sim/params.ts:311 --> It moves across only where it can brake safely behind the vehicle it would follow there, which may be standing at a stop itself. If there is no such gap it slows down to look for one, and if it still cannot get across in time it drives on and misses the stop, as a car can miss a turn. <!-- verified: src/sim/mobil.ts:265, src/sim/physics.ts:877, src/sim/physics.ts:1349 -->

## What a stop does to the traffic behind

The vehicle waits for its [dwell time](glossary.md#dwell-time). The average is 15 s for a taxi and 25 s for a bus. The wait is never under 5 s, and it varies around the average. <!-- verified: src/sim/stops.ts:208, src/sim/params.ts:283 -->

- **In the lane.** The stopped vehicle blocks the kerb lane. On a one-lane road everything behind waits. With two or more lanes, cars behind move over and pass on the right. <!-- verified: src/sim/stops.ts:202, src/sim/mobil.ts:222 -->
- **In a bay.** The vehicle leaves the lane before it stops, so nobody waits for it. It rejoins when there is a safe gap. A bay costs the others nothing. <!-- verified: src/sim/physics.ts:1156, src/sim/physics.ts:1196, src/sim/stops.ts:204 -->

After a run you see three extra figures:

- **Taxi and bus stops**, and how many were hails.
- **Time taxis and buses stood at stops.**
- **Delay caused by stopped taxis and buses**: the time other vehicles spent stopped behind a vehicle standing in the lane.

<!-- verified: src/app/ui/metricsText.ts:125, src/sim/physics.ts:1261 -->

The dashboard and the Fast run also show finished vehicles, journey time and delay for each type. The CSV files have matching rows. See [the numbers](07-reference-numbers.md). <!-- verified: src/app/export/runExport.ts -->

## Worked example: two junctions

Use the two-junction test map from [page 12](12-lanes-and-turn-arrows.md#worked-example-two-junctions), with its trips halved. Press **Cape Town typical (a guess)** on every trip. Then, on the Base map, add one taxi stop in each direction of the road between Junction A and Junction B, 264 m and 290 m along. Leave them in the lane.

Run a **Fast run** with run number 1. In our test it showed:

- 121 taxi and bus stops, 98 of them hails.
- 30 min 31 s of standing time.
- 50 min 14 s of delay caused, 25 s for each stop.
- Mean delay at junctions of 70.8 s, against 40.2 s for the same trips as all cars.

Most of the stops were hails, not your marked stops. That is why marked stops mattered so little below.

Next make three scenarios and use **Compare scenarios** with 10 runs:

- **Stops as bays**: tick **Bay beside the road** on both stops.
- **No marked stops**: delete both stops.
- **All cars**: press **All cars** on every trip.

| Scenario | Mean delay at junctions | Against Base |
|---|---|---|
| Base (typical mix, stops in the lane) | 80.2 ± 12.1 s | |
| Stops as bays | 75.7 ± 10.6 s | No clear difference (-4.5 s) |
| No marked stops | 76.6 ± 10.5 s | No clear difference (-3.6 s) |
| All cars | 52.3 ± 9.3 s | Better, by 27.9 s |

So in this test the mix of vehicles moved the delay by far the most. Moving two stops into bays or removing them gave no clear difference with 10 runs. That does not prove there is none: more runs may show a small one. Hails and the slower heavy vehicles may explain much of this, but we did not separate them out. <!-- verified: src/sim/physics.ts:1068 -->

Try it on a map where the stop sits on a busy one-lane road with no junction nearby. You should see a bigger gap between "in the lane" and "in a bay". (We did not test that case.)

## What is a guess

- The hail rate, the stop chances and the dwell times are guesses. Tune them by [calibration](28-calibration.md) before you rely on them. <!-- verified: src/sim/params.ts:268 -->
- The type figures and the Cape Town mix are guesses. <!-- verified: src/sim/vehicleTypes.ts:6, src/sim/vehicleTypes.ts:189 -->
- Calibration changes cars only. Taxi, bus and truck figures stay at their starting values. <!-- verified: src/sim/behaviour.ts:15 -->
- There are no bus lanes, no passengers and no bus timetable. A stop is a wait, not a queue of people. <!-- verified: src/sim/stops.ts:1 -->
- Cyclists, motorbikes and parked or loading vehicles are not modelled. <!-- verified: src/sim/vehicleTypes.ts:69 -->

See [limits and known issues](10-limits-and-known-issues.md#known-issues).

## Where to go next

- [Lanes, lane changing and turn arrows](12-lanes-and-turn-arrows.md)
- [Actuated lights and green waves](15-actuated-lights-and-green-waves.md)
