---
title: "Entering your data"
audience: [advocate, student]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "14 min read"
task: DOC-17
---

# Entering your data

This page puts your counts, light timings and observations into the simulator, in the order that works. First the map, then the trips, then the traffic light (robot) timings, then the observations file. [Calibration](28-calibration.md) then checks the model against what you saw. On this page, "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

You need the sheets from [counting vehicles](23-counting-vehicles.md), [timing the lights](24-timing-the-lights.md) and [queues and travel times](25-queues-and-travel-times.md). If you have not chosen a junction and a busy hour yet, read [study area and period](21-study-area-and-period.md) first.

## 1. Build the map to scale

1. **Start from a map.** Import the roads from OpenStreetMap, or draw them. See [importing roads](14-importing-from-openstreetmap.md) and [building a network](03-building-a-network.md). An imported map is a first draft: every light gets the default plan, so check each junction against the street. <!-- verified: public/help.md:291 -->
2. **Put a junction at every junction you counted.** Trace carefully from the map or a satellite view. Road length matters, because queues need road to stand on.
3. **Name the junctions.** Type the name in the **Name** box when you select one. <!-- verified: index.html:543 --> The observations file finds junctions by these names. <!-- verified: src/sim/observations.ts:28 --> Use the same names you wrote on your sheets.
4. **Make a spawn/exit point where traffic enters or leaves the map.** A [spawn and exit point](glossary.md#spawn-and-exit-point) is where cars start and finish their trips. <!-- verified: public/help.md:81 --> Imported roads that run past the edge of the view end in one. <!-- verified: public/help.md:291 -->
5. **Get one-way and two-way roads right**, and the number of lanes and the turn arrows. See [lanes and turn arrows](12-lanes-and-turn-arrows.md).
6. **Set the speed limit to the free-flow speed you measured.** The simulator uses the limit as the speed drivers aim for. <!-- verified: src/sim/vehicle.ts:31 --> A limit can be 10 to 120 km/h. <!-- verified: src/sim/validate.ts:26 --> If you have no measurement, leave the posted limit alone.

Choose one way to match free-flow speed. Either type the measured speed as the limit, or calibrate the mean speed factor later. Do not do both: the speed factor multiplies the limit, so you would be changing the same thing twice. <!-- verified: src/sim/vehicle.ts:31, src/sim/behaviour.ts:25 -->

## 2. Enter the trips from your counts

A **trip** is a journey from one spawn/exit point to another, with a rate in vehicles per hour (veh/h). <!-- verified: public/help.md:81 --> Each trip has one steady rate for the whole run, from 0 to 10,000 veh/h. <!-- verified: src/sim/validate.ts:27 --> There is no 15-minute profile, so the surge inside the hour is not in the model. <!-- verified: src/sim/demand.ts:141 --> Run one period at a time, for example the morning peak hour, and say which one.

### One junction

At a single junction, each movement you counted is one trip.

1. Add up each movement over your peak hour. The page on [counting vehicles](23-counting-vehicles.md) shows how to find the [peak hour](glossary.md#peak-hour).
2. Select a spawn/exit point. The form asks **Where do cars from here go?** and lists every other spawn/exit point. <!-- verified: public/help.md:81 -->
3. Type the peak-hour count beside each destination. Fractions are fine, and an empty box means none. <!-- verified: public/help.md:81 -->
4. Do the same for the other spawn/exit points.
5. Look for a destination marked red. It has no road leading to it, so no cars start for it. <!-- verified: public/help.md:81 -->

Here is an invented T-junction, so you can check your arithmetic. The three approaches are "Main road west", "Main road east" and "Side road".

| Trip, from to | Peak-hour count (veh/h) |
|---|---|
| Main road west to Main road east | 300 |
| Main road west to Side road | 60 |
| Main road east to Main road west | 280 |
| Main road east to Side road | 50 |
| Side road to Main road west | 90 |
| Side road to Main road east | 70 |

### Several junctions in a row

A count at one junction cannot tell you where trips began and ended. Count at every junction. Then use **Trips from counts** in the Calibration window. It needs no simulation. <!-- verified: src/sim/calibrate.ts:27 --> It finds the routes between spawn/exit points and scales their rates until the flows add up to your counts. <!-- verified: src/sim/calibrate.ts:27 --> It assumes every vehicle gets through, so treat the answer as a first draft. <!-- verified: public/help.md:221 -->

The button needs your observations file, so do section 4 first. For the same counts at a single junction, **Trips from counts** gives the six trips in the table above. <!-- verified: src/sim/calibrate.ts:790 -->

### Vehicle mix

Every trip is all cars until you say otherwise. Open **Vehicle mix** under a trip's rate and type the percentage of taxis, buses, articulated buses, light trucks and heavy trucks. Cars are the rest. <!-- verified: public/help.md:87 --> Use the shares from your own class counts. The app also offers "Cape Town typical (a guess)", which is an estimate and not a count. <!-- verified: public/help.md:87 --> **Trips from counts** takes the mix from the classes in your file. <!-- verified: src/sim/calibrate.ts:27 -->

### What the model leaves out

- Motorcycles, cyclists and pedestrians are not in the model. <!-- verified: src/sim/vehicleTypes.ts:69 --> Leave them out of the numbers you type, and say so when you write up.
- Pedestrian time is not modelled, so a busy crossing that holds up right-turners will not show. <!-- verified: public/help.md:214 -->
- Informal taxi stops are often missing from OpenStreetMap. Add the ones that matter with the **Add stop** tool. <!-- verified: public/help.md:291 --> See [taxis, buses, trucks and stops](13-vehicle-types-and-stops.md).
- A count at a jammed approach is the flow that got through, not the number that wanted to. If you saw a residual queue every cycle, your real demand is higher than the count. Say so, because the model cannot know.

## 3. Enter the light timings

Use the averages from your [signal timing sheet](appendix-signal-timing-sheet.md). The light's panel is described in [junctions and lights](04-junctions-and-lights.md).

1. Select the traffic light on the map. The panel shows one block per phase, in the order they run. <!-- verified: public/help.md:135 -->
2. In each block, type the **Green**, **Amber** and **All red** in seconds. The ranges are green 5 to 120, amber 1 to 10 and all red 0 to 10. <!-- verified: src/sim/validate.ts:28, src/sim/validate.ts:29, src/sim/validate.ts:30 --> A number outside the range is moved to the nearest allowed value. <!-- verified: public/help.md:140 -->
3. Use **Earlier** and **Later** to put the phases in the order you saw. <!-- verified: public/help.md:136 -->
4. For a right-turn arrow, make a phase that holds only the right turns, and put it before or after the through phase. <!-- verified: public/help.md:138 -->
5. Check that every movement is in a phase. A movement in no phase never gets green. <!-- verified: public/help.md:139 -->
6. For a light that reacts to traffic, choose **Actuated (detectors)** and enter the shortest and longest green you saw. See [actuated lights](15-actuated-lights-and-green-waves.md).
7. If two lights are close, type each one's start time in **Starts this far into the cycle**. <!-- verified: public/help.md:137 -->

<!-- TODO screenshot -->
![The traffic light panel with green, amber and all red boxes for two phases and the cycle length shown above them](img/27-light-panel.png)

The panel adds up the cycle for you, for example "A cycle takes 68 s." <!-- verified: src/app/ui/phases.ts:227 --> The cycle is every green, amber and all red added together. <!-- verified: src/sim/signalPlan.ts:173 --> That total should be within a second or two of the cycle on your sheet. If it is not, one of the numbers is wrong.

For example, take a light with 25 s of green for the main road and 20 s for the side road. Each has 3 s of amber and 2 s of all red. The cycle is 25 + 3 + 2 + 20 + 3 + 2 = 55 s.

A new light starts with 15 s of green, 3 s of amber and 2 s of all red for each road. <!-- verified: src/sim/signalPlan.ts:27, src/sim/signalPlan.ts:28, public/help.md:291 --> Real lights vary. Enter yours before you calibrate anything, because a wrong plan makes every later number wrong.

## 4. Build the observations file

The observations file holds what you saw: counts, queues and travel times. It is a CSV file, which you can make in a spreadsheet and save as CSV. It has one row for each observation. <!-- verified: src/sim/observations.ts:11 -->

The first row that is not a comment names the columns. They can be in any order and in any case. <!-- verified: src/sim/observations.ts:11, src/sim/observations.ts:235 --> A line that starts with `#` is skipped, and so is an empty line. <!-- verified: src/sim/observations.ts:26 --> Extra columns are ignored. <!-- verified: src/sim/observations.ts:240 --> The [sheets](appendix-count-sheet.md) are laid out to match.

### The columns, one by one

| Column | Needed | What goes in |
|---|---|---|
| `kind` | Always | `count`, `queue` or `travel` <!-- verified: src/sim/observations.ts:192 --> |
| `site` | Counts and queues | The junction, by its name on the map (`Light 1`) or its id. For a travel time it is only a label <!-- verified: src/sim/observations.ts:13, src/sim/observations.ts:292, src/sim/observations.ts:301 --> |
| `from` | Queues, travel times, and counts that name a road | Count: the road the vehicles come in on. Queue: the approach. Travel: the junction where timing starts <!-- verified: src/sim/observations.ts:14 --> |
| `to` | Travel times | Count: the road they leave on, or `left`, `through`, `right`. Travel: the junction where timing ends. Empty for a queue <!-- verified: src/sim/observations.ts:16, src/sim/observations.ts:303 --> |
| `class` | No | `car`, `taxi`, `bus`, `articulated bus`, `light truck`, `heavy truck`, or empty for all vehicles. Empty for queues and travel times <!-- verified: src/sim/observations.ts:174, src/sim/observations.ts:304, src/sim/observations.ts:317 --> |
| `date` | No | YYYY-MM-DD, checked and kept for your records <!-- verified: src/sim/observations.ts:278 --> |
| `start` | Always | HH:MM or HH:MM:SS <!-- verified: src/sim/observations.ts:139, src/sim/observations.ts:280 --> |
| `end` | Counts | When the count ended, after `start` <!-- verified: src/sim/observations.ts:293, src/sim/observations.ts:294 --> |
| `value` | Always | Count: whole vehicles. Queue: vehicles, 0 to 500. Travel: seconds above 0 <!-- verified: src/sim/observations.ts:297, src/sim/observations.ts:306, src/sim/observations.ts:319 --> |
| `set` | No | `fit` for rows used to calibrate, or `check` for rows held out <!-- verified: src/sim/observations.ts:24 --> |

A road in `from` or `to` is best written as the name of the junction at its other end, for example `Main road west`. <!-- verified: src/sim/observations.ts:29 --> A road id such as `edge_4` also works. <!-- verified: src/sim/observations.ts:443 --> A road's own name works only when one road at that junction has it. <!-- verified: src/sim/observations.ts:30 -->

### Rules worth knowing

- **Counts add up.** Rows for the same movement are added and divided by the time they cover, so the figure is vehicles an hour. <!-- verified: src/sim/observations.ts:661, src/sim/observations.ts:681 --> The interval can be 15 minutes or the whole hour.
- **Give each interval once.** A movement counted for all vehicles and also by class in the same interval is refused. <!-- verified: src/sim/observations.ts:650 -->
- **Queues and travel times are averaged.** Several rows for the same place become their mean. <!-- verified: src/sim/observations.ts:696, src/sim/observations.ts:709 -->
- **Load only the peak hour.** Flows are averaged over every count row in the file. <!-- verified: src/app/ui/calibrationPanel.ts:399 --> If your counts cover two hours, put only the rows of the busy hour in the file.
- **Hold some rows out.** Rows marked `check` are never used to fit. <!-- verified: src/sim/observations.ts:24 --> If no row says `fit` or `check` and there are at least three counts, every third count is held out. <!-- verified: src/sim/observations.ts:715, src/sim/observations.ts:718 --> A second day is the best check.
- **Bad rows are listed.** A rejected row comes back with its line number and the reason. The good rows are still used. <!-- verified: src/sim/observations.ts:328 -->

### A small complete example

This file is for the "T-junction with a light" example map. <!-- verified: public/examples/index.json:17 --> **Its figures are invented.** It fits on day 1 (1 December 2026) and checks on day 2. The counts are for the hour 07:00 to 08:00, one row for each movement.

```
kind,site,from,to,class,date,start,end,value,set
count,Junction (lights),Main road west,Main road east,,2026-12-01,07:00,08:00,300,fit
count,Junction (lights),Main road west,Side road,,2026-12-01,07:00,08:00,60,fit
count,Junction (lights),Main road east,Main road west,,2026-12-01,07:00,08:00,280,fit
count,Junction (lights),Main road east,Side road,,2026-12-01,07:00,08:00,50,fit
count,Junction (lights),Side road,Main road west,,2026-12-01,07:00,08:00,90,fit
count,Junction (lights),Side road,Main road east,,2026-12-01,07:00,08:00,70,fit
queue,Junction (lights),Main road west,,,2026-12-01,07:00,,6,fit
travel,Westbound to eastbound,Main road west,Main road east,,2026-12-01,07:00,,60,fit
count,Junction (lights),Main road west,Main road east,,2026-12-02,07:00,08:00,310,check
count,Junction (lights),Main road west,Side road,,2026-12-02,07:00,08:00,55,check
count,Junction (lights),Main road east,Main road west,,2026-12-02,07:00,08:00,270,check
count,Junction (lights),Main road east,Side road,,2026-12-02,07:00,08:00,55,check
count,Junction (lights),Side road,Main road west,,2026-12-02,07:00,08:00,95,check
count,Junction (lights),Side road,Main road east,,2026-12-02,07:00,08:00,65,check
queue,Junction (lights),Main road west,,,2026-12-02,07:00,,6.5,check
travel,Westbound to eastbound,Main road west,Main road east,,2026-12-02,07:00,,64,check
```

Read it row by row:

- The six `count` rows are the six movements of the junction. `from` is the approach and `to` is the junction at the other end of the road the vehicles leave on. You could write `left`, `through` or `right` instead.
- The `queue` row says that, on average, 6 vehicles were queued on Main road west when its light turned green.
- The `travel` row says that the trip from Main road west to Main road east took 60 s on average. `site` is only a label here.
- The same rows for 2 December are marked `check`.

The file is in the guide as [observations-t-junction.csv](examples/observations-t-junction.csv). The app also links a Corridor example from the calibration window. <!-- verified: index.html:1013 -->

## 5. Check the map before you run

- [ ] Every junction has the name on your sheets.
- [ ] No destination is marked red under **Where do cars from here go?**. <!-- verified: public/help.md:81 -->
- [ ] Every movement in each light is in a phase. <!-- verified: public/help.md:139 -->
- [ ] The panel's cycle is within a second or two of your stopwatch cycle.
- [ ] The speed limits are the free-flow speeds, if you measured them.
- [ ] You left out motorcycles, cyclists and pedestrians, and you will say so.

When you press Start, the app warns if no car can get anywhere or if some trips have no road to their destination. <!-- verified: src/app/ui/startCheck.ts:19, src/app/ui/startCheck.ts:24 -->

Then load the file and run [calibration](28-calibration.md). The numbers the model gives are only as good as the numbers you typed. See [what the numbers mean](11-what-the-numbers-mean.md).

## Common mistakes

- Typing the posted speed limit when you measured something lower, then calibrating the speed factor as well.
- Giving the whole two-hour count when you wanted the peak hour.
- Counting at one junction of a corridor and expecting trips for the rest.
- Entering the default light plan, or the plan for the wrong hour.
- Spelling a junction name differently in the file and on the map.

## Where to go next

- [Calibrating to what you saw](28-calibration.md)
- [Signal timing sheet](appendix-signal-timing-sheet.md)
- [Queue and travel time sheets](appendix-queue-and-travel-time-sheet.md)
