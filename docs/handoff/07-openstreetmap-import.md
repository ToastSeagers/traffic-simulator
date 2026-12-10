# 07: Import roads from OpenStreetMap

**Goal**
Drag a box over a suburb (Kenilworth, say) and get the real roads: geometry, one-ways, speed limits, lane counts, traffic lights and stop signs, as an ordinary `Graph` the simulator can already run.

**Why it matters**
Hand-drawing roads is the slowest part of using the tool and the least accurate. Real geometry is what makes Hospital Bend (brief 08) realistic. Hand editing stays for proposals (a closed road, a new slip lane).

**Current state** (checked against the source at commit 6bd969f)
- `Node` has `id, lat, lng, name, type, inflowRate, phaseTimings, edges` (`src/graph.js:4-20`). `type` is one of `'none' | 'traffic_light' | 'stop_sign' | 'inflow_outflow'` (`graph.js:15`). The default name is `Intersection <n>` (`graph.js:14`). `inflowRate` is vehicles per minute.
- `Edge` is directed: `id, startNode, endNode, speedLimit (km/h, default 60), controlPoints [{lat,lng}], pairedEdgeId` (`graph.js:25-40`). It has **no** name, lane count, road class or source id. `toJSON` (`graph.js:75-107`) and `fromJSON` (`graph.js:109-138`) only know the fields above, so any new field must be added in both.
- `Graph.addEdge` refuses a second edge with the same start and end node (`graph.js:33-35`, returns `null`). Real OSM data has parallel ways between the same two junctions, and loops that start and end at one node. The importer must deal with both (see OSM-02).
- A two-way road is two `Edge`s with `pairedEdgeId` pointing at each other, the second one having reversed `controlPoints` (see how the editor creates them in `src/ui.js`; BUG-07 tidies the clean-up).
- Vehicles despawn when they reach a node of type `inflow_outflow` (`physics.js:254`) and spawn only at such nodes (`physics.js:118`). So an imported map has no traffic until its boundary nodes are marked `inflow_outflow`.
- `TrafficLightSystem.getState` returns `'green'` for anything that is not `traffic_light` (`trafficLights.js:38-47`), so `stop_sign` does nothing yet (CORE-07).
- Traffic light phases are built by `groupEdgesIntoPhases` from the bearing of each incoming edge's last segment (`trafficLights.js:~140-188`). It copes with 3 and 4 arms. Junctions with 5+ arms or with several nearby signalised nodes will group badly (CORE-10 improves it).
- The import button today is a JSON file loader (`ui.js:465-480`), which BUG-01 makes safe. The map is Leaflet (`src/map.js`), so the current view's bounds come from `map.getBounds()` (Leaflet 1.9.4).
- There is no `devicePixelRatio`, tests or TypeScript yet; REPO-04, REPO-05 and REPO-09 add them. Write the importer as a **pure module** (no DOM, no Leaflet) so it can be unit-tested with a saved Overpass response.

## Design notes (OSM-01 confirms or changes these)

### 1. Where the data comes from

Overpass API, fetched from the browser by `POST` to `https://overpass-api.de/api/interpreter` with a form body `data=<query>`. POST avoids URL-length limits. Browsers will not let you set `User-Agent`, so the site's `Referer` identifies it.

Policy facts (check them again before building; they change):
- Fair use on the main instance: about 10 000 requests and 1 GB a day per user, requests over the limit get HTTP 429, a request can queue up to 15 s. Source: https://dev.overpass-api.de/overpass-doc/en/preface/commons.html . Status: https://overpass-api.de/api/status .
- The wiki says the main instance is for one-off manual queries and QA scripts, and that website and app use is "strongly discouraged"; other public instances are listed (for example `https://overpass.private.coffee/api/interpreter`, which states no rate limit). Source: https://wiki.openstreetmap.org/wiki/Overpass_API . This app is a small, user-triggered tool, but keep the endpoint a configurable list so a fallback is one line. **Decision for Toast, recommended: use `overpass-api.de` first, fall back to `overpass.private.coffee` on 429 or 5xx, and cache hard (below).**

Example query (box = south, west, north, east; Kenilworth area; the importer fills the numbers in):

```
[out:json][timeout:25][maxsize:67108864];
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential)$"]
     ["area"!="yes"]
     ["access"!~"^(no|private)$"]
     ["motor_vehicle"!~"^(no|private)$"]
     (-34.0050,18.4650,-33.9900,18.4850);
  >;
);
out body qt;
```

`>` pulls in every node of the ways, so node tags (signals, stops) and coordinates come back. Ways crossing the box are returned whole, with nodes outside it; the importer clips them (see below). Verify the query by pasting it into https://overpass-turbo.eu/ . Overpass QL reference: https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL .

The highway filter is built from the filter UI (OSM-07). Never interpolate user text into the query: only values from a fixed list.

### 2. Which `highway=*` classes

| Class | Default | Note |
|---|---|---|
| `motorway`, `motorway_link` | on | one-way by default; 120 km/h default |
| `trunk`, `trunk_link`, `primary`, `primary_link`, `secondary`, `secondary_link`, `tertiary`, `tertiary_link` | on | |
| `unclassified`, `residential` | on | |
| `living_street` | off | 20 to 30 km/h, rarely matters |
| `service` | off | driveways, parking aisles, back lanes. Large and noisy. Offer as an option; always drop `service=parking_aisle` and `service=driveway` |
| `track`, `path`, `footway`, `cycleway`, `pedestrian`, `steps`, `bridleway` | never | not for cars |
| `construction`, `proposed`, `abandoned` | never | |

Also skip: `area=yes`, `access=no|private`, `motor_vehicle=no|private`, and ways with `bus=yes` plus `motor_vehicle=no` for now (bus-only roads such as MyCiTi trunk lanes need ADV-04/05 first; list how many were skipped in the import summary).

### 3. Direction (`oneway`)

| Tag | Meaning |
|---|---|
| `oneway=yes`, `true`, `1` | one edge, in way order |
| `oneway=-1`, `reverse` | one edge, **reverse the node order** |
| `oneway=no` or absent | two paired edges (not for the implied cases below) |
| `junction=roundabout` | implied one-way in way order. In South Africa traffic goes clockwise (we drive on the left) |
| `highway=motorway` or `motorway_link` | implied one-way unless `oneway=no` |
| `oneway=reversible`, `alternating` | treat as two-way and add a warning to the summary |
| `oneway:conditional`, `oneway:bicycle` | ignore |

Roundabouts: a ring of one-way edges works with today's code but vehicles will not give way to circulating traffic until CORE-06. Say so in the import summary when roundabouts are present. `highway=mini_roundabout` is a node tag: treat as a plain junction for now.

### 4. Speed (`maxspeed`)

- Parse `60`, `60 km/h`, `40 mph` (multiply by 1.609, round), `ZA:urban` (60), `ZA:rural` (100), `ZA:motorway` (120). Values with `;` take the lowest. `none`, `signals`, `walk` and anything unparseable fall back to the default. Prefer `maxspeed:forward` or `maxspeed:backward` for the matching direction. Source: https://wiki.openstreetmap.org/wiki/Key:maxspeed (lists the South African defaults: urban 60, rural 100, motorway 120).
- When missing: `motorway` and `motorway_link` 120; everything else 60 when the user chose "Urban" in the import dialog (the default), 100 when they chose "Rural"; `service` and `living_street` 30 either way. Record where each speed came from (`speedSource: 'tag' | 'default'`) so the UI can highlight guessed limits. Signed limits in Cape Town are often lower than these defaults (the M3 is signed at 80 or 100 in places), so tell the user to check the main roads.
- Store as integer km/h in `edge.speedLimit`.

### 5. Lanes, names, other attributes

- `lanes` gives the total for the way. For a two-way road with no `lanes:forward` and `lanes:backward`, split `lanes` in half (rounding up for the forward direction, but an odd count means the tags are incomplete: warn). For a one-way way, `lanes` is for the one direction. Default 1. Clamp to 1 to 6.
- `name`, and `ref` (`M3`, `N2`) when there is no name. Edges from the same way share a name. This is what lets the UI say "Main Road".
- New optional edge fields (add to `Edge`, `toJSON` and `fromJSON`): `name`, `highway`, `lanes`, `osmWayId`, `speedSource`. New optional node field: `osmId`. All optional, so old files still load. ADV-01 (lanes) and ADV-03 (turn lanes: `turn:lanes`) consume `lanes` later; keep `turn:lanes` raw on the edge (`turnLanes`) if present, unparsed.
- Node name: the crossing street names joined, for example `Main Rd / Rosmead Ave`, falling back to `Intersection <n>`.

### 6. Splitting and merging (what `Graph` ends up with)

1. Count how many included ways use each OSM node. A node is a **junction** if it is used by 2 or more ways, is the first or last node of a way, or appears twice in one way (a loop).
2. Walk each way and cut it at every junction. Intermediate non-junction nodes become `controlPoints` of the edge. This already "merges chains of degree-2 nodes into one edge" within one way.
3. Across ways (OSM-03): a node used by exactly two ways with the same name, class, speed, lanes and oneway is degree 2 in the graph and is merged away, its two edges joined (control points concatenated, the joint becoming one more control point).
4. Make the edges: one or two per segment (see Direction). Paired edges get reversed `controlPoints` and `pairedEdgeId` each way.
5. **Duplicates and loops:** when two segments join the same two junctions, or a segment starts and ends at the same node, insert an extra node at the middle control point of one of them, so `addEdge`'s duplicate rule and the physics (which assume `start !== end`) keep working. Do not loosen `addEdge`.
6. **Clip to the box:** drop nodes outside the box, but keep the first one past the edge so the road meets the boundary. Where a way is cut, the cut end becomes a boundary node of type `inflow_outflow` with `inflowRate` 0 (the user then sets demand). That gives the sim places to spawn and exit.
7. Remove pieces not connected to the largest connected component (OSM-03).

### 7. Traffic signals and stop signs (OSM-04)

Facts: https://wiki.openstreetmap.org/wiki/Tag:highway%3Dtraffic_signals , https://wiki.openstreetmap.org/wiki/Tag:highway%3Dstop , https://wiki.openstreetmap.org/wiki/Tag:highway%3Dgive_way .

- `highway=traffic_signals` is often on the **approach node just before the junction**, not on the junction itself, and large junctions can have a signal node on every approach and every crossing.
- Snap rule:
  1. Take every node tagged `highway=traffic_signals` (ignore `crossing=traffic_signals` on its own: that is a pedestrian crossing, which is not modelled).
  2. If the node is already a graph junction, it is the signalised junction.
  3. Otherwise it lies on a segment (a control point). Walk along the segment to the nearest junction ahead. If the node has `traffic_signals:direction=forward|backward`, or a `direction` tag, walk only in that direction of travel. If there is no direction, take the nearer junction and set that junction. If both ends are within 40 m and about equally close, flag it as ambiguous in the summary.
  4. Only snap if the junction is within **40 m** along the road. Otherwise it is a mid-block signal or crossing: ignore it and count it in the summary.
  5. Cluster: signalised junctions within **30 m** of each other (a dual-carriageway crossing) merge into one node, so a single controller runs them. The merged node sits at the centroid of the cluster. Edges between nodes of one cluster are dropped.
- Set `type = 'traffic_light'` and leave `phaseTimings` at the default 15 s. The user adjusts timings afterwards. Warn that real phasing (right-turn arrows, offsets) is not imported: OSM does not hold it.
- `highway=stop` is per approach and has `direction=forward|backward`; `stop=all` or an all-way sign marks an all-way stop. `highway=give_way` is per approach too. Today's `stop_sign` is a node-level type. **Decision (recommended, to settle with CORE-01):** store a per-approach marker on the edge ending at the junction, `endControl: 'stop' | 'give_way' | null`, and set `node.type = 'stop_sign'` only when every incoming edge has `'stop'` (an all-way stop). Neither does anything until CORE-06 and CORE-07; the import only records them.

### 8. Size, caching, attribution

- **Box size limit:** hard cap about 4 km² (and no side over 3 km); warn above 2 km². Compute from the box in metres (`dLat * 111 320`, `dLng * 111 320 * cos(lat)`). Also set `[maxsize:67108864]` (64 MB) and `[timeout:25]` in the query, and refuse to build a network above about 3 000 edges without a confirmation (the simulator has not been profiled that large; CORE-12). Measure on the Kenilworth box and adjust these numbers in OSM-02.
- **Caching:** store the raw response in IndexedDB, key = box rounded to 4 decimals (about 11 m) + the sorted filter list, keep 7 days. Re-importing the same box makes no network call. One request in flight at a time; disable the button while it runs; on 429 or 504 wait and try the fallback instance once, then show a plain message.
- **Licence:** OpenStreetMap data is ODbL. Show "© OpenStreetMap contributors" with a link to https://www.openstreetmap.org/copyright wherever imported roads are shown (the tile attribution already says "© OpenStreetMap"; UX-12 fixes the wording) and in the Help modal. Exported map files must carry `"attribution": "© OpenStreetMap contributors"`, `"license": "ODbL 1.0"` and a source note. Licence text: https://opendatacommons.org/licenses/odbl/1-0/ . A saved network is a derived database; if Toast shares one publicly it has to stay under ODbL with attribution (share-alike). The simulation results themselves are not covered. Toast is not a lawyer: give him the plain summary and let him decide how to publish maps (example maps are covered by OSM-05 and UX-07).

## Tasks

### OSM-01 Design the import (spike)
- **What to change:** Read this brief and the live docs it links. Write `docs/design/osm-import.md` (new, one to two pages) that confirms or changes sections 1 to 8 above, with: the final Overpass query template; the converter's input and output types (`OverpassResponse` in, a fully built `Graph` plus an `ImportSummary` out: counts of ways, edges, junctions, signals snapped and ignored, ambiguous signals, skipped bus-only ways, speed defaults used, warnings); the new `Edge` and `Node` fields and how `toJSON`/`fromJSON` carry them (with a `version` field, see BUG-01); the endpoint list and fallback; the size limits. Test the query by hand in Overpass Turbo for the Kenilworth box and for a motorway box (the M3 near Newlands) and save the two JSON responses as fixtures in `test/fixtures/` (they will be used by every later OSM task; a few hundred KB is fine, trim to a small box if larger). Record anything in OSM that surprised you (for example, how signals are tagged around Kenilworth Road and Main Road).
- **Files:** `docs/design/osm-import.md` (new), `test/fixtures/overpass-kenilworth.json`, `test/fixtures/overpass-m3-newlands.json` (new)
- **Done when:** the design doc exists and answers every "Decision" line in this brief; both fixtures are valid JSON with `elements` containing ways and nodes (`node -e "const j=require('./test/fixtures/overpass-kenilworth.json'); console.log(j.elements.length)"` prints a number above 100).
- **Size:** S
- **Suggested model:** opus
- **Depends on:** none
- **Needs Toast:** confirm the Overpass endpoint choice and the default to exclude `service` roads (both recommended above). No code decisions otherwise.

### OSM-02 Import roads in a box
- **What to change:** Build the pure converter and the fetch, plus a minimal UI.
  1. `src/osm/overpass.js`: `buildQuery(bounds, classes)` returning the query string; `fetchOverpass(bounds, classes, {signal})` doing the POST, the endpoint fallback, the 429/5xx handling and the IndexedDB cache from section 8; an area check `boxAreaKm2(bounds)` and `checkBox(bounds)` returning `{ok, warn, message}`.
  2. `src/osm/convert.js`: `convertOverpass(json, options)` returning `{graph, summary}`. Implement sections 2 to 6: highway filter, `oneway` (including `-1`, roundabouts, motorways), `maxspeed` parser and SA defaults, `lanes`, `name`/`ref`, junction detection, splitting, control points, paired edges, the duplicate and loop rule, clipping to the box with `inflow_outflow` boundary nodes. It builds a **new** `Graph` and never touches the live one.
  3. Add the optional fields to `Edge`/`Node` and to `toJSON`/`fromJSON` (`graph.js`), with `version`.
  4. UI: an "Import from OpenStreetMap" button in the Edit panel that uses the current map view as the box, shows the size check, a progress state and the summary, and (after confirmation if the current map is not empty) replaces the map, then resets the simulation (BUG-03/BUG-04 behaviour). Keep this minimal; OSM-07 adds filters and preview.
  Do the signal and stop handling in OSM-04 and the merging and clean-up in OSM-03; here a junction is just a node.
- **Files:** `src/osm/overpass.js`, `src/osm/convert.js` (new), `src/graph.js`, `src/ui.js`, `index.html`, `test/osm/convert.test.js` (new)
- **Done when:** `npm test` passes these Vitest tests using the fixtures: `convert: kenilworth fixture builds a graph with more than 50 edges and no edge with start === end`; `convert: oneway=-1 reverses node order`; `convert: roundabout ways are one-way and clockwise as tagged`; `convert: two-way way gives two edges with pairedEdgeId set both ways`; `convert: parallel ways between the same junctions produce no null addEdge`; `convert: maxspeed parses 60, 40 mph, ZA:urban and falls back to 60`; `convert: motorway with no maxspeed gets 120`; `convert: ways crossing the box are clipped and the cut end is inflow_outflow`; `graph: toJSON then fromJSON round-trips the new fields`. Manually: load the app, zoom to Kenilworth, click Import, see roads appear on the OSM tiles, press Run, and cars spawn only if the user sets an inflow rate on a boundary node.
- **Size:** L
- **Suggested model:** sonnet
- **Depends on:** OSM-01, REPO-09
- **Notes / pitfalls:** Latitude/longitude order: Overpass boxes are `south,west,north,east`; Leaflet `LatLng` is `(lat, lng)`; the graph uses `{lat, lng}`. Do a distance check with the existing `getDistanceInMetres` (`physics.js:~8-14`), moved into a shared helper by REPO-09. Cut node order matters for `oneway=-1`: reverse before splitting. Do not call `Graph.addNode`/`addEdge` blindly while importing: they allocate ids from counters and the duplicate rule drops edges; build ids deterministically (`node_<n>`, `edge_<n>`) and set the counters afterwards (B5 in the review: `fromJSON` must derive counters from the largest id). Check Overpass and Nominatim docs again before coding; policies change.

### OSM-03 Simplify the imported network
- **What to change:** Add `simplify(graph, options)` in `src/osm/simplify.js`, run after conversion. (a) Merge degree-2 nodes across way boundaries when name, class, speed, lanes and oneway agree (section 6.3). (b) Simplify control points with Ramer-Douglas-Peucker in local metres, tolerance 1.5 m by default, keeping the end points. (c) Merge nodes closer than 20 m into one (dual-carriageway crossings and staggered junctions) only when both are real junctions; use the centroid; rewire edges; drop edges that collapse to under 5 m between the merged nodes. (d) Remove dead-end stubs shorter than 15 m that are not boundary nodes. (e) Keep only the largest connected component, plus any component that contains a boundary node; report what was dropped. (f) Recompute paired edge ids after any change. Project to local metres before measuring (`x = dLng * cos(lat) * 111320`, `y = dLat * 111320`), not degrees (see BUG-10).
- **Files:** `src/osm/simplify.js` (new), `src/osm/convert.js`, `test/osm/simplify.test.js` (new)
- **Done when:** Vitest tests pass: `simplify: a straight chain of five nodes becomes one edge`; `simplify: differing speed keeps the joint`; `simplify: RDP keeps a right-angle bend`; `simplify: two junctions 12 m apart merge into one`; `simplify: islands are removed`; `simplify: kenilworth fixture has fewer edges than before and every edge has positive length`. The Kenilworth import should drop by at least 30% in nodes while the picture on the map looks the same.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** OSM-02
- **Notes / pitfalls:** Merging junctions must not merge across a signalised cluster twice (coordinate with OSM-04: run clustering once, in one place; recommended: simplify merges, OSM-04 snaps signals to the nodes that remain, so run OSM-04 **after** OSM-03 in the pipeline even though it only depends on OSM-02).

### OSM-04 Import traffic lights and stop signs
- **What to change:** `src/osm/controls.js` with `applyControls(graph, osmNodes, options)` implementing section 7 exactly: the snap-within-40 m rule with direction tags, the 30 m clustering of signalised nodes, ignoring mid-block pedestrian crossings, `traffic_light` on the snapped junction, `endControl` for `stop` and `give_way`, `stop_sign` only for all-way stops, and counts of snapped, ignored and ambiguous controls in the `ImportSummary`. Keep a map from OSM node id to the graph node so the snap can walk along `controlPoints`. Control points that carry a signal must remain available to the walk even though simplification (OSM-03) removed them: do the snap on the unsimplified geometry, or keep the signal node ids on the edge until the snap is done.
- **Files:** `src/osm/controls.js` (new), `src/osm/convert.js`, `src/graph.js` (`endControl` in `toJSON`/`fromJSON`), `test/osm/controls.test.js` (new)
- **Done when:** Vitest tests pass: `controls: signal on the junction node makes it traffic_light`; `controls: signal 18 m before the junction snaps to that junction`; `controls: signal with direction=forward snaps ahead only`; `controls: signal 70 m from any junction is ignored and counted`; `controls: two signals 25 m apart become one node`; `controls: crossing=traffic_signals alone is ignored`; `controls: single stop sign sets endControl, all-way sets stop_sign`. Manually: import Kenilworth and check the traffic light icons are on the junctions where the real ones are (Main Road and Kenilworth Road, for example) by eye on the map.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** OSM-02
- **Notes / pitfalls:** An imported signal gets default 15 s green per phase and no right-turn arrow. Make that visible in the summary ("12 signals imported with default timings: please check").

### OSM-05 Attribution and fair use of the Overpass API
- **What to change:** (1) Show "© OpenStreetMap contributors" (linked to https://www.openstreetmap.org/copyright) in the import dialog and the map attribution once data is imported (coordinate wording with UX-12). (2) Add `attribution`, `license` and `source` (the endpoint and the date fetched) to exported JSON (`graph.js` `toJSON`). (3) Add a short "Where the roads come from" section to `public/README.md` (the Help modal): OSM, ODbL, that Overpass is a shared free service, and how to be kind to it. (4) Check the fair-use behaviour in code: one request at a time, the cache works (second import of the same box makes no request), the 429 path shows a clear message and does not retry in a loop, no more than one retry on the fallback instance. (5) A constants file `src/osm/config.js` with the endpoint list, the cache days and the limits, with the policy URLs in comments.
- **Files:** `src/osm/config.js` (new), `src/osm/overpass.js`, `src/graph.js`, `src/map.js`, `public/README.md`, `test/osm/overpass.test.js` (new)
- **Done when:** Vitest tests (with `fetch` mocked) pass: `overpass: second call for the same box uses the cache`; `overpass: 429 falls back once then fails with a message`; `overpass: sends one request at a time`. Manually: export a map after an import and the JSON contains `attribution` and `license`; the Help modal has the new section.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** OSM-02
- **Notes / pitfalls:** Re-read https://operations.osmfoundation.org/policies/ and the Overpass commons page above, and update `config.js` comments if the numbers changed.

### OSM-06 Search for a place
- **What to change:** A search box above the map ("Search for a place") that calls Nominatim and pans the map. Rules from the policy (https://operations.osmfoundation.org/policies/nominatim/ , re-read it first):
  - Maximum 1 request per second for the whole app: use one queue with a minimum 1 100 ms gap between calls.
  - Send only when the user presses Enter or the Search button. **No autocomplete and no search-as-you-type** (prohibited on the public API).
  - Identify the app: browsers send `Referer` automatically; do not set `Referrer-Policy: no-referrer` anywhere (OPS-03 sets a Referrer-Policy header; it must stay `strict-origin-when-cross-origin` or similar so the origin is still sent). Cannot set `User-Agent` from a browser.
  - Cache results by normalised query in memory and `localStorage` (repeated identical queries get blocked).
  - Show the attribution text ("Search by Nominatim, © OpenStreetMap contributors").
  Request: `GET https://nominatim.openstreetmap.org/search?q=<query>&format=jsonv2&limit=5&countrycodes=za&accept-language=en`. Show up to five results in a list; clicking one calls `map.fitBounds` using `boundingbox` (`[south, north, west, east]` as strings: note the order differs from Overpass). If the policy changes or the service returns 403 or 429, show "Search is unavailable right now" and stop sending; make the base URL a constant so it can be switched.
  Never send anything but the typed query (no map position, no user data).
- **Files:** `src/search.js` (new), `src/ui.js`, `index.html`, `index.css`, `test/search.test.js` (new)
- **Done when:** Vitest tests (with `fetch` mocked and fake timers) pass: `search: two searches within 1 s are spaced at least 1 s apart`; `search: same query twice makes one request`; `search: nothing is sent while typing, only on submit`; `search: boundingbox is converted to Leaflet bounds in the right order`. Manually: type "Kenilworth, Cape Town", press Enter, the map moves to Kenilworth.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** none

### OSM-07 Import filters, preview and replace-or-merge (added)
- **What to change:** Added by the auditor: OSM-02 is already large, and the brief asks for a filter UI. Add a dialog before the import runs: a checkbox list of road classes (section 2, with the defaults), an "Urban / Rural" choice for missing speeds, a toggle for "include service roads", and the box size with the warn/hard-cap message. After conversion, show a preview (the new roads drawn in a different colour over the existing map, with the summary counts) and offer **Replace** (reset the sim, as in OSM-02) or **Add to current map** (merge: new nodes within 10 m of an existing node join it; ids are renumbered so nothing collides). Keep "Cancel" as the default. Include the skipped and guessed items from the summary (speeds guessed, signals ambiguous, bus-only ways skipped).
- **Files:** `src/ui.js` (or the panel file after UX-10), `index.html`, `index.css`, `src/osm/merge.js` (new), `test/osm/merge.test.js` (new)
- **Done when:** Vitest tests pass: `merge: new graph ids do not collide with existing ids`; `merge: nodes within 10 m are joined`. Manually: unticking "residential" and importing Kenilworth gives only the main roads; Cancel leaves the old map untouched (confirm by `toJSON` before and after).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** OSM-02
- **Notes / pitfalls:** UX-01 (undo) and UX-02 (autosave) should treat an import as one undoable step.

### OSM-08 Import bus stops and taxi ranks (added)
- **What to change:** Extend the Overpass query with `node["highway"="bus_stop"]` and `node["amenity"="taxi"]` (taxi ranks) inside the box, and `node["public_transport"="platform"]` where `highway=bus_stop` is missing. Snap each to the nearest imported edge within 25 m and store it on the edge as `stops: [{ kind: 'bus' | 'taxi', offsetM, name }]`, where `offsetM` is the distance along the edge. Draw a small marker in the editor. Unsnapped stops go into the import summary as "skipped". ADV-05 uses these points as the places minibus taxis and buses pull over; until ADV-05 lands they are shown only.
- **Files:** `src/osm/query.js`, `src/osm/convert.js`, `src/graph.js` (or `src/sim/graph.ts` after REPO-09), the renderer, `test/osm/stops.test.js` (new)
- **Done when:** Vitest test `stops: a bus stop 10 m from a road snaps to it with the right offset` passes, and a stop 40 m away is skipped. Saving and loading a map keeps the stops. Importing Main Road, Kenilworth shows the bus stops along it.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** OSM-02, ADV-05
- **Notes / pitfalls:** Taxi ranks are often areas (ways), not nodes: use their centre (`out center;`). Many informal minibus taxi stops are not in OSM at all; the docs should say so (brief 09).

### OSM-09 Import turn restrictions (added)
- **What to change:** Read `type=restriction` relations in the box (`no_right_turn`, `no_left_turn`, `no_u_turn`, `no_straight_on`, `only_*`). After OSM-03 has simplified the graph, map each relation's `from` way, `via` node and `to` way onto the graph's edges, and store banned movements on the via node as `bannedTurns: [[fromEdgeId, toEdgeId]]` (expand `only_*` into bans on every other exit). Routing (CORE-04) skips banned turns. Relations whose `via` is a way, or that can't be matched after simplification, go into the import summary as "not imported".
- **Files:** `src/osm/query.js`, `src/osm/restrictions.js` (new), the graph model, the routing code from CORE-04, `test/osm/restrictions.test.js` (new)
- **Done when:** Vitest tests pass: `restrictions: no_right_turn bans that one movement`; `restrictions: only_straight_on bans every other exit`; `routing: a route never uses a banned turn`. Saving and loading keeps `bannedTurns`. The editor shows banned turns on a selected node (UX can be minimal: a list in the node panel).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** OSM-03, CORE-04
- **Notes / pitfalls:** Without this, simulated routes in real suburbs take turns that drivers can't, which bends the results. Keep `bannedTurns` editable by hand too, since OSM is incomplete.

## Out of scope
Buildings, land use and elevation. Importing signal timings (not in OSM).

## How to verify the whole brief
Zoom to Kenilworth, import the box, see roads and signals on the correct junctions, set an inflow on two boundary nodes, run the sim, and save the map: the file has attribution. Import the same box again: no network request (check the browser Network tab). Search "Groote Schuur Hospital" and the map moves there.
