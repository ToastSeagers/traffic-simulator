---
title: "Timing traffic lights with a stopwatch"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-05
---

# Timing traffic lights with a stopwatch

You can measure how a traffic light (robot) runs with a phone stopwatch. You need the [green](glossary.md#green) time, the [amber](glossary.md#amber) time, the [all-red](glossary.md#all-red) time and the [cycle length](glossary.md#cycle-length) for each [phase](glossary.md#phase). Then you type them into the simulator so that your model runs the same plan as the street.

Do this before you count queues or compare plans. A simulator with the wrong light plan gives the wrong answer, however good your counts are. The sheet is in the [signal timing sheet appendix](appendix-signal-timing-sheet.md). Read [safety, ethics and privacy](22-safety-ethics-privacy.md) first.

## What to record

For each phase at the junction, write down:

- the green time, in seconds;
- the amber time, in seconds;
- the time when every approach is red between two phases (all-red);
- the cycle length, which is the time from the start of one green to the start of the next green of the same phase;
- the order of the phases;
- whether there are right-turn arrows or a pedestrian phase;
- whether the cycle is the same every time (fixed-time) or changes with traffic (actuated).

In the simulator, a cycle is the green, amber and all-red of every phase added together. <!-- verified: src/sim/signalPlan.ts:173 --> You do not type the cycle length itself. You type each phase and the simulator adds them up.

A [phase](glossary.md#phase) is a group of movements that get green at the same time. At a simple four-way junction there are usually two: the north-south road, then the east-west road. A right-turn arrow is another phase. If a right turn has its own arrow, time that too.

## What you need

- A phone with a stopwatch that has a lap button, or a second phone to film the signal head.
- The printed signal timing sheet and a pencil.
- A spot where you can see the signal heads clearly and safely.
- About 15 to 20 minutes for a two-phase junction, longer for more phases.

## Method with a stopwatch

Time one approach at a time. Use the signal head that faces the traffic on that approach, not the one for the road across.

1. Start the stopwatch at the instant the signal turns **green**.
2. Press **lap** when it turns **amber**. That lap is the green time.
3. Press **lap** when it turns **red**. That lap is the amber time.
4. Press **lap** when it turns **green** again. The last lap is the red time, and the total is the cycle length.
5. Do this for at least five full cycles, and ten if you can. This is a rule of thumb: more cycles show you whether the numbers repeat.
6. Write the laps on the sheet. Do the same for the next approach.

Red on one approach is the green, amber and all-red of the other phases added together. You cannot read the all-red from one signal head alone. Two ways to get it:

- **Watch two heads at once.** Time from the moment approach A turns red to the moment approach B turns green. A video of both heads makes this easy. Use the video timestamps.
- **Work it out from the cycle.** All-red total = cycle length minus all the greens and all the ambers. If there are two phases, divide the total by two. Say on your sheet that you worked it out.

If you can film the signal head, do it. A video lets you read the times again, and you do not miss a change while you look at the traffic. Film the signal only, not people. See [safety, ethics and privacy](22-safety-ethics-privacy.md).

## What to expect

The simulator's own starting plan has 15 s of green, 3 s of amber and 2 s of all-red for each road. <!-- verified: public/help.md:291, src/sim/signalPlan.ts:27 --> Real lights vary. Do not copy the starting values: measure yours.

Some lights may run a different plan at different times of day. Time the light **during the hour you counted**, not at midday.

## Enter the times in the simulator

1. Select the traffic light on the map. The panel shows the phases, one block per phase, in the order they run. <!-- verified: public/help.md:135 -->
2. Each block has **green**, **amber** and **all red** times. <!-- verified: public/help.md:136 --> The allowed ranges are green 5 to 120 s, amber 1 to 10 s and all red 0 to 10 s. <!-- verified: src/sim/validate.ts:28 --> A number outside the range is moved to the nearest allowed value, and a message says so. <!-- verified: public/help.md:140 -->
3. Type what you measured. The green box is the green you saw on the signal head. The amber and all-red have their own boxes, so there is nothing to add or subtract. <!-- verified: public/help.md:136 -->
4. Use **Earlier** and **Later** to put the phases in the order you saw. <!-- verified: public/help.md:136 -->
5. Check each block's list of movements. A movement in no phase never gets green, and cars that need it wait for ever. <!-- verified: public/help.md:139 -->
6. Changes save when you leave a box. There is no Update button. <!-- verified: public/help.md:140 -->

Check that the cycle you get (add green, amber and all-red over all phases) is within a second or two of your stopwatch cycle. If not, one of the numbers is wrong.

## Fixed-time or actuated

A **fixed-time** light runs the same plan every cycle. An [actuated](glossary.md#actuated-signal) light watches the traffic and lengthens or skips a green.

You can often tell by timing ten cycles:

- If every cycle is the same to within a second or so, it is probably fixed-time. This is a rule of thumb. A light that is fixed-time but linked to a neighbour can also look slightly different from cycle to cycle.
- If the greens differ a lot, or a phase is sometimes skipped, it is probably actuated.

For a fixed-time light, type the measured plan in the usual way. For an actuated light, record the shortest and the longest green you saw for each phase, and whether a phase was ever skipped.

In the simulator, choose **Actuated (detectors)** under **How this light runs**. <!-- verified: public/help.md:144 --> Each phase then has a minimum green, an extension and a maximum green. <!-- verified: public/help.md:146 --> A reasonable first try is to set the minimum to the shortest green you saw and the maximum to the longest. You cannot measure the extension with a stopwatch, and the starting value is 3 s. <!-- verified: src/sim/signalPlan.ts:33 --> Treat this as an approximation. You also cannot see where the real detectors are from the pavement, and the simulator puts its detectors at the stop line and 40 m back unless you change them. <!-- verified: src/sim/signalPlan.ts:37 -->

## Offsets between lights

If two lights are close, the time between their greens matters. This is the [offset](glossary.md#offset).

1. Set the clocks on two phones to the same time (use the phone's network time).
2. Write the clock time, to the second, at which the main-road green starts at each light. Do it for ten cycles.
3. The difference between the start times at two lights is the offset between them. If it repeats every cycle, the lights are linked.

The simulator lets you type a start time for any light in a group. <!-- verified: public/help.md:158 --> The lights in a group share one cycle, so the measured cycle lengths should match. <!-- verified: public/help.md:157 --> Be aware that this is more complicated than counting. If you do not need a green wave, skip offsets.

## Pedestrians and right-turn arrows

- **Pedestrian phases.** Note whether a light has a walk phase, and how long it is. The simulator has no pedestrian time. A real light may need longer greens than the model shows. <!-- verified: public/help.md:214 --> Do not shorten a real green below what people need to cross.
- **Right-turn arrows.** Time the arrow phase like any other. In the simulator it is a phase with its own movements. <!-- verified: public/help.md:136 -->

## Load-shedding and dark signals

If a signal is dark, treat the junction as a four-way stop. The City of Cape Town says so on its own page about load-shedding and signals, which was published on 8 December 2022. It said then that about three in four signals had battery backup, 1,228 of 1,652, and that the backup could not keep up at Stage 4 or higher. That may have changed, so check the City's page. See the [City of Cape Town notice on battery-powered signals](https://www.capetown.gov.za/Media-and-news/Battery%20powered%20traffic%20signals%20impacted%20by%20Stage%204%20load-shedding%20and%20above) (checked 12 December 2026).

For your data:

- Do not time a light, or take a count, while the signal is out or on backup power. A count then is not a normal-day count.
- Write "signal out 07:40 to 08:10" on your sheet if it happens, and plan to repeat that day.
- The City asks you to report a signal that stays out. Its page gives the Transport Information Centre line, 0800 65 64 63, open all day. This is from the 2022 notice, so check it on the City's site.

## What is approximate

- A stopwatch has a human delay of a few tenths of a second each time you press it. Over ten cycles it averages out. Over one cycle it does not.
- All-red worked out from the cycle is an estimate.
- The time you see on the head is the indication. Drivers also react to it, so the time they actually use can be different.
- A light that changes plan during the day will fool you if you time it at the wrong hour.

## Common mistakes

- Timing the head for the wrong road.
- Timing only one cycle.
- Timing at midday, but counting at the peak.
- Adding amber to green on the sheet, and then entering both again.
- Forgetting to note the phase order.
- Timing a signal that came back recently after a power cut. It may be running a start-up plan.

## Checklist

- [ ] I timed each approach for at least five cycles.
- [ ] I recorded green, amber and the cycle length, and I worked out the all-red.
- [ ] I noted the order of the phases and any arrows or pedestrian phases.
- [ ] I decided if the light is fixed-time or actuated, and I wrote the range for an actuated one.
- [ ] I timed during the hour I counted.
- [ ] No power cut or signal fault during my timing.
- [ ] The cycle I entered is within a second or two of my stopwatch cycle.
- [ ] I kept the paper sheet.

## Where to go next

- [Queues and travel times](25-queues-and-travel-times.md)
- [Entering your data](27-entering-your-data.md)
- [Optimising signal timings](16-optimising-signal-timings.md)
