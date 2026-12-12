# 03: Bugs and safety fixes on the current JavaScript

**Goal**
Fix the real bugs in the current editor and simulation shell, so that importing, editing, resetting and resuming a run behave predictably, and no ordinary action destroys the user's map. Each fix gets a Vitest regression test where the code can be tested without a browser, and an exact manual check where it cannot.

**Why it matters**
Today a mistyped file wipes the map, the simulation keeps running on roads that no longer exist, "Reset" leaves old averages on the dashboard, and a stuck mouse button can drag a node around by itself. None of it is hard to fix, but all of it makes the numbers and the editor untrustworthy. These fixes also unblock the TypeScript migration (REPO-05 waits for BUG-01, 02, 03, 04 and 08), so the data shapes are settled before types are written.

**Current state** (all verified against commit `6bd969f`; line numbers are from the real files)
- Run with `npm run dev` (Vite, usually http://localhost:5173). There are no tests yet; Vitest arrives in REPO-04. Follow the test location and `npm test` command that REPO-04 sets up. If it did not decide, put tests next to the module as `src/<module>.test.js`.
- `src/graph.js:153-182` `fromJSON` calls `this.nodes.clear()` and `this.edges.clear()` (155-156) before it checks anything, then loops `data.nodes` (161), which throws on a file like `{"foo":1}`. Counters default to 0 (157-158). `new Node()` builds the name from `id.split('_')[1]` (14), giving "Intersection undefined" for ids without an underscore; line 163 then overwrites it with `n.name`, possibly `undefined`.
- `src/ui.js:465-483` `importMap`: swaps the graph, calls `clearSelection()` and `draw()`, but does not touch `physics.vehicles`, the traffic-light controllers or the length cache. `fileImport.value = ''` (477) sits inside the `try`, so it is skipped on failure. Errors use `alert()` (479).
- `src/physics.js:36-49` `getEdgeLength` caches by `edge.id` in `edgeLengthsCache`, and nothing clears it. After an import the new `edge_0` gets the old `edge_0` length. Dragging a node or control point (`ui.js:172-194`) never invalidates it either.
- `src/engine.js:58-63` `reset()` clears `vehicles` and `spawnTimers` only. `totalJourneyTimesMs`, `completedJourneys`, `spawnTimestamps`, `despawnTimestamps` and `currentBottleneckName` (`physics.js:27-33`) survive, and the traffic-light controllers keep their phase and timer.
- `src/engine.js:46-52` `start()` runs `trafficLights.init(graph)` every time it is called from a stopped state, including after Pause. So Pause then Start sends every light back to phase 0 with a full green timer.
- `src/engine.js:65-67` `deltaTime = timestamp - this.lastTime` with no limit.
- `src/ui.js:228-244` `setMode`: Edit mode does not pause the run, the edit tools stay live while `isRunning`, and nothing is cleared except the selection. `doubleClickZoom.disable()` only runs inside `setMode('edit')` (235), and nothing calls `setMode` at startup, so double-click zoom is ON in the starting Edit mode.
- `src/ui.js:196-202` `mouseup` is bound to the Leaflet map only. `ui.js:125` the Delete/Backspace guard skips only `INPUT` and `SELECT`.
- `src/ui.js:419-452` `updateSelectedEdge`: when `graph.addEdge` returns `null` (reverse road already exists as a separate road) nothing happens. `src/graph.js:109-115` `removeEdge` never clears the partner's `pairedEdgeId`.
- `src/trafficLights.js:131-188` `groupEdgesIntoPhases` returns groups in the order of the input edges, and `node.phaseTimings` (`graph.js:17`) is indexed by position in that list, so adding a road can move a timing to a different approach.
- Bearings: `src/physics.js:72,84` and `src/trafficLights.js:144-146` use `atan2(dLat, dLng)` with no latitude correction.
- Review points that I checked and that are wrong or overstated: the review says the heading error is "up to roughly 5-10 degrees". At -34 degrees latitude the maximum error is about 5.6 degrees (at roughly 40 degrees bearing). The fix is the same. The review's B8 "pause on entering Edit mode" is correct but not enough on its own; see BUG-04.
- Not in scope here (belongs to the simulation core tasks): amber treated as red, the stop sign doing nothing, leaders not seen across junctions, wall-clock `performance.now()` in metrics.

**Suggested order and merge conflicts**
Most of these touch `ui.js` and `graph.js`. If several agents work in parallel they will conflict. Recommended order: BUG-01, BUG-02, BUG-03, BUG-04, BUG-12, then BUG-05, 06, 07, 11 (all `ui.js`), then BUG-08, then BUG-10 (it edits the same function as BUG-08), BUG-09 any time. BUG-13 (spawning, `physics.js`) can run any time after REPO-04, but not alongside BUG-03 (both touch the physics reset).

---

## Tasks

### BUG-01 Import validates before replacing the map
- **What to change:**
  1. In `graph.js` add `export class MapFileError extends Error {}` and rewrite `fromJSON(jsonStr)` so it builds everything into local `Map`s first and only assigns `this.nodes`, `this.edges`, `this.nodeCounter`, `this.edgeCounter` at the very end, after every check has passed. The `Graph` object identity must not change (renderer, physics and UI all hold a reference to it). Return `{ warnings: string[] }`.
  2. Hard errors (throw `MapFileError` with a plain-English message, graph untouched): not valid JSON; top level not an object; `nodes` or `edges` not an array; file longer than 5 MB (check `jsonStr.length`); more than 5000 nodes or 20000 edges; `version` greater than the supported version (add `version: 1` to `toJSON()` output; a missing `version` means a legacy file and is accepted).
  3. Soft problems (skip or repair the entry, add one line to `warnings`): node with non-string or duplicate `id`, or non-finite or out-of-range `lat` (-90..90) or `lng` (-180..180), is skipped. Unknown `type` becomes `'none'` (allowed: `none`, `traffic_light`, `stop_sign`, `inflow_outflow`). `inflowRate` clamped to 0..100 (non-finite becomes 0). `name` not a string gets the default name `Intersection <numeric suffix or id>`. `phaseTimings` not an array of numbers becomes `[15,15,15,15]`, entries clamped to 5..120 (BUG-08 later changes this shape). Edge whose `startNodeId` or `endNodeId` does not exist, a self-loop, or a repeat of an existing start/end pair, is skipped. `speedLimit` clamped to 10..120 (non-finite becomes 60). `controlPoints` not an array of `{lat,lng}` finite pairs becomes `[]`. `pairedEdgeId` is kept only if the partner exists, points back, and has swapped endpoints; otherwise `null`.
  4. Counters: `nodeCounter = max(file value or 0, 1 + highest N among ids matching /^node_(\d+)$/)`; same for `edgeCounter` with `/^edge_(\d+)$/`. This stops new nodes overwriting imported ones.
  5. Fix `Node` constructor default name: `` `Intersection ${id.split('_')[1] ?? id}` ``.
  6. In `ui.js` `importMap`: if the current graph has any nodes, ask `confirm('Replace the current map with the imported file?')` first (UX-01 undo and UX-09 messages will later replace this). Put `this.fileImport.value = ''` in a `finally`. Show the error with the existing `alert` for now, and if there were warnings show "Loaded with N warnings: ..." in `selectionDetails` (first three, then "and N more").
- **Files:** `src/graph.js`, `src/ui.js`, new `src/graph.test.js` (location per REPO-04)
- **Done when:** Vitest tests pass (`npm test`): `rejects {"foo":1} and leaves the graph unchanged`, `rejects invalid JSON`, `rejects nodes that is not an array`, `skips edge with missing endpoint and reports a warning`, `skips duplicate edge and self-loop`, `unknown node type becomes none`, `clamps speed limit and inflow rate`, `derives counters so addNode after load does not reuse an id` (load a file with no counters and nodes `node_0..node_4`, then `addNode` must return `node_5`), `drops pairedEdgeId when partner does not point back`, `round-trips toJSON then fromJSON`, `version greater than supported is rejected`. Manual check (UI): save `{"foo":1}` as `bad.json`; in the app draw two connected nodes; click Import Map and choose `bad.json`, accept the confirm. Expected: an error message, and the two nodes are still on the map. Choose `bad.json` again: the error appears again (before the fix nothing happened the second time).
- **Size:** S (the validation list makes it a solid S, a short M at worst)
- **Suggested model:** sonnet
- **Depends on:** REPO-04
- **Notes / pitfalls:** `Node.edges` (outgoing list) must be rebuilt for imported edges, as the current code does (`startNode.edges.push`). Do not export or import anything not in the current field lists. Do not change the file shape other than adding `version`; BUG-08 and UX-02 add fields later. Also save the map view with the file in the same version bump: `view: { lat, lng, zoom }` from Leaflet on export, and on import fly to it (or fit the bounds of the nodes when it is missing), so an opened map shows its area instead of wherever the user was looking.

### BUG-02 Clear stale road lengths on import and edit
- **What to change:** Move the cached length onto the edge itself so it dies with the edge. Add `this.lengthMetres = null` to the `Edge` constructor (`graph.js:32`) and a method `Graph.invalidateEdge(edge)` that sets it to `null`, plus `Graph.invalidateNode(node)` that invalidates `node.edges` and every edge whose `endNode === node`. In `physics.js` change `getEdgeLength` to `edge.lengthMetres ??= <computed>` and delete `edgeLengthsCache`. Call `invalidate` from the code that changes geometry: in `ui.js` node drag (172-178, invalidate the node), control-point drag (179-192, invalidate the edge and its paired edge), double-click insert (204-225, both edges), and `exportMap`/`toJSON` must not write `lengthMetres` (the field list is explicit, so just do not add it). Imported edges are new `Edge` objects, so they start with `null`: that alone fixes the import case.
- **Files:** `src/graph.js`, `src/physics.js`, `src/ui.js`, test file
- **Done when:** Vitest: `edge length is recomputed after a control point moves` (build a graph with `Graph`, call `new PhysicsEngine(...).getEdgeLength(edge)`, move a control point, call `graph.invalidateEdge(edge)`, length differs and matches the haversine sum); `a new graph with the same edge ids gets its own lengths` (load two different graphs through `fromJSON` that both contain `edge_0`, lengths differ). Manual: import `traffic_map.json`, Start, then import a different map with an `edge_0` of a different length; vehicles must travel the full length of each road (no jumping to the next road early).
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** REPO-04
- **Notes / pitfalls:** `PhysicsEngine` has no DOM dependency, so it is testable in Node (`performance.now()` exists there). Do not forget the node drag: moving a node changes the length of every road touching it.

### BUG-03 Reset clears every statistic; import resets the run
- **What to change:** Add `PhysicsEngine.reset()` that clears `vehicles`, `spawnTimers`, `totalJourneyTimesMs`, `completedJourneys`, `spawnTimestamps`, `despawnTimestamps` and sets `currentBottleneckName = 'None'`. Add `TrafficLightSystem.reset(graph)` that simply calls `init(graph)` (which rebuilds each controller at phase 0). `Engine.reset()` (`engine.js:58-63`) becomes: `isRunning = false; physics.reset(); trafficLights.init(graph); updateDashboard(); renderer.draw()`. Give `UIManager` an `onGraphReplaced` callback property (default no-op), call it at the end of a successful import, and set it in `Engine` to `() => this.reset()`. That kills the vehicles and the old controllers on import.
- **Files:** `src/physics.js`, `src/trafficLights.js`, `src/engine.js`, `src/ui.js`, test file
- **Done when:** Vitest: `PhysicsEngine.reset clears vehicles, journey totals and throughput windows` (set the fields to non-zero, call `reset`, assert all empty or zero); `TrafficLightSystem.reset restarts controllers at phase 0`. Manual: load the sample map, Start, wait until "Avg Journey" shows a value above 0s and vehicles are on the road, press Reset: Avg Journey must read `0.0s`, Active Vehicles 0, System Inflow and Outflow `0 veh/min`, Bottleneck `None`. Then Start again: the traffic lights start on their first phase. Import a map while vehicles exist: they all disappear.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** REPO-04
- **Notes / pitfalls:** CORE-02 will replace the loop and CORE-11 the metrics; keep this fix small and do not rename fields.

### BUG-04 Editing pauses and resets the simulation
- **What to change:** Add a change hook to `Graph`: `onChange(callback)` stores callbacks, and `addNode`, `addEdge`, `removeNode`, `removeEdge`, `fromJSON` (on success) and a new `graph.notifyChanged()` call them. In `ui.js` call `graph.notifyChanged()` after every edit that does not go through those methods: node drag end and control-point drag end (on mouseup, not on every mousemove), control-point insert, `updateSelectedNode`, `updateSelectedEdge`. In `Engine` subscribe: on change, if the run has vehicles or controllers (`physics.vehicles.length > 0 || isRunning`), call `reset()` (BUG-03) and show "Simulation reset because the map changed" in `selectionDetails`; otherwise only `trafficLights.init(graph)` so a new traffic light is coloured straight away instead of a grey dot. Also give `UIManager` an `onEnterEdit` callback (set by `Engine` to `() => this.pause()`) that `setMode('edit')` calls, and make `setMode` tidy up stale state: set `drawingStartNode`, `draggingNode`, `draggingControlPoint` to `null`, `renderer.hoveredEdges = null`, and call `map.dragging.enable()`. Call `setMode('edit')` once at the end of the `UIManager` constructor so the initial state is consistent (this also fixes double-click zoom at startup; BUG-05 covers the rest of that).
- **Decision (recommended, no need to ask Toast):** pausing on entering Edit mode plus resetting on the first change is better than disabling edit tools while running, because a Sim-mode user cannot see the edit tools anyway, and editing a road under live traffic has no meaningful result.
- **Files:** `src/graph.js`, `src/ui.js`, `src/engine.js`, test file
- **Done when:** Vitest: `graph.onChange fires for addNode, addEdge, removeEdge, removeNode and fromJSON` and `onChange does not fire when fromJSON throws`. Manual: load the sample map, Start, switch to Edit Mode: vehicles stop moving (paused). Delete a road: the vehicles disappear and the status line says the simulation was reset; switch to Simulation Mode and Start: no vehicle drives on the deleted road. Set a node to Traffic Light in Edit mode, switch to Simulation Mode: it shows coloured wedges immediately, not a grey dot.
- **Size:** S (tasks.json says S; with the hook and the callbacks it is a full S, watch it does not grow)
- **Suggested model:** sonnet
- **Depends on:** REPO-04
- **Notes / pitfalls:** `mousemove` during drag fires dozens of times a second: notify once on mouseup. The hook is reused by UX-01 (history), UX-02 (autosave) and UX-14 (unsaved warning), so keep its name and signature simple.

### BUG-05 Drag no longer sticks; double-click zoom off at start
- **What to change:**
  1. Stuck drag (`ui.js:148-202`): make one `endDrag()` method (clears `draggingNode` and `draggingControlPoint`, calls `map.dragging.enable()`, and calls `graph.notifyChanged()` if BUG-04 exists). Call it from the map `mouseup`, from `window.addEventListener('mouseup', ...)` and from `window.addEventListener('blur', ...)`. In `mousemove`, if a drag is active and `(e.originalEvent.buttons & 1) === 0`, call `endDrag()` and return.
  2. Double-click: initialise the map with `doubleClickZoom: false` in `map.js:13` (so it is off at startup, in Draw mode and in Edit mode) and keep `setMode('sim')` enabling it. In Draw mode a double-click fires two `click` events, which creates two nodes on top of each other with a road between them (`ui.js:289-297`). In `handleMapClick`, ignore a click when it is within 5 px and 300 ms of the previous click in Draw mode (store `lastClickPixel` and `lastClickTime`).
  3. Remove `L.DomEvent.stopPropagation(e)` at `ui.js:206`: it is applied to a Leaflet event object, so it does nothing.
  4. Clear `renderer.hoveredEdges` in `clearSelection()` and at the start of `renderPhaseInputs()` so the cyan highlight cannot stick when a phase row is removed while hovered.
  5. `selectNode` (`ui.js:311-312`): if `node.type` is not one of the four allowed values, show `none` in the dropdown.
- **Files:** `src/ui.js`, `src/map.js`
- **Done when:** UI-only, manual checks (no unit test possible without a DOM). (a) Stuck drag: Select tool, press the mouse on a node, move the cursor off the map onto the left panel and release there, then move the cursor back over the map with no button held: the node must NOT follow the cursor, and dragging the map background must work. Do the same by pressing on a node and Alt-Tabbing away before releasing. (b) Fresh page load, do not click any button, double-click the map: the map does not zoom. (c) Draw Road tool, double-click on empty ground: exactly one node is created, not two. (d) Switch to Simulation Mode and double-click the map: it zooms. (e) Select a traffic-light node, hover a phase row (a cyan highlight appears on the roads), then press Esc: the node is deselected and the cyan highlight is gone.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Notes / pitfalls:** UX-05 later replaces mouse events with Pointer Events, so keep this a small patch. If BUG-04 has not landed yet, skip the `notifyChanged()` call.

### BUG-06 Safer delete (focus check and confirm)
- **What to change:** In the key handler (`ui.js:115-142`) change the guard to `if (e.target.closest('input, select, textarea, button, [contenteditable]')) return;` for the Delete and Backspace branch (Escape keeps working everywhere in Edit mode), and also return when the Help modal is open (`!this.readmeModal.classList.contains('hidden')`). Make the three duplicated delete blocks (button handlers at 89-111 and the key branch at 127-141) call one `deleteSelection()` method. In it: if a node is selected and it has connected roads, or if a two-way road is selected, ask `confirm('Delete this ...? This cannot be undone.')`; an unconnected node or a one-way road deletes without a prompt. Also call `e.preventDefault()` on Backspace when it deletes, so the browser does not navigate back in old browsers. Add a code comment that the `confirm` goes away once UX-01 (undo) lands.
- **Files:** `src/ui.js`
- **Done when:** UI-only, manual. Select a node, change its name in the field, click "Update Node" (the button now has focus), press Backspace: nothing is deleted. Click the map to focus it, press Delete on a selected node that has roads: a confirm appears, Cancel keeps it. Press Delete with the Help modal open: nothing is deleted.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Notes / pitfalls:** The key guard must not break typing in the Name field: Backspace inside an `input` must still erase characters.

### BUG-07 Two-way toggle and paired-road clean-up
- **What to change:**
  1. `Graph.removeEdge(edge)`: if `edge.pairedEdgeId`, look up the partner and set its `pairedEdgeId = null`. This also covers `removeNode`.
  2. New `Graph.pairEdges(a, b)`: checks that `a.startNode === b.endNode && a.endNode === b.startNode` and neither is paired with a third edge, sets both `pairedEdgeId`s, copies `a.controlPoints` reversed into `b.controlPoints` (deep copies of the `{lat,lng}` objects, not shared references), copies `a.speedLimit` to `b`, and returns `true`/`false`.
  3. `updateSelectedEdge` (`ui.js:425-433`): when the user picks Two-Way and `addEdge` returns `null`, find the existing reverse edge (`selectedEdge.endNode.edges.find(e => e.endNode === selectedEdge.startNode)`) and call `pairEdges(selectedEdge, existing)`. If that fails, show a message and put the dropdown back to One-Way. The selected road's geometry wins.
  4. Draw mode (`ui.js:279-297`): when a new road is drawn and the opposite road already exists unpaired, auto-pair them with `pairEdges`. (Hand-drawn opposite roads are otherwise unselectable as a pair: `findEdgeAt` returns only the first, `renderer.js:264-274`.) The existing opposite road keeps its curve; the new road takes the reversed control points of the old one.
  5. `selectEdge` already sets the dropdown from `pairedEdgeId`; keep that in sync after the changes above.
- **Files:** `src/graph.js`, `src/ui.js`, test file
- **Done when:** Vitest: `removeEdge clears the partner's pairedEdgeId`, `removeNode clears pairedEdgeId on surviving edges`, `pairEdges links two opposite edges and reverses control points`, `pairEdges refuses edges that are not opposite`, `pairEdges refuses an edge that is already paired`. Manual: Draw Road, draw A to B, then draw B to A (a second road). Select A to B: the dropdown reads Two-Way. Delete one of them with the Delete Road button: select the survivor, the dropdown reads One-Way. Draw A to B and B to A, un-pair by choosing One-Way and Update Road, then choose Two-Way and Update Road: it re-pairs (before the fix nothing happened and the status still said "updated").
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none (tests wait for REPO-04)
- **Notes / pitfalls:** Keep the existing `addEdge` rule (no duplicate in the same direction). `pairedEdgeId` is exported in the file, so BUG-01's pairing validation must stay consistent with `pairEdges`.

### BUG-08 Phase timings keyed by approach, not position
- **What to change:** Today `node.phaseTimings` is an array indexed by the position of a phase group, and the group order depends on the order of `graph.edges`. Change the data so each incoming road keeps its own green time:
  1. New shape: `node.phaseTimings` becomes an object `{ [incomingEdgeId]: seconds }`. A phase's green time is the value of the first edge (lowest angle) in that group, defaulting to 15 when absent. When the user types a time for a phase in the UI, write it to every edge in that group.
  2. Make the order of phases deterministic: in `groupEdgesIntoPhases` (`trafficLights.js:131`) sort `edgeAngles` by angle ascending (ties by edge id) before grouping, then sort the resulting phases by the smallest angle among their edges.
  3. `TrafficLightController.getGreenTimeForCurrentPhase` (`trafficLights.js:69-74`) reads the new shape. `renderPhaseInputs` (`ui.js:336-373`) reads and writes it; `updateSelectedNode` (`ui.js:381-387`) writes it.
  4. `Graph.removeEdge` deletes the removed edge's id from `startNode`'s and `endNode`'s `phaseTimings`.
  5. File format: write `version: 2` and the object form in `toJSON`. In `fromJSON`, if a node's `phaseTimings` is an array (version 1 or legacy), convert it once after the edges have been built: group the node's incoming edges with `groupEdgesIntoPhases` and assign `array[i] ?? 15` to every edge in group `i`. Both `traffic_map.json` (timings 5, 10, 15, 15 on `node_1`) and files exported before this change must still load with their timings on the right approaches. Update BUG-01's validation to accept both shapes, with values clamped 5..120.
  6. `node.phaseTimings` default for a new node is `{}`.
- **Files:** `src/trafficLights.js`, `src/graph.js`, `src/ui.js`, test file
- **Done when:** Vitest: `phase timing stays with its road when another road is added` (build a 4-way junction, set the north road to 30 s, add a fifth road, the north phase still reads 30); `phases are in a stable order whatever order edges were created`; `legacy array timings are converted onto the matching groups on import` (use the real `traffic_map.json` content as a fixture); `removing a road removes its timing entry`; `export then import keeps timings`. Manual: sample map, select the traffic light `Intersection 1`, note the three phase times, add a road into it, the original approaches keep their times.
- **Size:** M (tasks.json says S; the file migration and sorting make it an M)
- **Suggested model:** sonnet
- **Depends on:** REPO-04
- **Notes / pitfalls:** CORE-10 (signal plans) builds on this shape, so keep it simple and documented in a comment above `Node`. Do this before BUG-10, which edits the angle code in the same function.

### BUG-09 Clamp the frame time (stopgap)
- **What to change:** This is a stopgap until CORE-02 replaces the loop with a fixed time step. In a new tiny module `src/loopTiming.js` export `clampFrameDelta(rawMs, maxMs = 100)` returning `0` for a negative or non-finite input, otherwise `Math.min(rawMs, maxMs)`. In `engine.js:65-67` use it: `const deltaTime = clampFrameDelta(timestamp - this.lastTime)`. Also set `this.lastTime` in the constructor from `performance.now()` so the first frame is not `timestamp - 0`. Add a comment: "Stopgap, replaced by the fixed step in CORE-02".
- **Files:** `src/loopTiming.js` (new), `src/engine.js`, test file
- **Done when:** Vitest: `clampFrameDelta passes small values through`, `caps a 30 second gap at 100 ms`, `returns 0 for negative or NaN`. Manual: Start the sample map, switch to another browser tab for 30 seconds, come back: vehicles continue from where they were with no teleporting through queues, and the traffic lights have not jumped several phases.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none (the test waits for REPO-04)
- **Notes / pitfalls:** Journey times and the per-minute throughput still use `performance.now()` (wall clock, `physics.js:97,142,217`), so a hidden tab still distorts the dashboard. That is CORE-02 and CORE-11, do not fix it here. On a very slow device (under 10 frames per second) the sim runs in slow motion; that is accepted for the stopgap.

### BUG-10 Correct bearings and headings for latitude
- **What to change:** One degree of longitude is shorter than one degree of latitude (by `cos(latitude)`, about 17% at Cape Town). Add `export function bearingRadians(lat1, lng1, lat2, lng2)` in a new `src/geo.js`: `Math.atan2(lat2 - lat1, (lng2 - lng1) * Math.cos(((lat1 + lat2) / 2) * Math.PI / 180))`. Use it in `physics.js:72` and `84` (`heading`) and in `trafficLights.js:144-146` (`groupEdgesIntoPhases`). Because the map projection is conformal, this angle is also the on-screen angle, so `renderer.js:139` `ctx.rotate(-pos.heading)` stays correct; delete the two stale comments there (131-138). Move the haversine `getDistanceInMetres` into `geo.js` too and import it in `physics.js` (the same helper is needed for UX-04), but do not change its maths.
- **Files:** new `src/geo.js`, `src/physics.js`, `src/trafficLights.js`, `src/renderer.js` (comments only), test file
- **Done when:** Vitest: `bearingRadians for a true 45 degree ground bearing at -34 degrees latitude is pi/4` (use dLat = 0.001 and dLng = 0.001 / cos(34 degrees), assert within 1e-3 rad); `due east is 0, due north is pi/2`; `groupEdgesIntoPhases pairs two roads that are truly opposite in ground terms even though their raw lat/lng angles differ by more than 45 degrees` (construct a case where the raw angle test would fail and the corrected one passes). Manual: in the sample map, Start, zoom to level 18 on a diagonal road: the vehicle rectangles are parallel to the road line.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** BUG-08 (proposed change from "none": both edit `groupEdgesIntoPhases`, so do them one after the other), REPO-04 for tests
- **Notes / pitfalls:** The error is largest (about 5.6 degrees) for roads near 40 degrees from east or west; it is zero for due north-south and east-west roads. Vehicle size on screen (pixels versus metres) is a separate problem, handled in UX-04.

### BUG-11 Validate numeric fields (added)
- **What to change:** The review's item B7 had no task. `parseInt('')` gives `NaN`, and the `min`/`max` attributes are not enforced when the code reads `.value`. So `speedLimit` (`ui.js:421-422`), `inflowRate` (`ui.js:379`) and each phase time (`ui.js:385`) can become `NaN`, which is saved as `null` and then feeds the physics and the light timers. Add `readNumber(input, { min, max, fallback, integer = true })` in a new `src/ui/validate.js` (or `src/validate.js` if `src/ui/` does not exist yet): parse, return `fallback` when not finite, otherwise clamp to `[min, max]`. Use it in the three places with the limits already in `index.html` (speed 10..120, inflow 0..100, phase 5..120), with the object's current value as the fallback. After clamping, write the clamped value back into the input and, if it was changed, say so in `selectionDetails` ("Speed limit set to 120, the maximum").
- **Files:** `src/validate.js` (new), `src/ui.js`, test file
- **Done when:** Vitest: `readNumber returns the fallback for empty string and NaN`, `clamps below min and above max`, `rounds when integer is true`, `accepts a valid in-range value unchanged`. Manual: select a road, clear the speed limit field, click Update Road: the speed stays at its previous value (not NaN); type 500, click Update Road: it becomes 120 and the message says so. Select a Spawn/Exit node, type -5 in Inflow, Update Node: it becomes 0.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** REPO-04
- **Notes / pitfalls:** BUG-01 already clamps on import; use the same limits (put them in one exported constants object, for example `LIMITS`, and import it in both places).

### BUG-12 Pause and resume must not restart the traffic lights (added)
- **What to change:** `Engine.start()` (`engine.js:46-52`) calls `trafficLights.init(graph)` on every start from a stopped state, including after Pause. Reproduction: Start the sample map, wait about 20 seconds until the light changes phase, press Pause, then Start: the lights are back on phase 0 with a full timer. Fix: only call `init` when the controllers are stale. After BUG-03 and BUG-04, `init` already runs on reset and on every graph change, so `start()` should not call it at all, except as a safety net when `trafficLights.controllers.size === 0` and the graph has a traffic-light node.
- **Files:** `src/engine.js`
- **Done when:** Manual: sample map, Start, wait until the lights have changed phase, note which approach is green, Pause for 5 seconds, Start: the same approach is still green with the timer continuing (it does not restart at the first phase). Press Reset then Start: it does restart at the first phase.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** BUG-04
- **Notes / pitfalls:** `engine.js` cannot be imported in Vitest (it builds the whole app at module load), so this is a manual check until REPO-09 separates the core.

### BUG-13 Entry points deliver their full inflow rate (added)
- **What to change:** Found by the REPO-04 tests on 10 December 2026: a spawn/exit node set to 60 veh/min lets in **6 vehicles in 10 s, not 10** (about 36 veh/min). Two causes, both in the spawn block of `PhysicsEngine.update` (`src/physics.js`, around lines 120-146; find it by `spawnTimers`):
  1. A new vehicle enters at a fixed `Math.min(5, vehicle.v0)` m/s, so a second later it has covered about 6 m and is still inside the 8 m clearance the next spawn needs.
  2. When the entry is blocked, `timer = spawnIntervalMs; // Max out` throws the waiting time away, so every blocked spawn lowers the rate for good.
  This is a small stopgap on the current code. CORE-04 replaces this whole block with Poisson trip demand and per-origin queues, so build the same idea here, in the shape CORE-04 can keep:
  - Keep a per-node backlog: `this.entryQueues = new Map()` (node id to the number of vehicles waiting to enter). Each time the timer passes the interval, add one to the backlog and subtract the interval (keep the remainder, as the unblocked path already does). Release one vehicle per step while the backlog is above 0 and the entry has room. Do not drop the waiting vehicles, and do not release more than one per step per edge.
  - Enter at a speed that suits the gap, not a fixed 5 m/s: the speed limit `v0` when the nearest vehicle on the entry edge is more than about 30 m ahead (or there is none), otherwise that vehicle's current speed. Keep the 8 m clearance check.
  - Add `getVehiclesWaitingToEnter()` (the sum of the backlogs) and show it on the dashboard as "Waiting to enter". Clear `entryQueues` wherever `spawnTimers` is cleared today (and in BUG-03's `PhysicsEngine.reset()` if it has landed).
- **Files:** `src/physics.js`, `src/ui.js` (one dashboard row), `index.html` (the row's markup), `tests/spawning.test.js`, `tests/__snapshots__/golden.test.js.snap`
- **Done when:** Vitest: the `it.fails('at 60 per minute, spawns 10 vehicles in 10 s (the nominal rate)')` test in `tests/spawning.test.js` becomes a plain `it` and passes (10 plus or minus 1, from an empty road); the pinned "6 vehicles" test is removed; a new test blocks the entry with a stopped vehicle at 30 veh/min and asserts `getVehiclesWaitingToEnter()` builds up during the block (about one per 2 s) and drops back to 0 within 10 s after the blocker is removed, with no two vehicles closer than 4.5 m on the entry edge at any step. The golden snapshot changes (more vehicles enter): update it with `npx vitest -u` and say `golden: entries now deliver their full rate (BUG-13)` in the commit message. Manual: in `npm run dev` with the Browser pane visible, one straight 60 km/h road with a 30 veh/min entry and an exit at the far end: after a minute the dashboard's inflow reads about 30 veh/min and "Waiting to enter" stays at 0 or 1.
  *Corrected on 10 December 2026:* this originally asked for 60 veh/min in the blocked-entry and manual checks. That is more than one lane can carry: with the model's car following (2 m standstill gap, 1.2 s headway, 4.5 m cars) a 60 km/h lane takes about 38 veh/min at most, so a 60 veh/min backlog never clears.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** REPO-04
- **Notes / pitfalls:** Above a lane's capacity (about 38 veh/min on a 60 km/h road with today's car-following settings) the road physically cannot take the demand, and the backlog grows without limit. That is correct behaviour (it is what "waiting to enter" is for), but cap the release so it never stacks vehicles. The "Waiting to enter" number and the backlog idea carry over to CORE-04 and CORE-11, so keep the names. Do not change `inflowRate` units here; CORE-04 moves demand to veh/h.

---

### BUG-14 Idle progress bars, a smaller first download and faster slow tests (added)
- **What to change:** Found in browser testing on 11 December 2026. Idle progress bars showed because 17 CSS rules each overrode `[hidden]`; the analysis panels made the first download large; two tests took several seconds each. Use one global `[hidden] { display: none !important; }` rule, load the Compare, Signal timings, Green waves and Calibration panels once the page is idle, and make the banned-turns and MOBIL one-hour tests cheaper.
- **Files:** `index.css`, `src/app/ui.ts`, the panel modules, `package.json` (`sideEffects`), the two tests
- **Done when:** no progress bar shows while idle; the main chunk is under 500 kB with no build warning; the panels still work in a production build.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-15 Simulation tests time out when the machine is busy (added)
- **What to change:** Found on 11 December 2026. Deterministic simulation tests that take 2 to 6 s alone went past the 20 s per-test timeout when several suites ran at once; no assertion failed. Raise the timeout to 60 s as a hang guard. Every simulation test runs on simulated time, so a longer timeout cannot hide a wrong result.
- **Files:** `vitest.config.ts`
- **Done when:** the full suite passes with other suites running at the same time.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none

### BUG-16 The featured Kenilworth example is far over capacity (added)
- **What to change:** From `docs/decisions.md`, 12 December 2026. The one-light T-junction asked for 7,200 veh/h against short greens, so the queue to enter grew without end. Scale its trips to about 10% so it runs without gridlock, and describe it honestly as a simple T-junction near Murray Road and Main Road.
- **Files:** `scripts/make-examples.mjs`, `public/examples/kenilworth.json`, `public/examples/index.json`, `public/help.md`
- **Done when:** seeds 1 to 8 run without gridlock; the generator reproduces the files exactly.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-17 Stops per car counted the warm-up, and stale text (added)
- **What to change:** From the DOC-03 and DOC-04 reviews, 12 December 2026. Stops per car included stops made during the warm-up, unlike every other figure. The footer showed a fixed April date. Several comments, two `it.todo` tests and `AGENTS.md` described old behaviour. Count stops only while measuring, write the version and build date into the footer at build time, and fix the stale text.
- **Files:** `src/sim/metrics.ts`, `src/sim/vehicle.ts`, `src/app/footer.ts`, `vite.config.ts`, `index.html`, comments in `src/sim`, `AGENTS.md`
- **Done when:** a test with one stop before and one after the warm-up reports 1; the footer reads "Version 0.5.0, built <date>"; the golden snapshot is unchanged.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-18 Opening a map file kept the old map's view and run number (added)
- **What to change:** Found by the DOC-02 quick-start test on 12 December 2026. Loading an example, importing a file or opening a shared link left the map where it was and kept the old run number, because `ScenarioController.loadProjectText` reused the scenario-switching path. A loaded file now brings its own view and run number; undo and redo keep the user's.
- **Files:** `src/app/scenarios.ts`, `tests/app/scenarios.test.ts`
- **Done when:** a test that loads a file with its own view and seed fails before the fix and passes after; loading examples one after another frames each one.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-19 Examples opened at a fixed spot instead of fitting the screen (added)
- **What to change:** Found while checking UX-11 on 12 December 2026. The generated examples saved a view at their first junction at zoom 17, so the 1.5 km Corridor example opened off to the right, and on a phone most examples were partly hidden. Save no view in the examples, so the app fits the network's bounds on any screen.
- **Files:** `scripts/make-examples.mjs`, `public/examples/*.json`, `tests/app/examples.test.ts`
- **Done when:** every example opens with its whole network in view at 1280x800 and at 375x812 (above the bottom sheet).
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** BUG-18

### BUG-20 Tiny differences were called better or worse (added)
- **What to change:** Found by the DOC-06 worked example on 12 December 2026: Compare showed a 0.0 s difference (truly -0.0002 s) as "Better", because paired runs are so tight that the 95% range clears zero for any size of difference and `verdictFor` had no minimum. Require the mean difference to be at least the larger of a floor and 1% of the base (0.5 s, 0.05 stops, 1 veh/h, 0.5 cars), and never give a verdict to a difference that rounds to zero on screen.
- **Files:** `src/sim/stats.ts`, `src/sim/compare.ts`, `tests/sim/stats.test.ts`, docs pages 07, 09, 11 and 31
- **Done when:** the BUG-20 case reads "No clear difference"; a clear 5 s change still reads Better or Worse; the optimiser keeps a plan only for a gain of at least 0.5 s or 1%.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-21 Calibration messages: rejected rows and a Fit demand warning (added)
- **What to change:** Found while writing DOC-17 on 12 December 2026. The observations summary counted only rows rejected while reading the file, so it could say "3 rows were rejected" above a list of 4, and it counted later-rejected rows as read. Fit demand could match the counts while making queues and journey times much worse, with no warning. Count rejected rows from both stages once, count only used rows as read, and warn after Fit demand when a queue or travel time ends a whole tolerance further out.
- **Files:** `src/app/ui/calibrationText.ts`, `src/app/ui/calibrationPanel.ts`, `src/sim/calibrate.ts`, tests, `docs/user/28-calibration.md`
- **Done when:** a CSV with both kinds of rejection reports the right count; the warning shows only when Fit demand makes queues or journey times clearly worse.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-22 Import preview counted junctions two ways (added)
- **What to change:** Found by DOC-21 on 12 December 2026. The OpenStreetMap import summary left out dead ends while the "If you add them" line counted them (21 against 25 on a Kenilworth import). Count every non-boundary point in both and say so.
- **Files:** `src/osm/index.ts`, `src/app/osmImport.ts`, `src/app/osmMerge.ts`, tests, page 14
- **Done when:** both lines count the same thing and say "(counting bends and dead ends)"; on an empty map they match.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-23 Discharge tool gave NaN on a short green (added)
- **What to change:** Found by DOC-16 on 12 December 2026. `measureDischarge` used a green only if more than 5 cars crossed; a 15 s green passes exactly 5, so the mean was 0/0. Count from 5 crossings, pool the gaps, and say plainly when a green is too short.
- **Files:** `src/sim/discharge.ts`, `src/app/ui/calibrationText.ts`, `src/app/ui/calibrationPanel.ts`, tests, pages 28 and 40
- **Done when:** no green length shows NaN; a 15 s green measures; a 10 s green says it is too short and asks for at least 15 s.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-24 Suggest offsets came out short (added)
- **What to change:** Found by DOC-16 on 12 December 2026. Offsets used free-flow travel time, so on the Corridor waves were 6 to 8 s short of the best (1.49 stops per through car against 1.01). Allow for start-up loss and acceleration.
- **Files:** `src/sim/coordination.ts`, tests, pages 15 and 40
- **Done when:** on the Corridor the suggestion is within 0.1 stops per through car of the best found, and the speed percentage still works.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-25 Export Map ignored the map name (added)
- **What to change:** Found by DOC-20 on 12 December 2026. The "Map name for downloads and reports" box named the CSVs and the report but Export Map always saved `traffic_map.json`. Use the same name helper.
- **Files:** `src/app/export/meta.ts`, `src/app/io/mapFile.ts`, `src/app/ui.ts`, tests, pages 01, 06 and 17
- **Done when:** Export Map saves `traffic-sim-<name>.json`, or `traffic_map.json` when the box is empty.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-26 Optimiser said Better while side roads got much worse (added)
- **What to change:** Found by DOC-20 on 12 December 2026. The optimiser scores the average over all cars, so on the Corridor it tripled side-road delay and still said "Better", and it changed cycles under a green wave without saying so. Add warnings to the result; do not change the search.
- **Files:** `src/app/ui/optimiseText.ts`, `src/sim/optimise.ts` (result fields only), the optimiser panel, tests, pages 16 and 17
- **Done when:** the result names any approach that is clearly worse by Compare's verdict, and warns when a new cycle lands on a light with an offset or in a group.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-27 Optimiser message stayed after loading another map (added)
- **What to change:** Found by DOC-09 on 12 December 2026. The message under **Find better timings** (for example "No trips pass through these lights...") survives loading a different map: after loading the loop example the button was greyed out but the old message still showed. Clear the optimiser panel's message and result whenever the map is replaced (new, open, import, example, share link) or the light list changes.
- **Files:** the optimiser panel in `src/app/ui/`, tests, `docs/user/troubleshooting.md` if it mentions it
- **Done when:** loading any other map clears the message; a test covers it.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-28 Dashboard cut off the worst delay (added)
- **What to change:** Found by DOC-11 on 12 December 2026. The dashboard's Worst approach row was cut off with an ellipsis ("Light 3, from East (41..."), hiding the delay. Put the delay first and let the value wrap.
- **Files:** `src/app/ui/metricsText.ts`, `index.css`, tests, pages 03 to 05, `img/05-dashboard.webp`
- **Done when:** the row reads "40.9 s: Light 3, from East" and the delay is visible at 375 px and on the desktop.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-29 Two approaches from the same side had the same label (added)
- **What to change:** Found by ADV-08 on 12 December 2026. Approach labels were "<junction>, from <compass side>", so two roads into one junction from the same side (Rhodes Drive and Settlers Way at Hospital Bend) read the same in every figure. Add the road name, or a number, only when labels clash.
- **Files:** `src/sim/metrics.ts`, `src/app/ui/optimiseText.ts`, tests, page 05
- **Done when:** clashing approaches read "Light 2, from South (Rhodes Drive)" or "..., road 1"; unique labels, the golden snapshot and the bench digest are unchanged.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### BUG-30 Taxis stopping at speed can overlap the car ahead (added)
- **What to change:** Found by ADV-09 on 12 December 2026; it predates ADV-09. A minibus taxi hailed on an 80 km/h road changes into the kerb lane to reach its stop, and can end up overlapping a car in that lane (up to 15.7 m on a plain 4-lane 80 km/h road with the Cape Town mix, seeds 2 and 3, no merge involved). The needed lane change on a stop approach checks the new follower's braking but not the changer's own braking behind the vehicle it lands behind, which may be a taxi dwelling at the stop (`evaluateLaneChange` in `src/sim/mobil.ts`; `requiredLanes` in `src/sim/physics.ts` returns only the kerb lane on the approach). Make the changer check its own safe braking too, and if it cannot get in, slow down and wait for a gap or miss the stop, as a car misses a turn.
- **Files:** `src/sim/mobil.ts`, `src/sim/physics.ts`, tests (a regression test for the 4-lane 80 km/h case), `docs/user/10-limits-and-known-issues.md`
- **Done when:** no overlap in that case over 10 seeds; the overlap check runs in a test; maps without stops give the same results (bench digest unchanged, or changed deliberately with the reason in the PR); the limits page no longer lists it.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** ADV-09

### BUG-31 A lane change just after a road join misses the follower behind the join (added)
- **What to change:** Found by BUG-30 on 12 December 2026. When a long multi-lane road is drawn as several pieces, a vehicle of any type that changes lane just after a join does not see the follower that is still on the previous piece, because `neighboursIn` in `src/sim/mobil.ts` only looks at the vehicle's own road. Most overlaps are under 1 m, the worst about 7 m with the Cape Town mix and 3.7 m with cars only. Make the lane-change check look back across the join into the lane that feeds the target lane (`connectedLane`), as `findLeader` already looks ahead across joins. ADV-10 added this check (`followerBefore` in `src/sim/physics.ts`) on roads that start where lanes end or roads merge; extend it to every join. ADV-10 measured on seeds 1 to 3 that plain 3 lanes would go from about 5,375 to 5,626 veh/h, so every multi-lane map changes and the guide's figures need rechecking.
- **Files:** `src/sim/mobil.ts`, `src/sim/following.ts` (if a shared helper fits), tests, `docs/user/10-limits-and-known-issues.md`
- **Done when:** the BUG-30 overlap test, run on the same road drawn as three or more pieces, shows no overlap over 10 seeds; single-lane maps are unchanged (bench digest); the limits page no longer lists it.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** BUG-30

## Tasks from the list that I checked
- All ten tasks BUG-01 to BUG-10 are real and still needed. Two changes to the list: BUG-08 is an M, not an S, and BUG-10 should depend on BUG-08.
- Two review items are deliberately not here because other tasks own them: vehicle size in metres (UX-04) and the render loop doing a full redraw every frame (UX-03).
