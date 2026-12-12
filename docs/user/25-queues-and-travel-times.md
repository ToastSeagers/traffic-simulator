---
title: "Queues and travel times"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-05
---

# Queues and travel times

Counts say how many vehicles use a junction. Queues and travel times say what the junction does to them. They are what residents notice, and they are the best check on whether the simulator behaves like your street.

This page shows how to count a [queue](glossary.md#queue) in cars, how to spot a [residual queue](glossary.md#residual-queue), and how to time a trip along a road. You need a stopwatch, a sheet and a phone. The sheets are in the [queue and travel time sheet appendix](appendix-queue-and-travel-time-sheet.md). On this page, "traffic light (robot)" means the signal at a junction. Read [safety, ethics and privacy](22-safety-ethics-privacy.md) first.

## Two kinds of queue

| Name | What you count | What it tells you |
|---|---|---|
| Queue at the start of green | Vehicles standing on the approach at the moment the light turns green | How long the queue gets during red |
| Residual queue | Vehicles still standing on the approach when the green ends, that had to wait through the whole green | Whether the green clears the queue |

If the residual queue is above zero cycle after cycle, the junction cannot clear its traffic in the time it has. That is the sign of an over-capacity approach. A queue that clears every cycle is a normal part of a traffic light.

## Count a queue in cars

Count cars, not metres. Cars are easier to count and they are what the simulator reports.

1. Stand where you can see the whole approach from the stop line to the back of the queue.
2. Choose one approach. Watch the signal head for that approach.
3. At the instant the light turns green, count the vehicles that are stopped or crawling in the queue, in all lanes of that approach. Write the number.
4. Watch the green. When it ends (the amber starts), look for vehicles that were in the queue at the start and are still waiting. That is the residual queue. If you can, tell vehicles that arrived late from those that waited through. When you cannot tell, write what you could see and a note.
5. Do this for ten cycles on each approach you care about. This is a rule of thumb: ten cycles show you whether the queue is steady or varies a lot. With two people you can do two approaches.
6. Work out the average of the "start of green" counts for each approach, and note the biggest.

A long queue can go round a corner or past something that blocks your view. If you cannot see the back of the queue, say so on the sheet. The count is then "at least" that number.

In the simulator, the queue is a count of vehicles on an approach that are slower than 5 km/h and within 7 m of the car ahead, or of the stop line if they are first. <!-- verified: public/help.md:248, src/sim/metrics.ts:38 --> That is the simulator's own choice, not a standard. <!-- verified: public/help.md:248 --> Count cars that are stopped or creeping in a line, and you will be close to it.

The app reports the longest queue that any approach reached, and the number now. <!-- verified: public/help.md:248 --> Compare your longest start-of-green count with that figure only roughly, because your ten cycles show a different range from one run.

## What goes into the calibration file

A queue observation is the number of vehicles standing when the light turned green. <!-- verified: src/sim/observations.ts:22 --> Put the average for each approach in a `queue` row. It needs the junction in `site` and the approach in `from`. <!-- verified: src/sim/observations.ts:301 --> It has no `to` column and no class. <!-- verified: src/sim/observations.ts:303, src/sim/observations.ts:305 --> The value can be any number from 0 to 500. <!-- verified: src/sim/observations.ts:307 --> The residual queue is not a calibration row. Use it as your own check: if your street leaves a residual queue every cycle, the model should show something similar. If it does not, check your trips and timings. [Calibration](28-calibration.md) and [entering your data](27-entering-your-data.md) show how.

## Why a residual queue matters

If your counts and your timings say a light must carry more traffic than its greens allow, the simulator refuses to optimise it and tells you to lower the trips first. <!-- verified: public/help.md:214 --> When your real street has a residual queue in the peak, this is not a fault in the model. It is the finding. See [what the numbers mean](11-what-the-numbers-mean.md) for what a model can say about an overloaded approach.

## Travel times

A travel time is the time a vehicle takes to go from one place to another on a road. Measure it between two points you can also find on the map, such as two junctions.

### The floating-car method

A **floating car** is a test vehicle that drives with the traffic. The driver tries to pass about as many vehicles as pass them. This follows the method described in the [FHWA Travel Time Data Collection Handbook](https://www.fhwa.dot.gov/ohim/handbook/chap3.pdf), chapter 3 (checked 12 December 2026). The handbook also says that, in practice, drivers end up with a mix of this and keeping to the average speed.

1. Choose a stretch with a clear start and end, for example from one stop line to the next.
2. Two people go in the car: one drives and one times. The driver never touches the phone.
3. Drive the stretch in the peak, the same hours you counted. Obey the speed limit and the road rules.
4. At the start, the timer presses start. At the end, they press stop and write the time, in seconds. They also write how many times the car stopped.
5. Turn around and drive it again. Do at least six runs in the peak. This is a rule of thumb: six runs show how much the time varies from run to run, and ten is better.
6. Write the time each run began. Runs at 07:15 and 07:45 are different traffic.

If you can, use a GPS tracking app on a phone that saves the track. It gives you the times between points without a stopwatch. Check its terms and where it stores your data.

### Two observers at two landmarks

If you cannot drive:

1. Two people stand at two landmarks on the road, for example two junctions.
2. Set both phone clocks to the same network time.
3. Each writes the clock time at which an easy-to-spot vehicle passes: a bus, a delivery van, a white taxi.
4. The travel time is the time at the second landmark minus the time at the first, for the same vehicle.
5. Collect at least ten matches. Do not write number plates. Match by type and colour. See [safety, ethics and privacy](22-safety-ethics-privacy.md).

This is approximate. It is easy to match the wrong vehicle, and buses and taxis stop on the way, so they are slower than an ordinary car.

### Free-flow time and delay

Repeat the same drive when the road is quiet: early on a Sunday morning, or late in the evening. That is the **free-flow time**, the time with no traffic. The [delay](glossary.md#delay) is the peak time minus the free-flow time.

This delay includes everything on the stretch: lights, queues, buses, parking. It is not the same as the delay the simulator reports at a junction. The two are close only if the stretch is short and the light is the main cause.

### What goes into the calibration file

A travel time observation is a number of seconds above 0, between two junctions. <!-- verified: src/sim/observations.ts:320 --> The `from` and `to` columns are the junctions where the route starts and ends, and they must be different. <!-- verified: src/sim/observations.ts:312, src/sim/observations.ts:315 --> It has no class. <!-- verified: src/sim/observations.ts:318 --> Use the average of your peak runs.

## What is approximate

- A queue count is a snapshot. It depends on the instant you look.
- Your ten cycles are a small sample. The simulator also varies from run to run, as [what the numbers mean](11-what-the-numbers-mean.md) shows.
- A floating-car time is one driver's time. Another driver would differ.
- Delay worked out from a stretch is not the same as the simulator's junction delay.
- Counting in cars hides the difference between a car and a taxi or a bus.

## Common mistakes

- Counting the queue at the end of green instead of the start.
- Counting only one lane of an approach.
- Timing a trip with a stop for a coffee or a parking bay in it.
- Using one run as the travel time.
- Comparing a peak travel time with an off-peak one on a different day of the week.
- Driving fast to "make the average look better".

## Checklist

- [ ] I counted the queue at the start of green on each approach, for about ten cycles.
- [ ] I noted a residual queue where I saw one, and how often.
- [ ] I counted all lanes of the approach.
- [ ] I timed at least six runs in the peak, with start times written down.
- [ ] I timed a free-flow run on a quiet day.
- [ ] The driver never used the phone.
- [ ] The start and end points match two junctions on my map.
- [ ] I kept the paper sheets.

## Where to go next

- [Sanity checks with map apps](26-sanity-checks.md)
- [Entering your data](27-entering-your-data.md)
- [Calibration](28-calibration.md)
