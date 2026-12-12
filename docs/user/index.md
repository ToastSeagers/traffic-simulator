---
title: "Start here"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "4 min read"
task: DOC-02
---

# Start here

The Traffic Simulator is a free tool that runs in your browser. You draw roads on a real map of your area, place traffic lights, say how many cars drive where, and watch the queues form. It is made by Toast Seagers, in Cape Town.

## What it is

- A map you can draw on. You search for your suburb or street, then draw roads and junctions over the real streets. <!-- verified: src/app/ui/searchBox.ts:66 -->
- A traffic light (robot) maker. You set the green times and watch what they do to the queues. <!-- verified: src/app/ui/phases.ts:288 -->
- A way of asking "what if?". You can try a longer green, a different speed limit or a banned turn without losing your original map. <!-- verified: index.html#scenarios -->
- Free, and nothing is stored on a server. Your map stays in your browser unless you export it or share a link. <!-- verified: src/app/autosave.ts:15 -->

## What it is for

- **Understanding.** Why does the queue at your junction build up when it does? What happens to the side road when the main road gets a longer green?
- **Making a case.** A ratepayers' association can test one change and show the result, with the limits of the model stated honestly.
- **Learning.** Students can feel flow, queues, cycle length and delay.
- **Building.** Hobbyists can see every control and the file format.

## What it is not for

- **Not a prediction.** It is a model. It shows what happens in the model, with the numbers you give it. It is not a measurement of your road.
- **Not a design tool.** Do not use it to size a junction, set a real signal plan or justify a safety decision on its own. A traffic engineer must check those.
- **Not a full picture of traffic.** People on foot, parked cars and roadworks are not modelled, and there is no cyclist vehicle type. <!-- verified: src/app/export/reportData.ts:69 --> <!-- verified: src/sim/vehicleTypes.ts:71 --> Roundabouts have no special rules yet. <!-- verified: src/osm/convert.ts:425 --> See [Limits and known issues](10-limits-and-known-issues.md).

## Pick your path

| You are | Start with | Then |
|---|---|---|
| **A curious resident.** You want to play with the map and see why your road jams. | [Your first network in 15 minutes](01-quick-start.md) | [Tour of the screen](02-tour-of-the-screen.md), [How it works](09-how-it-works.md), [FAQ](faq.md). Stop when you have had enough. |
| **A ratepayers' association or ward activist.** You want a defensible case for one change. | [Your first network in 15 minutes](01-quick-start.md) | Everything under "Make it useful", from [From annoyance to question](20-from-annoyance-to-question.md) to [Talking to the city](33-talking-to-the-city.md). Take the count sheets with you. |
| **A student.** You are learning traffic engineering. | [Your first network in 15 minutes](01-quick-start.md) | [How it works](09-how-it-works.md), [Learning traffic engineering](40-learning-traffic-engineering.md), the [glossary](glossary.md). |
| **A hobbyist or builder.** You want every control and the file format. | [Tour of the screen](02-tour-of-the-screen.md) | [Reference: controls](06-reference-controls.md), [Reference: numbers](07-reference-numbers.md), [Reference: file format](08-reference-file-format.md), [Limits and known issues](10-limits-and-known-issues.md). |

If you just want to look first, open the app and choose one of the example maps in the Welcome window. <!-- verified: src/app/ui/welcome.ts:13 -->

## The getting-started pages

1. [Your first network in 15 minutes](01-quick-start.md): build a T-junction with a light and run it.
2. [Tour of the screen](02-tour-of-the-screen.md): what every box and button is called, and where it is.
3. [Building a network](03-building-a-network.md): draw, bend and delete roads, set speed limits and lanes.
4. [Junctions and traffic lights](04-junctions-and-lights.md): priority, stop signs, phases and right-turn arrows.
5. [Running a simulation](05-running-a-simulation.md): speed, run numbers, the dashboard and Fast run.

## Where the numbers can and cannot be trusted

The model gives you numbers such as "mean delay 18 s" or "throughput 1,220 veh/h" (vehicles per hour). They are consistent: the same map and the same run number give the same figures every time. <!-- verified: src/app/main.ts:150 --> They are not measured. They depend on the trips you typed in, on starting values taken from the literature and not from South African counts, and on a model of how drivers behave. <!-- verified: src/sim/params.ts:48 -->

Use them to compare one change with another on the same map, with many runs. Do not quote one of them as a fact about your road. The page [What the numbers mean and do not mean](11-what-the-numbers-mean.md) explains this in full, and [Calibration](28-calibration.md) shows how to match the model to real counts.

## Safe working

- Autosave keeps your map in this browser. It is not a backup. <!-- verified: src/app/autosave.ts:15 -->
- Use **Export Map** to download a copy. <!-- verified: src/app/io/mapFile.ts:7-14 -->
- **Undo** (Ctrl+Z) takes back your last 100 steps. <!-- verified: src/app/history.ts:4 -->

## About these pages

These pages are written for the version of the app they say at the top ("applies to"). If something here does not match what you see, please tell us. See [About these docs](about-these-docs.md) and [What is new](whats-new.md).
