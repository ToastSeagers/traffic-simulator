---
title: "Reference: every control and key"
audience: [hobbyist]
status: partial
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "15 min read"
task: DOC-03
---

# Reference: every control and key

Every button, box and key in the app, grouped by panel. Each row gives what the control does, its range, its default and one thing that catches people out. Look up a control by its `id` if you are reading the page source.

Two words to know. A traffic light (robot) is called a [traffic light](glossary.md#phase) in the app. "Taxi" in this guide means [minibus taxi](glossary.md#minibus-taxi).

## How edits work

- Boxes in the Selection panel save as soon as you leave the box or press Enter. There is no "Update" button. Each save is one undo step. <!-- verified: src/app/ui/inspector.ts:143-160 -->
- A number outside the allowed range is moved to the nearest limit, and a note says so ("snapped"). A blank or non-numeric box is refused with "Not saved. Fix the highlighted field." <!-- verified: src/app/ui/fields.ts:61-103, src/app/ui/inspector.ts:190 -->
- A change to the map while a run is going resets the run and says "Simulation reset because the map changed". <!-- verified: src/app/main.ts:131-139 -->
- The simulator takes steps of 0.1 s of simulated time. <!-- verified: src/sim/clock.ts:1-22 -->

## Mode and tool buttons

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `btn-theme` | Switches between the dark and light look. Its label names the look a press switches to. | Dark by default. A first visit follows your device's setting. | The choice is kept in this browser only. <!-- verified: src/app/ui/theme.ts:1-5, src/app/ui/theme.ts:26-29 --> |
| `btn-edit-mode` | Shows the editing tools and pauses a running simulation. | Key 1. | Entering Edit Mode always pauses. <!-- verified: src/app/main.ts:66 --> |
| `btn-sim-mode` | Shows the run tools, the dashboard and the analysis panels. | Key 2. | The analysis panels load the first time you enter, with the message "Loading the analysis tools...". <!-- verified: src/app/ui.ts (lazy panels) --> |
| `edit-tools` | The group holding the tools below. | Edit Mode only. | Not a control by itself. It is the first box under the mode buttons, and Selection and Map contents follow it. |
| `btn-tool-select` | Select tool: click a node or road to edit it, drag a node to move it. | Key V. | On a selected road, drag a **+** to add a bend point, drag a blue dot to move it, and double-click a dot to remove it. <!-- verified: src/app/ui/status.ts:10 --> |
| `btn-tool-draw` | Draw tool: click to place nodes and join them with roads. | Key D. | Clicking a road splits it with a new junction. A new road next to an existing opposite road joins into one two-way road. <!-- verified: src/app/ui/mapInput.ts:142-195 --> |
| `btn-tool-stop` | Add stop tool: click a road to put a taxi or bus stop on it. | No key. | The road must be long enough (about 30 m), and stops need 8 m between them. <!-- verified: src/sim/stops.ts:73, src/sim/params.ts:289-291 --> |
| `tool-instruction` | One line of help for the active tool. | Text only. | It changes with the tool. <!-- verified: src/app/ui/status.ts:9-13 --> |
| `btn-undo` | Undoes the last edit. | Ctrl+Z (Cmd+Z on a Mac). Up to 100 steps. | Undo covers the whole project, including scenarios. <!-- verified: src/app/history.ts:4 --> |
| `btn-redo` | Repeats an undone edit. | Ctrl+Shift+Z or Ctrl+Y. | Any new edit clears the redo steps. |

### Drawing and editing on the map

- Double-click or press Enter to finish a road. Esc also stops drawing. <!-- verified: src/app/ui/mapInput.ts:62-70, src/app/ui/mapInput.ts:294-300 -->
- A double-click is not read as two clicks. The second click is ignored if it lands within 5 pixels and 300 ms of the first. <!-- verified: src/app/ui/mapInput.ts:222-235 -->
- Clicking on the start node of a road you are drawing says where the road starts and carries on. <!-- verified: src/app/ui/mapInput.ts:150-157 -->
- Dragging a node or bend point on a two-way road moves the matching point on the road coming back. One drag is one undo step. <!-- verified: src/app/ui/mapInput.ts:340-360 -->

## Phones and touch screens

These controls only show on a narrow screen or a touch screen. See [the tour of the screen](02-tour-of-the-screen.md) for what a phone can and cannot do.

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `btn-sheet-toggle` | Hide panel or Show panel: folds the bottom sheet down to one row, or opens it again. | Under 700 px wide only. Open by default. | Hiding the sheet does not move the map. <!-- verified: src/app/ui/layoutMode.ts:7, src/app/ui/phoneLayout.ts --> |
| `ui-panel-body` | Everything in the panel below the title. | None. | Container. Hidden while the sheet is folded, so the keyboard skips it. |
| `edit-gate` | The notice "Edit tools need a larger screen" on a phone with a touch screen. | Under 700 px and a touch screen. | You can still select a junction or road and change its values. <!-- verified: src/app/ui/layoutMode.ts:27-28 --> |
| `btn-edit-anyway` | Shows the drawing and editing tools on a phone. | Until you reload the page. | Drawing with a finger works, but a larger screen is easier. |
| `btn-finish-road` | Ends the road you are drawing. | Shown only while drawing a road. | Replaces the double-click that ends a road with a mouse. |
| `btn-add-curve-point` | Adds a bend point in the middle of the selected road's longest stretch. | One undo step. | On a two-way road it bends both directions. Drag the blue dot to shape the curve. |

## Keyboard shortcuts

Ctrl means Ctrl, or Cmd on a Mac. <!-- verified: src/app/ui/shortcuts.ts:51-187 -->

| Keys | Action | Works in |
|---|---|---|
| V | Select tool | Edit Mode |
| D | Draw tool | Edit Mode |
| 1 | Edit Mode | Either mode |
| 2 | Simulation Mode | Either mode |
| Space | Start or pause | Simulation Mode, not while a button has focus |
| Ctrl+Z | Undo | Edit Mode |
| Ctrl+Shift+Z or Ctrl+Y | Redo | Edit Mode |
| Delete or Backspace | Delete the selected node, road or bend point | Edit Mode, not while a button has focus |
| Esc | Clear the selection and stop drawing | Either mode, even in a text box |
| Enter | Finish the road being drawn | Edit Mode, not while a button has focus |
| Ctrl+S | Export the map | Either mode |
| Ctrl+O | Import a map | Either mode |
| Arrow keys, + and - | Pan and zoom the map | Click the map first |
| ? | Open the shortcut list | Either mode |

Nothing fires while a dialog is open. In a text box only Esc works. On a drop-down or tick box only the Ctrl shortcuts work. <!-- verified: src/app/ui/shortcuts.ts:246-262 --> There is no shortcut for the Add stop tool. <!-- verified: src/app/ui/shortcuts.ts:51-187 -->

## Help and files

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `btn-readme` | Opens the Help dialog (`readme-modal`, `btn-close-modal`). | None. | Help is a shorter text than this guide. It has a contents list and a link to the full guide, and Esc closes it. <!-- verified: src/app/ui/help.ts, public/help.md --> |
| `btn-shortcuts` | Opens the shortcut list (`shortcuts-modal`, `btn-close-shortcuts`). | Key ?. | Keys do nothing behind an open dialog. |
| `btn-welcome` | Opens the welcome dialog again (`welcome-modal`, `btn-close-welcome`, `btn-welcome-blank`, `btn-welcome-help`). | None. | "Start with a blank map" asks nothing, but Undo brings your old map back. <!-- verified: src/app/startup.ts:131-138 --> |
| `btn-export` | Saves the whole project as `traffic-sim-[map name].json`, or `traffic_map.json` when the map name box is empty. | Ctrl+S. | The file is the map plus scenarios and the view. See the [file format](08-reference-file-format.md). <!-- verified: src/app/ui.ts (export), src/app/scenarios.ts:160-200 --> |
| `export-name-box` | The row holding the map name box. | None. | Container for the name box. |
| `export-map-name` | A name for the map, used in reports. | Up to 80 characters. | Kept in this browser only. It is not in the map file. <!-- verified: src/app/ui/exportActions.ts:5-11 --> |
| `unsaved-marker` | "Unsaved changes" tag next to Export. | Shown or hidden. | It shows only when autosave is not working and the map differs from the last file. <!-- verified: src/app/ui.ts:194-210, src/app/unsaved.ts:26-29 --> |
| `btn-import-trigger` | Opens a file picker for a map or project. | Ctrl+O. | A bad file leaves your map as it was. A good one replaces it in one undo step. <!-- verified: src/sim/graph.ts:1096-1107 --> |
| `file-import` | The hidden file input behind Import. | None. | Not clicked by hand. |
| `btn-share-link` | Copies a link that holds the whole project. | Link up to 8000 characters. | A project too big for a link gets a plain message. Nothing is stored on a server. Opening a link asks first. <!-- verified: src/app/io/share.ts:MAX_LINK_CHARS, src/app/ui/shareLink.ts:34-60 --> |
| `share-hint` | Explains the link limit. | Text. | Changes if your browser cannot compress. |
| `share-link-text` | The link, shown if the clipboard is refused. | Selected for you. | Copy it by hand. |
| `example-select` | Picks an example map. | Six examples. | Loading one replaces your map (Undo brings it back). <!-- verified: src/app/startup.ts:101-119 --> |
| `btn-example-load` | Loads the picked example. | None. | Disabled until the list loads. |
| `share-open-modal` | Asks "Open shared project?" when a link is opened (`share-open-title`, `share-open-summary`, `btn-share-open`, `btn-share-cancel`). | None. | Undo brings the old map back. <!-- verified: src/app/ui/shareLink.ts, src/app/startup.ts:150-165 --> |
| `status` | The message line. | Messages fade after 6 s, errors stay. | Errors stay until you act. <!-- verified: src/app/ui/status.ts:6-19 --> |
| `notice` | A banner with buttons (`notice-text`, `notice-actions`). | Text. | Appears for "Restored your map" and "changed in another tab". <!-- verified: src/app/startup.ts:60-100 --> |

Autosave keeps the map and view in the browser's storage half a second after the last edit. <!-- verified: src/app/autosave.ts:12-15 --> It is not a backup. The browser can clear it, so use Export to keep a map.

The small **?** links in the panel have no ids of their own. Each one opens a page of this guide in a new tab: **Type** (junction properties), **Light phases** (reading a phase), **Where do cars from here go?** (trips), **Speed Limit** (road properties), the **Dashboard** heading (the dashboard table) and the Mean delay, Queues, Stops per car and Avg journey rows (the matching figure on the numbers page). <!-- verified: src/app/ui/guideLinks.ts:GUIDE_LINKS -->

## Scenarios

A scenario is a named set of changes on top of the base map. See [scenarios](glossary.md#scenario).

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `scenarios` | The panel. | None. | Container. |
| `scenario-select` | Chooses the Base map or a scenario. | Up to 50 scenarios. | Changes you make while a scenario is open belong to that scenario only. <!-- verified: src/sim/scenario.ts:36 --> |
| `btn-scenario-new` | Makes a scenario. | None. | Refused at 50: "This map already has the most scenarios it can hold." <!-- verified: src/app/ui/scenarioPanel.ts:141 --> |
| `btn-scenario-duplicate` | Copies the open scenario. | None. | |
| `btn-scenario-rename` | Opens the name box. | None. | |
| `btn-scenario-delete` | Deletes the open scenario. | None. | One undo step. |
| `scenario-name-form` | The rename form. | None. | Container. |
| `scenario-name` | The scenario name. | Up to 60 characters. | A name already in use is refused. <!-- verified: src/app/ui/scenarioPanel.ts:136, src/sim/scenario.ts:37 --> |
| `btn-scenario-cancel` | Closes the name form. | None. | |
| `scenario-name-error` | Shows why a name was refused. | Text. | |
| `scenario-hint` | A line saying what a scenario can change. | Text. | A scenario changes light timings and plans, speed limits, lanes and turn arrows, banned turns, stops, trips, driver settings and closed roads. Roads and junctions change only in the Base map. <!-- verified: src/sim/types.ts:276-320, src/app/ui/scenarioPanel.ts:13 --> |
| `scenario-changes` | The "what is different" box. | None. | |
| `scenario-changes-summary` | Its summary line. | Text. | |

Inside a scenario, **Delete Road** becomes **Close Road**. It closes the road in that scenario only. <!-- verified: src/app/ui/scenarioPanel.ts:163 -->

## Selection panel: junctions

Click a node in Select mode. `selection-info` names it. `selection-details` holds the controls below. `map-contents` is a list of everything on the map.

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `node-controls` | The junction controls. | None. | Container. |
| `node-name` | A name for the junction. | Free text. | An empty name shows as "Junction N". <!-- verified: src/app/ui/names.ts:19-22 --> |
| `node-type` | What the junction is: None, Traffic Light, 4-Way Stop, or Spawn/Exit Point. | Default None. | Changing to anything but Spawn/Exit removes the node from all trips. <!-- verified: src/app/ui/inspector.ts:169-185 --> |
| `node-merge-row` | Row for the merge box. | Shown for type None, or when already ticked. | Container. <!-- verified: src/app/ui/inspector.ts:158-161 --> |
| `node-merge` | Roads join side by side: a freeway merge. | Tick box, off by default. | Works only with two or more roads in and exactly one out. Nobody gives way at a merge. See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). <!-- verified: src/sim/merges.ts:41-43, src/sim/junctions.ts:489 --> |
| `node-merge-note` | Says why the box does nothing. | Text, hidden when it works. | Ends "Until then cars give way here." <!-- verified: src/app/ui/inspector.ts:162-164, src/sim/merges.ts:49-58 --> |
| `node-demand-container` | Trips from a spawn/exit point. | See below. | Only for Spawn/Exit Point. |
| `node-phases-container` | The light plan editor. | See below. | Only for Traffic Light. |
| `node-bans-container` | Banned turns. | A list, with Allow and Ban a turn. | Shown for every type except Spawn/Exit. <!-- verified: src/app/ui/bans.ts:42-58 --> |
| `btn-delete-node` | Deletes the junction and the roads on it. | None. | No prompt. One undo step. |
| `selection-info` | The name of what is selected. | Text. | |
| `selection-details` | The selection controls. | None. | Container. |
| `map-contents` | The whole-map list. | None. | Container. |
| `map-contents-summary` | Counts of junctions and roads. | Text. | |
| `map-contents-help` | How to use the list. | Text. | |
| `map-contents-body` | The two lists. | Click an item to select it. | A two-way road is one item. <!-- verified: src/app/ui/contents.ts:19-40 --> |

### Trips (demand)

Each row is "To <name>". It is a flow in vehicles per hour (veh/h) for that pair. <!-- verified: src/app/ui/demand.ts:83-93 -->

- Range: 0 to 10000 veh/h. Blank or 0 means no trip. <!-- verified: src/sim/validate.ts:27 -->
- If no road leads from here to there, the row says "No road leads there, so these cars will not start." <!-- verified: src/app/ui/demand.ts:93 -->
- Arrivals are random with gaps drawn from an exponential spread, so a rate of 600 veh/h is 600 on average, not one every 6 s. <!-- verified: src/sim/demand.ts:141-183 -->
- Dynamic ids are `demand-input-N`, one per row.
- The vehicle mix has one box per non-car type (`demand-input-N-mix-<type>`). Each is 0 to 100 per cent, the total is at most 100 per cent, and cars take the rest. The boxes are disabled while the rate is blank. Presets are "Cape Town typical (a guess)" (cars 80%, taxis 12%, buses 1%, light trucks 4%, heavy trucks 3%) and "All cars". <!-- verified: src/app/ui/demand.ts:240, src/sim/vehicleTypes.ts:190 -->

### Traffic light plan editor

A node with no plan shows the automatic plan. Your first edit stores it on the node. <!-- verified: src/app/ui/phases.ts (plan editor) --> The ids below are built per plan and per phase (the `-i` is the phase number).

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `plan-mode` | "How this light runs": Fixed time or Actuated (detectors). | Default Fixed. | See [actuated lights](15-actuated-lights-and-green-waves.md). |
| `plan-name-i` | Phase name. | Up to 40 characters. | |
| `plan-green-i` | Green time (s). | 5 to 120. Default 15 when missing. | Not used by an actuated phase. <!-- verified: src/sim/validate.ts:28, src/sim/phaseGroups.ts:10 --> |
| `plan-amber-i` | Amber time (s). | 1 to 10. Default 3. | <!-- verified: src/sim/validate.ts:29, src/sim/signalPlan.ts:27 --> |
| `plan-allred-i` | All-red time (s). | 0 to 10. Default 2. | <!-- verified: src/sim/validate.ts:30, src/sim/signalPlan.ts:28 --> |
| `plan-min-i` | Minimum green (s), actuated only. | 3 to 60. Default 7. | The maximum is never below the minimum, and the other box moves with a note. <!-- verified: src/sim/validate.ts:32, src/sim/signalPlan.ts:30-36 --> |
| `plan-max-i` | Maximum green (s), actuated only. | 5 to 120. Default 40. | <!-- verified: src/sim/validate.ts:33 --> |
| `plan-ext-i` | Extension (s), actuated only. | 1 to 10. Default 3. | <!-- verified: src/sim/validate.ts:34 --> |
| `plan-recall-i` | Recall: None, Minimum or Maximum. | Default None. | A recall makes the phase always called. |
| `plan-offset` | "Starts this far into the cycle (s)". | 0 to 300. Default 0. | Fixed plans only. <!-- verified: src/sim/validate.ts:31 --> |
| `plan-det-stop` | Detector "At the stop line (m back)". | 1 to 20. Default 2. | Actuated plans only. <!-- verified: src/sim/validate.ts:35, src/sim/signalPlan.ts:37 --> |
| `plan-det-advance` | Detector "In advance (m back)". | 10 to 100. Default 40. | Actuated plans only. <!-- verified: src/sim/validate.ts:36 --> |

Other plan buttons: Earlier, Later, Remove (a phase); "Move to", "Take out", "Add a movement"; lane toggles "Lane N" (lane 1 is the kerb lane); "Add phase" (at most 12); "Use automatic plan"; and "Find better timings for this light". <!-- verified: src/app/ui/phases.ts:391-440, src/sim/signalPlan.ts:54 --> The editor warns about a road that is never green, a movement that is never green, an empty phase, a clash of movements and a stale lane group. <!-- verified: src/app/ui/phases.ts (planProblems) --> Lights in a [green wave](glossary.md#green-wave) group show a note that the group sets the cycle and start.

## Selection panel: roads

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `edge-controls` | The road controls. | None. | Container. |
| `speed-limit` | Speed limit (km/h). | 10 to 120. Default 60. | A two-way road shares one limit both ways. <!-- verified: src/sim/validate.ts:26, src/app/ui/inspector.ts (applySpeed) --> |
| `edge-direction` | One-way or two-way. | None. | Joining two opposite roads makes a two-way road. |
| `edge-lanes` | Lanes in the drawn direction. | 1 to 6. | Fewer lanes drop painted arrows past the new count. <!-- verified: src/sim/lanes.ts:21 --> |
| `edge-sign` | Sign at the end of the selected direction of the road: None, Stop or Give way. | None, Stop, Give way. | A road with a sign gives way to every road at that junction that has none. Stop also makes cars halt at the line first. Has no effect at a traffic light or a 4-Way Stop. Scenarios can change it. <!-- verified: index.html#edge-sign --> <!-- verified: src/app/ui/inspector.ts:334 --> |
| `edge-lanes-back-row` | Row for the other direction. | Two-way roads only. | Container. |
| `edge-lanes-back` | Lanes in the other direction. | 1 to 6. | Each direction has its own count. |
| `edge-lane-drop-row` | Row for the side where a lane ends. | Roads of 2 or more lanes. | Container. <!-- verified: src/app/ui/inspector.ts:321 --> |
| `edge-lane-drop` | Which side loses a lane where the next road has fewer. | Centre side (default), Kerb side (end of an on-ramp). | Kerb side makes the kerb lanes squeeze into the next road's kerb lane, as at the end of an acceleration lane. Cars in the ending lane move over without slowing. See [Freeway merges](12-lanes-and-turn-arrows.md#freeway-merges). <!-- verified: src/sim/lanes.ts:104, src/sim/physics.ts:891-909 --> |
| `edge-arrows` | The arrow picker, per lane. | Left, Through, Right per lane. | A lane needs at least one arrow. Shown for 2 or more lanes. <!-- verified: src/app/ui/laneArrows.ts:56-75 --> See [lanes](12-lanes-and-turn-arrows.md). |
| `edge-stops` | The stops list. | Up to 40 per road. | See below. <!-- verified: src/sim/stops.ts:79 --> |
| `btn-remove-point` | Removes the selected bend point. | None. | Needs a bend point selected first. <!-- verified: src/app/ui/mapInput.ts:386-396 --> |
| `btn-delete-edge` | Deletes the road. | None. | No prompt. In a scenario it closes the road. A two-way road deletes both halves in one step. |

### Stop rows

Dynamic ids `stop-kind-i`, `stop-pos-i`, `stop-dwell-i`, `stop-chance-i` and `stop-bay-i`. See [vehicle types and stops](13-vehicle-types-and-stops.md). <!-- verified: src/app/ui/stopsPanel.ts:100-140 -->

- Kind: Taxi stop or Bus stop. Position is in metres from the road start.
- Average time stopped: 5 to 300 s. Defaults 15 s (taxi) and 25 s (bus). <!-- verified: src/sim/params.ts:280-284 -->
- Chance a vehicle stops: 0 to 100 per cent. Defaults 50 (taxi) and 100 (bus). <!-- verified: src/sim/params.ts:274 -->
- Bay beside the road: ticked means the stopped vehicle does not block the lane.

## Importing roads from OpenStreetMap

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `osm-import` | The panel. | None. | Container. |
| `osm-size` | Shows the size of the map box in view. | Warns over 2 km2, refuses over 4 km2 or 3 km a side. | Zoom in first. <!-- verified: src/osm/config.ts (BOX_WARN_KM2, BOX_MAX_KM2) --> |
| `osm-kinds` | Which road kinds to fetch. | Main roads on. Living streets and service roads off. | |
| `osm-kinds-note` | Explains the kinds. | Text. | |
| `osm-area` | Area speeds: "Built-up area (60 km/h)" or "Open country (100 km/h)". | Default built-up. | Used only where the road has no speed tag. |
| `btn-osm-import` | Fetches roads for the view. | None. | Asks first above 3000 roads. Results are cached for 7 days. <!-- verified: src/osm/config.ts (EDGE_CONFIRM, CACHE_DAYS) --> |
| `osm-progress` | Progress box. | None. | |
| `osm-progress-text` | Progress text. | Text. | |
| `btn-osm-cancel` | Stops a fetch. | None. | |
| `osm-preview` | The preview box. | None. | |
| `osm-preview-title` | Preview heading. | Text. | |
| `osm-preview-lines` | Counts of what will be added. | Text. | |
| `osm-merge-head` | Heading for the merge counts. | Text. | |
| `osm-merge-lines` | Counts for a merge. | Text. | |
| `osm-preview-warnings` | Warnings box. | None. | |
| `osm-preview-warnings-summary` | Summary line. | Text. | |
| `osm-preview-warnings-list` | The warnings. | Text. | |
| `osm-choice-text` | Explains the three choices. | Text. | |
| `btn-osm-merge` | "Add to my map". | None. | |
| `btn-osm-replace` | "Replace my map". | None. | One undo step. |
| `btn-osm-discard` | "Cancel". | None. | |
| `osm-result` | Result box. | None. | |
| `osm-result-lines` | What was added. | Text. | |
| `osm-warnings` | Warnings after the import. | None. | |
| `osm-warnings-summary` | Summary line. | Text. | |
| `osm-warnings-list` | The warnings. | Text. | |

An import is capped at 5000 junctions and 20000 roads, the same as the file loader. <!-- verified: src/sim/graph.ts:29-30 -->

## Place search and the map

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `place-search` | The search box area. | None. | Container. |
| `place-search-input` | Place to find. | Up to 200 characters. | Searches only when you press Search or Enter. Limited to South Africa. <!-- verified: src/app/search.ts (countrycodes=za) --> |
| `place-search-button` | Runs the search. | At most 5 results, one search per 1.1 s. | After a "too many requests" reply it stops for an hour. |
| `place-search-status` | Says what happened. | Text. | |
| `place-search-results` | The result list. | Text. | |
| `map-notice` | Tile warning. | Shown after 3 failed tiles in 10 s, or when offline. | Roads you drew still work without tiles. <!-- verified: src/app/map.ts:17-18 --> |
| `empty-hint` | "How to begin" text on an empty map. | Text. | |
| `vehicle-legend` | Colours for vehicle types. | Shown only when a non-car vehicle appeared. | <!-- verified: src/app/ui/metricsText.ts (legend) --> |

## Simulation tools

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `sim-tools` | The panel. | Simulation Mode only. | Container. It is the first box under the mode buttons, and the Dashboard is inside it. |
| `btn-start` | Starts the run. | Space. | Warns if there is nothing to run, such as no trips. <!-- verified: src/app/main.ts (warnIfNothingToRun) --> |
| `btn-pause` | Pauses and keeps the state. | Space. | |
| `btn-reset` | Restarts the run with the same run number. | None. | Same number gives the same traffic. <!-- verified: src/app/main.ts:150 --> |
| `speed-label` | Label for the speed buttons. | None. | |
| `speed-readout` | "Running at Nx", or "slower than asked". | Text. | Says "slower" below 90 per cent of the request. |
| `seed-input` | The [run number](glossary.md#seed). | A whole number, 0 to 4294967295. Default 1. | Anything else says "Use a whole number from 0 to 4294967295." <!-- verified: src/app/seedControl.ts:8-38 --> |
| `btn-random-seed` | Picks a random run number. | None. | Changing the number resets and stops the run. |
| `seed-message` | Shows a bad entry. | Text. | |

The speed buttons have no ids. They are 1x, 5x, 20x and Max. <!-- verified: src/app/loop.ts:5 --> Max works for 12 ms of real time per frame. A frame may catch up at most 0.25 s of clock and 200 steps. <!-- verified: src/app/loop.ts:22-25 --> Real speed depends on your computer.

## Fast run

Runs the whole scenario at once in a background worker, without drawing. <!-- verified: src/app/ui/fastRun.ts:126-140 -->

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `fast-run` | The panel. | None. | Container. |
| `fast-warmup` | Warm-up in minutes. | 0 to 1440. Default 5. | Figures start after the [warm-up](glossary.md#warm-up). <!-- verified: src/app/ui/fastRun.ts:126 --> |
| `fast-duration` | Run length in minutes. | 1 to 1440. Default 30. | Opening a scenario loads its own saved values. <!-- verified: src/app/ui/fastRun.ts:98 --> |
| `btn-fast-run` | Starts a fast run. | None. | Uses the run number now in the seed box. |
| `btn-fast-cancel` | Stops it. | None. | |
| `fast-progress` | Progress bar. | None. | |
| `fast-message` | Says what happened. | Text. | |
| `fast-result` | The figures. See [numbers](07-reference-numbers.md). | None. | Cleared or flagged when you edit the map. |
| `fast-charts-box` | The charts box. | Open or closed. | |
| `fast-charts` | The charts. | One point a minute. | <!-- verified: src/sim/runner.ts:97 --> |
| `fast-export` | The export buttons. | None. | Container. |
| `btn-fast-csv` | Downloads the figures as CSV. | None. | See [CSV files](07-reference-numbers.md#csv-exports). |
| `btn-fast-csv-series` | Downloads the minute-by-minute CSV. | None. | |
| `btn-fast-print` | Opens a printable report. | None. | |
| `fast-trace` | "Details and how to repeat this run". | None. | |
| `fast-trace-list` | The facts needed to repeat it. | Text. | |
| `fast-trace-note` | A note. | Text. | |
| `btn-fast-rerun` | "Re-run this" with the stored map and settings. | None. | Tells you whether the figures are identical. |
| `btn-fast-map` | "Save the map as it was". | None. | |

## Compare scenarios

Runs several scenarios over the same run numbers (1 to n), so each comparison is paired. <!-- verified: src/app/compareRun.ts:42 -->

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `compare-run` | The panel. | None. | Container. |
| `compare-hint` | Explains the panel. | Text. | |
| `compare-choices` | The scenario ticks area. | None. | |
| `compare-list` | One tick per scenario. | At least one. | The Base map is the baseline. |
| `compare-seeds` | Number of runs. | 3 to 50. Default 10. | Under 10 gives a "few runs" warning. <!-- verified: src/app/compareRun.ts:12-14, src/app/ui/compareText.ts:24 --> |
| `compare-warmup` | Warm-up in minutes. | 0 to 1440. | |
| `compare-duration` | Length in minutes. | 1 to 1440. | |
| `btn-compare-run` | Starts the comparison. | None. | |
| `btn-compare-cancel` | Stops it. | None. | |
| `btn-compare-show` | Re-opens the last results. | None. | |
| `compare-progress` | Progress bar. | None. | |
| `compare-message` | Says what happened. | Text. | |
| `compare-modal` | The results dialog (`compare-title-dialog`, `compare-results`, `btn-compare-close`). | None. | |
| `btn-compare-csv` | Summary CSV. | None. | |
| `btn-compare-csv-runs` | CSV of every run. | None. | Has a `left_out` column. <!-- verified: src/app/export/comparisonExport.ts:31 --> |
| `btn-compare-print` | Printable report. | None. | |
| `compare-trace` | Details to repeat it. | None. | |
| `compare-trace-list` | The facts. | Text. | |
| `compare-trace-note` | A note. | Text. | |
| `btn-compare-rerun` | "Re-run this". | None. | |
| `btn-compare-map` | Save the map as it was. | None. | |

## Signal timings (optimiser)

Looks for better green times for one light, or all lights with a shared cycle. See [numbers](07-reference-numbers.md#the-optimiser) for how it judges. <!-- verified: src/sim/optimise.ts, src/app/ui/optimiseText.ts:10-16 -->

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `optimise-run` | The panel. | None. | Container. |
| `optimise-hint` | Explains the panel. | Text. | |
| `optimise-fields` | The settings area. | None. | |
| `optimise-scope` | Which light, or "All lights, with one shared cycle". | The all option needs 2 or more lights. | |
| `optimise-source` | Which scenario to start from. | None. | |
| `btn-optimise-run` | Starts the search. | None. | Takes minutes. |
| `btn-optimise-cancel` | Stops it. | None. | |
| `optimise-progress` | Progress bar. | None. | |
| `optimise-message` | Says what happened. | Text. | |
| `optimise-summary` | The result in words. | Text. | Only "better on mean delay" counts as an improvement. |
| `optimise-result-actions` | Buttons after a result. | None. | Container. |
| `btn-optimise-show` | Opens the results dialog (`optimise-modal`, `optimise-title-dialog`, `optimise-results`, `btn-optimise-close`). | None. | |
| `btn-optimise-open` | Opens the new scenario. | None. | |
| `optimise-caveat` | Reminds you of the limits. | Text. | Pedestrian time is not modelled. <!-- verified: src/app/ui/optimiseText.ts:10 --> |
| `optimise-dialog-actions` | Buttons in the dialog. | None. | Container. |
| `btn-optimise-add` | Adds the result as a scenario "Optimised: <light>". | None. | |
| `optimise-comparison` | The result against the current plan and the Webster plan. | None. | |

## Green waves

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `coordination-run` | The panel. | None. | Container. |
| `coordination-hint` | Explains the panel. | Text. | |
| `coordination-body` | The group editor. | None. | Built when needed. |
| `coordination-message` | Says what happened. | Text. | |
| `timespace-modal` | The time-space diagram dialog (`timespace-title`, `btn-timespace-close`, `timespace-summary`, `timespace-canvas`, `timespace-note`). | None. | It is drawn from a short simulated run with a minute of warm-up. <!-- verified: src/sim/timeSpace.ts:62-75 --> |

Dynamic controls, built in the group editor: `cw-group` (pick a group), `cw-from` and `cw-to` (the route ends), `cw-name` (up to 40 characters), `cw-cycle` (20 to 180 s, default 60), `cw-direction` (along or against), `cw-speed` ("Speed (% of limit)", 30 to 120), `cw-offset-i` and `cw-phase-i` (a light's offset and reference phase). Buttons: "Make a group along this route", Suggest offsets, Apply to lights, Time-space diagram, Delete group. A group needs at least 2 traffic lights, and there can be 20 groups. <!-- verified: src/sim/coordinationFile.ts:10, src/sim/validate.ts:37, src/app/ui/coordinationPanel.ts:440-503 --> See [green waves](15-actuated-lights-and-green-waves.md).

## Calibration

Fits car behaviour to counts you collected. It changes cars only. <!-- verified: src/sim/calibrate.ts -->

| Control | What it does | Range and default | Gotcha |
|---|---|---|---|
| `calibration-run` | The panel. | None. | Container. |
| `calibration-panel-status` | Says what is loaded. | Text. | |
| `btn-calibration-load` | Loads an observations CSV. | Up to 20000 rows, 2 MB. | Bad rows are rejected with a line number and the rest are kept. <!-- verified: src/sim/observations.ts --> |
| `btn-calibration-open` | Opens the calibration dialog (`calibration-modal`, `calibration-title`, `btn-calibration-close`). | None. | |
| `calibration-file` | The hidden file input. | None. | |
| `calibration-source` | Names the loaded file. | Text. | |
| `calibration-help-link` | Link to the file format help. | None. | |
| `calibration-busy` | Busy box. | None. | |
| `calibration-progress` | Progress bar. | None. | |
| `btn-calibration-stop` | Stops a search. | None. | |
| `calibration-message` | Says what happened. | Text. | |
| `calibration-obs-title` | Heading. | Text. | |
| `btn-calibration-load-2` | Loads a CSV from inside the dialog. | None. | |
| `calibration-obs-summary` | What was read. | Text. | |
| `calibration-obs-errors` | Rejected rows box. | None. | |
| `calibration-obs-errors-summary` | Summary line. | Text. | |
| `calibration-obs-error-list` | The rejected rows. | Text. | |
| `calibration-compare-title` | Heading. | Text. | |
| `btn-calibration-compare` | "Compare now": runs 5 times for an hour after a 5 minute warm-up. | None. | |
| `calibration-table` | Modelled against observed. | Text. | |
| `calibration-demand-title` | Heading. | Text. | |
| `btn-calibration-trips` | Suggests trips from counts. | None. | |
| `btn-calibration-fit` | Fits the trips. | None. | |
| `calibration-demand-result` | Result of the trip fit. | Text. | |
| `calibration-behaviour-title` | Heading. | Text. | |
| `calibration-keys` | Which behaviour values to fit. | Ticks. | It will not search more values than it has fitting measures. |
| `calibration-free` | Count of free values. | Text. | |
| `btn-calibration-run` | Searches for behaviour values. | None. | |
| `calibration-behaviour-result` | The result. | Text. | |
| `calibration-discharge-title` | Heading. | Text. | |
| `btn-calibration-discharge` | Checks lane capacity on a test road. | None. | A straight one-lane 500 m road into a light; reference 1800 to 1900 veh/h a lane. |
| `calibration-discharge-result` | The result. | Text. | |
| `calibration-caveats` | Reminders. | Text. | |

Behaviour values and their limits are in [the numbers page](07-reference-numbers.md#behaviour-values). <!-- verified: src/sim/behaviour.ts -->

## Dashboard and charts

The dashboard refreshes four times a second. <!-- verified: src/app/dashboard.ts:14 --> Each figure is defined on [the numbers page](07-reference-numbers.md). The ids are `metric-status`, `metric-gridlock`, `metric-vehicles`, `metric-waiting`, `metric-delay`, `metric-bottleneck`, `metric-queues`, `metric-stops`, `metric-throughput`, `metric-journey`, `metric-types`, `metric-types-body`, `live-charts` and `live-charts-body`. <!-- verified: index.html#metric-status, index.html#metric-types-body, index.html#live-charts-body -->

## Known label differences

- The status line says "Figures cover the last M:SS". In the code the window runs from the end of the warm-up to now, so it grows. It is not a rolling window. <!-- verified: src/app/ui/metricsText.ts:66-72, src/sim/metrics.ts:602-604 -->
