---
title: "Reading results honestly"
audience: [advocate, student]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "11 min read"
task: DOC-06
---

# Reading results honestly

A clear verdict from **Compare scenarios** tells you the difference is probably real in the model. It does not tell you the difference is big, or that it matters in the street. This page shows how to read each figure without claiming more than the runs show.

It continues from [a fair comparison](30-fair-comparison.md), and uses the same Corridor example. The model leaves things out, so read [limits and known issues](10-limits-and-known-issues.md) too.

## Three questions for every figure

1. **Is the difference clear?** Read the verdict and the range of the difference.
2. **How big is it?** Read the size, in seconds or cars, not only the percentage.
3. **Does it matter, and to whom?** The app cannot answer this. You and the people who use the road can.

## Reading one row

Each row of the results has the same four parts. <!-- verified: src/app/ui/compareResults.ts:91 -->

| Part | Example | What it is |
|---|---|---|
| Base map and scenario | 34.9 ± 3.2 s | The average over the runs. After the ± is the 95% range of that average. <!-- verified: src/app/ui/compareText.ts:71 --> |
| Under it | runs from 30.2 to 44.9 s | The lowest and highest single run. <!-- verified: src/app/ui/compareText.ts:78 --> |
| Difference | -2.1 s (-6%) | The average of the run-by-run differences, scenario minus Base map, and the percentage of the Base map's average. <!-- verified: src/app/ui/compareText.ts:84, src/sim/stats.ts:126-155 --> |
| Under it | 95% range -2.4 to -1.8 s | The range of that average difference. The verdict reads this range. <!-- verified: src/app/ui/compareText.ts:94, src/sim/stats.ts:206-217 --> |

Three different ranges sit on the screen, and they answer three different questions.

| Range | Answers |
|---|---|
| "runs from 30.2 to 44.9 s" | How much single runs vary. This is the luck in one run. |
| "± 3.2 s" | Where the true average of the Base map probably lies. |
| "95% range -2.4 to -1.8 s" | Where the true average difference probably lies. This is the one that decides the verdict. |

"95%" is a promise about the method, not about this one result. If you repeated the whole experiment many times, about 19 of every 20 such ranges would contain the true value in the model. It says nothing about the street. <!-- verified: src/sim/stats.ts:6 -->

## Spread between runs

Look at the spread of the Base map first. If single runs range from 30 to 45 s, a change of 2 s will never be visible in one run. The paired test can still see it, because it takes each run number against its twin. <!-- verified: src/sim/stats.ts:4 --> That is why, in the Corridor example, a 14.7 s spread in single runs still let a 2 s gain show clearly.

Do not do the test by eye. Overlapping "runs from" ranges do not mean the difference is unclear. Look at the verdict and the range of the difference.

Here is the picture as a table. **These numbers are invented to show the idea. They are not from the simulator.**

| Case | Base map, single runs | Scenario, single runs | Range of the difference | Verdict |
|---|---|---|---|---|
| A: big and clear | 30 to 45 s | 20 to 33 s | -13.0 to -8.0 s | Better |
| B: small but clear | 30 to 45 s | 28 to 43 s | -2.4 to -1.6 s | Better |
| C: too close to call | 30 to 45 s | 29 to 46 s | -3.5 to +2.5 s | No clear difference |
| D: clear, but the wrong way | 30 to 45 s | 34 to 50 s | +2.0 to +6.0 s | Worse |

In all four cases the single-run ranges overlap. Only the last column tells the cases apart. Case B is clear and small. Case C is not clear, and its middle value of -0.5 s means nothing.

## Worked example: reading the Corridor result

The comparison on the Corridor map, 10 runs, gave these figures for the whole map. <!-- verified: src/sim/compare.ts:58 -->

| Figure | Base map | Longer main green | Difference | Verdict |
|---|---|---|---|---|
| Mean delay at junctions | 34.9 s | 32.7 s | -2.1 s, range -2.4 to -1.8 s | Better |
| Journey time, with waiting to enter | 167.3 s | 162.4 s | -4.9 s, range -5.6 to -4.2 s | Better |
| Cars finishing their trip | 1,787 veh/h | 1,786 veh/h | -1 veh/h, range -3 to +1 | No clear difference |

The approach figures sit in the **Each approach to a junction** part of the results. <!-- verified: src/app/ui/compareResults.ts:142 --> Four of them tell a fuller story.

| Approach | Base map | Longer main green | Difference | Verdict |
|---|---|---|---|---|
| Light 2, from West: mean delay | 37.4 s | 28.5 s | -8.9 s (-24%) | Better |
| Light 2, from East: mean delay | 37.3 s | 28.5 s | -8.8 s (-24%) | Better |
| Light 2, from South: mean delay | 9.9 s | 13.2 s | +3.2 s (+33%) | Worse |
| Light 2, from North: mean delay | 11.2 s | 14.7 s | +3.4 s (+30%) | Worse |

So the honest summary is not "the change is better". It is: the main road at Light 2 gains about 9 s for each car on those approaches, the side road loses about 3 s for each car, and the main road carries far more cars. The whole-map average improves a little because the main road carries most of the traffic. A resident of the side road would reasonably ask why they should wait 3 s longer. Show both sides.

### What "Better by 2.1 s" does mean

In this model, with these trips, over run numbers 1 to 10, the mean delay at junctions was lower with the change. The gain was about 2.1 s on average, and the true average gain is probably between 1.8 and 2.4 s. A gain of zero is unlikely in the model. <!-- verified: src/app/ui/compareText.ts:115, src/sim/stats.ts:206-217 -->

### What it does not mean

- **It is not a saving for each driver.** "Mean delay" is the extra time lost each time a car crosses the end of a road at a junction, averaged over every crossing. It is per junction crossing, not per trip. <!-- verified: src/sim/metrics.ts:421-433 --> See [reference numbers](07-reference-numbers.md#delay). The journey time figure is a better guide to a whole trip: about 4.9 s.
- **It is not true for everyone.** The side-road approaches got worse by 3 s or more. A single average hides who loses.
- **It is not the size of the gain on the street.** The "±" and the range come only from the random draws in the model. They do not include mistakes in your counts, in the timings you entered or in the model itself. <!-- verified: src/app/ui/compareResults.ts:168, src/app/ui/compareResults.ts:173 -->
- **It is not a promise.** It is what the model's rules gave with the trips you entered. Say "in this model".
- **It is not "12 s better" or any other number you want it to be.** The percentage depends on which figure you pick: -6% on the whole-map mean delay, but -24% on one approach.
- **It is not necessarily big.** A clear verdict needs two things: the range must sit on one side of zero, and the difference must be big enough to notice, at least 0.5 s or 1% for times, 0.05 stops, 1 vehicle an hour or half a car in a queue. Anything smaller reads "No clear difference", even when the runs agree closely. So "Better" means "better by at least that much", not "a lot better". Look at the size and decide whether it matters to you. <!-- verified: src/sim/stats.ts:185-217 -->

## When results are too close to call

"No clear difference" means the runs could not separate the two. There are three common reasons.

1. **There really is almost no difference.** Cars finishing their trip was 1,787 against 1,786 veh/h. That makes sense: when the map is not overloaded, every car that wants to travel gets through, so throughput follows the trips you asked for, not the lights. Throughput only tells you something on a map that is struggling.
2. **The figure does not look where the change is.** "Longest queue on any approach" was 20.5 cars in both, because it takes the worst approach on the whole map. That approach was not the one we changed. Use the approach figures for the place you changed.
3. **Too few runs, or too much noise.** The range is wide, so a small real difference hides in it. More runs narrow the range. Try 20 or 30, or a longer run. Do not stop at 10 only because the first answer looked good, and do not keep adding runs until you get the answer you wanted. Decide the number first.

If you add runs and the verdict is still unclear, say so in your write-up. "We could not show a difference" is a fair and useful result. <!-- verified: src/app/ui/compareText.ts:118 -->

## Charts and approaches

The Fast run charts show a single run, minute by minute. <!-- verified: src/sim/runner.ts:97 --> They are good for seeing why a queue builds and when it clears. They are not a result: one run is one roll of the dice. Use them to understand, and Compare to quote. See [reference numbers](07-reference-numbers.md#fast-run-results).

The Compare results list one delay and one queue row for each approach to a junction, and one arrival row for each exit. <!-- verified: src/sim/compare.ts:211, src/app/ui/compareResults.ts:142 --> They are in folded sections. They help you see who gains and who loses. They are also many figures. With many, a few will come out clear by luck. Decide your main figure before you run, and treat the others as clues. See the statistics sources on [a fair comparison](30-fair-comparison.md#sources-for-the-statistics).

## What to ignore

- **Decimals beyond the range.** If the range is -2.4 to -1.8 s, quote "about 2 s". Do not quote "2.13 s".
- **Any figure from one run.** Quote averages over many.
- **Anything marked "Unreliable".** A run was left out because the map gridlocked or ended with a large queue. Fix the map first. <!-- verified: src/sim/compare.ts:319 -->
- **Percentages on small figures.** The app withholds them when the Base map average is too small. Do not work them out yourself. <!-- verified: src/sim/stats.ts:143 -->
- **Things the model does not do.** It has no pedestrians, cyclists, weather or crashes. A result that depends on these is a guess. See [limits and known issues](10-limits-and-known-issues.md).
- **Differences smaller than your counts.** If the traffic counts you typed in could be 10% out, a 2 s gain is smaller than that uncertainty.

## Fair and unfair wording

| Unfair | Fair |
|---|---|
| "The change cuts delay at Light 2." | "In a model of the Corridor, moving 5 s of green to the main road at Light 2 cut mean delay on the main road approaches by about 9 s a car, and raised it on the side roads by about 3 s a car (10 runs of 30 minutes, run numbers 1 to 10)." |
| "It is better overall." | "On the whole-map average the model showed a gain of about 2 s per junction crossing, with the side roads worse off." |
| "Throughput is unchanged, so nothing happens." | "Throughput could not show a difference, because the map was not overloaded." |
| "It makes no difference to queues." | "The longest-queue figure could not separate them, because it looks at a different approach." |

Always say what the model leaves out, and say where the trips came from. See [how to word a finding fairly](11-what-the-numbers-mean.md#how-to-word-a-finding-fairly), and [writing it up](32-writing-it-up.md) for what to attach.

## A checklist before you quote a result

1. Is the Base map checked against what I saw?
2. Does the scenario change one idea?
3. Did I pick my main figure before I looked?
4. Were there at least 10 runs, and 20 or more if it matters?
5. Was any run left out as gridlocked or overloaded?
6. Is the difference clear, and is it big enough to matter?
7. Did I look at who loses as well as who gains?
8. Did I say "in this model", and name the trips and the settings?
