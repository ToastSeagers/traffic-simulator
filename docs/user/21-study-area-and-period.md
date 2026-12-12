---
title: "Study area and period"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "7 min read"
task: DOC-15
---

# Study area and period

Before you count anything, decide where and when. This page helps you choose the junction, draw the edge of the map, pick the peak period and avoid days that mislead. It also lists who does what, and what you need.

On this page, "traffic light (robot)" means the signal at a junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

## Start with one junction

Study one junction first. Add a second or third only if they are close together and affect each other. A group of more than three is a job for a professional.

Why small is better:

- You must count every movement at every junction you model. Each junction adds hours of counting.
- Each junction adds things that can be wrong. A mistake at one spreads to the others.
- A clear answer about one junction is worth more than a vague answer about six.

Add a neighbouring junction when its queue reaches back to yours, or when yours reaches back to it. Cars look up to 150 m ahead, and a queue on the next road slows the cars behind it. <!-- verified: src/sim/params.ts:12, src/sim/following.ts:131 -->

## Where to draw the edge

The edge of the map is where cars enter and leave. In the app these are [spawn and exit points](glossary.md#spawn-and-exit-point), set on a node as "Spawn/Exit Point". <!-- verified: index.html#node-type, src/sim/types.ts:17 -->

Put each edge far enough away that your queue never reaches it. A queue that reaches the edge is cut short, and your result is then wrong. A simple rule is to extend each road past the longest queue you have seen, plus about 100 m.

Choose the edge where traffic is steady. Do not put it in the middle of a busy junction, or where a side road joins.

If more cars arrive than an entry road can hold, the extra ones wait outside the map. The dashboard shows them as "waiting to enter". <!-- verified: src/sim/physics.ts:447, src/sim/metrics.ts:33 --> A large number there means the map is overloaded, or the entry is too short. See [what the numbers mean](11-what-the-numbers-mean.md).

Count the traffic at each edge. Each trip goes from one entry point to one exit point at a stated rate in vehicles per hour (veh/h), up to 10,000 for a trip. <!-- verified: src/sim/demand.ts:145, src/sim/params.ts:242 --> See [entering your data](27-entering-your-data.md).

### If you import the map

You can import roads from OpenStreetMap. The area may be at most 4 square kilometres and 3 km on a side. The app warns you above 2 square kilometres. <!-- verified: src/osm/config.ts:47, src/osm/config.ts:48, src/osm/config.ts:49 --> Cut the import down to what you need. See [importing from OpenStreetMap](14-importing-from-openstreetmap.md). Check every light and sign against the street.

## What stays the same in both options

A fair comparison changes one thing. Everything else must stay the same in the base map and in the scenario. Write down:

- the same roads and lanes, unless the lanes are the change;
- the same trips and rates;
- the same vehicle mix;
- the same speed limits;
- the same run numbers.

A scenario keeps the base map's layout, and only stores what you changed. <!-- verified: src/sim/scenario.ts:25 --> See [a fair comparison](30-fair-comparison.md).

## Choosing the peak period

Pick the period that matches your question. Often this is the busiest hour of the weekday morning or afternoon, the [peak hour](glossary.md#peak-hour).

Ways to find it, in order of trust:

1. **Your own observation.** Go and watch for a few days. Note when queues are longest.
2. **What neighbours say.** Ask when it is worst. Then check it by watching.
3. **A map app.** Many map apps show typical traffic for a chosen day and time. Use this to pick a time, not as a count. See [sanity checks](26-sanity-checks.md).

Then decide the exact window. Count for at least the peak hour, plus 15 minutes before and after. Record in blocks of 15 minutes, so you can see the shape.

The simulator uses one steady rate for each trip in one run. It cannot build to a peak and fall away. <!-- verified: src/sim/demand.ts:141 --> So run one scenario for each period you care about, such as one for 07:00 to 08:00 and another for 16:30 to 17:30.

A run starts with an empty map, and the first minutes are left out of the averages as the [warm-up](glossary.md#warm-up). The Fast run box starts with a 5-minute warm-up and a 30-minute run. <!-- verified: index.html#fast-warmup, index.html#fast-duration, src/sim/metrics.ts:20 --> Your counting period should be longer than that.

## Days and weeks to avoid

Count on ordinary days, unless your question is about an unusual one. Avoid:

- school holidays, if your junction is near a school, and the first and last weeks of a school term;
- public holidays and the days around them, and the festive season in December and January;
- the end of the month and Fridays, if you want a typical day, because they differ in many places;
- a week with road works, an event, a protest or a taxi strike;
- a day of heavy rain, which changes how people drive and how many people drive;
- a day with load-shedding that puts the robots out, if the junction has lights. The simulator has no lights-out in a run. <!-- verified: src/sim/signals.ts:26 -->

Count on at least two ordinary days of the same kind, for example two Tuesdays or a Tuesday and a Thursday. One day can be odd, and a second day tells you how much days differ. Use the second to check the model, as in [calibration](28-calibration.md).

## Who does what, and when

A small study is two or three people for a few weeks. Here is one plan. Change it to fit your group.

| Week | What happens | Who |
|---|---|---|
| 1 | Write the question card. Walk the junction. Choose the period and edges. Agree on safety. | Whole group |
| 1 | Read the safety page. Decide who will tell the City or the councillor. | One person |
| 2 | Count on day 1: vehicles by movement, in 15-minute blocks. | A pair for each count point |
| 2 | Time the lights with a stopwatch. | One pair |
| 2 | Measure queues and travel times. | One pair |
| 3 | Count on day 2, the same hours. | The same pairs |
| 3 | Build the map and enter your data. | One person who likes the app |
| 4 | Check the model against what you saw. Run the comparison. | Two people, one to check the other |
| 4 | Write it up and talk to the City. | Whole group |

### What you need

- a phone or a pen and a count sheet for each person, plus a spare;
- a stopwatch (a phone is fine) for each pair;
- a high-visibility vest or bright top for each person;
- water, a hat and sun cream, or a warm jacket and rain gear;
- a printed copy of your question card and map;
- a plan for what to do if someone approaches you, see [safety, ethics and privacy](22-safety-ethics-privacy.md).

Find the sheets in the [count sheet](appendix-count-sheet.md), the [signal timing sheet](appendix-signal-timing-sheet.md) and the [queue and travel-time sheet](appendix-queue-and-travel-time-sheet.md).

### Who to tell first

Tell people before you start, not after. A short email costs nothing, and it stops a worried neighbour or a patrol from stopping you halfway.

1. **Your ward councillor.** They know the local politics and the City contacts. The City has a lookup tool. See the sources below.
2. **The neighbourhood watch or community police forum.** They will wonder who is standing at the corner with a phone, and they can tell you if something is happening that week.
3. **The City of Cape Town transport department.** Tell them if you intend to share your findings later. They may have counts and signal timings of their own. Ask what they can share, and check with them whether they want to be told about a study on a public road. See [talking to the City](33-talking-to-the-city.md).

For the question of whether you need a permit, see [safety, ethics and privacy](22-safety-ethics-privacy.md#do-you-need-a-permit).

## Where to go next

- [Safety, ethics and privacy](22-safety-ethics-privacy.md)
- [Counting vehicles with your phone](23-counting-vehicles.md)
- [A fair comparison](30-fair-comparison.md)

## Sources

All pages were opened on 12 December 2026.

- City of Cape Town, [Find your councillor, ward or subcouncil](https://www.capetown.gov.za/Family%20and%20home/Meet-the-City/City-Council/Find-your-councillor-ward-or-subcouncil). A search result said its lookup tool may be down at times, and that a councillor booklet and subcouncil contact list are on the same page. Check before you rely on it.
- City of Cape Town, [Open Data Portal](https://www.capetown.gov.za/City-Connect/All-City-online-services/open-data-portal). It says you can send a suggestion if the data you want is missing. Its page does not name traffic counts, so ask before you assume the City has published any.
