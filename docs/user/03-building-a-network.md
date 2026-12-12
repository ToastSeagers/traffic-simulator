---
title: "Building a network"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-02
---

# Building a network

How to draw roads and junctions, shape them, and set their properties. If you have not built anything yet, do [Your first network in 15 minutes](01-quick-start.md) first.

A network is made of two things. A [node](glossary.md#node) is a junction or the end of a road. A road (the app also says "edge") joins two nodes and carries cars one way. <!-- verified: src/sim/graph.ts:174 --> The roads only meet at nodes. A road that crosses another with no node at the crossing does not connect to it. <!-- verified: src/sim/graph.ts:358 -->

## Choose a place to work

- Use **Search for a place** and then zoom in until you can see single streets. See Step 2 of the [quick start](01-quick-start.md#step-2-find-your-own-street). <!-- verified: src/app/ui/searchBox.ts:66 -->
- Or skip drawing: **Import roads from OpenStreetMap** brings in the real roads of the part of the map you can see. It is in the Edit Tools. See [Importing from OpenStreetMap](14-importing-from-openstreetmap.md). <!-- verified: index.html#osm-import -->
- A good first area is small: one junction and a few hundred metres of road on each arm. Smaller maps run faster and are easier to understand.

## The three tools

Edit Tools has three tools. Only one is lit at a time. <!-- verified: src/app/ui.ts:469 -->

| Tool | Key | What it does |
|---|---|---|
| **Select** | **V** | Click a junction or road to see and change its properties. Drag a junction to move it. <!-- verified: src/app/ui/shortcuts.ts:58 --> |
| **Draw Road** | **D** | Click to place junctions and join them with roads. <!-- verified: src/app/ui/shortcuts.ts:66 --> |
| **Add stop** | none | Click a road to put a taxi or bus stop on it. See [Vehicle types and stops](13-vehicle-types-and-stops.md). <!-- verified: src/app/ui/mapInput.ts:104 --> |

On a map with nothing on it, **Draw Road** is already lit. <!-- verified: src/app/startup.ts:74 -->

## Draw roads

1. Switch to **Draw Road**.
2. Click empty ground to place a junction. Click it again, or click another place, to start a road. <!-- verified: src/app/ui/mapInput.ts:142 --> <!-- verified: src/app/ui/mapInput.ts:156 -->
3. Each further click on empty ground places a new junction and a road to it from the last one. A dashed line follows your pointer. <!-- verified: src/app/ui/status.ts:9 -->
4. To finish, press **Enter** or **Esc**, or double-click. The next click starts a new road. <!-- verified: src/app/ui/mapInput.ts:64 --> <!-- verified: src/app/ui/mapInput.ts:298 -->

A road runs in the direction you click: from the first junction to the second. <!-- verified: src/app/ui/mapInput.ts:198 --> A new road is one-way. To make it two-way, see [Direction](#direction) below. <!-- verified: src/app/ui/inspector.ts:111 -->

**To end on a junction that already exists**, click on it. The app joins the road to that junction and does not place a second one on top. <!-- verified: src/app/ui/mapInput.ts:156 -->

**To add a side road**, click on an existing road. The road is split by a new junction and you carry on drawing from it. The two halves keep their speed limit and bends. The split and the first side road are one step for Undo. <!-- verified: src/app/ui/mapInput.ts:166 --> <!-- verified: src/sim/graph.ts:411 -->

**A shortcut for two-way roads:** draw a road from A to B, then draw one from B to A. The app joins the two into one two-way road. <!-- verified: src/app/ui/mapInput.ts:191 -->

**If a click did nothing:** make sure **Draw Road** is lit. If you click the junction where the road already starts, the message says so and nothing changes. <!-- verified: src/app/ui/mapInput.ts:152 -->

## Move, bend and delete

Use the **Select** tool.

- **Move a junction:** drag it. The roads follow. <!-- verified: src/app/ui/mapInput.ts:249 -->
- **Bend a road:** click the road so it is selected. Blue dots (bend points) and small plus signs appear on it. Drag a plus sign to add a bend point and shape the road in one go. Drag a blue dot to move it. <!-- verified: src/app/ui/mapInput.ts:254 --> <!-- verified: src/app/renderer.ts:97 -->
- **Add a bend point** by double-clicking the selected road. <!-- verified: src/app/ui/mapInput.ts:328 -->
- **Remove a bend point:** double-click it, or select it and press **Delete** or **Remove bend point**. <!-- verified: src/app/ui/mapInput.ts:304 --> <!-- verified: index.html#btn-remove-point -->
- **Delete a junction or road:** select it and press **Delete** or **Backspace**, or press the red button in the Selection box. Deleting a junction deletes the roads that meet it. <!-- verified: src/app/ui/shortcuts.ts:123 --> <!-- verified: src/sim/graph.ts:358 -->

You are not asked to confirm a delete, because **Undo** brings the junction or road back. <!-- verified: src/app/ui/inspector.ts:397 -->

On a road, the bends are drawn as a smooth curve through your points, and cars follow that curve. A bend that is too sharp for a smooth curve stays straight. If a bend looks wrong, move the points further apart or add one more. See [Limits and known issues](10-limits-and-known-issues.md). <!-- verified: src/app/ui/curveGeometry.ts:1 -->

## Road properties

Click a road with the Select tool. Scroll the side panel to **Selection**.

| Setting | What it does |
|---|---|
| **Speed Limit (km/h)** | The speed cars aim for. 10 to 120. New roads start at 60. <!-- verified: src/sim/validate.ts:30 --> <!-- verified: index.html#speed-limit --> |
| **Direction** | **One-Way** or **Two-Way**. <!-- verified: index.html#edge-direction --> |
| **Lanes this way** | 1 to 6 lanes in the direction the road was drawn. <!-- verified: index.html#edge-lanes, src/sim/lanes.ts:21 --> |
| **Lanes the other way** | 1 to 6. Only shown for a two-way road. <!-- verified: index.html#edge-lanes-back --> |
| **Where a lane ends** | **Centre side** (the default) or **Kerb side (end of an on-ramp)**. Only shown for a road of two or more lanes. See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). <!-- verified: index.html#edge-lane-drop-row, src/app/ui/inspector.ts:321 --> |
| **Sign at the end** | **None**, **Stop** or **Give way**: a sign where this road meets its end junction. It matters only at a junction with no light and no 4-Way Stop. See [Junctions and lights](04-junctions-and-lights.md). <!-- verified: index.html#edge-sign --> |
| **Turn arrows** | Which of left, through and right each lane may do. Only shown for a road with two or more lanes. See [Lanes and turn arrows](12-lanes-and-turn-arrows.md). <!-- verified: index.html#edge-arrows --> |
| **Stops** | Taxi and bus stops on this road. <!-- verified: index.html#edge-stops --> |

Every change saves as soon as you make it. A message "Saved: ..." confirms it, and each change is one step for Undo. <!-- verified: src/app/ui/status.ts:6 -->

### Direction

Setting **Direction** to **Two-Way** adds a road going back along the same line, with the same bends. A two-way road is drawn as two lines side by side. Cars keep to the left of their own direction, as they do in South Africa. <!-- verified: src/app/ui/inspector.ts:356 --> <!-- verified: src/app/ui/roadScale.ts:4 --> Click either line and both light up. <!-- verified: src/app/renderer.ts:558 -->

## Junction properties

Click a junction with the Select tool. The small **?** beside **Type**, **Where do cars from here go?** and **Speed Limit** opens the matching page of this guide in a new tab. <!-- verified: src/app/ui/guideLinks.ts:GUIDE_LINKS -->

| Setting | What it does |
|---|---|
| **Name** | A label. New junctions are "Intersection 0", "Intersection 1" and so on. Names appear in the trip list and in the dashboard's "Worst approach". <!-- verified: src/sim/graph.ts:153 --> <!-- verified: src/app/ui/metricsText.ts:51 --> |
| **Type** | **None**, **Traffic Light**, **4-Way Stop** or **Spawn/Exit Point**. <!-- verified: index.html#node-type --> |

The type decides what the rest of the panel shows:

- **None** is a plain junction. Cars use the rules in [Junctions and lights](04-junctions-and-lights.md#a-junction-with-no-sign-or-light).
- **Traffic Light** shows the light phases. See [Junctions and lights](04-junctions-and-lights.md).
- **4-Way Stop** makes every road stop. See the same page.
- **Spawn/Exit Point** shows **Where do cars from here go?**, the list of trips from this point. <!-- verified: src/app/ui/demand.ts:45 -->

A plain junction (type **None**) also has a box **Roads join side by side**. Tick it to make the junction a freeway merge: nobody gives way and the roads in are laid side by side across the road out. <!-- verified: index.html#node-merge, src/app/ui/inspector.ts:154-165, src/sim/junctions.ts:489 --> It works only with two or more roads in and exactly one road out. If it cannot work, a note under the box says why and adds "Until then cars give way here." <!-- verified: index.html#node-merge-note, src/sim/merges.ts:49-58, src/app/ui/inspector.ts:162 --> See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges).

A junction also lists **Banned turns**. A banned turn tells the simulator that no car may make that turn here, so cars find another way round. Press **Allow** to let cars make it again. <!-- verified: src/app/ui/bans.ts:58 --> <!-- verified: src/app/ui/bans.ts:72 -->

Spawn/Exit Points should sit at the ends of the map, where traffic comes in and leaves. A junction in the middle of the map can be a Spawn/Exit Point too, but cars would then start and finish there.

### Trips

Cars only appear when you tell them to. Each Spawn/Exit Point lists every other Spawn/Exit Point. Type cars an hour (vehicles per hour, veh/h) for each. An empty box means no cars. <!-- verified: src/app/ui/demand.ts:61 --> The most you can type for one trip is 10,000 an hour. <!-- verified: src/sim/validate.ts:27 -->

Cars take the quickest road to where they are going. <!-- verified: src/app/ui/demand.ts:61 --> If a banned turn or a one-way road leaves no way there, the row is marked and says "No road leads there, so these cars will not start." <!-- verified: src/app/ui/demand.ts:93 -->

Under each rate is a folded **Vehicle mix**, for setting the share of minibus taxis, buses and trucks. [Taxi](glossary.md#minibus-taxi) here means a minibus taxi. Without a mix every trip is all cars. <!-- verified: src/app/ui/demand.ts:119 --> See [Vehicle types and stops](13-vehicle-types-and-stops.md).

## A network with two junctions

Most real streets have more than one junction. Try this with the T-junction from the quick start.

1. Switch to **Draw Road** (press **D**).
2. Click on the east arm, about a block short of its end. The road is split by a new junction. <!-- verified: src/app/ui/mapInput.ts:164 -->
3. Click on empty ground to the north. A new junction and a side road to it appear. <!-- verified: src/app/ui/mapInput.ts:164 -->
4. Press **Esc**. The map now has 5 junctions and 4 roads, which **Map contents** confirms. <!-- verified: src/app/ui/contentsList.ts:43 -->
5. Press **V**. Click the new side road and set it to **Two-Way**. Set the junction at the top of it to **Spawn/Exit Point**.
6. Click the new junction on the main road and set it to **Traffic Light**. It gets its own phases.
7. On each Spawn/Exit Point, add trips to the new point.

**You should see:** two lights on one road, each with its own phase list. Cars leaving one light meet the next. If the lights are far apart in time, cars may arrive just after the next one turns red. Lining up lights is called a green wave. <!-- verified: src/sim/coordination.ts:1 --> See [Actuated lights and green waves](15-actuated-lights-and-green-waves.md). <!-- verified: src/sim/coordination.ts:1 -->

The example **Corridor with three lights** has three lights 300 m apart, each crossed by a side road, with a 60 s cycle. Open it from **Example maps** to see a finished network of this kind. <!-- verified: public/examples/index.json:26 -->

## Check your work

- **Map contents** lists every junction and road in words. If you expected 4 junctions and 3 roads and it says something else, a click went astray. <!-- verified: src/app/ui/contentsList.ts:43 -->
- A two-way road counts as one road in that list. <!-- verified: src/app/ui/contents.ts:30 -->
- Press **Start** in Simulation Mode. If a trip has no road to its destination, the app warns you before running. <!-- verified: src/app/ui/startCheck.ts:19 -->

## Save your work

Autosave keeps the map in this browser, but press **Export Map** for a file you can keep. See [Saving, sharing and exporting](17-saving-sharing-and-exporting.md). <!-- verified: src/app/autosave.ts:15 -->
