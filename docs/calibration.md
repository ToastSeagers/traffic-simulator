---
title: "Calibrating against real counts"
audience: [advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-11
---

# Calibrating against real counts

Calibration means changing the model until it matches what was seen on a real road, and then
checking that it still matches on observations it was not tuned on. This page explains what the
Traffic Simulator's **Calibration** box does, what data it needs, where such data might come from
in Cape Town, and what a calibrated model can and cannot tell you.

**A calibrated model is not a prediction.** It matches the hours, days and junctions it was
calibrated on. Using it for a different time of day, much heavier traffic, or a changed layout
is an extrapolation: say so whenever you show such a result. Two models can match the same
counts equally well and still give different answers to a "what if".

## In short

1. Collect counts (and if you can, queues and travel times) for one busy hour at the junctions on
   your map. Write them into a CSV file in the format below.
2. In the simulator, open the map, press **Load observations** in the **Calibration** box and pick
   the file. Rows the simulator cannot use are listed with their line numbers.
3. **Compare now** runs the open map 5 times for an hour (after a 5 minute warm-up) and puts every
   measure next to what was observed, with its GEH or error.
4. **Trips from counts** and **Fit demand** set the trip rates so the simulated flows match the
   counts. Do this first: wrong trips are the usual reason a model does not match.
5. **Calibrate drivers** then searches a few driver values (car headway and acceleration, the mean
   speed factor, the start-up reaction time) for the best match, and checks the answer on fresh
   runs and on the observations you held out.
6. **Apply to the map** (one undo step) or **Add as a scenario** to keep a result. Calibrated driver
   values are saved in the map file (version 13) and shown in the Details of every result.

## The observations file

A CSV file (comma separated, one row per observation). The first row that is not a comment names
the columns, in any order and any case. Lines starting with `#` and empty lines are skipped.
Quotes work as in Excel. Extra columns are allowed and ignored (the dialog lists them).

| Column  | Needed | What it holds |
|---------|--------|---------------|
| `kind`  | yes    | `count`, `queue` or `travel` |
| `site`  | yes for counts and queues | The junction, by its name on the map (as shown in the panel, for example `Light 1`) or its id (`node_2`). For a travel time it is only a label. |
| `from`  | see below | For a count: the road the vehicles come in on. For a queue: the approach. For a travel time: the junction where timing starts. |
| `to`    | see below | For a count: the road they leave on, or `left`, `through`, `right`, `u-turn`. For a travel time: the junction where timing ends. |
| `class` | no     | `car`, `taxi` (minibus taxi), `bus`, `articulated bus`, `light truck`, `heavy truck`, or empty for all vehicles. |
| `date`  | no     | `YYYY-MM-DD`. Only checked, kept for your records. |
| `start` | yes    | `HH:MM` or `HH:MM:SS`. When the observation started. |
| `end`   | counts | When the count ended. |
| `value` | yes    | A count: vehicles (a whole number). A queue: vehicles. A travel time: seconds. |
| `set`   | no     | `fit` (used to calibrate) or `check` (held out, only used to check the result). |

**Naming roads.** A road in `from` or `to` can be written as the name of the junction at its other
end (the easiest: "from Main road west"), the road's id (`edge_4`), or the road's own name when
only one road at that junction has it. `from` or `to` left empty means any road, so a row with
both empty counts everything that passes the junction, and a row at an entry or exit point counts
the vehicles starting or ending their trip there.

**Counts.** Each row is the vehicles of one movement (and one class) in one interval, usually 15
minutes. Rows for the same movement are added up and divided by the total time, so the measure is
vehicles an hour. A movement given for all vehicles and also by class in the same interval is
refused (it would be counted twice). The class split is used by Trips from counts to set each
trip's vehicle mix.

**Queues** are the vehicles standing in the queue on the approach as the light turns green (the
largest queue each cycle), averaged over the cycles you watched. Count every lane. In the model a
vehicle is queued when it is slower than 1.4 m/s and within 7 m of the vehicle ahead or the stop
line, the Dashboard's definition. At a junction without a fixed cycle the model uses the largest
queue in each minute.

**Travel times** are the mean time in seconds for vehicles to drive from one junction to another,
timed from leaving the first to passing the second (for example with a phone's GPS or a stopwatch
from a car in the traffic). The model times every vehicle that does that trip after the warm-up.

**Holding out.** Mark some rows `check`: they are never used to fit, and the dialog shows the fit
and check errors side by side. A different day or a different site is the best check. If no row
says `fit` or `check` and there are at least 3 count measures, every third count measure is held
out automatically. With nothing held out the dialog warns that the result has not been checked.

**Errors.** Every rejected row is listed with its line number and the reason, for example
`Line 7: Site: there is no junction "Main and Third" on this map.` Rows that are fine are still
used.

The example `public/examples/observations-corridor.csv` (linked from the dialog) fits the Corridor
example map. **Its figures are made up**: the simulator made them with different trips and
drivers. Use it to try the dialog, never as evidence about a real road.

## How the model is compared

Each measure gets one simulated figure, the mean over the runs. All runs start after a 5 minute
warm-up and last an hour, matching the usual hour of counts.

**Flows: the GEH statistic.** For an hourly flow M from the model and C from the count,

GEH = sqrt( 2 (M - C)² / (M + C) )

It is a mix of an absolute and a relative difference, so it is fair to both small and large flows.
The guideline used here is from the UK Department for Transport's
[TAG unit M3.1, Highway Assignment Modelling](https://www.gov.uk/government/publications/tag-unit-m3-1-highway-assignment-modelling)
(May 2026 edition, [PDF](https://assets.publishing.service.gov.uk/media/6a033d074fb0713aa63ea802/tag-m3-1-highway-assignment-modelling.pdf),
section 3.3 and tables 2 and 3, checked on 11 December 2026): **GEH under 5 on more than 85% of
individual flows**. TAG also gives flow criteria (within 100 veh/h below 700 veh/h, within 15% from
700 to 2,700, within 400 veh/h above that); the simulator reports GEH only. TAG notes that
practitioners often also expect every GEH to be under 10.

**Travel times.** Also from TAG M3.1 (table 3): the modelled time within 15% of the observed, or
within 1 minute if that is more, on more than 85% of routes.

**Queues.** TAG has no queue criterion. This tool uses within 25% or 2 vehicles, whichever is
more. That is a judgement, not a standard.

**One score for the search.** Each measure's error is scaled by its target (GEH over 5, a travel
time error over its 15% or 1 minute, a queue error over its 25% or 2 vehicles), averaged within
each kind, and the kinds averaged, so a hundred counts do not drown two travel times. A measure the
model never produced (no vehicle made that movement) scores 3, worse than any near miss.

## Trips from counts and Fit demand

**Trips from counts** needs no simulation. It finds every route from an entry point to an exit
point, then scales the rates of those trips over and over (iterative proportional fitting) until
the flows they would put through each counted movement add up to the counts. Trips that already
exist keep their pairs; a new pair gets a trip only if a count supports it. It assumes every
vehicle gets through and takes the shortest route, so it is a starting point.

**Fit demand** runs the map (3 runs of an hour each round), compares each counted movement with its
count, and multiplies each trip by the geometric mean of the ratios of the counts it passes. It
repeats until the changes are under 2% or for 6 rounds, then checks the result on 5 fresh runs. A
trip that passes no count keeps its rate, and the dialog says how many.

## Calibrating the drivers

The values the search can change are all for **cars only** (taxis, buses and trucks keep their
own figures):

| Value | Default | Searched between | What it does |
|-------|---------|------------------|--------------|
| Car time headway | 1.2 s | 1.0 to 1.8 s | The gap in time a car keeps behind the one ahead. The main control of capacity. |
| Car acceleration | 1.5 m/s² | 1.0 to 2.0 m/s² | How briskly cars pull away. |
| Speed factor (mean) | 1.00 | 0.90 to 1.10 | How fast drivers go relative to the limit, on average. Applies to every vehicle. |
| Start-up reaction time | 0.3 s | 0.1 to 0.8 s | How long each driver in a queue waits after the one in front moves off. The model's equivalent of start-up lost time. |

**Never more free values than observations.** With more values to tune than numbers to match, any
answer fits and none means anything. The dialog shows how many values and fitting observations you
have, and refuses to start when the values outnumber them. In practice choose one or two values,
far fewer than the observations: the car time headway alone is usually the right first choice.

**How the search works.** It runs every setting on the same 3 run numbers (from 2,000,001, so they
are never the run numbers you use), 3 runs of an hour each. First it tries a coarse grid over the
ranges and the map's own values, then a pattern search from the best three grid points: try a step
up and down in each value (and diagonally for one or two values), move to anything better, halve
the steps when nothing is better, until the steps are as small as they go (0.025 s, 0.025 m/s²,
0.005 and 0.1 s). It stops after 3 minutes. Then the map's own values and the best are each run on
5 fresh runs (run numbers 1 to 5) and the fit and check errors are shown for both.

**The result is only offered when it holds up.** When the best values fit the fitting set better
on the search's own runs but not on the fresh runs, the search found the noise of those runs, not
the drivers. The dialog says so and does not offer the values.

**Run to run noise is the main limit.** Queues and travel times near capacity vary a lot from one
run to the next, and a few runs with a long queue can pull a mean far. In tests:

- With synthetic observations made by the model itself on the search's own run numbers (no noise
  the search cannot see), the search recovered the car headway and acceleration exactly (1.5 s and
  1.2 m/s², 0.0% error) on the two-junction test map. This is the automated test.
- With synthetic observations made on different run numbers (101 to 108), the same search did
  not recover them: the headway went to 1.8 s, the edge of the range, because those runs happened
  to have longer queues and travel times. The data were consistent with a range of values, and
  three runs per setting could not tell them apart. Real counts add more noise than this.
- On the Corridor example with its example file (made by the model with a car headway of 1.3 s,
  acceleration 1.4 m/s², mean speed factor 0.97 and reaction time 0.4 s, and lower trip rates),
  Fit demand then calibrating the headway alone gave 1.5 s: one value standing in for four, which
  fitted better on fresh runs and on the held-out rows (queue error 2.2 down to 0.6 vehicles,
  travel time error 12% down to 2%). An earlier version that searched on 30 minute runs chose a
  headway of 1.7 s and acceleration of 1.8 m/s² that fitted its own runs but fitted worse on fresh
  hour-long runs: the reason the search now uses hour-long runs and only offers values that hold up.
- Fit demand recovered a known scaling of the trips (truth 0.8 of the rates) to within 1.6% for
  every trip that passes a count (factors 0.787 to 0.800).

So: fit the trips first, calibrate one value, use counts from more than one day if you can, hold
some out, and treat a calibrated value that sits at the edge of its range as a warning, not a
finding.

## The discharge rate check

How fast a queue leaves a green light (the saturation flow) is the most telling single number in
a junction model. **Measure discharge rate** builds a test road in the background (a 500 m
approach at 60 km/h to a light with 30 s of green, more cars waiting than one green can clear) and
measures the time between cars crossing the stop line from the 4th in the queue to the end of each
green, over 7 greens, the method of the US Highway Capacity Manual. It uses the open map's drivers.

For the default cars the model gives **1,680 vehicles an hour per lane** (2.14 s between cars,
1.9 s start-up lost time). With 60 s of green it is 1,766 (2.04 s), because cars further back in
a long queue move off faster. At 50 km/h it is 1,634 and at 80 km/h 1,705. A car headway of 1.0 s
gives 1,831; 1.4 s with an acceleration of 1.4 m/s² gives 1,494.

The reference is **1,800 to 1,900 vehicles an hour of green per lane** for passenger cars:
the [FHWA Signal Timing Manual (2008), chapter 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm),
section 3.3.2 says rates commonly range from 1,500 to 2,000 and are "typically assumed to be
1,900", and section 3.4.3 says to assume 1,800 per lane when Webster's method is used. South
African practice is reported to use 1,900 (Bruwer, Bester and Viljoen, 2019, Journal of the South
African Institution of Civil Engineering, doi 10.17159/2309-8775/2019/v61n3a5; not checked at
source).

**What it means.** The default cars discharge about 7% slower than Webster's 1,800, and more so in
short greens. That is part of why the **Signal timings** optimiser tends to choose longer cycles
than Webster's formula: a short green loses more of its capacity than Webster assumes, so the model
rewards fewer, longer greens. (Shared single lanes with right turners waiting for gaps also cut
capacity.) If your local counts show queues clearing faster, calibrate the headway or reaction
time down; if you measure saturation headways at a real light (see below), compare them directly
with this number.

## Data sources checked (11 December 2026)

No open source of traffic counts or signal timings for Cape Town was found. What was checked:

- **City of Cape Town Open Data Portal**
  ([search API](https://odp-cctegis.opendata.arcgis.com/api/search/v1/collections/all/items?q=traffic&limit=50);
  also searched for signals, count, volume and TMC). Has road crash data (CSV, updated
  September 2025, and a 2019 to 2024 statistics layer), raised intersections, pedestrian crossings,
  speed humps, the road centre lines, minibus taxi routes and surveyed taxi fares (2023 to 2025),
  MyCiTi routes and stops, rail and parking. **No traffic counts or volumes, no signal timings and
  no layer of signalised junctions.**
- **City of Cape Town Comprehensive Integrated Transport Plan** (CITP 2023 to 2028; an annual
  update dated January 2025 is mentioned in search results). The PDF could not be fetched; plans
  of this kind usually give corridor volumes as maps, not counts per movement.
- **Hospital Bend** (N2/M3): a City page cited in search results gives "over 7,000 vehicles per
  hour" at the peak. The page itself returned an error, so the figure is unconfirmed, and it is
  far too coarse for calibration.
- **SANRAL** (national roads): runs about 945 permanent and 950 short-term counting stations, but
  the counts are only on its ITIS portal behind registration. Not used (no sign-up).
- **Western Cape Government**: no public provincial count dataset found.
- **TomTom Traffic Index**: city-wide congestion figures, rendered in the browser; not counts, and
  its licence was not confirmed.

## What to collect for a first real calibration

For one junction or a short stretch you know well, on two ordinary weekdays (one to fit, one to
check), during the busy hour (start 15 minutes before and stop 15 minutes after, to find the
peak):

1. **Movement counts in 15 minute intervals**, for every way in and every way out (left, straight
   on, right), split into cars, minibus taxis, buses and trucks. Two people, or a phone video
   counted afterwards, make this manageable. This is the most important data.
2. **Queues**: at each approach to a light, the number of vehicles waiting as it turns green, for
   at least 10 cycles.
3. **Travel times**: 5 to 10 drives through the stretch in the traffic, timed between two
   junctions (a phone's GPS track or a stopwatch).
4. **The signal timings as they run**: cycle length, each green, amber and all red, timed with a
   stopwatch over a few cycles, and whether the light changes with traffic. Type these into the
   light's plan before calibrating anything.
5. **Saturation headways** at one approach: with a stopwatch, the time each car's rear axle
   crosses the stop line in a long queue at the start of green, for 10 cycles. The average gap
   from the 4th car on, divided into 3,600, is the saturation flow to compare with the discharge
   rate check.

Write the date, the weather and anything unusual (a breakdown, roadworks, a school holiday). Keep
the raw sheets: the CSV is a summary.
