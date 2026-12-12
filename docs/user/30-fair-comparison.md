---
title: "A fair comparison"
audience: [advocate, student]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "12 min read"
task: DOC-06
---

# A fair comparison

To say "this change helps", give today and the change the same traffic, run each many times, and look at the difference run by run. The **Compare scenarios** box does that for you. This page explains why each step is there and how to set it up. For the reading of the answer, see [reading results honestly](31-reading-results.md).

You need a Base map that you have checked against what you saw, and a scenario that changes one thing. See [changing one thing at a time](29-changing-one-thing.md). The figures here are results of the model, not measurements. See [what the numbers mean](11-what-the-numbers-mean.md).

## Why one run proves nothing

Every run has its own random arrival times, and its own drivers. <!-- verified: src/sim/rng.ts:2, src/sim/physics.ts:53 --> So two runs of the same map give different figures. The number that tells the app which chances to use is the [run number](glossary.md#seed).

Here is what that looks like. We ran the Corridor example map ten times, with run numbers 1 to 10. The mean delay at the junctions was 34.9 s on average. The single runs ran from 30.2 s to 44.9 s. If you had looked at run 7 alone you could have quoted almost any figure in that range.

A comparison made from one run of "today" and one run of "the change" can easily mislead you, because the difference between two single runs is partly luck. That is why the app runs each scenario many times.

## Same traffic for both

The same run number gives the same arrival times and the same drivers. <!-- verified: src/sim/rng.ts:2, src/sim/simulation.ts:11 --> Compare runs the Base map and each scenario on run numbers 1 to N. So run 4 of "today" and run 4 of "the change" face the same cars. <!-- verified: src/app/compareRun.ts:42, src/sim/compare.ts:197 -->

This pairing is the point. Any difference between run 4 of each is down to your change, not to which cars turned up. Statisticians call the idea [common random numbers](glossary.md#common-random-numbers), and the pairs a paired comparison. See the sources at the foot of the page.

If you ask Compare for scenarios that were not run on the same run numbers, it refuses. <!-- verified: src/sim/compare.ts:197 --> You will not see that in normal use, because the app picks the numbers for you.

## Warm-up and run length

A run starts with an empty map. The first minutes, while the roads fill, are not typical, so the app leaves them out of every figure. This is the [warm-up](glossary.md#warm-up). <!-- verified: src/sim/metrics.ts:20, src/sim/compare.ts:56 -->

The Compare box starts with a 5 minute warm-up and 30 minutes of measuring. <!-- verified: index.html#compare-warmup, index.html#compare-duration --> You may set the warm-up from 0 to 1,440 minutes and the length from 1 to 1,440 minutes. <!-- verified: src/app/ui/comparePanel.ts:187, src/app/ui/comparePanel.ts:191 -->

Two rules of thumb. They are ours, not a standard.

- **Warm-up:** at least as long as a car needs to cross the whole map, and longer on a big map. Then check it: do a [Fast run](05-running-a-simulation.md) with a longer length and see whether the figure stops moving.
- **Length:** long enough that a few cycles of every traffic light fit many times over. Longer runs also make each run less noisy, but they take longer.

A warm-up cannot fix an overloaded map. If more cars arrive than a junction can pass, the queue keeps growing and the figure keeps rising with the run length. There is no steady value to measure. Lower the trips until it settles. See [warm-up and run length](11-what-the-numbers-mean.md#warm-up-and-run-length) for real numbers. For a fuller idea, see [steady state](glossary.md#steady-state).

## How many runs

The Compare box asks for 3 to 50 runs and starts at 10. <!-- verified: src/app/compareRun.ts:12, src/app/compareRun.ts:13, src/app/compareRun.ts:14 --> Under 10 it warns you that the ranges are wide and that a real difference can show as "no clear difference". <!-- verified: src/app/ui/compareText.ts:24, src/app/ui/compareText.ts:136 -->

Why 10? It is a practical minimum, not a magic number. With 3 runs the range on an average can be as wide as the average. With 10 it is much tighter. With 30 it is tighter again. (Real figures are in [what the numbers mean](11-what-the-numbers-mean.md#one-run-against-an-average).) <!-- verified: src/sim/stats.ts:13, src/sim/stats.ts:95 --> The range on an average narrows roughly with the square root of the number of runs. So four times as many runs make it about half as wide. This is standard statistics, see the NIST page in the sources.

Rule of thumb, ours: use 10 to find out if there is anything there. Use 20 to 30 for a result you plan to quote or one that is close. More runs are always better, but each extra run buys less.

On a small map the Compare box is quick. On the Corridor map 20 runs of 35 minutes took about 3 seconds in our test. On a big map it will take far longer.

## What Compare does

1. Open the scenario box and make your scenarios. Under **Compare scenarios**, tick the ones you want against the Base map. <!-- verified: src/app/ui/comparePanel.ts:196, src/app/ui/comparePanel.ts:203 -->
2. Set **Runs**, **Warm-up (min)** and **Length (min)**. Press **Run comparison**. <!-- verified: src/app/ui/comparePanel.ts:178 -->
3. The app runs the Base map first, then each scenario, one after the other. Each runs on run numbers 1 to N. <!-- verified: src/app/compareRun.ts:62, src/app/compareRun.ts:42 -->
4. For each figure it works out, per scenario, the average over the runs and the 95% range of that average. That is the "34.9 ± 3.2 s" you see. <!-- verified: src/sim/stats.ts:83, src/app/ui/compareText.ts:71 -->
5. For each figure it also takes the difference for every run number, the scenario minus the Base map. It averages those differences and works out a [95% range](glossary.md#95-range) for that average. <!-- verified: src/sim/stats.ts:126-155, src/sim/compare.ts:311 -->
6. It reads the range of the difference: Better, Worse or No clear difference. <!-- verified: src/sim/stats.ts:206-217 -->

### The verdicts

| Verdict | What the app did | What it means |
|---|---|---|
| **Better** | The whole 95% range of the difference is on the good side of zero, and the average difference is at least the smallest size that counts (0.5 s or 1% for times). For delay, queue and stops, lower is better. For cars finishing and cars arriving, higher is better. <!-- verified: src/sim/stats.ts:214-215, src/sim/compare.ts:99 --> | In this model, with this traffic, the scenario is clearly better on this figure. |
| **Worse** | The whole range is on the bad side of zero. <!-- verified: src/sim/stats.ts:214-215 --> | Clearly worse on this figure. |
| **No clear difference** | The range includes zero, or the difference is smaller than the smallest size that counts. <!-- verified: src/sim/stats.ts:216-217 --> | These runs cannot tell the two apart. This is not proof that they are the same. More runs may show a small difference. <!-- verified: src/app/ui/compareText.ts:118 --> |
| **Unreliable** | A run was left out. | See below. No verdict is given for that scenario. <!-- verified: src/sim/compare.ts:319 --> |

With fewer than two usable pairs there is no range, and the verdict is always "No clear difference". <!-- verified: src/sim/stats.ts:212 -->

### Runs that are left out

A run is left out of every average if it [gridlocked](glossary.md#gridlock), or if it ended with at least 10 cars still waiting to enter the map and those made up more than a quarter of all the cars made. <!-- verified: src/sim/compare.ts:23, src/sim/compare.ts:24, src/sim/compare.ts:26 --> The app lists them in a warning at the top of the results. <!-- verified: src/app/ui/compareResults.ts:112, src/app/ui/compareText.ts:148 -->

If any run is left out of the Base map or of a scenario, every figure of that scenario shows "Unreliable". <!-- verified: src/sim/compare.ts:312, src/sim/compare.ts:319 --> That is on purpose: a quiet "Better" from a jammed map would mislead you. The cure is to fix the map or lower the trips, not to hunt for a verdict.

### Percentages and trips that cannot run

A percentage appears next to the difference only when the Base map's average is big enough to divide by. <!-- verified: src/sim/stats.ts:143, src/sim/compare.ts:50 --> The app also warns when some trips in a scenario cannot run, because the traffic is then lighter than you set. <!-- verified: src/app/ui/compareResults.ts:122 -->

## Worked example on the Corridor map

This is a real run, made on 12 December 2026 in version 0.5.0, so you can compare your own result with it.

**The map.** In **Example maps**, choose **Corridor with three lights** and press **Load**. It has three traffic lights (robots), each crossed by a side road. About 600 veh/h (vehicles per hour) drive the main road each way. About 100 veh/h use each side road. <!-- verified: public/examples/index.json:26 -->

**The question.** Light 2 is the middle light. Does giving the main road 5 s more green, and the side road 5 s less, help?

1. Press **New** under Scenario and name it "Longer main green at Light 2".
2. In **Edit Mode** with **Select**, click Light 2. Under **Light phases**, the plan has two phases: East/West and North/South, each 25 s green, 3 s amber and 2 s all-red. The cycle is 60 s.
3. Set East/West green to 30 s and North/South green to 20 s. The cycle stays 60 s. The change list reads "1 change from the Base map".
4. Under **Compare scenarios**, keep the scenario ticked. Leave **Runs** at 10, **Warm-up** at 5 and **Length** at 30. Press **Run comparison**.

<!-- TODO screenshot -->
![The Compare scenarios box with the Corridor example, one scenario ticked, 10 runs, 5 minutes warm-up and 30 minutes length](img/30-compare-box-corridor.png)

The dialog opened after about three seconds. The headline figures were:

| Figure | Base map | Longer main green | Difference and 95% range | Verdict |
|---|---|---|---|---|
| Mean delay at junctions | 34.9 ± 3.2 s | 32.7 ± 3.4 s | -2.1 s (-6%), -2.4 to -1.8 s | Better |
| Journey time, with waiting to enter | 167.3 ± 7.6 s | 162.4 ± 8.2 s | -4.9 s (-3%), -5.6 to -4.2 s | Better |
| Stops per car | 2.11 ± 0.17 | 2.04 ± 0.18 | -0.07 (-3%), -0.08 to -0.05 | Better |
| Cars finishing their trip | 1,787 ± 44 veh/h | 1,786 ± 45 veh/h | -1 veh/h, -3 to +1 | No clear difference |
| Longest queue on any approach | 20.5 ± 2.4 | 20.5 ± 2.4 | 0.0, 0.0 to 0.0 | No clear difference |

We then ran the same comparison with only 3 runs (run numbers 1 to 3). The mean difference was nearly the same, -2.2 s, but the 95% range was -3.9 to -0.5 s, more than twice as wide. The app warned: "Only 3 runs: the ranges are wide". With 10 runs you can say more.

The run-to-run spread of the Base map was 14.7 s wide, yet the difference was told apart to within about a third of a second. That is what pairing buys. The next page says what the figures do and do not mean, including that the side roads at Light 2 got worse. See [reading results honestly](31-reading-results.md#worked-example-reading-the-corridor-result).

To check your own numbers: the same map, scenario, run numbers and settings must give the same figures. If they do not, tell us. Use **Re-run this** in the results to repeat it from the saved settings. <!-- verified: src/app/ui/comparePanel.ts:218, src/app/ui/comparePanel.ts:287 -->

## Common mistakes

| Mistake | Why it misleads | Do this instead |
|---|---|---|
| Comparing two single runs by eye | Each is one roll of the dice. | Use Compare, with 10 or more runs. |
| Quoting the average and ignoring the range | The range says how much luck is in it. | Quote the average and its 95% range. |
| Changing three things at once | You cannot say which one did it. | One idea per scenario. |
| Editing the Base map after the comparison | The scenario shifts with it. <!-- verified: src/app/ui/scenarioPanel.ts:11 --> | Run it again after any Base map edit. |
| Reading "No clear difference" as "no difference" | It means the test could not tell. | Add runs, or say it is unclear. |
| Using an overloaded map | The figure keeps rising and there is nothing steady to measure. | Fix the trips or the lights first. |
| Picking the one figure that looks good afterwards | Of many figures, a few come out clear by luck. | Pick your main figure before you run. |
| Comparing results from different settings | Different warm-up or length changes the figures. | Quote the settings with the result. |
| Trusting a Base map you never checked | The change is judged against the wrong "today". | See [calibrating to what you saw](28-calibration.md). |

## Sources for the statistics

- Common random numbers and paired comparison: [Variance reduction, Wikipedia](https://en.wikipedia.org/wiki/Variance_reduction) (checked 12 December 2026). It says the technique compares alternatives by using the same random draws for each, and that it can fail when the pairing does not make results move together.
- The 95% range of an average, from the t distribution and the spread divided by the square root of the number of runs: [Confidence limits for the mean, NIST e-Handbook of Statistical Methods, 1.3.5.2](https://www.itl.nist.gov/div898/handbook/eda/section3/eda352.htm) (checked 12 December 2026). The app applies the same rule to the differences. <!-- verified: src/sim/stats.ts:1 -->
- The initial transient and deleting a warm-up: [The Problem of the Initial Transient, Warwick Business School](https://warwick.ac.uk/fac/soc/wbs/projects/autosimoa/warmupreviewsimulation.doc) (checked 12 December 2026 from its listing; the file itself could not be read automatically).
- Why you pick your main figure first: [Multiple comparisons problem, Wikipedia](https://en.wikipedia.org/wiki/Multiple_comparisons_problem) (checked 12 December 2026).
- Our rules of thumb for warm-up, length and 20 to 30 runs are working rules, not from these sources.

## Where to go next

- [Reading results honestly](31-reading-results.md)
- [Actuated lights and green waves](15-actuated-lights-and-green-waves.md), which also uses the Corridor map
- [Writing it up](32-writing-it-up.md)
