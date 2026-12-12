---
title: "Calibrating to what you saw"
audience: [advocate, student]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "16 min read"
task: DOC-17
---

# Calibrating to what you saw

[Calibration](glossary.md#calibration) checks whether the model puts the same traffic through your junction, and builds the same queues and trip times, as the ones you recorded. It then lets you nudge a few settings to close small gaps. It makes the model fit your data. It does not make the model true. <!-- verified: docs/calibration.md:11 -->

This page is the human method. It covers what to compare, what you may change, when to stop and what to do if the model will not fit. [Entering your data](27-entering-your-data.md) comes first, because you need the map, the trips, the light timings and the observations file ready. On this page, "traffic light (robot)" means the signal at a junction.

## What calibration is, and is not

A calibrated model matches the hours, days and junctions you calibrated on. Using it for another time of day, heavier traffic or a changed layout goes beyond your data. Say so whenever you show such a result. <!-- verified: docs/calibration.md:16 --> Two settings can match the same counts equally well and still give different answers to a "what if". <!-- verified: docs/calibration.md:18 --> See [what the numbers mean](11-what-the-numbers-mean.md).

Compare the model with your sheets on four things:

| What you saw | What the model gives | Where it came from |
|---|---|---|
| Vehicles through each movement | Flow, in vehicles per hour (veh/h) | [Count sheet](appendix-count-sheet.md) |
| Queue when the green starts | Mean queue on the approach, in vehicles | [Queue sheet](appendix-queue-and-travel-time-sheet.md) |
| Time over a measured stretch | Travel time between two junctions, in seconds | [Travel-time sheet](appendix-queue-and-travel-time-sheet.md) |
| How fast a queue clears | The discharge rate check, in vehicles an hour per lane | A separate button, below |

<!-- verified: src/sim/observations.ts:23, public/help.md:225 -->

The residual queue (cars left at the end of green) is not a row in the file. Use it as your own check. If your street leaves a residual queue every cycle, the model should too. <!-- verified: src/sim/observations.ts:23 -->

## What you may adjust and what you may not

Write these rules down before you start. They keep the calibration honest.

| You may adjust | Within |
|---|---|
| The trips, if the model's flows are off | The error of your counts. Hand counts are rarely better than about 5% (see [counting vehicles](23-counting-vehicles.md)) |
| The speed limit, if you measured the free-flow speed | What you measured |
| The mean speed factor, instead of the limit | 0.9 to 1.1 <!-- verified: src/sim/calibrate.ts:410 --> |
| The car time headway | 1.0 to 1.8 s <!-- verified: src/sim/calibrate.ts:408 --> |
| The car acceleration | 1.0 to 2.0 m/s² <!-- verified: src/sim/calibrate.ts:409 --> |
| The start-up reaction time | 0.1 to 0.8 s <!-- verified: src/sim/calibrate.ts:413 --> |

You may **not**:

- change anything to make your proposal look good;
- change any setting after you have seen your proposal's result;
- change taxis, buses or trucks: calibration changes cars only <!-- verified: index.html:1056 -->;
- change more values than you have observations. The app refuses to start. <!-- verified: src/sim/calibrate.ts:483 -->

The last rule is why one or two values is best. With more free values than numbers to match, any answer fits and none means anything. <!-- verified: src/sim/calibrate.ts:483 --> The car time headway alone is usually the right first choice. <!-- verified: docs/calibration.md:148 -->

Calibrate first, then freeze the settings, then test your proposal. Record every change in the calibration log at the end of this page.

## Run it in the app

The calibration works on the map that is open: the Base map, or a scenario. <!-- verified: src/app/ui/calibrationPanel.ts:296 -->

1. Open the map, with your trips and light timings already entered.
2. In the **Calibration** box (under Green waves), press **Load observations** and pick your CSV file. <!-- verified: index.html:315, index.html:323 -->
3. Press **Open calibration**. The window works through the steps in order. <!-- verified: public/help.md:217 -->
4. Under **Observations**, read the summary. It says how many rows were read and how many are fitting or held out. Rows the app cannot use are listed with their line numbers and reasons. <!-- verified: src/app/ui/calibrationText.ts:33, src/app/ui/calibrationText.ts:69 -->
5. Press **Compare now**. It runs the map 5 times for an hour, after a 5 minute [warm-up](glossary.md#warm-up), and puts each measure next to what you observed. <!-- verified: index.html:1028, src/sim/calibrate.ts:432 -->
6. If the flows are off, press **Trips from counts**, then **Fit demand**. <!-- verified: public/help.md:221 -->
7. If a gap remains, tick one or two values and press **Calibrate drivers**. <!-- verified: public/help.md:222 --> The search takes at most 3 minutes. <!-- verified: src/sim/calibrate.ts:433 -->
8. Press **Apply to the map** (one Undo step) or **Add as a scenario**. <!-- verified: src/app/ui/calibrationPanel.ts:563, src/app/ui/calibrationPanel.ts:567 --> Calibrated driver values are saved in the map file. <!-- verified: public/help.md:223 -->
9. **Measure discharge rate** shows how fast a queue of cars leaves a green light with the open map's drivers. <!-- verified: public/help.md:225 --> The default cars give about 1,680 cars an hour per lane, a little under the 1,800 to 1,900 usually assumed for real lights. <!-- verified: public/help.md:225, src/sim/discharge.ts:51 --> The check uses a 30 s green. If a green is too short for it to time any cars past the first 4 (under about 14 s), it says so and gives the length it needs, instead of a figure. <!-- verified: src/sim/discharge.ts:70, src/app/ui/calibrationText.ts:239 -->

<!-- TODO screenshot -->
![The Calibration window after Compare now, showing observed and simulated figures side by side](img/28-calibration-compare.png)

## Read the results

Each measure gets one simulated figure, the mean over the runs, and a "run to run" spread beside it. A difference smaller than the spread means nothing. <!-- verified: src/app/ui/calibrationPanel.ts:139 -->

| Measure | Target for a good match | Where it comes from |
|---|---|---|
| Flow | [GEH statistic](glossary.md#geh-statistic) under 5 <!-- verified: src/sim/calibrate.ts:68 --> | UK Department for Transport, TAG unit M3.1 |
| Travel time | Within 15%, or within 1 minute if that is more <!-- verified: src/sim/calibrate.ts:72, src/sim/calibrate.ts:74 --> | The same guide |
| Queue | Within 25%, or within 2 vehicles if that is more <!-- verified: src/sim/calibrate.ts:76, src/sim/calibrate.ts:78 --> | This tool's own judgement, not a standard |

<!-- verified: src/app/ui/calibrationText.ts:122 -->

GEH compares a modelled flow M with a counted flow C, both in veh/h. It is the square root of 2 times (M minus C) squared, divided by (M plus C). <!-- verified: src/sim/calibrate.ts:59 --> It is fair to both small and large flows.

The standard TAG asks for is that more than 85% of flows, and more than 85% of travel times, meet their target. <!-- verified: src/sim/calibrate.ts:70, src/app/ui/calibrationText.ts:150 --> The window says "Meets the TAG guideline" or "Does not meet" for the fitting set and for the held-out set. <!-- verified: src/app/ui/calibrationText.ts:150 -->

### When is it good enough?

A rule of thumb is that each measure is within about 20%. The app's own targets are close to that, and they are the ones to use. It is a rule of thumb because your counts have their own error. One day also differs from another. A tighter match would only fit noise. A good fit needs all of these:

1. The fitting set meets the guideline.
2. The **held-out** set meets it too. This is the real evidence, because the model never saw those rows.
3. No calibrated value sits at the edge of its range. A value at the edge is a warning, not a finding. <!-- verified: docs/calibration.md:183 -->
4. The model still behaves sensibly when you watch it run.

The one-minute allowance is generous for a short trip. On a stretch that takes 60 s, a model that takes 76 s is 26% off and still "meets" the target. <!-- verified: src/sim/calibrate.ts:74 --> Look at the percentage as well as the verdict.

### Validate on a second period

Calibrate on one day and check on another. Mark the second day `check` in the file. <!-- verified: src/sim/observations.ts:24 --> A second period, or a second junction, is the best check. If the fit holds, you can say the model was checked against data it did not see. If it does not, say that instead.

## A real run, step by step

These runs were made in the app on 12 December 2026 with invented figures. They show what the screens give. They are not evidence about a real road.

### Run A: the T-junction, good

The map is the "T-junction with a light" example. The file is the one in [entering your data](27-entering-your-data.md). The app read 16 rows (12 counts, 2 queues, 2 travel times) and made 16 measures: 8 to fit and 8 held out. <!-- verified: src/app/ui/calibrationText.ts:49 -->

1. **Trips from counts**, then **Apply to the map**. The six trips took the values of the six counts.
2. **Compare now**, with day 1 rows only and the default light plan (15 s green for each road, cycle 40 s). Flows: all 6 meet the target (mean GEH 0.3). Queue: 6.1 vehicles against 6.0 observed. Travel time: 76 s against 60 s, which is 26% off but within 1 minute, so it "meets" the target.
3. I then typed the timing sheet's plan into the light. The main road got 25 s of green and the side road 20 s, with 3 s amber and 2 s all red. The cycle is then 55 s. <!-- verified: src/sim/signalPlan.ts:173 -->
4. **Compare now** again, with the full file:

| Set | Flows | Queue | Travel time |
|---|---|---|---|
| Fitting (day 1) | 6 of 6 meet, mean GEH 0.3 | 1.1 vehicles off | 2% off |
| Held out (day 2) | 6 of 6 meet, mean GEH 0.7 | 1.6 vehicles off | 5% off |

Both sets meet the TAG guideline. The model already matches, so there is little to calibrate.

5. I ticked **Car time headway** only: 1 value, 8 observations to fit it to. **Calibrate drivers** tried 12 settings in 46 runs. Then it said: "The search found values that fitted its own runs better, but on fresh runs they fit no better than the current ones, so they are not offered." The best headway it found was 1.50 s, against 1.20 s now. On fresh runs it fitted the queue better (0.3 vehicles off instead of 1.1). It fitted the travel time worse (15% off instead of 2%). <!-- verified: src/app/ui/calibrationText.ts:228, src/sim/calibrate.ts:731 -->

The drivers stayed at their defaults. When the model already meets the targets, leaving the drivers alone is a result, and you can say "no driver calibration was needed".

### Run B: the model cannot carry the counts

This used a heavier invented count set on the same map: 700 vehicles an hour on the west approach. After **Trips from counts**, with the default plan:

| Measure | Observed | Simulated | Verdict |
|---|---|---|---|
| West to east flow | 560 veh/h | 274 veh/h | GEH 14.0, misses |
| West to side road flow | 140 veh/h | 74 veh/h | GEH 6.4, misses |
| Queue on Main road west | 9.0 vehicles | 26.8 vehicles | 17.8 off, misses |
| Travel time, west to east | 60 s | 290 s | 383% off, misses |

I then tried 40 s of green for the main road and 18 s for the side road. The west to east flow rose to 364 veh/h (GEH 9.1). The queue stayed at 27.1 vehicles. Changing the lights did not fix it.

The map's roads have one lane each way, and the right-turners share it. <!-- verified: src/sim/graph.ts:12 --> A real junction with these counts probably has more lanes or a turning pocket. This is the case to look at your map and your counts, not the drivers. See the next section.

### A caution about Fit demand

In a Corridor test with counts at one light only, **Fit demand** made the flows match but made everything else worse. The queue error went from 0.8 to 35.1 vehicles and the travel time error from 32% to 150%. The trips had grown past what the lights could carry. **Fit demand** scales trips until the flows at the counts match, so it can push a map into overload. <!-- verified: src/sim/calibrate.ts:27 --> Read every kind of measure before you press **Apply**, not the flows alone. The app now warns you when this happens: if a queue or travel time ends up clearly further from what you measured, the result opens with "The counts now match, but queues and journey times are further from what you measured." <!-- verified: src/app/ui/calibrationText.ts:76, src/sim/calibrate.ts:910 -->

## When it will not fit

Work down this list in order. Stop when the model fits.

1. **Are the light timings right?** A wrong plan spoils everything after it. Check them against your [timing sheet](appendix-signal-timing-sheet.md), for the hour you counted.
2. **Are the counts and the map consistent?** What goes in should come out, to within about 5%. If you counted 560 vehicles in and 300 out, one count or one road is wrong.
3. **Does the map match the street?** Check lanes, turn arrows, road lengths and one-way roads. See [lanes and turn arrows](12-lanes-and-turn-arrows.md).
4. **Did the real approach have a residual queue every cycle?** Then your count is what got through, and your demand was higher. The model cannot know. Say so.
5. **Is the gap one of the model's limits?** The model has no pedestrians and no motorcycles. Each trip has one steady rate and one quickest route. <!-- verified: public/help.md:214, src/sim/demand.ts:141 --> A crossing full of people, or a surge inside the hour, will not show. See [limits and known issues](10-limits-and-known-issues.md).
6. **Can one driver value explain it?** Tick the car time headway only, with a second day to check. If the answer lands at the edge of its range, the model is standing in for something else.
7. **Still no fit?** Say so in your write-up. An honest finding is worth more than a number you forced. For example: "The model could not match the observed queue within 25%, so its queue figures are not used."

Do not keep turning dials until the proposal looks good. That is the one thing you may not do.

## Calibration log

Keep one row for every change, in the order you made them. Copy this table into your write-up.

| Date | What I changed | From | To | Why (from my data, not the result) | Fit set after | Held-out set after |
|---|---|---|---|---|---|---|
| | | | | | | |
| | | | | | | |
| | | | | | | |

Above the table, note the date and time of your counts, who counted, the weather and anything unusual. Add the file name and the map or scenario that was open.

## Checklist

- [ ] My light timings and trips are entered before I calibrate.
- [ ] My file has `fit` and `check` rows, and the check rows are a different day or place.
- [ ] I ticked no more values than I have observations, and preferably one.
- [ ] I looked at flows, queues and travel times, not flows alone.
- [ ] No value is at the edge of its range.
- [ ] I did not change anything after seeing my proposal's result.
- [ ] I filled in the calibration log.
- [ ] I said which hours and which junction the model is calibrated for.

## Where to go next

- [Changing one thing](29-changing-one-thing.md)
- [Fair comparison](30-fair-comparison.md)
- [Reading results](31-reading-results.md)
- [Entering your data](27-entering-your-data.md)
