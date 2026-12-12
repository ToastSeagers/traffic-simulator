# 05: Editor and interface

**Goal**
Make the editor safe, pleasant and understandable: undo, autosave, a sharp and fast canvas, roads and vehicles that look right at every zoom level, a first-visit welcome with example maps, a consistent set of keyboard shortcuts, accessibility, and a layout that works on tablets and phones.

**Why it matters**
The simulator's job is to let someone try "what if?" on a real intersection. Today a slip deletes the map, a refresh loses it, there is no hint on how to start, touch screens do not work, and keyboard users cannot use the map at all. A tool that feels fragile will not be trusted with the numbers it produces.

**Current state** (verified against commit `6bd969f`)
- Stack: Vite 5, vanilla ES modules, Leaflet 1.9.4 loaded from unpkg (REPO-06 moves it to npm), a `<canvas id="simulation-canvas">` laid over the map with `pointer-events: none` (`index.css:237-245`). Leaflet handles all mouse input; `ui.js` listens to Leaflet `mousedown`, `mousemove`, `mouseup`, `dblclick` and `click`.
- `src/ui.js` is one 514-line class doing DOM lookups (22-60), mode state, map input (145-226), the property forms (306-452), file I/O (454-483) and a hand-written markdown renderer for the Help modal (485-509). Selection is stored twice (`UIManager.selectedNode/Edge` and `Renderer.selectedNode/Edge`, synced by hand at `ui.js:288,296,302,412`).
- Existing keyboard shortcuts: only `Escape` (clears selection and stops drawing, Edit mode only, `ui.js:118-123`) and `Delete`/`Backspace` (deletes the selection, Edit mode only, `ui.js:127-141`). When the map has keyboard focus, Leaflet itself adds arrow keys to pan and `+`/`-` to zoom. Mouse: double-click a selected road adds a control point (`ui.js:204-225`); in Simulation mode double-click zooms the map.
- No undo, no autosave, no `beforeunload` handler. Refresh loses the map. Export always downloads `traffic_map.json` (`ui.js:460`).
- `renderer.js:30-34` sets `canvas.width/height` from the container with no `devicePixelRatio` handling. `engine.js:65-79` calls `renderer.draw()` on every animation frame forever, and `ui.js:178,192` and `engine.js:22,27` add more draws. `engine.js:81-93` writes five `innerText` values every frame while running.
- `renderer.js:123-145` draws vehicles with `vehicle.length` (4.5, metres) used as pixels and a fixed 2 px half-width: about 4.5 px long at every zoom. Two-way roads draw both directions on the same line, with two arrowheads at the same spot (`renderer.js:147-185`).
- "Curves" are polylines through control points in both renderer and physics (`renderer.js:158-162`, `physics.js:41-44,56`). There is no way to remove a control point.
- `index.css` has no `@media` rule. `#ui-panel` is a fixed 350 px (`index.css:33`) in a fixed row, so a phone shows a sliver of map. `zoomControl: false` (`map.js:14`) removes the +/- buttons.
- Contrast (measured): white text on the accent green `#4CAF50` is about 2.8:1, on `#2196F3` about 3.1:1, on `#f44336` about 3.7:1; all fail WCAG AA (4.5:1). The Help modal (`index.html:131-139`) uses a `<span>` as its close button, with no `role="dialog"`, no focus trap, no Escape handler. Inputs use `outline: none` (`index.css:159-164`). Toggle buttons use only a CSS class.
- The repo root holds `traffic_map.json` (4 nodes, 6 edges: one traffic light, three spawn/exit points, three pairs of two-way roads, `nodeCounter` 5, `edgeCounter` 8) and `test.json` (2 nodes, 1 edge). The default map view is Kenilworth (`map.js:5-9`, -33.9958, 18.4750, zoom 16).
- Tile layer `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` with attribution text `'© OpenStreetMap'` and no link (`map.js:18-21`).
- Review claims I checked and adjusted: double-click zoom is on at startup (true, fixed by BUG-04/BUG-05). The vehicle heading error is about 5.6 degrees at most, not 5 to 10 (BUG-10). Everything else in the review's UI section matched the code.

**Order and dependencies**
UX tasks come after or alongside the core rework (CORE tasks). Because REPO-09 splits the core from the UI, tasks that restructure `ui.js` (UX-01, UX-05, UX-10, UX-16, UX-17) should wait for it and for UX-10 where listed. UX-03, UX-06 and UX-12 touch separate files and can start now. Do UX-10 before UX-13, UX-16 and UX-17 so they land in clean modules.

**Decisions needed from Toast**
| # | Decision | Recommended | Where |
|---|---|---|---|
| 1 | What phones do: edit roads, or only view and run | View and run on phones, full editing on tablets and desktops | UX-05 |
| 2 | The visual direction | Option C below (hybrid) | UX-11 |
| 3 | Leaving the page: warn always, or only when autosave is not protecting the map | Warn only when the map would be lost | UX-14 |

---

## Tasks

### UX-01 Undo and redo
- **Decision (recommended): whole-map snapshots, not a command pattern.** A map here is a few hundred nodes at most, and `graph.toJSON()` is a string of tens of kilobytes. Storing one JSON string per user action costs at most a few megabytes for 100 steps. A command pattern needs an inverse for every edit (add/remove node, edge, pairing, drag, property edits, import), and each missed inverse is a bug; snapshots reuse the validated loader from BUG-01 and cannot get out of step. Revisit only if maps grow past about 5000 nodes.
- **What to change:**
  1. New `src/history.js`: `class History { constructor(limit = 100); reset(initialJson); commit(json); undo(); redo(); canUndo; canRedo }`. It keeps `states: string[]` and an index. `commit` ignores a state identical to the current one, truncates the redo tail, appends, and drops the oldest state beyond `limit`. `undo()` and `redo()` return the JSON to restore (or `null`).
  2. Commit a snapshot once per completed user action: after node add, road add, delete, node drag end and control-point drag end (on mouseup, never on mousemove), control-point insert, control-point remove (UX-08), "Update Node", "Update Road", import, load example (UX-07). Use the `graph.onChange` hook from BUG-04, but debounce so a drag that fires many changes commits once on mouseup (keep a `suspendHistory` flag while dragging).
  3. Restore through the validated loader: `graph.fromJSON(json)` (BUG-01), then `clearSelection()`, `requestRedraw()`. The hook from BUG-04 resets the simulation, which is correct (the map changed). Undo does not touch the running simulation otherwise. Restoring must not itself commit a new snapshot (guard with a flag).
  4. Buttons "Undo" and "Redo" at the top of the Edit tools section (`aria-label`s, disabled when impossible, `title` showing the shortcut) and keys `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y` (use `Cmd` on macOS: test `e.ctrlKey || e.metaKey`). Do not intercept them while focus is in an `input` or `textarea` (the browser undoes text there).
  5. With undo in place, remove the `confirm()` that BUG-06 adds to delete, and the import `confirm()` from BUG-01 (the user can undo an import).
- **Files:** `src/history.js` (new), `src/ui.js` (or the modules from UX-10), `index.html`, `index.css`, `src/history.test.js`
- **Done when:** Vitest: `undo returns the previous state`, `redo returns the undone state`, `commit after undo discards the redo tail`, `identical consecutive commits are ignored`, `drops the oldest state beyond the limit`, `canUndo is false at the start`. Manual: draw three nodes joined by two roads, press Ctrl+Z three times (each press removes the last road or node), Ctrl+Shift+Z three times restores them; drag a node across the map and press Ctrl+Z once: it jumps back (one step per drag, not per pixel); delete a node with roads, Ctrl+Z restores the node and its roads, including two-way pairing; import a map, Ctrl+Z returns the previous map.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** REPO-09
- **Notes / pitfalls:** Persisted snapshots must stay valid when the file format changes (BUG-08 adds `version: 2`), so keep history in memory only, not in `localStorage`. Selection is not part of history.

### UX-02 Autosave in the browser
- **What to change:** New `src/autosave.js`. Key `trafficSim.autosave.v1` in `localStorage`, value `JSON.stringify({ savedAt: ISO string, map: <graph.toJSON() string>, view: { lat, lng, zoom } })`. Save 500 ms after the last `graph.onChange` (debounce) and on map `moveend`/`zoomend` (view only, debounce 1 s). On startup, if a saved entry exists and loads through `graph.fromJSON` (BUG-01) without a hard error, restore it and show a dismissible notice: "Restored your map from <date and time>. [Start fresh]" ("Start fresh" clears the graph and removes the entry). If the entry fails to load, remove it and start empty. Wrap every `localStorage` call in `try/catch` (private mode, quota, disabled storage): on failure show one notice "Autosave is off in this browser" and carry on; keep a boolean `autosave.ok` for UX-14. Listen to the `storage` event: if another tab writes the key, show "This map was changed in another tab. [Reload it]" rather than silently overwriting. Do not save an empty map over a non-empty saved one until the user has made a change after "Start fresh". Include the map `view` in exported files as an optional top-level field `view` (ignored when absent), so an example map or exported file reopens at the same place; the BUG-01 loader must accept and clamp it.
- **Files:** `src/autosave.js` (new), `src/graph.js` (loader accepts `view`), `src/map.js` (`getView()`, `setView()`), `src/ui.js` or its modules, `index.html`/`index.css` (notice area), test file for the pure parts
- **Done when:** Vitest (with a fake `localStorage` object passed in): `saves after the debounce`, `restores a valid entry`, `discards a corrupt entry`, `survives a storage that throws`. Manual: draw a few roads, refresh the page: the map and view come back with the notice; click "Start fresh": the map clears and a refresh stays empty; open the page in a second tab, change the map in tab 1, tab 2 shows the other-tab notice.
- **Size:** S (tasks.json: S; with the notice and cross-tab handling it is a full S)
- **Suggested model:** sonnet
- **Depends on:** BUG-01
- **Notes / pitfalls:** Autosave is not a substitute for export (storage can be cleared); the welcome screen and the Export button should still say so. Storage is per browser and per origin, so the example maps and the live site do not share it with `localhost`.

### UX-03 Sharp canvas on high-DPI screens; draw only when needed
- **What to change:**
  1. DPR: in `Renderer.resize()` (`renderer.js:30-34`) set `const dpr = window.devicePixelRatio || 1; canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';` and call `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` at the start of every `draw()` (clearing with `clearRect(0, 0, cssW, cssH)`). Replace the `window` `resize` listener with a `ResizeObserver` on `#map-container` that resizes the canvas and calls `mapManager.map.invalidateSize()`. Also listen for DPR changes (`matchMedia('(resolution: ...dppx)')` or re-read the DPR in the observer; moving a window between screens changes it).
  2. Dirty-flag drawing: add `Renderer.requestRedraw()` which sets `needsRedraw = true` and, if no frame is pending, schedules one `requestAnimationFrame` that draws once. Replace every direct `renderer.draw()` outside the renderer (`ui.js` about 14 call sites, `engine.js:22,27,43,76`) with `requestRedraw()`. In `Engine.loop` draw every frame only while `isRunning`; otherwise only when a redraw was requested. Map `move`, `zoom`, `moveend` and `zoomend` request a redraw.
  3. Dashboard (review P5): update the five metrics at about 4 Hz (every 250 ms of wall time) and only when the text changed, using `textContent`, not `innerText`.
  4. Leaflet's animated zoom (review P7): check by eye at a real wheel zoom whether the overlay lags or jumps during the 250 ms zoom animation. If it does, set `zoomAnimation: false` in `map.js`; if it looks fine, leave it.
- **Files:** `src/renderer.js`, `src/engine.js`, `src/ui.js`, `src/map.js`
- **Done when:** Manual: in Chrome DevTools open the Rendering tab, tick "Paint flashing" and the performance monitor, leave the app idle in Edit mode for 10 seconds: no canvas repaints and CPU about zero (before: repaints at 60 Hz). Pan and zoom: the roads follow the map without lag. In device emulation set DPR to 2: the node circles and 4 px roads are crisp, not blurry; read `canvas.width` in the console: it is twice the CSS width. Resize the browser window and drag the panel width: the canvas always matches the map. Run the sample map in Sim mode: it animates smoothly.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** none
- **Notes / pitfalls:** Hit tests use `latLngToContainerPoint`, which is in CSS pixels, so they stay correct once the context has the DPR transform. The per-frame allocation work (cached pixel points, batched vehicles) belongs to CORE-12, not here.

### UX-04 Vehicles to scale; two-way roads side by side
- **What to change:**
  1. Scale: add `metresPerPixel(lat, zoom) = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom)` to `src/geo.js` (created in BUG-10; make it there if missing) and an `mapManager.pixelsPerMetre(lat)` helper using `map.getZoom()`. In `drawVehicle` (`renderer.js:123-145`) draw a rectangle `vehicle.length * ppm` long and `1.8 * ppm` wide, with a minimum of 5 by 3 px so cars are still visible when zoomed out. Draw the road width (`EDGE_WIDTH`) as `max(4, 3.5 * ppm)` px so a car fits inside it when zoomed in.
  2. Lanes: vehicles drive on the LEFT in South Africa. Give every road that has a reverse road (paired, or an unpaired opposite road) a lateral offset of half a lane (`1.75 * ppm` px, minimum 3 px) to the left of its direction of travel. In screen coordinates (y down), with direction `d = (dx, dy)` normalised, the left normal is `(dy, -dx)`. Offset each polyline vertex along the average of the two adjacent segment normals (a mitre, clamp the mitre length to avoid spikes on sharp bends). Apply the same offset to the road line, the arrowhead (one per direction, so two visible), the selection highlight, vehicles (offset the drawn position along the screen normal of the vehicle's heading), and to hit-testing (`findEdgeAt`, `findBestControlPointInsertion`), so each direction can be selected. Highlight both directions when a paired road is selected. One-way roads with no reverse road stay on the centre line.
  3. Share one helper `edgeScreenPoints(edge)` (returns the offset pixel polyline) between `drawEdge`, `drawHoveredEdge`, hit-testing and vehicle placement. This also removes the duplicated `[start, ...cps, end]` building at `renderer.js:151-156,191-195,265,280`.
- **Files:** `src/renderer.js`, `src/geo.js`, `src/map.js`
- **Done when:** Manual: load the sample map. Zoom to level 19: a car is visibly about 4.5 m long compared with the road width and the tiles' own cars; at zoom 14 cars are small but still visible. Two-way roads show two parallel lines with an arrowhead each, and traffic on the left-hand line of its direction of travel (check: going north, cars are on the western line). Select a two-way road: both lines highlight. Click each line: it selects (the dropdown reads Two-Way for both). One-way roads stay centred.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** UX-03
- **Notes / pitfalls:** The physics still treats a road as a single line; the offset is drawing only. Multi-lane roads come later (ADV-01) and will replace this offset with real lanes, so keep the offset in one function.

### UX-05 Touch support and phone layout
- **Decision for Toast (recommended): view and run on phones; edit on tablets and desktops.** Drawing roads precisely needs a pointer and screen space: on a 375 px wide phone with a panel, fingers cover the node being dragged, hit targets compete with map panning, and a fixed node radius of 8 px cannot be tapped reliably. What is realistic on a phone: open an example or an imported map, press Start, pan and pinch-zoom the map, read the dashboard, change a speed limit or a light timing from the panel. What is realistic on a tablet (768 px and wider, coarse pointer): everything, with larger hit targets. Alternative: allow phone editing behind an "Edit anyway" button. Mark this for Toast; the work below builds the tablet-ready editing either way and the phone view-and-run layout.
- **What to change:**
  1. Layout: below 700 px wide, make `#ui-panel` a bottom sheet (fixed to the bottom, about 45% of the height, with a drag handle or a "Panel" toggle button to collapse it to one row, `max-height: 80vh`, scrollable) and give `#map-container` the full screen. From 700 to 1000 px keep the side panel but at 300 px. Use `100dvh` instead of `100vh`, and add `<meta name="theme-color">`. On phones (width under 700 and `pointer: coarse`) hide the Draw tool and the edit forms behind "Edit tools need a larger screen. [Edit anyway]".
  2. Pointer Events: replace the Leaflet `mousedown`/`mousemove`/`mouseup` handlers (`ui.js:148-202`) with Pointer Events registered on `map.getContainer()` in the capture phase. Convert with `map.mouseEventToLatLng(e)`. On `pointerdown`, if the pointer hits a node or a control point of the selected road, call `e.stopPropagation()` (so Leaflet never starts a pan), `setPointerCapture(e.pointerId)` and start the drag; otherwise let Leaflet pan. Handle `pointerup`, `pointercancel` and `lostpointercapture` as drag end, which also removes the need for the BUG-05 `window` listeners. Set `touch-action: none` on the map container only while a drag is active. Pinch-zoom with two fingers must keep working (a second pointer cancels the drag).
  3. Hit radii: when `matchMedia('(pointer: coarse)').matches` use 22 px (node, control point) and 16 px (road) instead of 13/10/9 (`renderer.js:236,253,262`). Draw handles slightly larger on coarse pointers.
  4. Replace the double-click gesture for adding a curve point with an "Add curve point" button in the selected-road panel that inserts a point at the road's midpoint (UX-08 midpoint handles also work by tap). Replace `Delete`/`Backspace` with the existing Delete buttons (already present).
  5. Zoom buttons: see UX-12 (the Leaflet +/- control is needed on touch).
- **Files:** `index.css`, `index.html`, `src/ui.js` (or `ui/mapInput.js` after UX-10), `src/renderer.js`
- **Done when:** Manual, with Chrome DevTools device emulation (iPhone SE 375 by 667, iPad 768 by 1024, both with touch) and, if available, a real phone and tablet. Phone: the map fills the screen, the sheet opens and collapses, load an example, Start, pinch-zoom and pan work, the edit tools are replaced by the notice. Tablet: Draw Road by tapping, drag a node with one finger without the map panning, drag a control point, pan with one finger on empty ground, two-finger pinch zoom works, "Add curve point" works. Desktop mouse behaviour is unchanged (run the BUG-05 and BUG-06 checks again).
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** REPO-09
- **Needs Toast:** the phone decision above. (I suggest tasks.json flag this task as "needs owner".)
- **Notes / pitfalls:** Check the Leaflet docs for current behaviour of `L.Draggable` and touch events (https://leafletjs.com/reference.html) before relying on the capture-phase trick, and test on iOS Safari if at all possible: it handles `touch-action` and pointer capture slightly differently. Do not forget `README`/help text mentions of double-click.

### UX-06 Accessibility: contrast, dialog, labels, keyboard
- **What to change:**
  1. Contrast: fix the failing fills with CSS variables in `index.css`. Use a darker green for filled buttons with white text (about `#2e7d32`, 5.1:1), `#1565c0` for the Help button (5.7:1), `#c62828` for danger (5.6:1), or keep the light fills and switch to dark text. Verify every text/background pair with a contrast checker (target 4.5:1 for text, 3:1 for icons and borders). Move the inline `background-color:#2196F3` on the Help button (`index.html:30`) into a class. If UX-11 has already fixed a palette, use it and re-verify. Check the canvas colours too (yellow selection on OSM tiles is fine; the `#888` road on grey tiles is weak, see UX-11).
  2. Help dialog: replace the `<div class="modal">` with a native `<dialog id="readme-modal" aria-labelledby="...">` opened with `showModal()` (this gives the focus trap, the Escape key and inert background for free), a real `<button type="button" aria-label="Close">` for the close control, and return focus to the Help button on close. Clicking the backdrop still closes it.
  3. Toggle buttons (Edit/Simulation mode, Select/Draw) get `aria-pressed` kept in sync in `setMode`/`setEditSubMode`.
  4. The generated phase inputs (`ui.js:355-356`) get `<label for>` and matching `id`s, no inline styles.
  5. Focus: add a global `:focus-visible { outline: 2px solid <accent>; outline-offset: 2px; }` and stop removing the outline on inputs (`index.css:159-164`).
  6. Announcements: `selection-details` and the future status area (UX-09) get `role="status"` and `aria-live="polite"`.
  7. Skip nothing on the map for now, but give `#leaflet-map` `tabindex="0"` and an `aria-label` ("Map. Arrow keys pan, plus and minus zoom.") so keyboard users can reach Leaflet's built-in keys. The full keyboard route to nodes is covered by UX-16 (node and road list).
- **Files:** `index.html`, `index.css`, `src/ui.js`
- **Done when:** Manual: run Chrome Lighthouse (Accessibility) on the page: score 95 or more and no contrast failures. Tab through the whole panel: every control shows a visible focus ring, in a logical order. Open Help with the keyboard (Enter), Tab stays inside the dialog, Escape closes it and focus returns to the Help button. A screen reader (NVDA on Windows is free) announces "pressed" on the active mode button and reads the selection text when it changes.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none
- **Notes / pitfalls:** `<dialog>` is supported in all current browsers; check https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog if in doubt.

### UX-07 First-visit welcome and example maps
- **What to change:**
  1. Examples as files: create `public/examples/` with an `index.json` manifest (`[{ "file": "kenilworth.json", "title": "...", "description": "...", "teaches": "..." }]`) and these maps: `kenilworth.json` (the current `traffic_map.json`, moved with `git mv`, with `view` set to the existing default; REPO-01 tidies the root, use its result), `single-light.json` (a four-way crossing with a traffic light and a spawn/exit point on each arm, two-way roads, 60 km/h, 20 veh/min per arm), `t-junction.json` (a main road with a side road joining it from one side, light at the junction, so students see why a three-phase cycle wastes time), `loop.json` ("roundabout-ish": four nodes in a ring of one-way roads with a spawn/exit point on each outer arm; honest label: "no give-way rules yet, so this is a loop, not a real roundabout; CORE-06 will make it one"), and `merge.json` (two one-way roads joining into one; same honest label, "vehicles overlap at the merge until give-way rules arrive (CORE-06)"). Delete `test.json` (2 nodes, nothing to teach). Each file has an optional top-level `meta: { title, description }` and `view`, which the BUG-01 loader must accept and ignore if unknown.
  2. Generate the teaching maps with a small script `scripts/make-examples.js` that takes nodes in metres east and north of an anchor point and converts them to lat/lng, then writes JSON through `Graph.toJSON()`, so they are regenerable and reviewable (hand-typing coordinates is error-prone). Place all teaching maps at one open area near the Kenilworth default view so the tiles do not distract; open the map and pick the spot by eye. All must load through the BUG-01 loader without warnings.
  3. Welcome: a `<dialog>` shown on first visit only (`localStorage` key `trafficSim.welcomeSeen`, wrapped in try/catch) with the one-sentence purpose ("Draw roads on a real map, add traffic lights, and watch how traffic copes"), three buttons: "Open the Kenilworth example", "Choose an example" (opens the picker), "Start with a blank map", and a link to Help. Reopen it from the Help button area ("Show welcome"). If autosave (UX-02) restored a map, do not show the welcome.
  4. Example picker: an "Examples" `<select>` plus "Load" button in the file actions, built from `index.json` via `fetch('./examples/index.json')` (relative URL, so a sub-path deploy works). Loading goes through the validated loader, moves the map to the example's `view`, and (UX-01) is undoable.
  5. Empty-state hint: when the graph is empty, show an overlay on the map ("Click the map to place an intersection, then click again to add a road. Esc to stop.") and start with the Draw tool selected; remove the grey "Select nodes or roads..." text in that case.
- **Files:** `public/examples/*` (new), `scripts/make-examples.js` (new), `index.html`, `index.css`, `src/ui.js` (or new `src/ui/welcome.js`), `traffic_map.json` and `test.json` (moved/removed)
- **Done when:** Manual: clear `localStorage` and load the page: the welcome appears; "Open the Kenilworth example" loads it and the map moves to it; refresh: no welcome. The picker lists all five maps; each loads with no warnings and runs when started (vehicles spawn and leave). Vitest: `every example file passes Graph.fromJSON with zero warnings` (loop over `public/examples/*.json`).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** REPO-01
- **Notes / pitfalls:** The loop and merge maps will look wrong until CORE-06 lands; that is why their descriptions say so. Revisit them then (a follow-up for the CORE-06 agent: "update example descriptions"). WEB-02 needs the Kenilworth example for its screenshot.

### UX-08 Better curve editing
- **What to change:** (1) Remove a control point: double-click a control point of the selected road, or select it (click) and press Delete or use a "Remove point" button; keep paired roads in sync with the same index mapping used for insert (`ui.js:215-220`). (2) Midpoint handles: when a road is selected, draw a small "+" handle at the midpoint of every segment; dragging it inserts a control point at that spot and continues the drag, a click inserts at the midpoint. Hit radius per UX-05. (3) Show the selected control point larger. (4) Fix the insertion index doc: `findBestControlPointInsertion` returns the index of the nearest segment (`renderer.js:278-296`), which equals the splice index, keep that and add a test. Smooth curves are a separate task (UX-15).
- **Files:** `src/renderer.js`, `src/ui.js` (or `ui/mapInput.js`)
- **Done when:** Manual: select a road, add three control points by dragging midpoint handles, remove one by double-click, remove one with the button: the road follows. On a two-way road, remove a point: both directions change. Ctrl+Z restores (once UX-01 exists). Vitest for the pure helper: `findBestControlPointInsertion returns the nearest segment index` (move it to a pure function that takes pixel points).
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none
- **Notes / pitfalls:** Dragging must call the BUG-02 invalidate and the BUG-04 `notifyChanged`.

### UX-09 Messages instead of alerts; current-tool hints
- **What to change:** (1) Add `<div id="status" role="status" aria-live="polite" class="status">` under the tools and a function `showMessage(text, kind = 'info' | 'warning' | 'error', { timeoutMs })` that shows a line (auto-hide after 6 s except errors) and replace every `alert()` (only `ui.js:479`) and the ad hoc `selectionDetails` messages ("Node updated: ...", "Edge edge_3 updated.", `ui.js:389,449`) with it. Selection text should use human words ("Road from Intersection 1 to Intersection 2") not ids. (2) Per-tool hint text under the tool buttons that tells the whole truth: Select ("Click a node or road to edit it. Drag a node to move it. Double-click a selected road to add a curve point."), Draw ("Click empty ground to place a node. Click a node to start a road, then click another to finish. Esc stops.") with the shortcut keys (UX-13). (3) Simulation buttons show state: Start disabled while running, Pause disabled while paused or stopped, a small "Running" or "Paused" badge by the Simulation heading (`aria-live`). (4) Warn on Start: if the map has no spawn node with an inflow above 0, or no roads, `showMessage('No spawn points: set a node to Spawn/Exit Point with an inflow above 0, or the simulation will stay empty.', 'warning')`. (5) After a change to a node's type (dropdown), show "Not applied yet: press Update Node" until Update is pressed (full live-apply is UX-16).
- **Files:** `index.html`, `index.css`, `src/ui.js`, `src/engine.js`
- **Done when:** Manual: import `{"foo":1}`: the error appears in the status area, no browser alert. Press Start on a blank map: a warning appears. Start enables/disables the buttons correctly; the badge reads Running, Paused. A screen reader announces the messages.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Notes / pitfalls:** Keep message text plain and short, in South African English.

### UX-10 Split ui.js into panels; remove inline styles
- **What to change:** Split `src/ui.js` into modules with one job each, keeping behaviour unchanged (run all the BUG manual checks before and after): `src/ui/selection.js` (one `SelectionModel` holding `selectedNode`, `selectedEdge`, with `subscribe(fn)`; the renderer reads it instead of keeping its own copy, removing the hand syncing at `ui.js:288,296,302,412`), `src/ui/inspector.js` (the node and road forms and phase inputs), `src/ui/mapInput.js` (pointer handling, drag, hit tests, tool modes), `src/io/mapFile.js` (export, import, example loading, uses the BUG-01 loader), `src/ui/help.js` (dialog), `src/ui/status.js` (UX-09). `src/ui.js` remains a thin `UIManager` that wires them. Extract `deleteSelection()` and the "dismiss selection and redraw" sequence (about eight copies) into single methods. Remove all inline `style=` attributes (`index.html:24,29,30,36,45,77,106`, `ui.js:351,355-356,371,500`) into classes in `index.css`. Replace the hand-rolled markdown renderer (`ui.js:485-509`, unsafe `innerHTML`, fragile regexes) with static HTML: move the help text to `src/help.html` imported with Vite's `?raw` and injected once; keep `README.md` at the repo root for GitHub and delete `public/README.md` so the two cannot drift. Inject the footer version and date (`index.html:112`, hardcoded "v0.5 · 28 April 2026") from `package.json` via Vite's `define` or `import.meta.env`. `L` is imported from the `leaflet` package once REPO-06 has landed; if not, leave the global.
- **Files:** `src/ui.js` and the new modules above, `index.html`, `index.css`, `src/help.html`, `public/README.md` (removed), `src/renderer.js` (reads selection)
- **Done when:** `npm run build` succeeds; no `style=` attribute remains in `index.html` or in strings in `src/` (`grep -rn 'style=' index.html src` finds nothing); no file in `src/ui*` is longer than about 200 lines; every manual check from BUG-01, 05, 06 and 07 still passes; the Help dialog shows the same content with headings and lists.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** REPO-09
- **Notes / pitfalls:** Do this as pure refactoring in small commits; do not mix in new behaviour. Do UX-10 before UX-13, UX-16 and UX-17.

### UX-11 Visual refresh (decide the look)
- **Decision for Toast.** The look is a taste call, so this task starts with a choice. Three directions, all dark-capable, all built on the CSS variables already in `index.css:1-10`:
  | Direction | What it is | Pros | Cons |
  |---|---|---|---|
  | A. "Showman" (match seagers.co.za) | Deep navy panel, gold accent, red for danger/primary actions in light mode, Fraunces headings and DM Sans body, marquee-bulb details used sparingly | Clearly part of Toast's site, memorable, ties the project page and the tool together | Gold and red on a busy OSM map can fight the road overlay colours; decorative fonts cost load time and take care to keep readable at small panel sizes; more work to keep accessible (contrast of gold on navy is fine, gold on white is not) |
  | B. Clean map-tool look | Neutral grey or white panel like a GIS or transport planning tool, one blue accent, compact toolbar, icons with labels, the map taking the most room | Familiar to engineers and students, best readability of roads and tiles, least effort, easy to make accessible | Generic, no personality, looks like every other tool |
  | C. Hybrid (recommended) | Layout and density of B (neutral, compact, map first), with A's navy, gold and type used only for the header, primary buttons and accents, plus the Showman theme-toggle idea (dark default, light option) | Recognisably Toast's but the map stays the star; the colour swaps are just CSS variables, so it is low risk and reversible | Needs restraint, and a second look at the canvas colours so roads stay legible on both light and dark tiles |
- **What to change:** (1) First make the colours switchable: move the hardcoded colours in `index.css`, `index.html` and `renderer.js` (`#888888`, `#ffeb3b`, `#03a9f4`, `#ff5722`, `#00ffff`, the node and light colours) into CSS variables, and have the renderer read them with `getComputedStyle(document.documentElement)` once per theme change into a palette object. (2) Build the three directions as `data-theme="showman" | "tool" | "hybrid"` on `<html>` with a temporary switcher in the page footer, so Toast can click between them on the real app, light and dark. Do not design beyond tokens, type and spacing. (3) Take screenshots of each on the sample map in Edit and Simulation modes at desktop and tablet size and put them in the PR. (4) After Toast picks, delete the other two themes and the switcher, and keep a light/dark toggle if the chosen direction has one (persisted in `localStorage`, honouring `prefers-color-scheme`).
- **Files:** `index.css`, `index.html`, `src/renderer.js`, optionally `src/theme.js`
- **Done when:** Toast has chosen a direction in the PR review; after clean-up the app has one theme (plus the light/dark toggle if chosen); every text and control colour pair passes 4.5:1 (re-run the UX-06 Lighthouse check); roads, nodes, cars and light wedges are clearly visible on the OSM tiles in both modes.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** none (best after UX-06, so contrast is already fixed; and UX-10 for the inline styles)
- **Needs Toast:** pick A, B or C (I recommend C), and whether light mode is wanted.
- **Notes / pitfalls:** If fonts are added, self-host them (no extra third-party requests; the site is cookie-free by design) and use `font-display: swap`. The main site's tokens live in `personal-website/src/app/globals.css`; read them for exact colours rather than guessing.

### UX-12 Map tiles: current URL, attribution, offline notice
- **What to change:** In `map.js:18-21` use `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (no `{s}` subdomains), `maxZoom: 19`, and attribution `&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors`. Re-enable `zoomControl: true` positioned bottom-right (the current `zoomControl: false`, `map.js:14`, leaves touch users without +/- buttons). Listen for `tileerror` on the layer: after three errors within 10 seconds show "Map tiles could not load. Check your connection. The simulation still works." through UX-09's status area (or `selectionDetails` until it exists), and clear it on the next `tileload`. Also react to `window` `offline`/`online` events. Check the current OSM tile usage policy before changing: https://operations.osmfoundation.org/policies/tiles/ (attribution is required, heavy use is not allowed, a valid Referer is needed). If the site ever has many users, plan to move to a provider with an account or to self-hosted tiles; mention it in the PR, do not build it.
- **Files:** `src/map.js`, `index.css` (control position)
- **Done when:** Manual: tiles load from `tile.openstreetmap.org` (DevTools Network); the attribution links to the copyright page; +/- buttons work and do not overlap the panel; DevTools "Offline" mode, then pan to a new area: the notice appears; going back online and panning clears it.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** none
- **Notes / pitfalls:** Optional extras, not part of this task: "locate me" (geolocation permission prompt) and an address search (Nominatim has its own usage policy, https://operations.osmfoundation.org/policies/nominatim/); propose them to Toast only if wanted.

### UX-13 Keyboard shortcuts: one consistent set and a help panel (added)
- **What to change:** One table `SHORTCUTS = [{ keys, action, label, mode }]` in `src/ui/shortcuts.js` drives both the key handler and the help panel, so they cannot drift. Document the existing keys, then the proposed set below. Rules: ignore shortcuts while focus is in `input`, `select`, `textarea`, `[contenteditable]` or a `<button>` (for the Space key only), and while a dialog is open; never act on a key combination the browser or OS uses (leave `Ctrl+R`, `Ctrl+W`, `F5` alone); `?` opens the shortcut panel (a `<dialog>`).
  | Key | Action | Status |
  |---|---|---|
  | `Esc` | Clear selection, stop drawing | exists |
  | `Delete` / `Backspace` | Delete the selection (Edit mode) | exists (BUG-06 hardens it) |
  | Arrow keys, `+`, `-` | Pan and zoom, when the map has focus | exists (Leaflet) |
  | `V` | Select tool | new |
  | `D` | Draw Road tool | new |
  | `1` / `2` | Edit mode / Simulation mode | new |
  | `Space` | Start or pause the simulation (Simulation mode) | new |
  | `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y` | Undo, redo | new (UX-01) |
  | `Ctrl/Cmd+S` | Export the map (call `preventDefault` so the browser does not save the page) | new |
  | `Ctrl/Cmd+O` | Import a map | new |
  | `?` | Show this list | new |
  Reset has no single-key shortcut on purpose (it throws away a run). Show each shortcut in the button's `title`/tooltip and in the hint text (UX-09). Keep the list in Help too.
- **Files:** `src/ui/shortcuts.js` (new), `src/ui.js`, `index.html`, `index.css`
- **Done when:** Vitest: `a shortcut is ignored when focus is in an input` and `every table entry has a unique key and mode` (pure functions that take a fake event). Manual: with focus on the map, `D` switches to Draw, `V` to Select, `2` to Simulation mode, `Space` starts and pauses, `?` lists them all; typing "d" in the node Name field does not switch tool; `Ctrl+S` downloads the file and does not open the browser's save dialog.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** UX-10 (new task; undo keys are wired when UX-01 exists)
- **Notes / pitfalls:** Use `e.key` for letters and `e.code` for `Space`; remember `Cmd` on macOS.

### UX-14 Unsaved-changes warning when leaving the page (added)
- **Decision for Toast (recommended):** with autosave (UX-02) a refresh no longer loses work, so a warning on every exit would be noise. Recommend warning only when the map would really be lost: the map has changes since the last export or load AND autosave is not working (`autosave.ok === false`, or UX-02 is not built yet). The alternative is to warn whenever there are changes since the last export, which is safer but annoying.
- **What to change:** Keep `lastSavedJson` (set after a successful export, import, example load, and "Start fresh"; initial value is the empty map). `isDirty = graph.nodes.size > 0 && graph.toJSON() !== lastSavedJson` (cheap at this size). Add `window.addEventListener('beforeunload', (e) => { if (shouldWarn()) { e.preventDefault(); e.returnValue = ''; } })` (modern browsers show their own fixed text; the message cannot be customised). Show a small "Unsaved changes" marker next to the Export button while dirty, and clear it on export. Do not warn for an empty map or in the first second after load.
- **Files:** `src/ui.js` or `src/io/mapFile.js`, `index.html`, `index.css`
- **Done when:** Manual: draw a node, try to close or refresh the tab: the browser's "Leave site?" prompt appears (with the recommended rule, only while autosave is off or unbuilt; test by blocking storage in DevTools). Export the map, then close: no prompt, and the marker is gone. A blank map never prompts.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** BUG-01
- **Needs Toast:** the warn rule above.
- **Notes / pitfalls:** Browsers only show the prompt after the user has interacted with the page; that is expected.

### UX-15 Smooth curves: one path for drawing, hit-testing and physics (added)
- **What to change:** The review noted that "curves" are straight segments through the control points, which looks like a bent wire, not a bend. Add `Edge.getPath()` returning a cached polyline in lat/lng sampled from a Catmull-Rom spline through `[startNode, ...controlPoints, endNode]` (centripetal variant to avoid loops; sample every 2 to 3 m or at a fixed 8 points per segment), invalidated by the same hook as the length cache (BUG-02). Use `getPath()` in the renderer (draw, arrowhead, hit-test), in `physics.getVehiclePosition` and `getEdgeLength` (so cars travel the same distance and shape as drawn), and in the UX-04 offset. The control points stay as the saved data, the file format does not change. Handles are drawn on the control points, not on the sampled path.
- **Files:** `src/graph.js`, `src/physics.js`, `src/renderer.js`
- **Done when:** Vitest: `path passes through every control point`, `path length is at least the straight chord length and finite`, `a road with no control points is a straight line of two points`. Manual: add one control point to a straight road and drag it sideways: the road bends smoothly and vehicles follow the drawn line (watch a car at the bend at zoom 19).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** UX-08, CORE-12 (CORE-12 caches segment lengths per edge; do this after it so the two do not collide)
- **Notes / pitfalls:** Roads with a very sharp control point can overshoot with spline sampling; clamp tension or fall back to the polyline if the sampled path deviates more than a few metres from the control polygon.

### UX-16 Live-apply properties and a node and road list (added)
- **What to change:** (1) Replace the "Update Node" and "Update Road" buttons with live updates on `change` (not on every keystroke) with inline validation (BUG-11's `readNumber`), one history step per change (UX-01), and a short "Saved" confirmation in the status area; keep the buttons hidden or removed. (2) Add a "Map contents" list in the panel (collapsible) of nodes and roads (name, type; "from X to Y") that selects the item on click or Enter and scrolls the map to it; this also gives keyboard and screen-reader users a way to reach overlapping roads and two-way pairs that are hard to click. Support `Tab`/arrow navigation in the list.
- **Files:** `src/ui/inspector.js`, `src/ui/selection.js`, `index.html`, `index.css`
- **Done when:** Manual: select a node, change its type in the dropdown: the change applies at once, Ctrl+Z reverts it. Type 500 in speed limit and leave the field: it snaps to 120 with a message. Use only the keyboard to select a road from the list and change its speed limit.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** UX-10, UX-01
- **Notes / pitfalls:** Live apply must not fire while the user is still typing a value (listen to `change` and `blur`, not `input`).

### UX-17 Draw tool: preview line, snapping and joining onto a road (added)
- **What to change:** From the review's list of draw-mode gaps: (1) while a start node is set, draw a dashed "rubber band" line from it to the cursor (needs a `mousemove` redraw request while drawing). (2) Snap: highlight a node under the cursor (hit radius per UX-05) and reuse it instead of placing a new node on top of it. (3) Do not allow a new node closer than 12 px to an existing node or road (today `NODE_RADIUS + 5` makes close nodes impossible and gives no feedback); show a short hint instead. (4) Join onto a road: clicking on an existing road in Draw mode splits it at that point (new node, two edges; if the road was two-way, split both directions and pair the new halves; control points before and after the split go to the right halves), then continues drawing from the new node, so side roads can start on a road. (5) An explicit "Finish road" action: double-click on a node, or `Esc`/Enter ends the chain (today only Esc or switching tool does).
- **Files:** `src/ui/mapInput.js`, `src/renderer.js`, `src/graph.js` (`splitEdge(edge, lat, lng)`)
- **Done when:** Vitest: `splitEdge on a one-way road creates two edges and keeps control points on the right sides`, `splitEdge on a two-way road keeps both pairings`, `splitEdge keeps speed limit`. Manual: draw a main road with a curve, then in Draw mode click in the middle of it and click ahead: a junction node is created where you clicked and a side road leaves it; the preview line follows the cursor; undo removes the whole step at once.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** UX-10, UX-03
- **Notes / pitfalls:** A split must reset the simulation (BUG-04 hook), update `Node.edges`, and carry `phaseTimings` entries (BUG-08) correctly: the removed road's entry goes with it.

---

### UX-18 Put the tools before the analysis in the panel (added)
- **What to change:** Found while testing on 12 December 2026. In Edit Mode the Edit Tools sit below the help and file buttons, and in Simulation Mode the Start button and speed sit below Fast run, Compare and Signal timings, so the most used controls are the furthest down. Reorder the panel so each mode opens with its own tools: Edit Tools, then Selection, in Edit Mode; Simulation Controls and the dashboard, then the analysis panels, in Simulation Mode. Keep the help and file buttons in one compact row.
- **Files:** `index.html`, `index.css`, `src/app/ui.ts` if the order is set there, `docs/user/02-tour-of-the-screen.md` and `06-reference-controls.md`
- **Done when:** at 1280x800 the first tool of each mode shows without scrolling; keyboard order follows the new visual order; the phone sheet still opens on the same tools; the reference coverage test passes.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** UX-11

## Changes to the task list, and findings outside this area
- Added tasks (tuple form): `["UX-13","Keyboard shortcuts: one consistent set and a help panel","S","sonnet",["UX-10"],false]`, `["UX-14","Unsaved-changes warning when leaving the page","S","haiku",["BUG-01"],true]`, `["UX-15","Smooth curves: one path for drawing, hit-testing and physics","M","sonnet",["UX-08","CORE-12"],false]`, `["UX-16","Live-apply properties and a node and road list","M","sonnet",["UX-10","UX-01"],false]`, `["UX-17","Draw tool: preview line, snapping and joining onto a road","M","sonnet",["UX-10","UX-03"],false]`.
- Questioned or changed: UX-05 should be marked "needs owner" (phone versus tablet decision). UX-08 stays S only because smoothing moved to UX-15. UX-02 now also covers the saved map view in the file. UX-07 depends on REPO-01 as listed; it moves `traffic_map.json` and deletes `test.json`.
- Outside this area: the Help text (`public/README.md`) says a 4-Way Stop works, which is not true until CORE-07; and `public/README.md` and the root `README.md` are duplicates (UX-10 removes one).
