---
title: "Reference: every number the app shows"
audience: [hobbyist, student]
status: partial
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "15 min read"
task: DOC-03
---

# Reference: every number the app shows

Every figure on the dashboard, in the charts and in the reports. Each has a definition, a unit, how it is worked out, and what it does not tell you. The chip says how far to trust it.

- **Reliable**: it counts something the model sees directly.
- **Use with care**: it is true to the model but depends on a rule you should know about.
- **Planned**: not in the app yet.

No figure here is a real-world measurement. The model is a simplified copy of a map you drew, so read each number as indicative. "Taxi" means minibus taxi. Traffic lights are called "traffic light (robot)" in everyday South African speech; the app says traffic light.

## The measuring window

Figures are counted only after the [warm-up](glossary.md#warm-up), so the first empty-road minutes do not flatter them. <!-- verified: src/sim/metrics.ts:83-90 -->

- In a fast run or comparison the warm-up is the value in the box.
- Where no run length is known (a live run), it is 300 s. Where a length is known and no warm-up is given, it is 10 per cent of the length, up to 300 s. <!-- verified: src/sim/metrics.ts:83-90, src/sim/params.ts (warmupFraction, warmupMax) -->
- The window length is the time since the warm-up ended. So the status line "Figures cover the last M:SS" is a growing total, not a rolling window. <!-- verified: src/sim/metrics.ts:602-604, src/app/ui/metricsText.ts:66-72 -->
- Before the warm-up ends the dashboard says "Warming up: figures start in M:SS". <!-- verified: src/app/ui/metricsText.ts:66-69 -->

Chip for the window: **Reliable**. `metric-status` shows it.

## The dashboard

| Row (id) | Definition and unit | How it is worked out | What it does not tell you | Chip |
|---|---|---|---|---|
| Status line (`metric-status`) | Warm-up countdown, then the time the figures cover. | See the window above. | It is not a rolling average. | Reliable |
| Gridlock banner (`metric-gridlock`) | A warning that traffic has stopped moving. | Set when no car has crossed a junction or finished for 300 s while cars are about. It stays set for the run. <!-- verified: src/sim/metrics.ts:496-503 --> | It cannot say which junction caused it. | Use with care |
| Cars on the map (`metric-vehicles`) | Cars driving now, a count. | Cars in the network at this moment. <!-- verified: src/app/ui/metricsText.ts (inNetwork) --> | Not cars waiting to enter. | Reliable |
| Waiting to enter (`metric-waiting`) | Cars that want to start but the entry road is full, a count. | Cars queued at a spawn point. <!-- verified: src/sim/physics.ts:451-491 --> | A growing number means your trips are more than the road takes. | Reliable |
| Mean delay (`metric-delay`) | Average extra seconds a car loses at a junction, in seconds. | Per approach crossing: time taken minus length over the free speed. The mean is over crossings after the warm-up. <!-- verified: src/sim/metrics.ts:415-432 --> | Turning slow-down stays in, so a turning approach shows a few seconds even when empty. It is per junction, not per trip. | Use with care |
| Worst approach (`metric-bottleneck`) | The approach with the highest mean delay, with its figure. | Highest mean delay among approaches that served at least 5 cars. <!-- verified: src/sim/metrics.ts:636-642 --> | Not the longest queue. With few cars it may show nothing. | Use with care |
| Queues (`metric-queues`) | Cars queuing now, and the longest seen, a count. | See "Queue" below. "Longest not measured yet" appears during warm-up. | Counts every approach, so the total is not one queue. | Use with care |
| Stops per car (`metric-stops`) | Average full stops per car, to 2 decimal places. | See "Stops" below. | Includes stops before the warm-up for cars that finish after it. | Use with care |
| Throughput (`metric-throughput`) | Cars finishing, in vehicles per hour (veh/h). | Cars completed times 3600 over the window seconds. <!-- verified: src/sim/metrics.ts:603-604 --> | It rises while the window is short. It is not capacity. | Use with care |
| Avg journey (`metric-journey`) | Mean trip time. | Finished time minus the time the car was generated. Shown as "45 s" under 120 s, else "N min S s". <!-- verified: src/sim/metrics.ts:454-468, src/app/ui/metricsText.ts (formatJourney) --> | Counts the wait to enter the map. Only cars that finished are in it. | Use with care |
| By type (`metric-types`, `metric-types-body`) | A table of Type, Finished, Journey and Delay. | The same measures, split by vehicle type. | Shown only once a non-car vehicle has appeared. | Use with care |
| Live charts (`live-charts`, `live-charts-body`) | Three charts, see below. | | | Use with care |

### Delay

`delay = max(0, time on the road - length / free speed)`, where the free speed is the smaller of the car's wanted speed and the limit. It is counted each time a car crosses the line at the end of a road, for roads ending at a traffic light, a stop sign, or any junction with conflicting movements. <!-- verified: src/sim/metrics.ts:415-432 --> A road that ends at nothing (a spawn or exit) has no delay figure.

### Queue

Once a second, a car counts as queuing if it is slower than 1.4 m/s and within 7 m of the car ahead or of the stop line. The mean and the longest are taken after the warm-up. <!-- verified: src/sim/metrics.ts:512-538, src/sim/params.ts (queueSpeed, queueGap) -->

### Stops

A stop is a speed below 0.3 m/s after the car has reached at least 1.4 m/s since its last stop. <!-- verified: src/sim/metrics.ts:489-492 --> A car crawling forward at 0.5 m/s is not counted as stopped.

### Journey time

Two versions exist. "With waiting to enter" runs from when the car was generated. "On the roads" runs from when it entered the map. <!-- verified: src/sim/metrics.ts:454-468 --> If a spawn road is full, the first is longer.

### Mean speed

Total distance driven over total car-seconds, so it is a space-mean speed. <!-- verified: src/sim/metrics.ts:674 --> It is shown in km/h, rounded.

## The live charts

| Chart | What it shows | Unit | Gotcha | Chip |
|---|---|---|---|---|
| Cars over time | "On the map" and "Waiting to enter". | Cars | | Reliable |
| Queues over time | All approaches, plus up to three of the busiest. | Cars | The busiest are chosen by the data so far. <!-- verified: src/app/ui/chartData.ts (QUEUE_LINES) --> | Use with care |
| Mean delay, last 5 minutes | Delay of the last 300 s, a rolling figure. | Seconds | Early on it has little data. <!-- verified: src/app/ui/chartData.ts (DELAY_WINDOW_SECONDS) --> | Use with care |

The collector samples once a second and keeps the latest 3600 samples. <!-- verified: src/sim/metrics.ts:209 --> Live charts redraw only while the Charts box is open and time has moved. <!-- verified: src/app/ui/liveCharts.ts --> Fast-run charts use one point a minute. "Mean delay, per minute" is the delay of that minute, worked out from the change in cars served. <!-- verified: src/sim/runner.ts:97, src/app/ui/chartData.ts -->

## Fast run results

The result list (`fast-result`) comes from one list of rows. Some rows appear only when they apply. <!-- verified: src/app/ui/metricsText.ts (resultRows) -->

| Row | Meaning | Appears when |
|---|---|---|
| Mean delay at junctions | As Mean delay above. | Always |
| Worst approach by delay | As Worst approach above. | Always |
| Queues, now and longest | Cars. | Always |
| Stops per car | As above. | Always |
| Lane changes per car | Lane changes made over cars finished. | Lane changes happened |
| Taxi and bus stops | Stops made. | A taxi or bus stopped |
| Time taxis and buses stood at stops | Total seconds. | A taxi or bus stopped |
| Delay caused by stopped taxis and buses | Seconds lost by cars stuck behind them. | A taxi or bus stopped |
| Throughput | veh/h. | Always |
| Journey time, with waiting to enter | Seconds. | Always |
| Journey time, on the roads | Seconds. | Always |
| Average speed | km/h. | Always |
| Cars that finished | Count. | Always |
| Still on the map at the end | Count. | Always |
| Still waiting to enter at the end | Count. | Always |
| Vehicle type lines | Finished, journey and delay per type. | A non-car appeared |

Chip for all of these: as for the dashboard figure they repeat.

The figures from a taxi or bus stop come from the stop counters: stops made, stops by hail, stops by bus, total dwell seconds and delay caused. <!-- verified: src/sim/metrics.ts (StopMetrics) --> "Delay caused" depends on how the model decides who is stuck behind a stopped vehicle, so treat it as **Use with care**.

## Comparing scenarios

A comparison runs every scenario over the same run numbers, then takes the difference for each run number. <!-- verified: src/sim/compare.ts, src/sim/stats.ts -->

- **95% interval**: from a t distribution on the differences. If it does not cross zero, and the average difference is also big enough to matter, the verdict is Better or Worse. Otherwise it is "No clear difference". <!-- verified: src/sim/stats.ts:185-217 -->
- **Smallest difference that counts**: the larger of a fixed amount and 1% of the baseline average. The fixed amount is 0.5 s for times (delay and journey time), 0.05 stops for stops per car, 1 veh/h for flows (cars finishing, cars arriving) and 0.5 cars for queues and unfinished cars. A difference smaller than this is "No clear difference" even when the range leaves out zero. A difference that shows as zero on screen never counts. <!-- verified: src/sim/stats.ts:185-198 -->
- **Unreliable**: a run ended in gridlock, or at least 10 cars were still waiting and they were over 25 per cent of those generated. That run is left out and the reason is shown. <!-- verified: src/sim/compare.ts (gridlock, backlog) -->
- **Few runs**: a warning under 10 runs. <!-- verified: src/app/ui/compareText.ts:24 -->
- Percentages are given only when the baseline mean is large enough to divide by. <!-- verified: src/sim/compare.ts:58-126 -->
- Measures: mean delay, journey with waiting, stops per car, throughput (veh/h), longest queue on any approach, cars not finished, mean delay and mean queue per approach, and arriving veh/h per exit.

Chip: **Use with care**. The interval says how much the random draws move the answer. It does not say the model matches a real road.

## The optimiser

Changes the cycle length (40 to 120 s in 5 s steps) and the green of each phase (at least 7 s). It keeps amber, all-red, offset, phase order and movements. <!-- verified: src/sim/optimise.ts, src/sim/webster.ts -->

1. Screen: 3 runs of 15 minutes after a 300 s warm-up.
2. Local search: move 4 s then 2 s of green between phases.
3. Check: re-run the best 3 with 10 runs of 3600 s on fresh run numbers, against your current plan and against Webster's plan.

The goal is mean delay. A candidate that gridlocks or backlogs scores worst. Only a verdict of "better" on mean delay counts as an improvement. Otherwise the app says "No clear improvement found" and keeps your plan. <!-- verified: src/sim/optimise.ts, src/app/ui/optimiseText.ts -->

Webster's cycle is `C0 = (1.5 L + 5) / (1 - Y)`, using 1800 veh/h per lane for saturation flow. <!-- verified: src/sim/webster.ts --> L is lost time, Y the sum of critical flow ratios. It is a hand method from 1958, shown for comparison.

Chip: **Use with care**. Pedestrian time is not modelled, and results are only as good as the trips you typed in. <!-- verified: src/app/ui/optimiseText.ts:10 -->

## Behaviour values

These shape how cars drive. They can be set in a scenario or fitted by calibration. <!-- verified: src/sim/behaviour.ts -->

| Value | Meaning | Range | Default |
|---|---|---|---|
| Time gap (`carT`) | Seconds a car keeps behind the one ahead. | 0.5 to 3 | 1.2 |
| Acceleration (`carA`) | m/s2 a car pulls away with. | 0.5 to 3 | 1.5 |
| Speed factor mean | Average share of the limit drivers choose. | 0.8 to 1.2 | 1 |
| Start reaction time | Seconds before a car moves when the car ahead does. | 0 to 1.5 | 0.3 |

A file value outside the range is clamped with a warning. <!-- verified: src/sim/behaviour.ts -->

Calibration searches narrower ranges: time gap 1.0 to 1.8, acceleration 1.0 to 2.0, speed factor 0.9 to 1.1 and reaction 0.1 to 0.8. <!-- verified: src/sim/calibrate.ts --> It reports a measure as met when GEH is under 5 on more than 85 per cent of flows (`GEH = sqrt(2 (M - C)^2 / (M + C))`), travel time is within 15 per cent or 60 s, and queues are within 25 per cent or 2 cars. <!-- verified: src/sim/calibrate.ts, src/sim/observations.ts --> Chip: **Use with care**; a good fit at one place does not carry to another.

## CSV exports

All CSV files are UTF-8 with a byte-order mark, comma separated, CRLF line ends, a header row, a dot for decimals and at most 4 decimals. Top "#" lines are comments. A text cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe so a spreadsheet does not run it as a formula. <!-- verified: src/app/export/csv.ts:16-47 -->

**Run figures** (`btn-fast-csv`): columns `scenario,run,metric,approach_or_exit,value`. Metrics: `mean_delay_s`, `mean_journey_with_waiting_s`, `mean_journey_on_roads_s`, `stops_per_car`, `lane_changes_per_car`, `stops_made`, `stops_hailed`, `stop_dwell_total_s`, `stop_delay_caused_s`, `throughput_veh_per_h`, `mean_speed_kmh`, `cars_finished`, `longest_queue_cars`, `cars_generated_total`, `cars_on_map_end`, `cars_waiting_to_enter_end`, `gridlocked` (1 or 0). Per approach: `mean_delay_s`, `mean_queue_cars`, `max_queue_cars`, `cars_served`. Per exit: `arriving_veh_per_h`. By type: `made_by_type_cars`, `finished_by_type_cars`, `mean_journey_by_type_s`, `mean_delay_by_type_s`. <!-- verified: src/app/export/runExport.ts -->

**Minute by minute** (`btn-fast-csv-series`): `scenario,run,time_s,series,value`, with the series `cars_on_map`, `cars_waiting_to_enter`, `queue_cars` and `mean_delay_s`. Time includes the warm-up. <!-- verified: src/app/export/runExport.ts -->

**Comparison** (`btn-compare-csv`, `btn-compare-csv-runs`): a summary file, and a per-run file with `scenario,run,metric,approach_or_exit,value,left_out`. <!-- verified: src/app/export/comparisonExport.ts:31 -->

## Printed reports

A run report holds: Map, Scenario, Run number, Warm-up, Measured length, Fingerprint, Report made and Simulator version; any warnings; tables of main figures, each approach and each exit; a "How to repeat this result" section; the charts; and the report notes. <!-- verified: src/app/export/reportData.ts:67-71 --> A comparison report has a section per proposal with measure, baseline, proposal, difference and verdict.

## Planned

**Planned.** Pedestrian time is not modelled, so no figure includes it.
