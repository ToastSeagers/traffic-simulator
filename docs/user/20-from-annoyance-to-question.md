---
title: "From annoyance to question"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "8 min read"
task: DOC-15
---

# From annoyance to question

"That robot is too short." "The queue is always terrible." These are real complaints, but the simulator cannot test them. It can test a question. This page shows you how to turn one into the other, what the tool can and cannot answer, and when to leave it alone.

On this page, "robot" means a traffic light, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi). A [scenario](glossary.md#scenario) is a copy of your map with a change in it. <!-- verified: src/sim/scenario.ts:25 -->

## A good question and a poor one

A poor question is vague, or has the answer built in.

- "Fix the junction." There is nothing to measure.
- "Prove that the light is wrong." This starts with the answer, so you will only look for support.
- "Will this stop the jams?" A model cannot promise that. See [what the numbers mean](11-what-the-numbers-mean.md).

A good question names one change, one place, one period and one measure. It also names who might be made worse off.

> Poor: "The light at the school is too short."
>
> Good: "If we add 8 s of green to the east-west [phase](glossary.md#phase) in the morning peak, does the queue on the east approach get shorter, without making the north approach worse?"

The good question has five parts:

1. **The change.** Add 8 s of green. One change only. See [changing one thing at a time](29-changing-one-thing.md).
2. **The place.** The east-west phase at one junction.
3. **The period.** The morning peak, say 07:00 to 08:00. See [study area and period](21-study-area-and-period.md).
4. **The measure.** The queue on the east approach, and delay on the north approach.
5. **The cost.** Who gets less green, and what happens to them.

## What the tool can answer

The simulator can answer questions of this kind: "In this model, with this traffic, does change A give a lower delay, shorter queue or fewer stops than the current set-up?"

In a scenario you may change these things:

- light timings and signal plans;
- speed limits;
- the number of lanes;
- turns that are banned;
- roads that are closed;
- the trips, which are the number of vehicles going from one point to another. <!-- verified: src/sim/scenario.ts:25, src/sim/scenario.ts:50 -->

The app can then compare the base map with a scenario over many runs. It reports mean delay, journey time, stops per car, cars finishing their trip, the longest queue and cars not finished. <!-- verified: src/sim/compare.ts:64, src/sim/compare.ts:75, src/sim/compare.ts:86, src/sim/compare.ts:97, src/sim/compare.ts:108, src/sim/compare.ts:120 --> You can use between 3 and 50 runs, and it starts at 10. <!-- verified: src/app/compareRun.ts:12, src/app/compareRun.ts:13, src/app/compareRun.ts:14 -->

Each run uses a run number, and the same number gives the same traffic. This is why a comparison is fair. <!-- verified: src/sim/rng.ts:2 -->

Good questions for this tool:

- Would longer green for the main road help, and what does the side road lose?
- Would a banned right turn shorten the queue behind it?
- Would a second lane on one approach help, or does the queue just move to the next junction?
- Is a queue caused by the light, or by the next junction being full?

## What the tool cannot answer

| You might want to know | Why the tool cannot say |
|---|---|
| Is the junction safe? | It has no crashes, near misses or sight lines. <!-- verified: src/sim/stops.ts:202 --> |
| Can people cross in time? | It has no pedestrians or walk times. <!-- verified: src/sim/signalPlan.ts:20 --> |
| What about cyclists and motorbikes? | Only six motor vehicle types exist: car, taxi, bus, articulated bus, light truck and heavy truck. <!-- verified: src/sim/vehicleTypes.ts:69 --> |
| Is a new flyover or road worth building? | A scenario cannot add roads or move junctions, and it has no long-term change in how people travel. <!-- verified: src/sim/scenario.ts:31 --> |
| Will drivers use a back street instead? | Every car takes its one quickest route and never changes it. <!-- verified: src/sim/physics.ts:422 --> |
| What will happen next Tuesday? | It shows what its rules produce for the trips you entered. |
| Is the City wrong? | It can show that a change looks worth a closer look. It cannot decide who is right. |

The full list is in [limits and known issues](10-limits-and-known-issues.md).

## When not to use the simulator

Leave it alone, and use other tools, when:

- **The problem is safety.** Speak to the City about crashes and near misses. Do not use a delay figure to argue about danger.
- **The problem is people on foot.** Go and watch the crossing. Time how long people need.
- **The problem is a fault.** A light that is stuck, flashing or out is a repair job. Report it to the City, using the signal number on the control box. The City's guide to reporting faulty lights is in the sources below.
- **The problem is a one-off.** An accident, road works or an event is not a pattern.
- **You cannot count.** Without counts at the junction, you can only build an example. Read [counting vehicles](23-counting-vehicles.md) first.
- **The answer is already known.** If you only want to show a result you have already decided on, a model adds nothing honest.

## The question card

Copy this card and fill it in before you open the app. Write it first, so your question cannot change to fit the result. Keep it with your notes, and put it at the top of your write-up.

| Part | Your answer |
|---|---|
| Place (junction name, nearest streets) | |
| What annoys you (one sentence, as you would tell a neighbour) | |
| The one change to test | |
| The period (days, hours) | |
| Main measure (for example, queue on the east approach at the end of red) | |
| Who might be made worse off, and which measure shows it | |
| What the same traffic and same lights are in both options | |
| What result would make you drop the idea | |
| What you will do if the result is "no clear difference" | |

The last two rows matter most. If nothing could make you drop the idea, you are not testing it.

## Going deeper: from complaint to measure

A feeling usually maps to a measure like this.

| What you say | What to measure |
|---|---|
| "The wait is too long." | [Delay](glossary.md#delay), or time at the front of the queue at red. |
| "The queue goes back past the garage." | The longest [queue](glossary.md#queue) on that approach, in cars and in metres. |
| "Hardly any cars get through each green." | Cars that pass in one green, and the [residual queue](glossary.md#residual-queue) left behind. |
| "The trip takes forever." | [Travel time](glossary.md#travel-time) over a measured stretch. |
| "The robot is stuck on red for the side road." | Delay on the side road, and what the main road gains or loses. |

See [timing the lights](24-timing-the-lights.md) and [queues and travel times](25-queues-and-travel-times.md) for how to measure each one at the roadside.

## Where to go next

- [Study area and period](21-study-area-and-period.md)
- [Safety, ethics and privacy](22-safety-ethics-privacy.md)
- [A fair comparison](30-fair-comparison.md)

## Sources

- City of Cape Town, [reporting faulty traffic lights](https://www.capetown.gov.za/_documents/resource.capetown.gov.za/documentcentre/Documents/Procedures,%20guidelines%20and%20regulations/Guid_to_Reporting_Faulty_Traffic_Lights.pdf). The guide was found on 12 December 2026 but its text could not be read here, so check it for the current contact details.
