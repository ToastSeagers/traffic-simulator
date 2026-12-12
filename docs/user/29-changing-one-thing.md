---
title: "Changing one thing at a time"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "6 min read"
task: DOC-06
---

# Changing one thing at a time

If you want to say "this change helps", change one thing and measure it against today. This page shows how to set that up with [scenarios](glossary.md#scenario). The next two pages cover [running the comparison](30-fair-comparison.md) and [reading the answer](31-reading-results.md).

## Start with "today"

Your **Base map** is "today". Every scenario is judged against it. If the Base map does not behave like the real street, the comparison tells you about the wrong street. <!-- verified: src/app/ui/comparePanel.ts:203 -->

So first build the Base map from counts and timings you collected, then check it against what you saw. See [calibrating to what you saw](28-calibration.md) and [sanity checks](26-sanity-checks.md). Do not make a scenario until the Base map passes.

## What a scenario is

A scenario is a named set of changes on top of the Base map. It stores only what is different. <!-- verified: src/sim/types.ts:276 --> Everything else comes from the Base map.

That has one consequence you must remember. If you edit the Base map later, the edit shows in every scenario. <!-- verified: src/app/ui/scenarioPanel.ts:11 --> Any comparison you ran before the edit no longer describes today. Run it again.

## What a scenario can change

A scenario can change: <!-- verified: src/sim/scenario.ts:49, src/app/ui/scenarioPanel.ts:13 -->

- the timings and plans of traffic lights (robots);
- speed limits;
- the number of lanes and the turn arrows;
- banned turns;
- taxi and bus stops (a taxi here means a minibus taxi);
- trips, which is how many cars want to go where;
- driver settings;
- closed roads.

A scenario cannot add, move or remove a junction, and it cannot add a road. Those are changes to the Base map. The app puts such an edit back and tells you why. <!-- verified: src/app/scenarios.ts:12, src/sim/scenario.ts:49 --> Inside a scenario, **Delete Road** becomes **Close Road**. <!-- verified: src/app/ui/scenarioPanel.ts:163 -->

If your idea needs a new road or junction, build it into a second map file. The Compare box works inside one file only. So run both files yourself with the same run numbers, and say in your write-up that you did it this way.

## One change at a time

Change one thing per scenario. The reason is simple. If you lengthen a green, add a lane and ban a turn in one scenario and the result is better, you do not know which of the three did it. One of them might have made things worse while the others made them better.

What counts as "one thing" is one idea, not one number. Shifting 5 s of green from a side road to the main road is one idea, even though two numbers change. Keep the cycle the same when you do it, so you are moving time, not adding it. The worked example on [the next page](30-fair-comparison.md#worked-example-on-the-corridor-map) does exactly this.

| One idea | Several ideas (split them) |
|---|---|
| Main road green +5 s, side road green -5 s, cycle unchanged | Longer greens and a banned right turn and a second lane |
| Ban the right turn from the side road | Ban it and also change the speed limit |
| Add a second lane on one approach | Add a lane on every approach |

The grey box under the scenario picker lists what differs from the Base map, for example "1 change from the Base map". <!-- verified: src/app/ui/scenarioPanel.ts:17 --> Read it before you compare. If it lists more than you meant, undo the extras.

### When you have several ideas

Make one scenario for each idea, then tick them all in **Compare scenarios**. Each one is compared with the Base map. <!-- verified: src/app/compareRun.ts:22, src/sim/compare.ts:135 --> They are not compared with each other. To see the combination, add a last scenario that holds all the ideas together. Then you can tell which single ideas carry the gain and whether the combination does better than the parts.

### Changing the trips

Trips are the traffic you ask for. Changing them is allowed in a scenario, for example "10% more trips to test growth". If you do that, the scenario no longer gets the same traffic as the Base map. That is the one thing you changed, so change nothing else. Never change the trips by accident while you test a light.

## Naming and keeping scenarios

- Name a scenario for what it changes: "Main green +5 s at Light 2", not "Test 3". Names can be up to 60 characters, and each name must be different. <!-- verified: src/sim/scenario.ts:37, src/sim/scenario.ts:547 -->
- Use **Duplicate** to start a variation from a scenario you already have. <!-- verified: src/app/scenarios.ts:111 -->
- One map file holds up to 50 scenarios. <!-- verified: src/sim/scenario.ts:36 -->
- **Export Map** saves the Base map and all its scenarios in one file. Press it before you run a comparison you plan to quote. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md).

## Before you press Run comparison

1. The Base map has been checked against what you saw.
2. Each scenario changes one idea, and the change list says so.
3. You have not edited the Base map since you made the scenarios.
4. You know which figure you care about, for example mean delay on the approach you are worried about. Decide that now, not after you see the results.

Next: [a fair comparison](30-fair-comparison.md).
