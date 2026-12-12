---
title: "Finding better signal timings"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "8 min read"
task: DOC-20
---

# Finding better signal timings

The **Signal timings** box searches for a cycle length and green times that cut the mean delay of a traffic light (robot). <!-- verified: index.html#optimise-run, src/app/ui/optimisePanel.ts:221 --> It runs the simulation many times, tries many plans, and then checks the best one on traffic it has not seen. If the check shows a clear gain, it saves the plan as a [scenario](glossary.md#scenario). If not, it says so and changes nothing. <!-- verified: src/sim/optimise.ts:600, src/app/ui/optimisePanel.ts:339-343 -->

Read [what the numbers mean](11-what-the-numbers-mean.md) first. The figures here come from a model, and the plan is only as good as the trips you entered.

## What it changes and what it does not

It changes two things: the [cycle length](glossary.md#cycle-length) and the [green](glossary.md#green) time of each [phase](glossary.md#phase). <!-- verified: src/sim/optimise.ts:31-33 -->

- The cycle is 40 to 120 s, in steps of 5 s. <!-- verified: src/sim/webster.ts:50-52 -->
- Each green is at least 7 s. <!-- verified: src/sim/webster.ts:48 -->
- [Amber](glossary.md#amber), [all-red](glossary.md#all-red), the [offset](glossary.md#offset), the order of phases and the movements in each phase stay as they are. <!-- verified: src/sim/optimise.ts:31-33, index.html#optimise-hint -->

It looks at fixed-time lights only. It does not search actuated or coordinated lights. <!-- verified: AGENTS.md:348 --> See [actuated lights and green waves](15-actuated-lights-and-green-waves.md).

## Choose a light, or all of them

The **Light** list holds each traffic light that has roads going in and out, then **All lights, with one shared cycle** when there are two or more. <!-- verified: src/app/ui/optimiseText.ts:19-24, src/sim/optimise.ts:240-249 --> You can also select a light in Edit Mode and press **Find better timings for this light** under its phases. That picks the light in the box for you. <!-- verified: src/app/ui/phases.ts:408, src/app/ui/optimisePanel.ts:191-199 -->

"All lights, one shared cycle" means every light gets the same cycle length. The greens are then split light by light. <!-- verified: src/sim/optimise.ts:33, src/sim/optimise.ts:477-485 --> Use it when the lights are close together and you want a [green wave](glossary.md#green-wave). Leave the offsets alone at first, because the optimiser does not change them. If the plan changes the cycle of a light that has an offset or is in a coordination group, the result now warns you that the green wave may no longer line up. Run **Suggest offsets** again after you use the plan. <!-- verified: src/app/ui/optimiseText.ts:98-125 -->

The box says "Starts from:" and names the open scenario, or the Base map. The search begins from that plan. <!-- verified: src/app/ui/optimisePanel.ts:222-223 --> When you load a different map, or add or remove a light, the box clears its last message and result.

## How it searches

1. **Screen.** It runs the current plan, Webster's plan, and every cycle on the grid with Webster's split of greens. Each plan gets 3 runs of 15 minutes. <!-- verified: src/sim/optimise.ts:84-97, src/sim/optimise.ts:476-488 -->
2. **Climb.** From the best plan it moves 4 s of green from one phase to another, or the cycle one step up or down. It keeps the best neighbour while that helps. Then it does the same with 2 s. It stops when nothing nearby is better, or after 2 minutes on the clock. <!-- verified: src/sim/optimise.ts:492-509, src/sim/optimise.ts:93-94 -->
3. **Re-run.** The best 3 plans run again, 10 runs of 60 minutes each. The one with the lowest mean delay wins. <!-- verified: src/sim/optimise.ts:511-540 -->
4. **Check.** The winner, the current plan and Webster's plan run on 10 fresh runs of 60 minutes. <!-- verified: src/sim/optimise.ts:541-557 -->

Every plan in a stage meets the same traffic, so a difference between two plans comes from the plan and not from luck. <!-- verified: src/sim/optimise.ts:45-48 --> The search uses run numbers from 1,000,001 up. The check uses run numbers 1 to 10, the same as [Compare scenarios](30-fair-comparison.md), so the check never sees the traffic the search used. <!-- verified: src/sim/optimise.ts:100, src/sim/optimise.ts:406 --> That guards against [over-fitting](glossary.md#over-fitting): a plan that only suits the traffic it was tuned on.

**Webster's plan** comes from [Webster's formula](glossary.md#websters-formula). It works out a cycle from the lost time and the [flow ratio](glossary.md#flow-ratio) Y. <!-- verified: src/sim/webster.ts:64-67 --> It is shown as a baseline, so you can see what the textbook gives.

## What it scores

It scores a plan by the mean [delay](glossary.md#delay) per vehicle after the warm-up, averaged over the runs. <!-- verified: src/sim/optimise.ts:50-55, src/sim/optimise.ts:612-625 --> A plan with any run that gridlocked or left a long queue waiting to enter the map is thrown out. Cars that never got onto the map add no delay, so such a plan would look good for the wrong reason. <!-- verified: src/sim/optimise.ts:50-55 -->

## How it decides

The check uses the same rule as Compare. A plan counts as better only when two things hold. <!-- verified: src/sim/optimise.ts:558-560, src/sim/stats.ts:206-217 -->

1. The whole 95% range of the difference lies below zero.
2. The mean difference is at least 0.5 s or 1% of the current plan's mean delay, whichever is bigger. <!-- verified: src/sim/stats.ts:185-198 -->

Otherwise the box reads **No clear improvement found** and keeps the current plan. <!-- verified: src/app/ui/optimiseText.ts:77-84 --> The reason may be that nothing beat the current plan, that the best plan was worse or not clearly better on fresh traffic, or that some check runs gridlocked. <!-- verified: src/app/ui/optimiseText.ts:77-84 -->

## Run it on the Corridor example

This is a real run, made on 12 December 2026 in version 0.5.0.

1. Under **Example maps**, choose **Corridor with three lights** and press **Load**. <!-- verified: index.html#example-select, index.html#btn-example-load -->
2. Find the **Signal timings** box. Under **Light**, choose **Light 2**. Press **Find better timings**. <!-- verified: index.html#optimise-scope, index.html#btn-optimise-run -->
3. A progress line shows the plans tried and the best so far. **Cancel** stops it and changes nothing. <!-- verified: src/app/ui/optimiseText.ts:47-63, src/app/ui/optimisePanel.ts:265-276 -->
4. When it finishes, a dialog titled **Signal timing results** opens. **Show results** opens it again. <!-- verified: index.html#optimise-title-dialog, index.html#btn-optimise-show -->

<!-- TODO screenshot -->
![The Signal timings results dialog for Light 2 on the Corridor map, with three timing strips and the table of green times](img/16-optimiser-results.png)

The search took about 14 seconds on a laptop and tried 24 plans. Light 2 carries the main road (East/West) and a side road (North/South).

| | Current | Webster | Optimised |
|---|---|---|---|
| East/West green | 25 s | 23 s | 37 s |
| North/South green | 25 s | 7 s | 8 s |
| Cycle | 60 s | 40 s | 55 s |

The check ran 10 fresh runs of 60 minutes. <!-- verified: src/sim/optimise.ts:84-97 -->

| Figure | Current | Optimised | Difference and 95% range | Verdict |
|---|---|---|---|---|
| Mean delay at junctions | 35.6 ± 3.5 s | 25.7 ± 3.9 s | -9.9 s (-28%), -10.5 to -9.3 s | Better |
| Journey time, with waiting to enter | 169.6 ± 9.0 s | 146.9 ± 10.0 s | -22.7 s (-13%), -24.0 to -21.4 s | Better |
| Cars finishing their trip | 1,816 veh/h | 1,816 veh/h | +1 veh/h, -2 to +4 | No clear difference |

The unit veh/h is vehicles per hour.

**Who pays.** Open **Each approach to a junction** in the dialog. Delay at Light 2 fell from about 37 s to about 10 s from the West and the East. It rose from about 11 s to about 30 s from the South and the North. The optimiser scores the average over all vehicles, and the main road carries most of them. So it can give a big gain to the busy road by taking time from the quiet one. The result now says so for you. Under the verdict it shows a warning for each approach whose delay is clearly worse on the fresh traffic, such as "Cars from the south at Light 2 wait 30 s instead of 11 s. Check that this is fair before you use the plan." <!-- verified: src/app/ui/optimiseText.ts:98-125, src/app/ui/optimisePanel.ts:146-155 --> It uses the same rule as the Better and Worse words in Compare, so small differences that are only noise do not trigger it. <!-- verified: src/sim/stats.ts:206-217 --> Still read the approach figures before you recommend a plan.

### All three lights, one shared cycle

With **All lights, with one shared cycle**, the search tried 62 plans in about 20 seconds. It chose a 95 s cycle. East/West greens were 73 s at Light 1, 69 s at Light 2 and 73 s at Light 3. North/South greens were 12 s, 16 s and 12 s. Mean delay fell from 35.6 ± 3.5 s to 12.4 ± 0.3 s (-23.1 s, 95% range -26.5 to -19.7 s). Webster's plan gave -19.6 s. At Light 2 the delay from the South rose from 10.7 s to 40.2 s.

That is a large gain in the model, bought with very long waits on the side roads. A real side-road driver, or a person on foot, would not call this fair. Treat it as a pointer to where the time is, not as a plan to propose.

### Other examples

- **Kenilworth, Murray Road:** the optimiser went from a 25 s cycle (greens 10 s and 5 s) to a 45 s cycle (25 s and 10 s). Mean delay fell by 5.0 s, 95% range 2.8 to 7.2 s. <!-- verified: public/examples/index.json:2-8 -->
- **One crossing with a light** and **T-junction with a light:** it refuses them. Their flow ratio Y is 1.33 and 1.00, and no plan can serve a Y of 1 or more. Lower the trips first. <!-- verified: src/sim/optimise.ts:302-310 -->

## Why its cycles are longer than Webster's

The optimiser often picks a longer cycle than Webster's formula. The formula assumes cars leave a green at about 1,800 vehicles an hour for each lane. In this model they leave a little slower, so short greens waste more of each cycle. <!-- verified: docs/decisions.md, src/sim/webster.ts:40-44 --> In the Corridor run, Webster gave 40 s and the optimiser gave 55 s for one light and 95 s for all three.

## After the result

When the verdict is **Better**, the app adds a scenario named "Optimised: Light 2" (or "Optimised: all lights") and says so. <!-- verified: src/app/ui/optimiseText.ts:88-92, src/app/ui/optimisePanel.ts:340-344 --> The notes in the scenario record the plan and the verdict. <!-- verified: src/app/ui/optimiseText.ts:94-107 --> Your Base map is not changed. <!-- verified: src/app/ui/optimisePanel.ts:318-322 -->

- **Open the scenario** switches to it, so you can select the light and see the plan. <!-- verified: index.html#btn-optimise-open, src/app/ui/optimisePanel.ts:381-393 -->
- When there was no clear gain, **Add it as a scenario anyway** in the dialog lets you look at the plan. <!-- verified: index.html#btn-optimise-add, src/app/ui/optimisePanel.ts:373-379 -->
- If you change the map or its scenarios while the search runs, the result is not added. Run it again. <!-- verified: src/app/ui/optimisePanel.ts:311-316 -->

There is no button that copies the plan onto the Base map. To adopt it, type the greens into the light on the Base map yourself.

## Check before you use a plan

1. **Is the Base map right?** The plan is tuned to your trips. [Check it against a count](28-calibration.md).
2. **Who loses?** Read the warnings and the approach figures, as above. No warning does not mean nobody loses: it only means no approach was clearly worse.
3. **Pedestrians.** The model keeps no time for people to cross, so a real light may need longer greens. <!-- verified: src/app/ui/optimiseText.ts:10-13 --> Check that no green is too short for a person to cross.
4. **Offsets and green waves.** The optimiser does not change them. A new cycle can break a green wave, and the result warns when it changes the cycle of a light with an offset or a coordination group. Run **Suggest offsets** again afterwards.
5. **Compare it yourself.** Use [Compare scenarios](30-fair-comparison.md) with 20 or more runs and a main figure you chose first. <!-- verified: src/app/ui/compareText.ts:24 -->
6. **Say "in this model".** See [reading results honestly](31-reading-results.md).

## Limits

- One lane per approach is assumed in Webster's flow ratio. <!-- verified: src/sim/optimise.ts:302-304 -->
- It does not model pedestrians, cyclists or actuated lights. <!-- verified: src/app/ui/optimiseText.ts:10-13, AGENTS.md:348 -->
- It tunes the average vehicle. It does not weigh the people on foot, the side road or a bus. It only warns about a side road after the search, and does not try to protect it.
- It searches near the best plan it finds. It is not guaranteed to find the best plan of all. <!-- verified: src/sim/optimise.ts:492-509 -->
- The search stops trying new plans after 2 minutes on the clock, and keeps the best plan so far. The re-runs and the check still finish, so a large map takes longer. <!-- verified: src/sim/optimise.ts:93, src/sim/optimise.ts:490-496 -->
- It refuses a map with no lights, no trips through the lights, a flow ratio Y of 1 or more, or minimum greens that do not fit a 120 s cycle. <!-- verified: src/sim/optimise.ts:273-315 -->

Next: [saving, sharing and exporting](17-saving-sharing-and-exporting.md).
