---
title: "What the numbers mean and do not mean"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-04
---

# What the numbers mean and do not mean

A number from the simulator is a measurement of the model, not of the street. It tells you what the model's rules produce with the trips, lights and road speeds you entered. It can support a careful statement. It cannot support a promise.

This page shows what each kind of result can and cannot support. It uses real numbers from the two-junction test map, so you can see how much results move. For how the model works, see [how the simulation works](09-how-it-works.md). For what it leaves out, see [limits and known issues](10-limits-and-known-issues.md).

## The test map used for the numbers

The numbers on this page come from `tests/fixtures/two-junctions.json`. It has a traffic light (robot) at Junction A and an uncontrolled junction at B, with 30 trips between 6 entry and exit points. At full demand the trips add up to 3,120 vehicles per hour (veh/h). <!-- verified: tests/fixtures/two-junctions.json:22 -->

At full demand the map is overloaded. So we also ran it at 35% of every trip (about 1,090 veh/h), which it carries comfortably, and at 50% (about 1,560 veh/h), which is close to its limit.

Unless we say otherwise: ten runs (run numbers 1 to 10), a 5-minute warm-up and 30 minutes measured. These are the Fast run and Compare box defaults. <!-- verified: index.html#fast-warmup, index.html#fast-duration, index.html#compare-seeds, src/app/compareRun.ts:14 -->

## What you may say

You may say things of this form:

> "In this model, with these trips, lights and speeds, the average delay at the junction was about 14 s (95% range 12.7 to 14.8 s, ten runs, run numbers 1 to 10)."

> "With the same traffic in every run, the model gave less delay on average with the new plan than with the old one, and the difference was larger than the run-to-run noise."

> "The model could not show a difference between the two plans in this test."

Each of these says what was done, how much, and that it comes from a model.

## What you may not say

Do not say:

- "The junction **will** have a 14 s delay." The model does not predict the street.
- "The new plan **will** cut delay by 20%." A percentage from a model is a size of effect in the model.
- "There is **no** difference." "No clear difference" means the test could not tell. It does not mean the two are the same.
- "The City must do X because the simulator says so." A model is one piece of evidence beside counts, observation and a professional's judgement.
- Any number from one run, or from a run that gridlocked.

## What each kind of result can and cannot support

| Result | Can support | Cannot support |
|---|---|---|
| Watching a run | Seeing why a queue forms. Spotting something wrong: cars stuck, a lane blocked, a light that never goes green. | Any number to quote. You see one run only. |
| One Fast run | A quick look at one run number. The same run number always gives the same figures. | A typical value. One run is a single roll of the dice. |
| An average of many runs, with its 95% range | "In this model the average is about X, probably between A and B." | What the street does. Anything outside the conditions you entered. |
| "Better" or "Worse" in a comparison | "In this model, with the same traffic, plan B gave less (or more) of this measure on average, and the difference is clear." | How large the real change would be. Whether the change is worth its cost. |
| "No clear difference" | "This test could not show a difference." | "There is no difference." More runs may show one. |
| "Unreliable" | That the map was overloaded or jammed in some runs, so they were left out. | Any verdict. Fix the map first. |
| A calibrated model | "On these counts, the model matches within the tolerance." | Another time of day, much heavier traffic or a changed layout. That is a guess beyond the data. |
| An optimiser result | "A plan that the model prefers, and that was better on fresh runs." | A plan that is best on the street. |

<!-- verified: src/sim/stats.ts:159, src/sim/compare.ts:26, src/sim/optimise.ts:370, docs/calibration.md:16 -->

## One run against an average

Every run has its own arrival times and its own drivers. So every run gives a different answer. <!-- verified: src/sim/rng.ts:2 -->

On the test map at 35% of the trips, ten runs gave these figures:

| Figure | Average | Spread between runs (sd) | Lowest | Highest |
|---|---|---|---|---|
| Mean delay at junctions | 13.7 s | 1.5 s | 11.6 s | 15.8 s |
| Journey time (with waiting to enter) | 93.9 s | 3.1 s | 87.6 s | 98.0 s |
| Cars finished (in 30 minutes) | 548 | 23 | 503 | 581 |
| Longest queue on any approach | 10.4 cars | 2.8 cars | 7 cars | 15 cars |

A single run of delay could be 15% above or below the average. A single run of the longest queue could be 44% above or 33% below it.

Near the limit of the map (50% of the trips) the spread is far larger:

| Figure | Average | Spread between runs (sd) | Lowest | Highest |
|---|---|---|---|---|
| Mean delay at junctions | 52.3 s | 12.9 s | 24.4 s | 68.8 s |
| Longest queue on any approach | 40.8 cars | 11.9 cars | 17 cars | 52 cars |

Run number 1 alone gave 40.2 s, which is 23% below the average of ten.

The more runs, the narrower the 95% range of the average. Here are runs of the 50% map, taken in order from run number 1:

| Runs | Average delay | 95% range, plus or minus |
|---|---|---|
| 3 | 40.4 s | 39.8 s |
| 5 | 49.6 s | 21.3 s |
| 10 | 52.3 s | 9.3 s |
| 20 | 54.7 s | 5.7 s |
| 30 | 54.7 s | 4.1 s |

With three runs the range is as wide as the average itself. That is why the Compare box starts at 10 runs and warns if you use fewer. <!-- verified: src/app/compareRun.ts:14, src/app/ui/compareText.ts:24 -->

## Warm-up and run length

The first minutes of a run start from an empty map. The model leaves that part out of the averages. This is the [warm-up](glossary.md#warm-up). <!-- verified: src/sim/metrics.ts:20 -->

On the 50% map, leaving out the warm-up made mean delay 52 s rather than 43 s. Without a warm-up the figures were 17% too low. On the 35% map the difference was small: 13.7 s against 13.2 s.

The warm-up helps only if the map reaches a steady state. Look at what happens when you lengthen the run, with the same 5-minute warm-up:

| Run length | Mean delay, 35% of trips | Mean delay, 50% of trips |
|---|---|---|
| 5 minutes | 13.0 s | 27.1 s |
| 15 minutes | 13.8 s | 38.9 s |
| 30 minutes | 13.7 s | 52.3 s |
| 60 minutes | 14.1 s | 80.6 s |

At 35% the answer settles near 14 s. At 50% it keeps rising, because some approach is asked to carry more than it can. When the number grows with the run length, the map is overloaded and the figure has no single value. Lower the trips until it settles, or say what the figure depends on.

A run that gridlocks or ends with a large queue still waiting to enter is left out of the averages. At full demand on the test map, 2 of 10 runs gridlocked and 7 ended with a large queue. Only 1 was usable. <!-- verified: src/sim/compare.ts:26 -->

## Calibration

[Calibration](glossary.md#calibration) means adjusting the model so it matches counts you made. It makes the model fit your data. It does not make the model true. <!-- verified: docs/calibration.md:11 -->

- A calibrated model matches the hours, days and junctions you calibrated on. Using it for another time or a changed layout goes beyond the data. <!-- verified: docs/calibration.md:16 -->
- Two different settings can match the same counts equally well and still give different answers to a "what if". <!-- verified: docs/calibration.md:18 -->
- The app refuses to fit more values than you have observations. <!-- verified: src/sim/calibrate.ts:475 -->
- It offers new values only if they also fit better on fresh runs and on counts held out of the fit. <!-- verified: src/sim/calibrate.ts:471 -->
- A fitted value at the edge of its range is a warning, not a finding. <!-- verified: docs/calibration.md:183 -->
- No open counts or signal timings for Cape Town were found, so you must collect your own. See [counting vehicles](23-counting-vehicles.md). <!-- verified: docs/calibration.md:217 -->

## Why a difference smaller than the spread means nothing

Take a change at Junction A on the 35% map: every green goes from 15 s to 20 s. Ten paired runs gave this:

| Figure | Base | New | Difference | 95% range of the difference | Verdict |
|---|---|---|---|---|---|
| Mean delay | 13.7 s | 14.2 s | +0.5 s | -0.5 to +1.5 s | No clear difference |

The runs themselves differ from each other by about 1.5 s. A difference of 0.5 s is smaller than that. You cannot tell it from luck. Trying greens of 8, 10 and 25 s gave the same verdict each time.

The simulator does not judge by eye. It pairs the runs. In each pair, the base and the new plan get the same arrivals and the same drivers. So it can find a difference smaller than the spread of single runs, if the effect is steady. Try more demand instead of a signal change:

| Change to all trips | Difference in mean delay (10 runs) | Verdict with 10 runs | Verdict with the first 3 runs |
|---|---|---|---|
| 3% more | +0.6 s (0.005 to 1.25 s) | Worse, but only barely | No clear difference |
| 10% more | +3.1 s (1.5 to 4.7 s) | Worse | No clear difference |
| 20% more | +10.7 s (6.9 to 14.6 s) | Worse | No clear difference |
| 40% more | +36.1 s (28.3 to 43.9 s) | Worse | No clear difference |

<!-- verified: src/sim/stats.ts:124, src/sim/stats.ts:159 -->

So the rule is:

1. Do not compare two averages by eye. At 10% more trips, single runs overlap: 11.6 to 15.8 s for the base and 12.4 to 21.2 s for the new case. Yet the paired test says "Worse" clearly.
2. Use the verdict the app gives. It is "Better" or "Worse" only when the 95% range of the paired difference leaves out zero and the average difference is big enough to matter: at least 0.5 s for a time, 0.05 stops, 0.5 cars in a queue, or 1% of the baseline, whichever is larger. A tiny difference with a tight range, such as 0.0002 s, is "No clear difference". <!-- verified: src/sim/stats.ts:185-217 -->
3. If the verdict is "No clear difference", say that. Do not read the size of the mean difference as a result.
4. If you need to tell a small difference from noise, run more times. The range narrows slowly: four times as many runs make it about half as wide.

Even a clear verdict only says the difference is real in the model. It does not say it is large enough to matter on the street. Judge that separately.

## How to word a finding fairly

| Not fair | Fair |
|---|---|
| "The simulation proves the new lights will cut delay by a third." | "In a model of the junction, the new plan gave about a third less delay on average over 10 runs (95% range 24% to 41%). The model has not been checked against counts here." |
| "Option B is better." | "Option B gave less mean delay than option A on all measures where the model gave a clear verdict. On queue length it could not tell them apart." |
| "The change makes no difference." | "In 10 runs the model could not show a difference. A small difference could still exist." |
| "Peak delay is 14 s." | "In the model, with the trips we entered for 07:30 to 08:30, mean delay at the junction was about 14 s." |

The numbers in the table above are made up to show the wording. They are not from the test map.

When you publish a result, add: <!-- verified: src/sim/provenance.ts:209 -->

- the map and the scenario names;
- the trips and where they came from (counts, a guess);
- the warm-up, the run length, and how many runs, with their run numbers;
- the app version;
- the "fingerprint" from the Details box, which lets someone repeat the run exactly. <!-- verified: src/sim/provenance.ts:11, docs/handoff/tracker/status.json:256 -->

Say what is left out. At the least: pedestrians, cyclists, weather and incidents.

## Questions to ask of any simulation result

1. What was entered, and where did it come from: counts, or a guess?
2. Was it calibrated, and on what data, from which days?
3. How many runs, and what is the range?
4. Were any runs left out as gridlocked or overloaded?
5. Does the figure settle as the run gets longer, or keep rising?
6. Is the difference bigger than the run-to-run noise?
7. What does the model leave out that matters here?
8. Has anyone compared the model with the street: a queue seen, a time on a stopwatch?
9. Who gains and who loses, and does the model show them separately (each approach, each exit)?
10. Could someone else repeat it from the information given?

## Why two runs differ

Two runs of one map differ because chance enters in three places: when each car arrives, how fast each driver likes to go, and which type of vehicle each one is. The stops and hails of a taxi (a [minibus taxi](glossary.md#minibus-taxi)) are also random. <!-- verified: src/sim/physics.ts:54, src/sim/physics.ts:1012 -->

The same run number gives the same chances, so the same map and run number give the same figures. We repeated run number 1 of the full-demand test map: both runs finished 796 cars with a mean delay of 170.4 s. The run number is how you repeat a result. It is not a sign that a run is typical. <!-- verified: src/sim/simulation.ts:11 -->

## Where to go next

- [Reading results](31-reading-results.md)
- [Fair comparison](30-fair-comparison.md)
- [Calibration](28-calibration.md)
- [Writing it up](32-writing-it-up.md)
