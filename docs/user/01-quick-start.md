---
title: "Your first network in 15 minutes"
audience: [resident]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "12 min read"
task: DOC-02
---

# Your first network in 15 minutes

By the end of this page you will have a T-junction of your own, on a real map, with a traffic light (robot) and cars queuing at it. You need a browser and an internet connection. You do not need to know anything about traffic.

If you would rather look first and build later, jump to [Or load an example](#or-load-an-example).

## Before you start: how your work is kept safe

- The app saves your map in this browser about half a second after every change. <!-- verified: src/app/autosave.ts:15 -->
- Refresh the page or come back later and your map is back. <!-- verified: src/app/startup.ts:62 -->
- **Autosave is not a backup.** Browsers can clear their storage. Press **Export Map** to download a copy as `traffic_map.json`, or `traffic-sim-` and your map name if you typed one in **Map name for downloads and reports**. <!-- verified: src/app/export/meta.ts:129-135 -->
- **Undo** is the button at the top of Edit Tools. Ctrl+Z does the same (Cmd+Z on a Mac). It remembers your last 100 steps, until you close or refresh the page. <!-- verified: src/app/history.ts:4 --> <!-- verified: src/app/ui/shortcuts.ts:100 -->

More on saving and sharing is in [Saving, sharing and exporting](17-saving-sharing-and-exporting.md).

## Step 1: open the app and start a blank map

1. Open the Traffic Simulator. On your first visit a **Welcome** window opens. <!-- verified: src/app/ui/welcome.ts:13 -->
2. Press **Start with a blank map**. <!-- verified: src/app/startup.ts:132 -->

**You should see:** the map, with the **Draw Road** tool already switched on. <!-- verified: src/app/startup.ts:139 --> A hint at the bottom of the map says "Click the map to place an intersection." <!-- verified: index.html#empty-hint -->

**If you do not see the Welcome window:** you have been here before, so the app has restored your last map. <!-- verified: src/app/ui/welcome.ts:14 --> Look just under the **Edit Mode** and **Simulation Mode** buttons. A notice reads "Restored your map". Press **Start fresh** in it. <!-- verified: src/app/startup.ts:54 --> <!-- verified: index.html#notice -->

## Step 2: find your own street

1. Type a street, suburb or town into **Search for a place** at the top left of the map. Press **Enter** or the **Search** button. <!-- verified: src/app/ui/searchBox.ts:22 -->
2. Pick one of the results (up to five). The map moves there. <!-- verified: src/app/search.ts:18 --> <!-- verified: src/app/ui/searchBox.ts:66 -->
3. Zoom in until you can see single streets. Use the **+** button at the bottom right of the map, the mouse wheel, or pinch on a touch screen. <!-- verified: src/app/map.ts:29 -->

Only the text you type is sent to the search service. Search works only in South Africa. <!-- verified: src/app/search.ts:65 -->

**You should see:** street names and a clear junction to build on. A suburb name zooms out to the whole suburb, which is too far away to draw. A street name or address zooms in closer. <!-- verified: src/app/map.ts:187 -->

**If search says "No places found":** try a suburb or town name. <!-- verified: src/app/ui/searchBox.ts:56 --> **If it says "Search is unavailable right now":** drag the map to your area by hand. Panning and zooming still work. <!-- verified: src/app/search.ts:27 -->

## Step 3: draw a T-junction

You will draw one main road and one side road that joins it in the middle. Think of three arms: west, east and south.

1. Click on the map where the west end of the main road should be. A white dot (a node) appears. <!-- verified: src/app/ui/mapInput.ts:169 --> <!-- verified: src/app/renderer.ts:88 -->
2. Click about a block further along, where the side road joins. A second dot appears, with a road to it. <!-- verified: src/app/ui/mapInput.ts:198 -->
3. Click again further along, for the east end. You now have two roads in a line. <!-- verified: src/app/ui/mapInput.ts:198 -->
4. Press **Esc** to stop drawing. <!-- verified: src/app/ui/shortcuts.ts:132 -->
5. Click the middle dot to start a new road from it. Click on empty ground to the south. <!-- verified: src/app/ui/status.ts:9 -->
6. Press **Esc** again.

**You should see:** a T shape of three grey roads and four white dots. Each road has a small arrow showing the way cars drive on it. A dashed line follows your pointer while you draw. <!-- verified: src/app/ui/status.ts:9 -->

**If a click does nothing:** check that **Draw Road** is lit in Edit Tools, or press **D**. <!-- verified: src/app/ui/shortcuts.ts:66 --> **If you placed a dot in the wrong spot:** press **Undo**.

The Edit Tools (Undo, Select, Draw Road) are the first box under the mode buttons, so you do not need to scroll to reach them. <!-- verified: index.html#edit-tools --> The keys **V** (Select) and **D** (Draw Road) do the same without the mouse. <!-- verified: src/app/ui/shortcuts.ts:58 -->

## Step 4: make the roads two-way

New roads are one-way, in the direction you clicked. <!-- verified: src/app/ui/inspector.ts:111 --> Cars must be able to drive both ways, so change each of the three roads.

1. Press **V** to switch to the **Select** tool. <!-- verified: src/app/ui/shortcuts.ts:58 -->
2. Click a road. It turns yellow.
3. Look at **Selection**, just under the tools. Set **Direction** to **Two-Way**. <!-- verified: index.html#edge-direction --> <!-- verified: src/app/ui/inspector.ts:356 -->
4. Repeat for the other two roads.

**You should see:** a message "Saved: Road from ... to ...", and each road drawn as two lines side by side, with cars keeping to the left. <!-- verified: src/app/ui/inspector.ts:357 --> <!-- verified: src/app/ui/roadScale.ts:4 -->

**If you cannot find Selection:** it is under Edit Tools, below the "Import roads from OpenStreetMap" line, and above Scenario. It only shows something once you have clicked a road or dot.

## Step 5: mark where cars start and finish

Cars need somewhere to come from and somewhere to go. A [spawn and exit point](glossary.md#spawn-and-exit-point) is a dot where cars enter the map and leave it. Make the west, east and south ends into spawn and exit points.

1. Click the west dot. In **Selection**, set **Type** to **Spawn/Exit Point**. <!-- verified: index.html#node-type -->
2. Do the same for the east dot and the south dot.
3. Leave the middle dot alone for now.

**You should see:** the panel title change to, for example, "Intersection 0 (spawn and exit)". The dot itself looks the same. Click a spawn dot again and a heading "Where do cars from here go?" appears. <!-- verified: src/app/ui/demand.ts:45 -->

## Step 6: make the middle a traffic light and set the greens

1. Click the middle dot. Set **Type** to **Traffic Light**. <!-- verified: index.html#node-type -->
2. Look at **Light phases**. A [phase](glossary.md#phase) is one turn to have green. You should see two: one for the side road, and one for the main road in both directions. <!-- verified: src/sim/signalPlan.ts:129 -->
3. Each phase has **Green (s)**, **Amber (s)** and **All red (s)** boxes. The app fills in 15 s of green, 3 s of amber and 2 s of all red. <!-- verified: src/sim/phaseGroups.ts:10 --> <!-- verified: src/sim/signalPlan.ts:27 --> <!-- verified: src/sim/signalPlan.ts:28 -->
4. Give the main road a longer green. Click its Green box, type `30`, then click somewhere else or press Tab. Give the side road `12`. <!-- verified: src/sim/validate.ts:28 -->
5. The panel says how long the whole [cycle](glossary.md#cycle) takes. With 12 s and 30 s of green it reads 52 s. <!-- verified: src/app/ui/phases.ts:227 -->

**You should see:** the cycle time change as you edit. Hover over a phase and the roads that have green in it light up on the map. A green must be 5 to 120 s. If you type a number outside the allowed range, the app moves it to the nearest allowed value and says so. <!-- verified: src/sim/validate.ts:28 -->

**If the panel says "Connect incoming roads to set up the lights":** the dot has no roads that lead into it. <!-- verified: src/app/ui/phases.ts:191 --> Check that you connected your roads to the middle dot.

In Edit Mode the light shows as a small grey dot. It gets its colours once you press Start. <!-- verified: src/app/renderer.ts:433 -->

## Step 7: say how many cars go where

1. Click the south dot. Under **Where do cars from here go?** you see one row for each other spawn and exit point. <!-- verified: src/app/ui/demand.ts:45 -->
2. Type `150` in each box. The number is cars an hour (vehicles per hour, veh/h) for that trip. An empty box means no cars. <!-- verified: src/app/ui/demand.ts:61 --> <!-- verified: src/sim/validate.ts:27 -->
3. Click the west dot and type `300` for the east, and `150` for the south.
4. Click the east dot and do the same: `300` to the west and `150` to the south.

Each row is a [trip](glossary.md#trip): cars that start here and drive to one other place by the quickest road. <!-- verified: src/app/ui/demand.ts:61 --> Hover over a row to see the route it takes. <!-- verified: src/app/ui/demand.ts:96 -->

**You should see:** your numbers stay in the boxes when you click another dot. Do not press Tab to move between rate boxes: it lands on the folded "Vehicle mix" line, so click each rate box instead. <!-- verified: src/app/ui/demand.ts:89 -->

**If a row says "No road leads there, so these cars will not start":** a road is one-way the wrong way, or the arms are not joined to the middle. Go back to Step 4. <!-- verified: src/app/ui/demand.ts:93 -->

## Step 8: run it

1. Press **2**, or click **Simulation Mode** at the top of the panel. <!-- verified: src/app/ui/shortcuts.ts:82 -->
2. **Simulation Controls** is the first box under the mode buttons. Press **Start**. <!-- verified: index.html#sim-tools -->
3. Press **20x** or **Max** under **Speed**. At 1x, the figures take five real minutes to appear. <!-- verified: src/app/loop.ts:5 --> <!-- verified: src/sim/params.ts:258 -->

Pressing **Space** also starts and pauses the run, so you do not have to scroll. <!-- verified: src/app/ui/shortcuts.ts:90 -->

**You should see:** small coloured blocks (cars) appear at the arms and drive in. The light at the middle shows a coloured wedge for each road: green, amber or red. <!-- verified: src/app/renderer.ts:410 --> Cars slow, stop at a red and queue behind each other. Zoom in to see them clearly. A car is drawn to scale, about 4.5 m long. <!-- verified: src/sim/vehicleTypes.ts:73 -->

**If you see "There are no roads yet" or "No cars will start":** the app warns you when you press Start on a map that cannot produce traffic. Go back to Edit Mode and check Steps 3, 5 and 7. <!-- verified: src/app/ui/startCheck.ts:19 -->

**If nothing moves and the speed line says "Running" with no cars:** the browser pauses a page in a background tab. Bring the tab to the front. <!-- verified: src/app/loop.ts:15 -->

## Step 9: read the dashboard

Under **Simulation Controls** is the **Dashboard**. It starts with "Warming up". For the first 5 minutes of simulated time the roads are filling with cars. Those minutes are left out of every average, so an empty start does not flatter the result. <!-- verified: src/app/ui/metricsText.ts:66 --> <!-- verified: src/sim/metrics.ts:20 -->

After that you see:

| Figure | What it tells you |
|---|---|
| Cars on the map | How many cars are on the roads right now. |
| Waiting to enter | Cars that want to start but whose entry road is full. |
| Mean delay | The average extra time a car loses at junctions, compared with an empty road. |
| Worst approach | The road into a junction where cars lose most time. |
| Queues | Cars crawling in line, now and the longest. |
| Stops per car | How often a car comes to a halt. |
| Throughput | Cars finishing their trip per hour. |
| Avg journey | The average time from starting a trip to arriving. |

<!-- verified: src/app/ui/metricsText.ts:92 --> <!-- verified: src/sim/metrics.ts:28 -->

In a test run of the map above, the mean delay was about 18 to 22 s, the worst approach was the south road, and throughput was near 1,200 veh/h. Yours will differ a little. These are results of a model, not measurements. Read [What the numbers mean and do not mean](11-what-the-numbers-mean.md) before you quote one.

Try this: stop the run, go back to Edit Mode, change the side road's green from `12` to `25` and run again. A change of any kind resets the run, so press Start again. <!-- verified: src/app/main.ts:131 --> Watch the worst approach change.

## What the first run will and will not show

- Cars follow each other and do not drive through one another. They slow for turns and tight bends. <!-- verified: src/sim/following.ts:6 --> <!-- verified: src/sim/physics.ts:557 -->
- Right turns at a light give way to oncoming cars that also have green. <!-- verified: src/sim/junctions.ts:104 -->
- People on foot and parked cars are not modelled, and there is no cyclist vehicle type. See [Limits and known issues](10-limits-and-known-issues.md). <!-- verified: src/app/export/reportData.ts:69 --> <!-- verified: src/sim/vehicleTypes.ts:71 -->
- The traffic lights run on a fixed timing you set. They do not react to cars unless you choose **Actuated** (see [Actuated lights and green waves](15-actuated-lights-and-green-waves.md)). <!-- verified: src/app/ui/phases.ts:85 -->
- The same **Run number** always gives the same traffic, so a second run of the same map looks identical. <!-- verified: src/app/main.ts:150 -->

## Or load an example

Prefer to start from a finished map? Scroll to the bottom of the side panel, to **Example maps**, pick one and press **Load**. <!-- verified: index.html#example-select --> The map jumps to it and a line says what it is good for. **Undo** brings your old map back. <!-- verified: src/app/ui/shortcuts.ts:100 -->

Good first choices are **T-junction with a light** and **Kenilworth, Murray Road**. Both already have trips, so go straight to Simulation Mode and press Start. <!-- verified: public/examples/t-junction.json:96 --> <!-- verified: public/examples/kenilworth.json:116 -->

You can also open the Welcome window again with the **Welcome** button in the panel. <!-- verified: index.html#btn-welcome -->

## Where to go next

- [Tour of the screen](02-tour-of-the-screen.md): what every box and button does.
- [Building a network](03-building-a-network.md): bends, lanes, speed limits and side roads.
- [Junctions and lights](04-junctions-and-lights.md): stop signs, give way, right-turn arrows.
- [Running a simulation](05-running-a-simulation.md): speed, run numbers and Fast run.
- Stuck? See [Troubleshooting](troubleshooting.md).
