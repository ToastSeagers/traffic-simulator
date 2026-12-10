# Review 02: UI, renderer, map, HTML/CSS

Scope: `index.html`, `index.css`, `src/ui.js`, `src/renderer.js`, `src/map.js` (plus `src/graph.js`, and `src/engine.js` where the UI depends on it).
Method: static read, plus one run under Vite on port 5179 (copy in scratchpad, server stopped afterwards). Items marked **[verified]** were reproduced in the browser; the rest are from reading the code.

## 1. Bugs

### B1. Importing a bad file destroys the current map [verified]
`src/graph.js:153-182` (`fromJSON`) calls `this.nodes.clear()` and `this.edges.clear()` (155-156) before it validates anything. A file such as `{"foo":1}` passes `JSON.parse`, the graph is wiped, and then `for (const n of data.nodes)` (161) throws. `ui.js:478-480` only shows `alert("Failed to load map: data.nodes is not iterable")`. Reproduced: after the failed import the map was empty.
On failure `ui.js:477` is skipped, so `fileImport.value` isn't reset. Re-selecting the same file then fires no `change` event.
Fix: parse into a fresh `Graph` (or local maps) and validate first. Swap it in only on success. Reset `fileImport.value` in a `finally`.
- Check the shape: `Array.isArray(data.nodes)`, finite `lat`/`lng` in range, unique ids, edge endpoints that exist, `speedLimit` clamped to 10-120, `type` in the allowed set, `controlPoints` as `{lat,lng}` pairs.
- Reject or skip bad entries with a count shown in the UI.
- Add a `version` field on export and migrate older files.

### B2. Import leaves stale simulation state and risks id collisions
- `ui.js:473-475` swaps the graph but never touches `physics.vehicles`, `trafficLights.controllers` or the physics edge-length cache (`physics.js:47`). Vehicles keep driving on edges that are no longer in the graph. Traffic-light pie slices are drawn from controllers built for the old graph (`renderer.js:83-85`). Fix: have the UI emit a `graphReplaced` event that the engine handles with `reset()` plus `trafficLights.init`.
- `graph.js:157-158`: if `nodeCounter` / `edgeCounter` are missing (older or hand-made files), they default to 0. New nodes then get ids like `node_0` and silently overwrite imported ones in `nodes.set`. Fix: `counter = max(counter, 1 + max numeric suffix of the ids)`.
- `graph.js:14`: for an id without `_`, `id.split('_')[1]` gives "Intersection undefined". `graph.js:163` then sets `node.name = n.name`, which may be `undefined`. Fix: `n.name ?? default`.
- `graph.js:177-179`: edges aren't de-duplicated, so a file with duplicate edges is accepted although `addEdge` forbids them.
- Importing replaces the whole map with no "replace current map?" confirmation.

### B3. Node or control-point drag can get stuck [ui.js:148-202]
`mouseup` is listened for on the Leaflet map only. If the button is released over the side panel or outside the window, `draggingNode` stays set and `map.dragging` stays disabled. On re-entering the map the node follows the cursor with no button held (`mousemove`, 172-179), and panning is dead until another mouseup lands on the map.
Fix: use pointer events with `setPointerCapture`, or a `document`/`window` `mouseup`. Also guard `mousemove` with `e.originalEvent.buttons & 1`.

### B4. Double-click zoom is on at startup, and the double-click handler has side effects
- `doubleClickZoom.disable()` only runs inside `setMode('edit')` (ui.js:235), and nothing calls `setMode` at startup. In the initial Edit mode, double-clicking zooms the map. In Draw mode a double-click also fires two `click`s, so it creates two nodes on top of each other with a road between them (`ui.js:290-297`).
- Fix: call `setMode('edit')` in the constructor, or init the map with `doubleClickZoom: false`. Ignore a second click that lands within about 5px / 300ms of the previous one.
- `L.DomEvent.stopPropagation(e)` at ui.js:206 is applied to a Leaflet event object. It does not stop Leaflet's own double-click-zoom handler.

### B5. Backspace/Delete deletes while a button has focus [ui.js:125-141]
The guard only skips `INPUT` and `SELECT`. After clicking "Update Node", focus is on a `<button>`, and pressing Backspace (or Delete) deletes the selected node with no confirmation or undo. `TEXTAREA` and `contenteditable` are also unguarded.
Fix: `if (e.target.closest('input,select,textarea,button,[contenteditable]')) return;`. Better, only delete when focus is on the map or `body`.

### B6. "Two-way" conversion silently fails [ui.js:425-433]
If the reverse edge already exists as a separate one-way road (drawn by hand: A->B, then B->A), `graph.addEdge` returns `null` and nothing happens. The dropdown stays on "two-way" and the status line still says "updated".
Fix: if `rev` is null, find the existing reverse edge and pair the two (copy its control points). Otherwise show an error message.
Related: two hand-drawn opposite edges are never paired. Control points then drag independently, `findEdgeAt` returns only the first of the two, and the second is unselectable (`renderer.js:264-274`).

### B7. No input validation on numeric fields [ui.js:379, 385, 421-422]
`parseInt('')` is `NaN`. The `min`/`max` attributes on `<input type=number>` are not enforced for scripted reads. `speedLimit`, `inflowRate` and `phaseTimings[i]` can become `NaN` (exported as `null`), which feeds into physics and the traffic-light timers.
Fix: clamp with `Number.isFinite(v) ? clamp(v, min, max) : previous`. Disable the "Update" buttons when `form.checkValidity()` fails.

### B8. Edits during a running simulation are unsafe [ui.js:89-111, 129-139; engine.js:46-52]
Edit mode doesn't pause the sim, and edit tools stay enabled while `isRunning`. Deleting an edge or node leaves vehicles holding references to removed edges. Dragging a node or control point changes geometry while `physics.edgeLengthsCache` (physics.js:42-47) is keyed by `edge.id` and never invalidated. A new traffic-light node renders as a grey dot until Start, and `start()` only re-inits when not already running.
Fix: pause on entering Edit mode (or disable destructive edits while running), invalidate caches on every graph mutation (a single `graph.onChange` hook), and re-run `trafficLights.init` on change.

### B9. Vehicle heading and size are drawn in the wrong space [renderer.js:123-145]
- Heading is `atan2(dLat, dLng)` in degrees (`physics.js:73`). Web Mercator stretches latitude by `1/cos(lat)` (about 1.2x at -34 degrees), so on diagonal roads the car is visibly misaligned, by up to roughly 5-10 degrees. Fix: compute the heading from two `latLngToPixel` points (pos and pos+epsilon along the segment) and use `atan2(dy, dx)` with no sign flip.
- `vehicle.length` (metres) is used as pixels, and the 2px half-width is fixed. The car stays about 4.5px long at every zoom level. It is a speck at zoom 19 and wider than the road at low zoom. Fix: convert with `metresPerPixel = 156543.03 * cos(lat) / 2^zoom`, with a minimum visible size.

### B10. Smaller issues
- `setMode('sim')` (ui.js:228-244) clears the selection but not `drawingStartNode`, `editSubMode`, `draggingNode` or `renderer.hoveredEdges`. Returning to Edit mode in Draw submode resumes a half-drawn road from a stale node.
- `renderer.hoveredEdges` stays set if the phase `div` is removed while hovered (re-render, deselect). `mouseleave` never fires and the cyan highlight sticks (ui.js:358-366).
- Phase timings are stored by index but `groupEdgesIntoPhases` orders by geometry (ui.js:346-356). Adding or moving a road can silently shuffle which approach gets which green time.
- `inputNodeType.value = node.type` (ui.js:312) with an unknown type from an imported file selects nothing (`selectedIndex = -1`).
- Node type, name and inflow only apply on "Update Node" (ui.js:104). Changing the dropdown and clicking the map loses the edit with no warning. The status text "Node updated" (389) is the only feedback.
- The Delete Road handler (89-100) and the Delete key handler (133-139) are copies. Neither clears the paired edge's `pairedEdgeId`.
- The sim and engine run on `timestamp - lastTime`. After a hidden tab, `deltaTime` can be many seconds (engine.js:66). Clamp it, e.g. `Math.min(dt, 100)`.
- `engine.js:58-63` `reset()` doesn't reset traffic-light timers or the journey/throughput counters, so the dashboard keeps old averages.

## 2. Rendering performance

| # | Where | Issue | Fix |
|---|-------|-------|-----|
| P1 | `renderer.js:30-34` | No devicePixelRatio handling **[verified: canvas 674x768 at DPR 1; on a DPR 2 display it is upscaled]**. Retina and mobile screens are blurry. Resize only listens to `window` and is not tied to the container. | `canvas.width = cssW * dpr; canvas.style.width = cssW + 'px'; ctx.setTransform(dpr,0,0,dpr,0,0)`. Use a `ResizeObserver` on the container and call `map.invalidateSize()`. |
| P2 | `engine.js:65-79` | `draw()` runs every rAF even when idle in Edit mode or paused. It is also called from `map 'move'`/`'zoom'` (engine.js:25-28), from clicks (22), and from `mousemove` (ui.js:178), so a single pan frame can draw 2-3 times. | Use a dirty flag, `requestRedraw()` coalesced into one rAF. Draw continuously only while `isRunning`. |
| P3 | `renderer.js:147-209` | Per-frame allocations. Each edge builds a `points` array, and every `latLngToPixel` calls `latLngToContainerPoint` (a new `L.LatLng` and `L.Point`) and then a third wrapper object. Hovered edges rebuild it all again. `drawEdge` and `drawHoveredEdge` duplicate the path construction. | Cache pixel points per edge, keyed by `(zoom, pixelOrigin)`, and invalidate on graph or map change. Or, while panning, translate by the pane offset. Share one `tracePath(edge)` helper. |
| P4 | `renderer.js:123-145` | Per vehicle: `physics.getVehiclePosition` (allocates a points array and runs haversine for each segment, physics.js:54-80), plus `save/translate/rotate/fillRect/restore` and one `fillStyle` assignment. Not batched. With 1000+ vehicles that is thousands of allocations per frame. | Set `fillStyle` once. Batch cars into a single path (compute four corners by hand and `fill()` once) or use `setTransform` without save/restore. Cache cumulative segment lengths per edge, so position lookup is a binary search with no haversine. Skip off-screen vehicles (`bounds.contains`). |
| P5 | `engine.js:81-93` | The dashboard writes 5 `innerText` values every frame (`innerText` forces layout) even if unchanged. | Update at ~4 Hz, compare with the last value, use `textContent`. |
| P6 | `renderer.js:70-121` | `drawNode` for traffic lights does a Map lookup plus `getStateForEdge` and a `latLngToPixel` per incoming edge per frame. | Precompute per-controller geometry (the angle per edge) on `init()` and when the map moves. |
| P7 | `map.js:40-44` | Zoom animation: during Leaflet's animated zoom the tile pane animates by CSS transform while `'zoom'` events come late. The canvas redraws with the final projection, so the overlay can jump or desync for ~250ms. Worth checking on a real zoom. | Set `zoomAnimation: false`, or draw on `zoomanim`. |
| P8 | `renderer.js:230-276` | Hit tests are O(nodes) and O(edges x segments) with a `latLngToPixel` per point, once per click/hover. Fine now, but slow on large maps. | A spatial index, or compute in projected coordinates once. |

## 3. UX

### Discoverability and onboarding
- **Empty state.** First load is a bare map and a grey "Select nodes or roads to edit their properties" (index.html:36-37), which is the wrong hint when there is nothing to select. Nothing says "switch to Draw Road". Fix: default to the Draw tool when the graph is empty, show an overlay hint ("Click the map to place an intersection. Click again to add a road. Esc to stop."), and offer a "Load example map" button (`traffic_map.json` exists in the repo).
- **Tools are hidden.** Curves (double-click a selected road to add a control point, ui.js:204-225), Two-way (a dropdown plus "Update Road"), Esc to stop drawing, and Delete are not mentioned in the tool text (ui.js:251, 256). The README modal is the only help. Fix: contextual hints in the panel and tooltips. Show the shortcuts under the instruction line.
- **"Curves" are polylines.** The renderer and physics both use straight segments (renderer.js:158-162). There is no smoothing, no way to delete a control point, and no insertion handle. Fix: draw with `quadraticCurveTo`/Catmull-Rom (physics must use the same curve), add a "remove point" action (e.g. right-click or Delete with a CP selected), and show midpoint "+" handles.
- **Two-way roads** show as one line with overlapping vehicles and two arrowheads at the same spot. There is no lane offset. Fix: offset each direction by about 3px perpendicular to the road.
- **Draw mode limits.** No rubber-band preview line from the start node to the cursor. No snapping. You cannot end a road on an existing road (no edge splitting). A node radius plus 5px dead-zone (`renderer.js:236`) means nodes can't be placed close together. There is no "finish" action other than Esc/Select.
- **Start with no inflow nodes or an empty graph** gives no message; the sim just does nothing. Add a warning ("No spawn points: set a node type to Spawn/Exit").
- **Zoom control disabled** (`map.js:13-15`): there are no +/- buttons, so there is no non-wheel, non-pinch zoom. Keep `zoomControl: true`, positioned bottom-right.
- **Map location** is hardcoded to Kenilworth (map.js:5-7), with no search or "locate me". Also persist the view in the exported file and `localStorage`.

### Editing model
- **No undo/redo** (confirmed: nothing in `src/`). Delete (key or button), Import (replaces the map) and a stuck drag are all destructive and instant. Fix: a command stack of graph snapshots (`graph.toJSON()` is cheap), Ctrl+Z / Ctrl+Shift+Z, plus toolbar buttons.
- **No autosave:** a refresh loses the map. Autosave `toJSON()` to `localStorage` after each edit and offer "Restore last session".
- **Apply buttons.** Properties need a separate "Update Node"/"Update Road" click. Prefer live updates on `change`, or at least highlight unsaved changes and show a result toast. The `p#selection-details` line is the only feedback.
- **Error feedback** uses blocking `alert()` (ui.js:479). Use an inline status/toast area with `role="status"`.
- **Selection** is by map click only. There is no list of nodes and roads, so overlapping elements and two-way edges are hard to target. Fix: a "nodes" list or Tab-cycling selection.
- **Keyboard shortcuts** are limited to Esc and Delete. Suggested: `V` select, `D` draw, `Space` start/pause, `Ctrl+Z`, `Ctrl+S` export, `?` help.
- **Sim controls:** Start/Pause/Reset have no active or disabled state, and there is no speed control (engine.js has no time-scale). Disable Start while running and show a "Running" badge.

### Mobile and touch
- No `@media` rules anywhere. The panel is a fixed 350px (index.css:33) and `#app` is a fixed `100vw` row, so on a phone the map is a sliver. Fix: below ~700px, make the panel a collapsible bottom sheet.
- Interactions rely on Leaflet `mousedown/mousemove/mouseup` (ui.js:148-202). On touch devices these fire only as emulated mouse events after a tap, so node/control-point dragging doesn't work. Panning with a finger also conflicts with dragging. There is no double-tap path for adding control points, because Leaflet's `dblclick` from touch is unreliable and `tap` handling varies. Fix: switch to Pointer Events with `touch-action: none` on handles, and add an "add curve point" button as an alternative to double-click. Enlarge hit radii on coarse pointers (`NODE_RADIUS + 5` is 13px; aim for 22px or more).

### Accessibility
- Colour contrast: white on the accent green `#4CAF50` (active buttons, `index.css:128-132`) is about 2.8:1. White on `#2196F3` (the Help button, index.html:30) is about 3.1:1, and on `#f44336` (`.btn-danger`) about 3.7:1. All fail WCAG AA 4.5:1 for 0.9rem text. Use darker fills (`#2e7d32`, `#1565c0`, `#c62828`) or dark text on green.
- Toggle buttons use only a CSS `active` class. Add `aria-pressed` (or `role="tablist"`/`tab`).
- The modal (index.html:103-110): `<span>` as close button (not focusable, no label), no `role="dialog"`/`aria-modal`/`aria-labelledby`, no focus trap or focus return, and no Escape handler. Make the close control a `<button aria-label="Close">`.
- The phase inputs are created with a `<label>` that has no `for`/id association (ui.js:355-356) and their `width: 50px` is inline.
- Inputs use `outline: none` with only a border-colour change (index.css:159-164). Buttons have no `:focus-visible` style. Add one global focus ring.
- `selection-details` and status text have no `aria-live`.
- The canvas/map is mouse-only (no keyboard equivalent). A node/road list (see above) would also fix this.
- `<html lang>` is set (good). Title is set. No `<meta name="theme-color">` or description (minor).

## 4. Code quality

- **`ui.js` is a 514-line class doing five jobs:** DOM lookups (22-60), tool-mode state, map input handling, property forms, and file I/O plus a README renderer. Suggested split: `ui/selection.js`, `ui/inspector.js` (the node/edge forms), `ui/mapInput.js` (pointer handling), `io/mapFile.js` (export/import and validation), `ui/help.js`.
- **Two sources of truth for selection.** `UIManager.selectedNode/selectedEdge` and `Renderer.selectedNode/selectedEdge` are synced by hand (ui.js:288, 296, 302, 412). `setSelection` is skipped in some paths (e.g. selecting while in `select` mode after a draw), which is why there is a trailing `if (editSubMode === 'select')` (300-303). Keep the state in one place and let the renderer read from it.
- **Duplicated logic:** delete-edge (ui.js:89-100 vs 132-139); delete-node (106-111 vs 128-131); building the `[start, ...cps, end]` points array (renderer.js:151-156, 191-195, 265, 280; physics.js:56 and about 40); `drawEdge` vs `drawHoveredEdge`; the dismiss-selection plus `renderer.draw()` sequence appears about 8 times; and `README.md` exists both at the repo root and in `public/README.md` (currently identical; they will drift).
- **Globals:** `L` is an implicit global (map.js:5, ui.js:206) with no import, so ESLint or a bundler can't resolve it. `engine.js:97` creates `const engine` and never exposes it, so there is no debug handle. Module-level constants are mixed with magic numbers (`NODE_RADIUS + 5`, `10`, `Math.PI / 8`, `vWidth = 2`).
- **Inline styles** in HTML: index.html:24, 29, 30, 36, 45, 77. In JS: ui.js:351, 355-356, 371, 500 (a `<code>` style string). Move to classes in `index.css`. The inline `style="background-color:#2196F3"` on the Help button bypasses the CSS variables.
- **Colours** are hardcoded all over (`#888`, `#aaa`, `#64b5f6`, `#2a2a2a`, plus the renderer constants). Define variables for them, including a palette object shared with the canvas.
- **Dead/unused code:** `Node.edges`/`Edge.pairedEdgeId` are maintained by hand, and `removeEdge` doesn't clear the sibling's pair link. `renderer.findControlPointAt`'s `selectedEdge` check is the only use of that state outside draw. `drawArrowhead`'s `color` is only used for fill. The leftover comments ("We might need to adjust the angle. Let's start with a basic negative rotation", renderer.js:131-138; "Disable default zoom control if we want a cleaner UI, or keep it", map.js:14) are unresolved design notes. `fetch('./README.md')` runs on every open (no cache), and the hand-rolled markdown regexes (ui.js:490-503) are fragile: `*` inside words becomes emphasis, a `-` list creates one `<ul>` per item (patched with a replace), and raw HTML in the README is passed straight into `innerHTML`. It is trusted content today. Use `textContent` for anything user-supplied, or bundle `marked` plus a sanitiser, or just write the help as static HTML.
- **Stray files in the repo root:** `test.json` and `traffic_map.json`. Move them to `public/examples/` (and use them for the "Load example map" button) or remove them.
- **Footer version/date is hardcoded** (index.html:83: "v0.5 · 28 April 2026"). Inject from `package.json` via Vite's `define`.
- **No tests, linting, or formatter** in `package.json` (only vite).
- **Entry path** `/src/engine.js` (index.html:116) is absolute, while `./index.css` and `./README.md` are relative. There is no `vite.config.js`, so a build deployed under a sub-path (e.g. `seagers.co.za/projects/traffic-simulator/app/`) breaks unless `base: './'` is set.
- **Tile layer** (map.js:18): `{s}.tile.openstreetmap.org` subdomains are deprecated (use `https://tile.openstreetmap.org/{z}/{x}/{y}.png`). The attribution `'© OpenStreetMap'` should link to `https://www.openstreetmap.org/copyright` per the OSM tile policy. Handle `tileerror` (offline) with a notice.

## 5. Dependencies

Leaflet 1.9.4 is loaded from unpkg with a pinned version and SRI hashes for both the CSS (index.html:8) and the JS (index.html:113), plus `crossorigin`. The hashes match the published 1.9.4 files and the page loaded fine. That is good practice.
Remaining issues:
- It is a third-party runtime dependency that isn't in `package.json`, so the build cannot work offline and an unpkg outage kills the app (a blocking `<script>`, and `L` is undefined in the module, so every class would throw at startup). Fix: `npm i leaflet@1.9.4` and `import L from 'leaflet'; import 'leaflet/dist/leaflet.css'`. Vite bundles and fingerprints it, and the global disappears.
- If you keep the CDN, add a fallback (`window.L || document.write(local copy)`) and a visible error if the map fails to load.
- Vite `^5.2.0` only (resolved 5.4.21). No other runtime packages.

## 6. Priority list

1. B1 import wipes the map (validate before mutating) plus B2 (reset physics/lights on import, counters).
2. B8 plus B2: pause the sim on edit, invalidate caches, re-init lights on graph change.
3. B3 stuck drag, B4 double-click zoom on startup, B5 Backspace on a focused button.
4. P1 DPR and P2 dirty-flag rendering, then P3/P4 allocation work before 1000+ vehicles.
5. B9 heading and vehicle scale.
6. UX: undo/redo, autosave, empty-state hint, curves/two-way discoverability, zoom buttons, mobile layout and touch (Pointer Events).
7. Contrast and modal a11y; bundle Leaflet via npm; split `ui.js`.
