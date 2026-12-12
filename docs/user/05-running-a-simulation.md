---
title: "Running a simulation"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "10 min read"
task: DOC-02
---

# Running a simulation

How to start, pause and speed up a run, what the dashboard shows, and how to get figures without watching. If you have not drawn a map yet, load an example from **Example maps** and come back.

All figures here come from a model. Read [What the numbers mean and do not mean](11-what-the-numbers-mean.md) before you quote one.

## Start, pause and reset

Switch to **Simulation Mode** with the button at the top of the panel, or press **2**. <!-- verified: src/app/ui/shortcuts.ts:82 --> **Simulation Controls** is the first box under the mode buttons. <!-- verified: index.html#sim-tools -->

| Button | What it does |
|---|---|
| **Start** | Begins the run and starts the traffic lights. Press it again after Pause to carry on from the same spot. <!-- verified: src/app/main.ts:112 --> |
| **Pause** | Stops time. Cars and lights stay where they are. <!-- verified: src/app/main.ts:141 --> |
| **Reset** | Clears every car and restarts the lights. The same run number gives the same traffic again. <!-- verified: src/app/main.ts:146 --> |

**Space** starts and pauses the run, so you do not have to scroll to the buttons. Reset has no key on purpose, because it throws the run away. <!-- verified: src/app/ui/shortcuts.ts:90 -->

Three things reset or stop a run without you pressing Reset:

- Going back to Edit Mode pauses it. <!-- verified: src/app/main.ts:66 -->
- Any change to the map resets it, and a message says so. Change a green time, a speed limit or a trip and the run starts again. <!-- verified: src/app/main.ts:131 -->
- If you switch to another browser tab, the page stops advancing time. Come back and carry on. <!-- verified: src/app/loop.ts:15 -->

**If you press Start and the app says "There are no roads yet" or "No cars will start":** the map cannot produce traffic. Go back to Edit Mode. You need roads, at least two Spawn/Exit Points, and a trip with a rate between them. <!-- verified: src/app/ui/startCheck.ts:19 -->

## Speed

Under **Speed** are **1x**, **5x**, **20x** and **Max**. <!-- verified: src/app/loop.ts:5 --> 1x is real time. Max runs as fast as your computer can. A line under the buttons says what you are getting, for example "Running at 191x". If your computer cannot keep up it says "slower than asked". <!-- verified: src/app/speedControl.ts:49 -->

The first five simulated minutes are a warm-up. At 1x that is five real minutes before any figures appear, so press 20x or Max. <!-- verified: src/sim/params.ts:260 --> <!-- verified: src/sim/metrics.ts:20 -->

## The run number

The **Run number** decides when each car starts its trip. Same number, same map, same traffic, every time. <!-- verified: src/app/main.ts:150 --> This is how two people can look at the same run, and how a comparison stays fair.

- Type another whole number (0 to 4294967295), or press **Pick random**, to see a different run. <!-- verified: src/app/seedControl.ts:38 --> <!-- verified: src/app/seedControl.ts:48 -->
- Changing it restarts the run. <!-- verified: src/app/ui.ts:287 -->
- The number is saved with the map. <!-- verified: src/app/main.ts:150 -->

The jargon word for the run number is [seed](glossary.md#seed).

## The dashboard

The **Dashboard** updates four times a second while the run goes. It begins with a line that says "Warming up: figures start in 4:30" and counts down. For these first minutes the roads are filling, so they are left out of every average. After that the line reads, for example, "Figures cover the last 6:00 (after a 5:00 warm-up)". <!-- verified: src/app/ui/metricsText.ts:66 --> <!-- verified: src/sim/metrics.ts:20 -->

| Figure | In plain words | Unit |
|---|---|---|
| **Cars on the map** | Cars on the roads right now. A count, not an average. <!-- verified: src/app/ui/metricsText.ts:95 --> | cars |
| **Waiting to enter** | Cars whose trip has started but whose entry road is full. A count right now. <!-- verified: src/app/ui/metricsText.ts:96 --> | cars |
| **Mean delay** | The extra time a car takes to reach the stop line at a junction, compared with driving that road with nobody in the way. It is averaged over every crossing. Waiting to enter is not counted. <!-- verified: src/app/ui/metricsText.ts:97 --> <!-- verified: src/sim/metrics.ts:28 --> | seconds |
| **Worst approach** | The road into a junction with the highest mean delay. The delay comes first, then the junction and the direction the road comes from, such as "40.9 s: Light 1, from East". If two roads reach the junction from the same side, the road's name is added, as in "Light 1, from South (Rhodes Drive)", or a number when it has none, as in "Light 1, from South, road 2". The delay is first so a narrow panel never hides it. It needs at least 5 cars to have crossed. <!-- verified: src/app/ui/metricsText.ts:101 --> <!-- verified: src/sim/metrics.ts:72 --> <!-- verified: src/sim/metrics.ts:392 --> | seconds |
| **Queues** | "6 now, longest 8": cars crawling in line right now, and the most that any one road reached. <!-- verified: src/app/ui/metricsText.ts:99 --> <!-- verified: src/sim/metrics.ts:37 --> | cars |
| **Stops per car** | How often a car comes to a halt on its trip. Counted for cars that finished. <!-- verified: src/app/ui/metricsText.ts:100 --> <!-- verified: src/sim/metrics.ts:42 --> | stops |
| **Throughput** | Cars finishing their trip per hour, counted after the warm-up. <!-- verified: src/app/ui/metricsText.ts:101 --> <!-- verified: src/sim/metrics.ts:49 --> | veh/h |
| **Avg journey** | For cars that finished: the time from when the trip started (waiting to enter included) to arriving. <!-- verified: src/app/ui/metricsText.ts:102 --> <!-- verified: src/sim/metrics.ts:46 --> | s or min |

A [queue](glossary.md#queue) here is a car going slower than 5 km/h and within 7 m of the car ahead. That is this simulator's own choice, not a standard. <!-- verified: src/sim/metrics.ts:37 --> [Delay](glossary.md#delay) and [throughput](glossary.md#throughput) are in the glossary. Each figure shows "None yet" until it has something to show.

When a run has taxis, buses or trucks as well as cars, a table **By vehicle type** appears under the figures. <!-- verified: index.html#metric-types --> <!-- verified: src/app/ui/metricsText.ts:82 -->

### How to read it

Compare throughput with what you asked for. In the quick start map the trips add up to 1,250 veh/h. A throughput near 1,200 veh/h with **Waiting to enter** staying at 0 means the junction carried what you asked it to. <!-- verified: src/app/ui/metricsText.ts:95 --> <!-- verified: src/app/ui/metricsText.ts:96 --> A throughput well below your trips, with **Waiting to enter** rising, means the roads cannot carry that many cars. <!-- verified: src/app/ui/metricsText.ts:96 -->

Look at the **Queues** line over a few minutes. A queue that goes up and down is a junction that recovers. A queue that only grows is a junction that is failing.

### Gridlock

A red warning appears if for 5 minutes there were cars on the roads and none crossed a junction or finished. It says "Gridlock at ..." and stays for the rest of the run. The other figures keep showing, but treat them with care. <!-- verified: src/app/ui/metricsText.ts:75 --> <!-- verified: src/sim/params.ts:262 -->

Gridlock usually means too many cars for the map, or a movement that never gets green, or a trip that cars cannot complete. Lower the rates, or check the lights, before you trust anything.

### Charts

Under the dashboard, **Charts** opens three small graphs of the run so far:

- **Cars over time**, on the map and waiting to enter.
- **Queues over time**, for all approaches and the busiest roads.
- **Mean delay, last 5 minutes**. <!-- verified: src/app/ui/chartData.ts:39 --> <!-- verified: src/app/ui/chartData.ts:52 --> <!-- verified: src/app/ui/chartData.ts:69 -->

The bottom axis is simulated time, so Pause stops the lines and Reset clears them. A grey band marks the warm-up. Move the pointer over a graph to read the values, or open **Show the numbers** under it for a table. <!-- verified: src/app/ui/chart.ts:72 --> The charts update only while the box is open. <!-- verified: src/app/ui/liveCharts.ts:27 -->

## Fast run: figures without watching

**Fast run** sits below the Dashboard, after the Scenario box. It runs the open map without drawing it, so an hour of traffic takes seconds. <!-- verified: index.html#fast-run -->

1. Set **Warm-up (min)** and **Run length (min)**. The defaults are 5 and 30. The run length counts after the warm-up, so 5 and 30 simulate 35 minutes. <!-- verified: src/sim/runner.ts:27 --> <!-- verified: src/sim/runner.ts:29 -->
2. Press **Run now (fast)**. A bar shows progress, and **Cancel** stops it. <!-- verified: index.html#btn-fast-run -->
3. When it finishes you see how long it simulated and how fast, for example "35 min simulated in under a second". Then come the main figures, with the warm-up left out. <!-- verified: src/app/ui/fastRun.ts:39 -->

It uses the run number shown under the speed buttons. The same number gives the same figures as watching that run to the same moment. <!-- verified: src/app/ui/fastRun.ts:39 --> The page stays usable while it runs. <!-- verified: index.html#seed-input -->

If you change the map afterwards, the result stays on screen with a note that the map has changed. It still describes the map as it was when you ran it. <!-- verified: src/app/ui/fastRun.ts:258 -->

After a Fast run you can press **Download figures (CSV)**, **Download minute by minute (CSV)** or **Print report**, and open **Charts for this run** and **Details and how to repeat this run**. <!-- verified: index.html#btn-fast-csv --> <!-- verified: index.html#btn-fast-csv-series --> <!-- verified: index.html#btn-fast-print, index.html#fast-charts-box, index.html#fast-trace --> See [Saving, sharing and exporting](17-saving-sharing-and-exporting.md).

A single Fast run is still one run. To judge a change fairly, use **Compare scenarios**, which runs many. See [Running a fair comparison](30-fair-comparison.md).

## Try it on a network with several junctions

Load **Corridor with three lights** from **Example maps**. Press **Start** and **Max** and let the warm-up finish.

1. Note **Worst approach** and **Stops per car**.
2. Press **Reset** and then **Pick random**. Run again. The figures move a little. That is run-to-run noise, and it is why one run proves nothing.
3. Open **Charts** and watch **Queues over time**. See whether the queues clear each cycle.
4. Now run **Fast run** with the default 5 and 30. Compare its figures with what you saw.

![The dashboard after the warm-up, showing mean delay, worst approach, queues and throughput](img/05-dashboard.webp)

## If something looks wrong

- **Nothing moves:** is the browser tab in front, and did you press Start? <!-- verified: src/app/loop.ts:15 --> <!-- verified: src/app/ui/startCheck.ts:19 -->
- **Cars are tiny:** zoom in. They are drawn to scale, about 4.5 m for a car. <!-- verified: src/sim/vehicleTypes.ts:73 -->
- **The figures never appear at 1x:** wait five real minutes, or press 20x. <!-- verified: src/sim/params.ts:260 -->
- **Everything is stuck:** see Gridlock above, or [Troubleshooting](troubleshooting.md).

Known limits of the model are in [Limits and known issues](10-limits-and-known-issues.md).
