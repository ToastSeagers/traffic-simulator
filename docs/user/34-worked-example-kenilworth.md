---
title: "Worked example: a Kenilworth junction"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "25 min read"
task: DOC-07
---

# Worked example: a Kenilworth junction

> **These numbers are invented to show the method. They are not measurements of the real junction.** The counts, the light timings, the queue and the travel time are made up. The simulation figures are real outputs of the app, run on 12 December 2026, but they describe the invented inputs and say nothing about the street. This is pass 1 of the example. Pass 2 will replace the invented numbers with real counts, and it waits until someone collects them.

This page walks through a whole study, from a resident's complaint to a letter to a councillor. Each step links to the page that explains the method, so you can repeat the study at your own junction. The setting is Main Road at Murray Road in Kenilworth, Cape Town, the junction in the app's Kenilworth example map. <!-- verified: public/examples/index.json:2-8 --> On this page "traffic light (robot)" means the signal at the junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

The page uses these files, which you can download from the guide and open in the app:

- [kenilworth-junction.json](examples/kenilworth-junction.json): the map, the trips, the light timings and one scenario.
- [kenilworth-count-sheet.csv](examples/kenilworth-count-sheet.csv): the invented counts, quarter hour by quarter hour.
- [kenilworth-observations.csv](examples/kenilworth-observations.csv): the same counts plus the invented queue and travel time, ready for calibration.

Read every simulator figure as a model result, not a measurement. See [what the numbers mean](11-what-the-numbers-mean.md).

## 1. The annoyance, in a resident's words

> "I leave Murray Road for work at about half past seven. I sit through the light two or three times before I get out onto Main Road. Cars on Main Road go past on green for what feels like a whole minute, and we get a few seconds. Somebody should lengthen our green."

This is the invented complaint of an invented resident. It is a real kind of complaint, and it cannot be tested yet. "Somebody should lengthen our green" has no number, no cost and no measure. The next step makes it testable. See [from annoyance to question](20-from-annoyance-to-question.md).

## 2. The question

Fill in the question card first, before you open the app. Writing it first stops the question drifting to suit the result.

| Part | Answer (invented) |
|---|---|
| Place | The traffic light at Main Road and Murray Road, Kenilworth |
| What annoys you | Murray Road cars wait through several greens on weekday mornings |
| The one change | Move 4 s of green from Main Road to Murray Road. The cycle stays 60 s |
| The period | Weekday mornings in term time, 07:00 to 08:00 |
| Main measure | Mean delay for cars arriving from Murray Road |
| Who might be worse off | Main Road drivers, from both directions. Measure: mean delay on each Main Road approach |
| What stays the same | The same roads, trips, vehicle mix, speed limits and run numbers |
| What would make us drop it | A clear rise in delay on Main Road that is bigger than the fall on Murray Road |
| If the result is "no clear difference" | Say so, and do not ask for the change |

*All the answers in this table are invented for the example.*

The question in one sentence: **in the weekday morning peak, does moving 4 s of green from Main Road to Murray Road shorten the wait on Murray Road, and what does Main Road lose?** It has one change, one place, one period, one measure and a named cost, as page 20 asks.

## 3. Study area and period

Study one junction. This one has three roads: Main Road runs north and south, and Murray Road joins it from the east. <!-- verified: public/examples/kenilworth.json --> The map has a [spawn and exit point](glossary.md#spawn-and-exit-point) at the far end of each road: Main Road north, Main Road south and Murray Road east. The roads are between about 190 m and 350 m long. A queue of about 14 cars, the longest the runs below produce, needs roughly 100 m, so no queue reaches the edge of the map. <!-- verified: public/examples/kenilworth.json -->

The period is the weekday morning peak, 07:00 to 08:00, in school term. The group counted on two ordinary days of the same kind: Tuesday 17 November and Thursday 19 November 2026 (invented dates, outside holidays and public holidays). The second day checks the model. See [study area and period](21-study-area-and-period.md).

Before the count, the group told the ward councillor and the neighbourhood watch (invented), and followed [safety, ethics and privacy](22-safety-ethics-privacy.md). As a sanity check, they looked at a map app's typical traffic for a Tuesday morning, to confirm 07:00 to 08:00 is a busy hour. They did not use it as data. See [sanity checks](26-sanity-checks.md).

## 4. Data collection

Three kinds of data went on three kinds of sheet. This section shows the invented sheets filled in.

### Counts

Two people stood on opposite corners and counted every vehicle at each stop line, by turn, in 15-minute blocks, on both days. Motorcycles, cyclists and pedestrians were left out, as the model does not have them. See [counting vehicles](23-counting-vehicles.md) and the [count sheet](appendix-count-sheet.md). The names are the ones on the map, so the file can find them. <!-- verified: src/sim/observations.ts:28 -->

Day 1, Tuesday 17 November 2026, 07:00 to 08:00. *Invented counts, in vehicles.*

| Movement | 07:00 | 07:15 | 07:30 | 07:45 | Hour (veh/h) |
|---|---|---|---|---|---|
| Main Road south to Main Road north | 80 | 95 | 100 | 75 | 350 |
| Main Road south to Murray Road east | 22 | 26 | 28 | 24 | 100 |
| Main Road north to Main Road south | 58 | 64 | 66 | 62 | 250 |
| Main Road north to Murray Road east | 11 | 13 | 14 | 12 | 50 |
| Murray Road east to Main Road north | 46 | 52 | 54 | 48 | 200 |
| Murray Road east to Main Road south | 34 | 38 | 40 | 38 | 150 |
| All movements | 251 | 288 | 302 | 259 | 1,100 |

The busiest quarter hour is 07:30, with 302 vehicles. The [peak-hour factor](glossary.md#peak-hour-factor) is the hour's total divided by four times the busiest quarter, 1,100 divided by 1,208, about 0.91. See [counting vehicles](23-counting-vehicles.md#find-the-peak-hour-and-the-peak-hour-factor). The same table for Thursday is in the count sheet file, with hour totals of 340, 105, 260, 45, 190 and 160 veh/h, again 1,100 in all. These figures were invented, and the two days were made close on purpose.

See [check your totals](23-counting-vehicles.md#check-your-totals) for how to check a count against itself.

### Light timings

One pair timed ten cycles with a stopwatch on each morning. *Invented averages.*

| Phase | Green | Amber | All red |
|---|---|---|---|
| Main Road, north and south together | 36 s | 3 s | 2 s |
| Murray Road | 14 s | 3 s | 2 s |

The cycle is 36 + 3 + 2 + 14 + 3 + 2 = 60 s. The light is fixed-time, with no sign of detectors. See [timing the lights](24-timing-the-lights.md) and the [signal timing sheet](appendix-signal-timing-sheet.md).

### Queues and travel times

At the start of each Murray Road green, a counter noted the cars queued on Murray Road. A driver in a car timed the trip from the far end of Murray Road, through the junction, to the far end of Main Road north (floating-car method). See [queues and travel times](25-queues-and-travel-times.md). *Invented averages over the hour.*

| Measure | Day 1 | Day 2 |
|---|---|---|
| Queue on Murray Road at the start of green (cars) | 5.0 | 5.5 |
| Travel time, Murray Road east to Main Road north (s) | 90 | 96 |

I wrote these two rows down before I ran the model, and I did not change them afterwards.

## 5. Building or loading the map

The example map already has the right roads, so there was nothing to draw. Open the app, choose **Kenilworth, Murray Road** under **Example maps** and press **Load**. <!-- verified: public/examples/index.json:2-8 --> That map has the junction and the three spawn and exit points. To study your own junction, build the map from [importing roads from OpenStreetMap](14-importing-from-openstreetmap.md) or [building a network](03-building-a-network.md), and use [entering your data](27-entering-your-data.md#1-build-the-map-to-scale) as the checklist.

Then name the four points the way the sheets do, by typing in the **Name** box: <!-- verified: index.html#node-name -->

| Map point | Name |
|---|---|
| The light | Main Road at Murray Road |
| North end of Main Road | Main Road north |
| South end of Main Road | Main Road south |
| East end of Murray Road | Murray Road east |

The finished file is [kenilworth-junction.json](examples/kenilworth-junction.json). To check that it loads, use **Import Map** and pick it. The app says "Map loaded." The file also loads in the test suite with no warnings. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md).

<!-- TODO screenshot -->
![The Kenilworth map with the light and three spawn and exit points, named as on the count sheets](img/34-kenilworth-map.png)

## 6. Entering trips and timings

### Trips

Select each spawn and exit point. Under **Where do cars from here go?**, type the day 1 hour counts beside each destination. <!-- verified: public/help.md:81 --> Each movement becomes one trip. With one junction, **Trips from counts** in the Calibration window gives the same six trips, 1,100 veh/h in all, and it needs no simulation. <!-- verified: src/sim/calibrate.ts:790 --> All vehicles are cars, because the invented counts have no class split. The method is on [entering your data](27-entering-your-data.md#2-enter-the-trips-from-your-counts).

| Trip | Rate (veh/h) |
|---|---|
| Main Road south to Main Road north | 350 |
| Main Road south to Murray Road east | 100 |
| Main Road north to Main Road south | 250 |
| Main Road north to Murray Road east | 50 |
| Murray Road east to Main Road north | 200 |
| Murray Road east to Main Road south | 150 |

*These rates are the invented day 1 counts.*

The example map's own trips are lower than this, so that its light copes. <!-- verified: docs/decisions.md --> These are higher, but the map still runs below capacity: no run of the comparison below was left out as jammed. <!-- verified: src/sim/compare.ts:23, src/sim/compare.ts:24, src/sim/compare.ts:26 --> Each trip keeps one steady rate for the whole run, so the surge inside the hour is not in the model. <!-- verified: src/sim/demand.ts:141 -->

### The light

Select the light. In the plan, type 36 s of green for the Main Road phase and 14 s for the Murray Road phase, with 3 s of amber and 2 s of all red in each. <!-- verified: src/sim/validate.ts:28, src/sim/validate.ts:29, src/sim/validate.ts:30 --> The panel shows the cycle, which should read 60 s. <!-- verified: src/app/ui/phases.ts:227 --> See [junctions and lights](04-junctions-and-lights.md).

### The observations file

The counts, queue and travel time go into one CSV. Each count row is one movement in one quarter hour, on one day, marked `fit` for day 1 and `check` for day 2. <!-- verified: src/sim/observations.ts:24 --> The file is [kenilworth-observations.csv](examples/kenilworth-observations.csv), and its first rows look like this.

```
kind,site,from,to,class,date,start,end,value,set
count,Main Road at Murray Road,Main Road south,Main Road north,,2026-11-17,07:00,07:15,80,fit
count,Main Road at Murray Road,Main Road south,Main Road north,,2026-11-17,07:15,07:30,95,fit
queue,Main Road at Murray Road,Murray Road east,,,2026-11-17,07:00,,5.0,fit
travel,Murray Road east to Main Road north,Murray Road east,Main Road north,,2026-11-17,07:00,,90,fit
```

*Invented values.* The app read 52 rows (48 counts, 2 queues, 2 travel times) and made 16 measures: 8 to fit and 8 held out. <!-- verified: src/app/ui/calibrationText.ts:49 --> The column rules are on [entering your data](27-entering-your-data.md#4-build-the-observations-file).

## 7. Calibration

Calibration asks whether the model of today looks like the street. It must come before any scenario. See [calibrating to what you saw](28-calibration.md) and [changing one thing](29-changing-one-thing.md#start-with-today).

Load the file with **Load observations**, press **Open calibration**, then **Compare now**. <!-- verified: index.html#btn-calibration-load, index.html#btn-calibration-compare --> It runs the map 5 times for an hour, after a 5 minute warm-up. <!-- verified: src/sim/calibrate.ts:432 --> Here is what the app gave, with the default drivers. *Real app output from invented observations.*

| Measure | Observed (day 1) | Simulated | Verdict |
|---|---|---|---|
| Six flows, veh/h | 100 to 350 | 111 to 365 | All 6 meet the target, mean GEH 0.7 |
| Queue on Murray Road east, cars | 5.0 | 13.0 | 8.0 cars off, misses |
| Travel time, Murray Road east to Main Road north | 90 s | 143 s | 59% off, but within 1 minute, so it meets |

On the held-out day the flows again all met the target (mean GEH 0.8). The queue was 13.0 against 5.5, which misses, and the travel time 143 s against 96 s, 49% off, which meets only because of the one-minute allowance. <!-- verified: src/sim/calibrate.ts:68, src/sim/calibrate.ts:72, src/sim/calibrate.ts:74, src/sim/calibrate.ts:76, src/sim/calibrate.ts:78 -->

So the trips are right but the Murray Road queue and journey are much too long. Page 28 gives a list for this. The timings are what the stopwatch gave and the counts agree. The map has one lane each way, so check that against your street. The next item is the drivers.

I ticked **Car time headway** only: one value, 8 observations to fit it to. <!-- verified: src/sim/calibrate.ts:483 --> **Calibrate drivers** tried 11 settings in 43 runs and found a headway of 1.075 s, against 1.20 s before. On fresh runs it fitted better on all three measures, but not enough:

| Measure (fresh runs) | Before | After |
|---|---|---|
| Queue error, fitting set | 8.0 cars | 6.4 cars |
| Queue error, held out | 7.5 cars | 5.9 cars |
| Travel time error, fitting set | 59% | 41% |
| Travel time error, held out | 49% | 33% |

I pressed **Apply to the map**, so the file holds the car time headway of 1.075 s (the window rounds it to 1.07 s). <!-- verified: src/app/ui/calibrationPanel.ts:563 -->

**This is not a good fit, and the page says so.** The flows match, which is what the trips control. The queue still misses its target on both days, and the travel time is 33% to 41% off. The headway sits 0.075 s from the bottom of its searched range of 1.00 to 1.80 s, which is a warning, not a finding. <!-- verified: src/sim/calibrate.ts:408 --> The model may be standing in for something it does not have. The queue and travel-time figures were invented before the model was run, so the gap is not a flaw in the model proper. In a real study a gap like this means going back to the street: re-time the light, recount the queue and check the lanes. Here, because the numbers are invented, I carried on, and I treat the model's absolute queue and delay figures as too high. I rely on the direction and relative size of changes, and I say so in the limits. A model that cannot match the queue within 25% does not earn the right to quote queue figures. <!-- verified: docs/calibration.md:183 -->

Record the change in the calibration log:

| Date | What I changed | From | To | Why | Fit set after | Held-out set after |
|---|---|---|---|---|---|---|
| 12 December 2026 | Car time headway | 1.20 s | 1.075 s | The queue and travel time were too long and flows matched | Flows 6 of 6, queue 6.4 off, travel 41% off | Flows 6 of 6, queue 5.9 off, travel 33% off |

*The log rows hold real app output from invented observations.*

<!-- TODO screenshot -->
![The Calibration window after Compare now, with the Murray Road queue marked as missing its target](img/34-calibration-compare.png)

## 8. The proposal: one change

The question card says the change is to move 4 s of green from Main Road to Murray Road, with the cycle unchanged at 60 s. That is one idea, even though two numbers change. <!-- verified: src/app/ui/scenarioPanel.ts:17 --> Under **Scenario**, press **New**, name it "Murray Road green +4 s", select the light and type 32 s for the Main Road phase and 18 s for the Murray Road phase. The change list should read "1 change from the Base map". See [changing one thing at a time](29-changing-one-thing.md#one-change-at-a-time).

| | Today (Base map) | Proposal |
|---|---|---|
| Main Road green | 36 s | 32 s |
| Murray Road green | 14 s | 18 s |
| Amber and all red | 3 s and 2 s each | The same |
| Cycle | 60 s | 60 s |

*Invented timings.* The scenario is already in [kenilworth-junction.json](examples/kenilworth-junction.json). I chose the size of the change, 4 s, from the question card, before any result.

## 9. The comparison

Under **Compare scenarios** the scenario was ticked. I used 10 runs, a 5 minute warm-up and 30 minutes of measuring, which are the app's starting values, and pressed **Run comparison**. <!-- verified: index.html#compare-warmup, index.html#compare-duration, src/app/compareRun.ts:12, src/app/compareRun.ts:13, src/app/compareRun.ts:14 --> The Base map and the scenario both ran on run numbers 1 to 10, so each pair of runs had the same traffic. <!-- verified: src/app/compareRun.ts:42, src/sim/compare.ts:197 --> No run was left out. The settings are in the results under **Details and how to repeat this comparison**: version 0.5.0, run numbers 1 to 10, 300 s warm-up, 1,800 s measured. Why each setting is there is explained on [a fair comparison](30-fair-comparison.md).

The main figure, picked before the run, was mean delay for cars from Murray Road. I did not change it afterwards.

<!-- TODO screenshot -->
![The Compare results for the Kenilworth example: whole-map figures and the approach figures](img/34-compare-results.png)

## 10. The result, with ranges

All of these are real outputs of the app, from the invented inputs. Each pair shows the average with its 95% range after the plus-or-minus sign, then the difference and the 95% range of the difference. <!-- verified: src/app/ui/compareText.ts:71, src/app/ui/compareText.ts:84, src/app/ui/compareText.ts:94 --> See [reading results honestly](31-reading-results.md).

**Whole map.** *Simulation results from invented inputs.*

| Figure | Today | With the change | Difference and 95% range | Verdict |
|---|---|---|---|---|
| Mean delay at junctions | 26.7 ± 3.9 s | 22.0 ± 2.2 s | -4.6 s (-17%), -8.0 to -1.3 s | Better |
| Journey time, with waiting to enter | 57.6 ± 3.9 s | 53.6 ± 2.2 s | -4.0 s (-7%), -7.3 to -0.7 s | Better |
| Stops per car | 0.76 ± 0.09 | 0.75 ± 0.06 | -0.01, -0.10 to +0.07 | No clear difference |
| Cars finishing their trip | 1,082 ± 44 veh/h | 1,090 ± 43 veh/h | +8 veh/h, +2 to +14 | No clear difference |
| Longest queue on any approach | 14.5 ± 1.7 | 14.3 ± 2.4 | -0.2, -2.7 to +2.3 | No clear difference |
| Cars not finished at the end | 21.7 ± 2.9 | 16.0 ± 2.8 | -5.7 (-26%), -8.8 to -2.6 | Better |

Cars finishing their trip shows "No clear difference" although its range is above zero. The app asks for a difference of at least 1% of today's figure, here about 11 veh/h, and the gain was 8. <!-- verified: src/sim/stats.ts:185-198 -->

**By approach.** The names in the app are by compass direction of the arrival. *Simulation results from invented inputs.*

| Approach | Today | With the change | Difference and 95% range | Verdict |
|---|---|---|---|---|
| Murray Road, from the east: mean delay | 57.7 ± 10.5 s | 26.9 ± 2.3 s | -30.7 s (-53%), -39.9 to -21.6 s | Better |
| Murray Road, from the east: mean queue | 4.3 ± 1.0 | 1.8 ± 0.2 | -2.5, -3.3 to -1.7 | Better |
| Main Road, from the south: mean delay | 16.2 ± 2.5 s | 26.4 ± 4.4 s | +10.2 s (+63%), +6.7 to +13.7 s | Worse |
| Main Road, from the south: mean queue | 1.2 ± 0.3 | 2.2 ± 0.5 | +1.0, +0.6 to +1.4 | Worse |
| Main Road, from the north: mean delay | 7.2 ± 0.9 s | 9.3 ± 0.8 s | +2.1 s (+29%), +1.7 to +2.5 s | Worse |
| Main Road, from the north: mean queue | 0.3 | 0.4 | +0.1 | No clear difference |

<!-- verified: src/app/ui/compareResults.ts:142, src/sim/compare.ts:211 -->

Read this in words. In this model, with these invented trips, the change cut the mean delay of a car from Murray Road by about 31 s, and the true average cut probably lies between 22 and 40 s. It raised the delay of a car from the south on Main Road by about 10 s, between 7 and 14 s, and from the north by about 2 s. The whole-map average falls by about 5 s a junction crossing, because Murray Road's saving is large, and it hides who loses. Delay is per junction crossing, not per trip. <!-- verified: src/sim/metrics.ts:421-433 --> The journey-time figure is a better guide to a whole trip. <!-- verified: src/sim/compare.ts:58 -->

The ranges come only from the random draws in the model. They do not include errors in the invented counts or timings, or in the model itself. <!-- verified: src/app/ui/compareResults.ts:168, src/app/ui/compareResults.ts:173 -->

## 11. Who wins and who loses

| Who | What changes in the model | Size |
|---|---|---|
| Drivers leaving Murray Road | Less waiting, shorter queue | About 31 s less a car, queue from 4.3 to 1.8 |
| Drivers on Main Road coming from the south | More waiting | About 10 s more a car, the biggest loss |
| Drivers on Main Road coming from the north | A little more waiting | About 2 s more a car |
| Everyone, on the whole-map average | Less delay and fewer cars left unfinished | About 5 s a crossing, and about 6 fewer cars at the end |

*Simulation results from invented inputs.*

The loss on Main Road is real in the model. The south approach carries 450 veh/h in the invented counts, more than Murray Road's 350. Murray Road's gain per car is about three times the south approach's loss per car, but Main Road carries more cars. Whether that trade is worth it is not the model's to say. The City, and the people who use both roads, must weigh it. This is what [reading results honestly](31-reading-results.md#worked-example-reading-the-corridor-result) means by showing both sides. Taxis, buses and people on foot are not in this study, so we cannot say how they fare.

## 12. Limits

State these in the write-up. They are the limits of this example. <!-- verified: public/help.md:214 -->

1. **The numbers are invented.** Nothing here describes the real junction. That is the biggest limit by far.
2. **The model did not match the queue.** On both days the model's Murray Road queue was 6 to 8 cars longer than the invented one. Its absolute queue and delay figures are probably too high. Rely on direction and relative size only.
3. **Cars only.** There are no taxis, buses, trucks, motorcycles, cyclists or pedestrians. A busy crossing that holds up turners would not show.
4. **One steady rate for the hour.** The surge inside the peak is not in the model. <!-- verified: src/sim/demand.ts:141 -->
5. **Fixed-time light, one plan.** The stopwatch plan was typed in. A light that adapts to traffic would behave differently.
6. **Two days of counts only,** both in term time, and only 07:00 to 08:00. The guide advises a quarter hour either side.
7. **Neighbouring lights are not modelled.** Each approach is cut at the map edge.
8. **A model is not a promise.** It shows what its rules give for the trips we typed. <!-- verified: src/sim/rng.ts:2 -->

See [limits and known issues](10-limits-and-known-issues.md).

## 13. The one-page summary, filled in

This is the sheet from [the one-page summary template](appendix-one-page-summary.md), filled in with the invented numbers. See [writing it up](32-writing-it-up.md). Every figure on it is from the example, so the box at the top is part of the sheet.

**ILLUSTRATIVE: These numbers are invented to show the method. They are not measurements of the real junction.**

**Main Road at Murray Road, Kenilworth: 4 s more green for Murray Road in the morning peak**

**The question.** Would moving 4 s of green from Main Road to Murray Road in the weekday morning peak cut delay on Murray Road, and what would Main Road lose? **By:** [your name or group]. **Date:** 12 December 2026.

| | |
|---|---|
| Where and when | Main Road at Murray Road, Kenilworth, on Tuesday 17 and Thursday 19 November 2026, 07:00 to 08:00, in school term. |
| The data | Two people counted cars by hand, in 15-minute blocks, on count sheets. The light was timed with a stopwatch over ten cycles. Counts could be about 5% out. All invented. |
| Does the model match? | Flows: all six matched on both days (mean GEH 0.7 and 0.8). Queue on Murray Road: the model gave 13 cars after adjusting driver headway to 1.075 s, against about 5 observed, and still missed. Travel time was 33% to 41% off. The model overstates the Murray Road queue. |
| The change | Murray Road green 14 s to 18 s, Main Road green 36 s to 32 s, cycle unchanged at 60 s. |

**Result in the model** (10 runs of 30 min, run numbers 1 to 10, warm-up 5 min). Figures are averages with the 95% range of the difference.

| Approach or figure | Today | With the change | Difference and 95% range | Verdict |
|---|---|---|---|---|
| Murray Road, from east: delay a car | 57.7 s | 26.9 s | -30.7 s (-39.9 to -21.6 s) | Better |
| Main Road, from south: delay | 16.2 s | 26.4 s | +10.2 s (+6.7 to +13.7 s) | Worse |
| Main Road, from north: delay | 7.2 s | 9.3 s | +2.1 s (+1.7 to +2.5 s) | Worse |
| Journey time, whole map | 57.6 s | 53.6 s | -4.0 s (-7.3 to -0.7 s) | Better |

**Who gains and who loses.** Gains: drivers leaving Murray Road, by about 31 s a car. Loses: drivers on Main Road from the south, by about 10 s a car, and from the north, by about 2 s a car.

| | |
|---|---|
| Assumptions | Traffic from invented counts of 17 November 2026. Fixed-time light. Cars only. No pedestrians, cyclists, weather or crashes. Model version 0.5.0. |
| Limits | 1. Invented numbers. 2. Two days of counts, one hour each. 3. The model did not match the observed queue. This is a model, not a promise. |
| Our request | Please try the change for four weeks and measure the queue and the wait on both roads. |
| Who we are | [Your name or group], Kenilworth, ward [ward number]. Contact: [email or phone]. Files on request: count sheets, map file, results CSV, report. |

*Made with the Traffic Simulator guide (CC BY 4.0). Model results are not measurements of the street.*

## 14. The councillor email, filled in

This is the email from [the councillor email template](appendix-councillor-email.md), filled in. The words in square brackets stay as placeholders, because a real study would use real names. Read [what not to claim](32-writing-it-up.md#what-not-to-claim) and [talking to the City](33-talking-to-the-city.md) before you send anything like it.

**ILLUSTRATIVE: the numbers below are invented. Do not send this email as it stands.**

**Subject:** Main Road at Murray Road: a small timing idea, with a one-page summary

Dear [Councillor's title and surname],

I live in Kenilworth, in ward [ward number]. I am writing for [a group of residents] about the junction of Main Road and Murray Road, where the morning queue from Murray Road is long.

Over two mornings in November 2026, two of us counted traffic at the junction from 07:00 to 08:00. We then built a computer model of the junction and tested one change: 4 seconds more green for Murray Road, taken from Main Road, with the cycle unchanged.

In the model, the change gave about 31 seconds less delay for each car leaving Murray Road, and about 10 seconds more for each car arriving on Main Road from the south, and about 2 seconds more from the north. This is a model, not a promise. It leaves out pedestrians, cyclists, taxis and buses, our counts are from two mornings only, and the model's queue on Murray Road was longer than the one we saw. The attached one-page summary has the details and the limits.

We are not asking for a large project. We ask for one thing: that someone in the City's transport department looks at this timing change and tells us whether it is worth trying for four weeks.

Could you tell me who in the City is the right person to send this to? I would be glad to meet, or to speak at the subcouncil meeting if that helps.

I have attached the summary, and I can send our counts and the model file on request.

Thank you for your time.

Yours sincerely,

[Your name]
[Your street]
[Your phone number or email]

Attached: one-page summary.

## What pass 2 will change

This is pass 1. The method, the files and the screens are real, and the simulation results are real outputs of the app. The inputs are not. Pass 2 replaces the invented counts, timings, queue and travel time with real ones, collected by the owner or a volunteer, and reruns calibration and the comparison. It will give real screenshots, say who counted and when, and may change the story. If the real queue matches the model, the calibration step will be shorter. If not, it will be the main finding.

## Where to go next

- [Entering your data](27-entering-your-data.md)
- [Calibrating to what you saw](28-calibration.md)
- [A fair comparison](30-fair-comparison.md)
- [Writing it up](32-writing-it-up.md)
