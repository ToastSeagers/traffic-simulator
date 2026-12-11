# OpenStreetMap import design (OSM-01)

Written 11 December 2026 against `main` at `fc88d7e` ("Merge BUG-08"), alongside `docs/design/sim-core.md` (CORE-01). This is the design that OSM-02 to OSM-09 implement. It confirms or changes sections 1 to 8 of `docs/handoff/07-openstreetmap-import.md` (the brief), fixes the query, the types, the pipeline and the file format, and lists the tests. Where this document and the brief disagree, this document wins for the import; where it and `sim-core.md` disagree, `sim-core.md` wins for anything the simulation reads.

How to use it: read sections 1 to 4, then the section for your task. Every number is in `src/osm/config.ts` (section 4), with its reason.

## Needs Toast

Recommendations are in place, so no task is blocked. Toast confirms or changes them:

1. **Overpass endpoint order.** Recommended: `overpass.private.coffee` first, `overpass-api.de` as the single fallback. This reverses the brief's suggestion: the OSM wiki (read 11 December 2026) says use of the main instance "in websites and apps that only use OpenStreetMap data" is "strongly discouraged", while private.coffee says any project may use it and has no rate limit. Section 5.
2. **Service roads off by default.** Recommended: yes, with an "include service roads" option (OSM-07). Parking aisles, driveways, drive-throughs and emergency access roads are always dropped. In the Kenilworth fixture, 402 of 622 ways are `service`.
3. **Private roads off by default.** Recommended: skip `access=private` and `motor_vehicle=private` (gated estates, private service roads) and count them in the summary. 119 ways in the Kenilworth fixture. No option for now.
4. **Publishing imported maps.** A saved map with imported roads is a derived database under ODbL: whoever shares it must keep the attribution and share it under ODbL too. The simulation results are not covered. Toast decides how example maps and shared maps are published (section 9). This summary is not legal advice.
5. **Optional, outside the code:** Rosmead Avenue (M28) is tagged `maxspeed=15` on 20 one-way ways in Kenilworth, almost certainly a mapping error. The importer treats it as suspect (section 7.4). Toast may want to correct it on openstreetmap.org.

## Contents

1. Decisions
2. What the fixtures showed (surprises)
3. Module layout and pipeline
4. Constants (`src/osm/config.ts`)
5. Fetching: endpoints, fallback, cache (OSM-02, OSM-05)
6. The query
7. Converting (OSM-02)
8. Simplifying (OSM-03), controls (OSM-04), restrictions and stops (OSM-08, OSM-09)
9. File format, version and attribution
10. Types
11. Tests
12. Proposed changes to the task list and to `sim-core.md`

---

## 1. Decisions

| Brief section | Decision | Change from the brief |
|---|---|---|
| 1 Data source | Overpass, `POST` form body `data=<query>`, two endpoints, one fallback attempt | Endpoint order reversed (Needs Toast 1) |
| 1 Query | Template in section 6: roads, their nodes, restriction relations, bus stops and taxi ranks in one request | Access filtering moved from the query to the converter, so skipped ways can be counted; restrictions and stops added so OSM-08 and OSM-09 need no second request |
| 2 Classes | As the brief. `service` and `living_street` off by default | `service` also drops `drive-through` and `emergency_access`; `access=private` skipped (Needs Toast 3) |
| 3 Direction | As the brief | Explicit `oneway=no` on a roundabout wins, with a warning; unknown `oneway` values fall back to the implied rules |
| 4 Speed | As the brief, plus `source:maxspeed` / `maxspeed:type` zone values, and a plausibility check | Tagged limits below 30 km/h on `tertiary` and above are treated as suspect |
| 5 Lanes, names | As the brief | `osmWayIds: number[]` and `osmIds: number[]` instead of single ids (merges join several OSM elements) |
| 6 Splitting | As the brief | Clipping cuts each way exactly at the box edge (a new node), instead of keeping the first node outside |
| 7 Signals and stops | Snap rule as the brief, run **after** OSM-03's topology pass, using the kept OSM node lists | `highway=traffic_signals` counts whatever its `crossing` tag says; only `highway=crossing` nodes are ignored. Clustering only joins signalised nodes linked by a road of 30 m or less |
| 7 Decision: `endControl` | **Confirmed**, and already adopted by `sim-core.md` section 14: `endControl: 'stop' \| 'give_way' \| null` on the edge ending at the junction; `node.type = 'stop_sign'` means an all-way stop | Whichever of CORE-06 and OSM-04 lands first adds the field (section 9) |
| 8 Limits | Confirmed: warn above 2 km², refuse above 4 km² or a side above 3 km, confirm above 3 000 edges | Measured on the fixtures (section 4) |
| 8 Cache | IndexedDB, 7 days, key from the rounded box, the class list and the query version | Maximum 20 entries; the query itself uses the rounded box so key and data match |
| 8 Licence | Attribution, licence and source list written into the map file **from OSM-02**, not OSM-05 | So no imported map is ever saved without attribution |

---

## 2. What the fixtures showed (surprises)

Both fixtures were fetched on 11 December 2026 with the template in section 6 (classes: the default list plus `living_street` and `service`), one request each, from `overpass-api.de` (a one-off developer query, which its policy allows).

| Fixture | Box (S, W, N, E) | Area | Size | Elements | Ways | Nodes | Relations | `highway=traffic_signals` | `highway=stop` | OSM data time |
|---|---|---|---|---|---|---|---|---|---|---|
| `tests/fixtures/overpass-kenilworth.json` | -34.0025, 18.4660, -33.9895, 18.4840 | 2.4 km² | 472 KB | 3 924 | 622 | 3 299 | 3 | 24 | 67 | 2026-12-11T07:16:59Z |
| `tests/fixtures/overpass-m3-newlands.json` | -33.9800, 18.4480, -33.9720, 18.4700 | 1.8 km² | 318 KB | 2 393 | 451 | 1 933 | 9 | 41 | 26 | 2026-12-11T07:18:01Z |

Findings (later tasks rely on these):

1. **The M3 at Newlands is `highway=trunk`, not `motorway`.** It is mapped as `Union Avenue` and `Paradise Road` with `ref=M3`, one-way dual carriageways, 60 and 80 km/h, two or three lanes, with signalised junctions. Neither fixture contains a motorway, so the motorway tests use small synthetic responses (section 11).
2. **Signals sit on the approach, at the stop line.** Around Main Road, Kenilworth Road and Rosmead Avenue most signals are nodes tagged `highway=traffic_signals` **plus** `crossing=traffic_signals`, 3 to 19 m before the junction: the signal and the pedestrian crossing at the stop line in one node. About a third carry `traffic_signals:direction`. Only 6 of 24 sit on a junction node. So "ignore `crossing=traffic_signals`" must mean ignore `highway=crossing` nodes; ignoring every node with `crossing=traffic_signals` would lose most real signals.
3. **24 `highway=crossing` + `crossing=traffic_signals` nodes** (signalised pedestrian crossings) in Kenilworth. Never signals for the import.
4. **Signals far from junctions.** Two on Harfield Road are 139 m and 162 m from the nearest junction (mid-block, ignored and counted). In the M3 box, two on Main Road are 101 m and 130 m away.
5. **Signals on "junctions" that are not junctions.** In the M3 box several signal nodes are where one road's way is split into two ways with the same name (`Union Avenue / Union Avenue`). They look like junctions until ways are merged. This is why controls run after OSM-03's degree-2 merge (section 8).
6. **Dual-carriageway signal clusters.** M3 / Newlands Avenue / Paradise Road: four signalised junction nodes 17 to 37 m apart. Claremont (Main Road, Sans Souci Road, Claremont Boulevard): four nodes 18 to 30 m apart. These are the clustering test cases.
7. **Stop signs are mapped well and recently.** 64 of 67 stop nodes in Kenilworth are on the approach, 3 to 11 m before the junction, with `direction=forward|backward`. Three junction nodes carry `stop=all` (Baker Road / Morgenrood Road, Baker Road / Robinson Road, Richmond Road / Summerley Road): all-way stops. Two junction nodes carry `direction=both`, which is ambiguous on a junction.
8. **Suspect speed limits.** Rosmead Avenue (secondary, M28) is `maxspeed=15` on 20 ways. Only 129 of 622 Kenilworth ways have `maxspeed`. The M3 box uses `source:maxspeed=sign` on 22 ways.
9. **Lanes and turn lanes are common.** Kenilworth: 125 ways with `lanes`, 22 with `lanes:forward`, 30 with `turn:lanes*`. Odd totals (`lanes=3` on two-way Main Road with `lanes:forward=2`, `lanes:backward=1`) are explained by the forward/backward tags.
10. **Access.** 119 Kenilworth ways are private (mostly service roads). 7 have `psv=no` only, which does not affect cars.
11. **Turn restrictions** exist: 3 in Kenilworth (all `via` a node), 9 in the M3 box (5 `via` a way). Two Kenilworth restrictions have `except=...;motorcar`, so they do not apply to cars at all. OSM-09 must read `except`.
12. **Bus stops and taxi ranks are almost absent.** None in the Kenilworth box, two bus stops (both "Claremont", not on a road way) in the M3 box, no taxi ranks. OSM-08's note that many stops are not in OSM is confirmed.
13. **Geometry quirks.** Kenilworth has 17 places where two segments join the same two junctions and one loop; the M3 box has 2 and 1. 343 and 340 way nodes lie outside the boxes, and in each fixture one way has no node inside the box at all (only a segment crosses it).
14. **Response order** is nodes, then ways, then relations, each in quadtile order, not id order. No element appears twice in these responses, but the stops block can repeat a node that the roads block already printed.

Size estimates (before clipping and simplification, default classes and access rules): Kenilworth gives about 214 ways, 380 segments and 716 edges for 2.4 km² (about 300 edges per km²); with service roads, about 1 800 edges. The M3 box gives about 854 edges for 1.8 km². So a 4 km² box gives about 1 200 edges by default and about 3 000 with service roads, which is where the confirmation threshold sits.

---

## 3. Module layout and pipeline

The import is not part of the simulation core. It lives in `src/osm/`, in TypeScript (OSM-02 depends on REPO-09, which depends on REPO-05). Every file except `overpass.ts` is pure: no DOM, no Leaflet, no `fetch`, no IndexedDB, no `Date`, no `Math.random`. `src/osm/` may import from `src/sim/index.ts` only (for `Graph`, `Node`, `Edge`, the limits and the projection). `src/app/` calls `src/osm/index.ts`.

| File | Task | Holds |
|---|---|---|
| `src/osm/config.ts` | OSM-02 (OSM-05 reviews) | Every constant in section 4, with the policy URLs in comments |
| `src/osm/types.ts` | OSM-02 | The types in section 10 |
| `src/osm/query.ts` | OSM-02; OSM-08, OSM-09 use its blocks | `roundBox`, `boxAreaKm2`, `checkBox`, `buildQuery`, `cacheKey` |
| `src/osm/overpass.ts` | OSM-02; OSM-05 tests it | `fetchOverpass` (network and cache; browser only) |
| `src/osm/tags.ts` | OSM-02 | `wayVerdict`, `parseDirection`, `parseMaxspeed`, `speedFor`, `lanesFor`, `turnLanesFor`, `roadName` |
| `src/osm/context.ts` | OSM-02; OSM-03 and OSM-04 use it | `ImportContext` and the graph surgery helpers that keep it in step: `mergeNodes`, `joinAtNode`, `splitEdgeAtPoint`, `removeEdgeAndPair` |
| `src/osm/convert.ts` | OSM-02 | `convertOverpass` |
| `src/osm/simplify.ts` | OSM-03 | `simplifyTopology`, `simplifyGeometry` |
| `src/osm/controls.ts` | OSM-04 | `applyControls` |
| `src/osm/restrictions.ts` | OSM-09 | `applyRestrictions` |
| `src/osm/stops.ts` | OSM-08 | `applyStops` |
| `src/osm/merge.ts` | OSM-07 | `mergeInto` (add an import to the current map) |
| `src/osm/index.ts` | OSM-02; each task adds its stage | `importOverpass` and the public exports |

Tests go in `tests/osm/` (the repo uses `tests/`, not `test/`), fixtures in `tests/fixtures/`.

### The pipeline

```ts
// index.ts
export function importOverpass(json: unknown, options: ImportOptions): ImportResult {
  const response = validateResponse(json);                  // throws OsmImportError (section 7.1)
  const { graph, ctx, summary } = convertOverpass(response, options);   // OSM-02
  simplifyTopology(graph, ctx, summary, options);           // OSM-03 (a), (c), (d), (e), (f): no-op until OSM-03
  applyControls(graph, ctx, summary, options);              // OSM-04: no-op until OSM-04
  applyRestrictions(graph, ctx, summary);                   // OSM-09
  applyStops(graph, ctx, summary);                          // OSM-08
  simplifyGeometry(graph, summary, options);                // OSM-03 (b): RDP last, it only drops control points
  finish(graph, summary, options);                          // limits check, names, attribution, counters
  return { graph, summary };
}
```

Order matters: controls need junctions as they will finally be (after degree-2 merges and the 20 m junction merge), but they also need the original OSM node positions, which `ctx` keeps (section 7.2). Restrictions need the final junctions too. RDP runs last because it is purely cosmetic.

The result is a **new** `Graph`; the live one is never touched. To apply it, the app calls `liveGraph.fromJSON(result.graph.toJSON())`. That reuses BUG-01's all-or-nothing loading, its validation and its `'import'` notification, and proves the import makes a valid file. Show `fromJSON`'s warnings (there should be none; a warning is a converter bug). Reset the simulation as for any import.

---

## 4. Constants (`src/osm/config.ts`)

```ts
export const OVERPASS_ENDPOINTS = [
  'https://overpass.private.coffee/api/interpreter',   // "no rate limit", any project (wiki, 11 Dec 2026)
  'https://overpass-api.de/api/interpreter',           // main instance; app use "strongly discouraged"
] as const;  // Needs Toast 1. https://wiki.openstreetmap.org/wiki/Overpass_API
// Fair use on overpass-api.de: about 10 000 requests and 1 GB a day per user, HTTP 429 when over the
// rate limit, 504 when resources are short, queues up to 15 s.
// https://dev.overpass-api.de/overpass-doc/en/preface/commons.html (read 11 Dec 2026)
export const QUERY_VERSION = 1;                 // bump when the query text changes; part of the cache key
export const SERVER_TIMEOUT_S = 25;             // [timeout:25]
export const SERVER_MAXSIZE = 67108864;         // [maxsize:67108864], 64 MB
export const CLIENT_TIMEOUT_MS = 45000;         // server 25 s + queue up to 15 s + transfer
export const MAX_RESPONSE_CHARS = 32 * 1024 * 1024;
export const CACHE_DAYS = 7;
export const CACHE_MAX_ENTRIES = 20;
export const BOX_WARN_KM2 = 2;                  // about the Kenilworth fixture
export const BOX_MAX_KM2 = 4;
export const BOX_MAX_SIDE_KM = 3;
export const EDGE_CONFIRM = 3000;               // CORE-12 has not profiled larger networks
export const ROUND_DECIMALS = 4;                // about 11 m

export const HIGHWAY_CLASSES = [                // order = rank, most important first (used for names and stop rules)
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
  'unclassified', 'residential', 'living_street', 'service',
] as const;
export type HighwayClass = typeof HIGHWAY_CLASSES[number];
export const DEFAULT_CLASSES: HighwayClass[] = HIGHWAY_CLASSES.filter((c) => c !== 'living_street' && c !== 'service');
export const MAJOR_CLASSES: HighwayClass[] = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'];   // for the speed plausibility check
export const DROPPED_SERVICE = ['parking_aisle', 'driveway', 'drive-through', 'emergency_access'];

export const SPEED = {
  motorway: 120,                                // motorway and motorway_link, urban or rural
  urban: 60, rural: 100,                        // ZA:urban, ZA:rural
  slow: 30,                                     // service and living_street, urban or rural
  zones: { 'za:urban': 60, 'za:rural': 100, 'za:motorway': 120 } as Record<string, number>,
  suspectBelow: 30,                             // tagged values below this on MAJOR_CLASSES are suspect
  mphToKmh: 1.609,
};  // https://wiki.openstreetmap.org/wiki/Key:maxspeed ; clamp to LIMITS.speedLimit (10..120)
export const LANES = { min: 1, max: 6 };

export const CONTROLS = {
  snapDistance: 40,       // m along the road from a signal or sign node to its junction
  ambiguousWithin: 5,     // m: two candidate junctions closer than this to equal are "ambiguous"
  clusterDistance: 30,    // m: signalised nodes joined by a road this short become one node
  clusterMaxSpan: 60,     // m: a cluster wider than this is not merged (reported instead)
};
export const ATTRIBUTION = '© OpenStreetMap contributors';
export const LICENSE = 'ODbL 1.0';
export const COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const LICENSE_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';
```

OSM-03's numbers (1.5 m RDP tolerance, 20 m junction merge, 5 m collapsed edge, 15 m stub) stay as in the brief and go in the same file under `SIMPLIFY`.

---

## 5. Fetching: endpoints, fallback, cache (OSM-02, OSM-05)

```ts
// overpass.ts (browser only)
export interface FetchResult { json: unknown; endpoint: string; fromCache: boolean; osmTimestamp: string | null; fetchedAt: string }
export class OverpassError extends Error { kind: 'busy' | 'aborted' | 'bad-query' | 'unavailable' | 'too-big' | 'bad-response'; }
export function fetchOverpass(bounds: Bounds, classes: HighwayClass[], opts?: { signal?: AbortSignal; blocks?: QueryBlocks; fetchImpl?: typeof fetch; cache?: OverpassCache | null; now?: () => number }): Promise<FetchResult>;
```

1. `box = roundBox(bounds)`; `query = buildQuery(box, classes, blocks)`; `key = cacheKey(box, classes, blocks)`.
2. **One at a time.** A module-level flag; a second call while one runs rejects with `busy` (the button is disabled anyway).
3. **Cache first.** If the cache has `key` and `now() - storedAt < CACHE_DAYS` days, return it (`fromCache: true`). No request.
4. **Request.** `POST` to `OVERPASS_ENDPOINTS[0]`, header `Content-Type: application/x-www-form-urlencoded`, body `'data=' + encodeURIComponent(query)`. Browsers send `Referer`, which identifies the site; `User-Agent` cannot be set (scripts and tests outside the browser set one, for example `traffic-simulator-dev-fixture`). Abort after `CLIENT_TIMEOUT_MS`.
5. **Outcome of one attempt:**
   - 200 and the body parses as JSON with an `elements` array and no `remark` containing `error`, `timed out` or `out of memory` (case-insensitive): success. **Overpass returns 200 with a `remark` and partial data when a query fails at run time**: never use such a response.
   - 400: `bad-query` (a bug in `buildQuery`). No fallback.
   - 429, 5xx, a network error, the client timeout, a body over `MAX_RESPONSE_CHARS`, unparseable JSON, or a failure `remark`: try the next endpoint **once**, immediately (it is a different server, so waiting gains nothing). If that also fails: `unavailable`, with the message "OpenStreetMap's road service is busy or unavailable. Please try again in a few minutes." No further retries, no loop.
   - The caller's `signal` aborted: `aborted`, no fallback, nothing cached.
6. **Store** successful responses: `{ key, storedAt: now(), endpoint, osmTimestamp: json.osm3s?.timestamp_osm_base ?? null, json }`. Evict the oldest entries above `CACHE_MAX_ENTRIES`. IndexedDB database `traffic-sim-osm`, version 1, object store `overpass`, key path `key`. If IndexedDB is missing or throws (private windows), carry on without a cache.
7. `fetchedAt` is `new Date(storedAt).toISOString()`. `overpass.ts` is app-side code and may use `Date`.

`OverpassCache` is an interface (`get`, `put`, `prune`) so tests pass an in-memory one and `fetchImpl` a mock (`overpass: second call for the same box uses the cache`, `overpass: 429 falls back once then fails with a message`, `overpass: sends one request at a time`, `overpass: a 200 with a runtime error remark counts as a failure`).

CORS: `overpass-api.de` answers cross-origin requests. OSM-02 must confirm private.coffee does too, with one manual import from the dev server; if it does not, swap the order and tell Toast.

---

## 6. The query

### Box rounding

```ts
export function roundBox(b: Bounds): Bounds;
// south = floor(b.south * 1e4 + 1e-6) / 1e4; west = floor(b.west * 1e4 + 1e-6) / 1e4
// north = ceil(b.north * 1e4 - 1e-6) / 1e4;  east = ceil(b.east * 1e4 - 1e-6) / 1e4
// Rounds outwards to 4 decimals. The 1e-6 guards float error: without it 18.4840 * 1e4 is 184840.00000000003
// and ceil gives 18.4841 (found while writing the fixtures). Print with toFixed(4).
```

The query, the cache key and the converter's clip all use the **rounded** box, so a cached response and its box always agree.

### Box check

```ts
export function boxAreaKm2(b: Bounds): { widthKm: number; heightKm: number; areaKm2: number };
// widthKm  = (east - west) * cos(midLat * PI / 180) * 111.320
// heightKm = (north - south) * 110.574          (same constants as sim-core's createProjection)
export function checkBox(b: Bounds): { ok: boolean; warn: boolean; message: string; widthKm: number; heightKm: number; areaKm2: number };
```

- Not ok: any value not finite; `north <= south`; `east <= west`; latitude outside -85 to 85; a side above 3 km; area above 4 km². Message: "This area is too big to import (x.x km²). Zoom in until it is under 4 km²."
- Warn: area above 2 km². Message: "This is a large area (x.x km²). The import may be slow."
- Otherwise ok, no warning, message "".

### Template

`buildQuery(box: Bounds, classes: HighwayClass[], blocks: QueryBlocks = { restrictions: true, stops: true }): string`. `classes` must all be in `HIGHWAY_CLASSES`, else throw (never put other text into the query). Sort them alphabetically. Include the `service` filter only when `service` is among the classes. Lines end with `\n`. With the fixture's settings it produces exactly this (Kenilworth box):

```
[out:json][timeout:25][maxsize:67108864];
way["highway"~"^(living_street|motorway|motorway_link|primary|primary_link|residential|secondary|secondary_link|service|tertiary|tertiary_link|trunk|trunk_link|unclassified)$"]["area"!="yes"]["service"!~"^(parking_aisle|driveway|drive-through|emergency_access)$"](-34.0025,18.4660,-33.9895,18.4840)->.roads;
(.roads; node(w.roads););
out body qt;
rel(bw.roads)["type"="restriction"];
out body qt;
(
  node["highway"="bus_stop"](-34.0025,18.4660,-33.9895,18.4840);
  node["public_transport"="platform"]["bus"="yes"](-34.0025,18.4660,-33.9895,18.4840);
  nwr["amenity"="taxi"](-34.0025,18.4660,-33.9895,18.4840);
);
out center qt;
```

Notes:

- `node(w.roads)` fetches every node of every road way, inside the box or not, with its tags (signals, stops) and coordinates. Ways that cross the box come back whole; the converter clips them.
- Do not use a global `[bbox:...]` setting: put the box on each statement, so the recursion is never limited by it.
- Access rules (`access`, `motor_vehicle`, `motorcar`, bus-only) are **not** in the query: the converter applies them and counts what it skipped, which the brief's summary needs.
- `out center` gives taxi ranks mapped as areas a centre point (OSM-08). Elements from the stops block may repeat nodes already printed; the converter deduplicates.
- `blocks.restrictions` and `blocks.stops` can be switched off, but leave them on: they add little (3 and 0 elements in Kenilworth) and save a second request when OSM-08 and OSM-09 land. They are part of the cache key.
- Paste the query into https://overpass-turbo.eu/ to check it by eye.

```ts
export function cacheKey(box: Bounds, classes: HighwayClass[], blocks: QueryBlocks): string;
// `q${QUERY_VERSION}|${s},${w},${n},${e}|${[...classes].sort().join(',')}|r${+blocks.restrictions}s${+blocks.stops}` (numbers with toFixed(4))
```

---

## 7. Converting (OSM-02)

### 7.1 Validating the response

`validateResponse(json)`: an object with an `elements` array, else throw `OsmImportError('This is not an OpenStreetMap response.')`. A `remark` matching `/error|timed out|out of memory/i` throws `OsmImportError('OpenStreetMap could not finish this request. Try a smaller area.')`. Then:

- Index elements by `type` and `id`. A repeated `(type, id)`: keep the first; if a later copy has `tags` and the first has none, take its tags.
- Node: needs finite `lat` and `lon` (note: Overpass says `lon`, the graph says `lng`). Way: needs a `nodes` array of numbers. Others are ignored.
- **Sort** ways by id ascending, and process everything in that order. The response order (quadtile) must never affect the result.

### 7.2 Which ways (`wayVerdict(tags, classes)`)

In this order, first match wins; each reason has a counter in `summary.ways.skipped`:

| Test | Verdict |
|---|---|
| no `highway`, or not in `options.classes` | `wrongClass` |
| `area=yes` | `area` |
| `highway=service` and `service` in `DROPPED_SERVICE` | `serviceKind` |
| (`access`, `motor_vehicle` or `motorcar` is `no` or `private`) and (`bus` or `psv` is `yes` or `designated`) | `busOnly` |
| `access`, `motor_vehicle` or `motorcar` is `private` | `private` |
| `access`, `motor_vehicle` or `motorcar` is `no` | `noAccess` |
| fewer than 2 nodes with coordinates, or any node missing | `badGeometry` |
| otherwise | use it |

`destination`, `customers`, `delivery`, `permissive`, `yes` and `psv=no` do not skip a way.

### 7.3 Direction (`parseDirection(tags)`)

Returns `{ dir: 'forward' | 'backward' | 'both'; warn: null | 'reversible' | 'roundaboutTwoWay' | 'unknownOneway' }`:

1. `oneway` in `yes`, `true`, `1`: forward.
2. `oneway` in `-1`, `reverse`: backward.
3. `oneway` in `reversible`, `alternating`: both, warn `reversible`.
4. `oneway` in `no`, `false`, `0`: both (explicit wins); if also a roundabout, warn `roundaboutTwoWay`.
5. Any other `oneway` value: warn `unknownOneway`, then use the implied rules below.
6. Implied: `junction` in `roundabout`, `circular`: forward. `highway` in `motorway`, `motorway_link`: forward. Otherwise both.

Ignore `oneway:conditional`, `oneway:bicycle`, `oneway:bus`. `highway=mini_roundabout` on a node is a plain junction. Count roundabout ways in `summary.roundabouts`; when above 0, add the warning "Roundabouts were imported as one-way rings. Vehicles do not yet give way to traffic on the roundabout (CORE-06)."

**Backward ways are reversed before anything else**: reverse the node list, and from then on read per-direction tags with `:backward` for the single direction of travel. Define `travelSuffix(edgeRunsWithWay) = edgeRunsWithWay ? 'forward' : 'backward'`.

### 7.4 Speed (`speedFor(tags, highway, suffix, area)`)

```ts
export function parseMaxspeed(raw: string | undefined): number | null;   // km/h integer, or null when unusable
```

- Split on `;`, parse each part, return the lowest non-null.
- Each part, trimmed and lower case: `^\d+(\.\d+)?$` gives `round(n)`; `^\d+(\.\d+)?\s*(km/h|kmh|kph)$` gives `round(n)`; `^\d+(\.\d+)?\s*mph$` gives `round(n * 1.609)`; a key of `SPEED.zones` (`za:urban` and so on) gives its value; `none`, `signals`, `walk`, `variable` and anything else give null. Zero or negative gives null.

`speedFor` for one direction:

1. `parseMaxspeed(tags['maxspeed:' + suffix])`, else `parseMaxspeed(tags.maxspeed)`, else the zone in `tags['source:maxspeed']` or `tags['maxspeed:type']` (`ZA:urban` and so on; `sign` is not a zone). Any of these gives `speedSource: 'tag'`.
2. **Plausibility:** a tagged value below `SPEED.suspectBelow` (30) on a `MAJOR_CLASSES` road is suspect: ignore it, use the default, `speedSource: 'default'`, count `summary.speeds.suspect` and add one warning per road name: "Rosmead Avenue is tagged 15 km/h in OpenStreetMap, which looks wrong; 60 km/h was used. Please check it."
3. Default: `motorway`, `motorway_link`: 120. `service`, `living_street`: 30. Everything else: 60 for `area: 'urban'` (the default), 100 for `'rural'`. `speedSource: 'default'`, count `summary.speeds.defaulted`.
4. Clamp to `LIMITS.speedLimit` (10 to 120); count `summary.speeds.clamped` when it changed anything.

Always add the note "Speed limits that were not in OpenStreetMap were guessed. Check the main roads: Cape Town's signed limits are often lower." when `defaulted > 0`.

### 7.5 Lanes, turn lanes, names

```ts
export function lanesFor(tags, dir: 'forward' | 'backward' | 'both', suffix): { lanes: number | undefined; oddSplit: boolean };
```

- One-way way: `lanes` is for the one direction.
- Two-way way: `lanes:<suffix>` if present; otherwise total `n = lanes`: `n === 1` gives 1 each way (narrow residential, no warning); otherwise forward `ceil(n / 2)`, backward `floor(n / 2)`, and `oddSplit = n % 2 === 1` (count once per way in `summary.lanes.oddSplit`).
- Parse with `/^\d+$/`; anything else is undefined. Clamp to 1 to 6. **Untagged means `lanes` is left out** of the edge (absent means unknown; ADV-01 treats it as 1).

`turnLanesFor`: one-way: `turn:lanes`; two-way: `turn:lanes:<suffix>`. Stored raw as `turnLanes`, unparsed (ADV-03). Absent when absent.

`roadName(tags) = tags.name ?? tags.ref ?? null`. All edges from a way share it.

### 7.6 Clipping

Work in degrees inside the rounded box (planar is fine at this size). For each kept way, in id order, walk its (direction-corrected) node list and clip each segment against the box with Liang-Barsky. Points on the box edge count as inside (tolerance 1e-9 degrees). The result is zero or more **runs**: lists of points, each either an OSM node id (positive) or a **cut point** created where a segment crosses the box edge.

- Cut points get synthetic ids `-1, -2, ...` in creation order, stored in `ctx.osmNodes` with their `lat`, `lon` and no tags, so every later step treats them like nodes. They are never written to the file's `osmIds`.
- A run end is a **boundary end** when the way continued beyond it: a cut point, or an OSM node on the box edge where the way carries on outside.
- A way can leave and re-enter: it then gives several runs. A way with only a segment crossing the box gives one run of two cut points.
- A run with fewer than 2 points, or of zero length, is dropped.

### 7.7 Junctions, segments and ids

1. Count, over all runs, how many runs use each point id (`use`). A point is a **junction** when `use >= 2`, it is the first or last point of a run, or it appears twice in one run.
2. Cut each run at every junction. A **segment** is `{ wayId, points: number[] (junction, interior points..., junction), dir }`. Interior points become `controlPoints`.
3. **Duplicates and loops,** checked per segment in creation order, against the **directed** pairs that already exist (a two-way segment claims both directions):
   - Start equals end (a loop), or a directed pair already exists: if the segment has at least one interior point, split it at interior point `floor((k - 1) / 2)` of its `k` interior points; that point becomes a junction (a graph node) and both halves are checked again. Count `summary.duplicatesSplit` or `loopsSplit`.
   - No interior point (a second straight segment between the same two junctions in the same direction): drop it and count `summary.duplicatesDropped`. It is the same road twice.
   - Two one-way segments in **opposite** directions between the same two junctions are fine and are not paired.
4. **Ids.** Walk segments in creation order (ways by id, runs in order, segments along the run). A junction gets `node_<k>` (k from 0) the first time it is the start or end of a segment. Each segment makes its forward edge `edge_<m>`, then its reverse edge `edge_<m+1>` if two-way. Set `nodeCounter` and `edgeCounter` to the next free numbers. Build `Node` and `Edge` objects directly and put them in the maps (as `fromJSON` does); do not call `addNode` or `addEdge`, whose counters and duplicate rule would interfere.
5. **Edges.** Forward: `controlPoints` from the interior points in travel order, as `{ lat, lng }`. Reverse: a reversed copy. `pairedEdgeId` both ways. Per-direction fields come from 7.4 and 7.5 with the matching suffix, so the two halves of a road can differ in speed and lanes (this differs from `Graph.pairEdges`, which copies the speed; that is fine). Fields: `name`, `highway`, `lanes`, `turnLanes`, `speedSource`, `osmWayIds: [wayId]`.
6. **Nodes.** `osmIds: [id]` for an OSM node (left out for cut points). `type`: `inflow_outflow` with `inflowRate: 0` for a boundary end, otherwise `none`. `phaseTimings: {}`.
7. **Names.** A boundary node: `"<road name> (<side> edge)"`, where side is `north`, `south`, `east` or `west`, from the box edge it lies on (corner: north or south first), and the road name is `"Unnamed road"` when missing. Other nodes: the distinct road names of the edges touching it, ordered by class rank (`HIGHWAY_CLASSES` order) then alphabetically, at most three, joined with `" / "`, for example `Main Road / Kenilworth Road`. No names: `Intersection <k>` (the `Node` default).

`ctx` after conversion (section 10): the projection centred on the box, every OSM node by id (plus the cut points), the used ways, `graphNodeOf` (point id to graph node id) and `edgePoints` (edge id to its point ids in travel order, ends included).

### 7.8 Finishing (`finish`)

- If the graph has more than `MAX_NODES` (5 000) nodes or `MAX_EDGES` (20 000) edges (the `fromJSON` limits), throw `OsmImportError` with a "zoom in" message. Above `EDGE_CONFIRM` edges, set `summary.needsConfirmation = true`; the UI asks before applying.
- Fill `graph.attribution`, `graph.license` and append to `graph.sources` (section 9).
- `summary.warnings` is ordered by stage, then by the order found. No duplicates of the same message.
- Determinism: the same response and options must give a byte-identical `toJSON()`. No `Set` or `Map` iteration over objects decides anything; iterate in id or creation order.

---

## 8. Simplifying (OSM-03), controls (OSM-04), restrictions and stops (OSM-08, OSM-09)

### 8.1 Keeping `ctx` in step (OSM-03 and OSM-04)

All graph surgery goes through `context.ts`, so `ctx.edgePoints` and `ctx.graphNodeOf` never go stale:

```ts
/** Joins the two edges through a degree-2 node (and their pairs); points concatenated, the node becomes a control point. */
export function joinAtNode(graph: Graph, ctx: ImportContext, nodeId: string): boolean;   // false when refused
/** Merges nodes into the one with the lowest id number, at their centroid; drops edges between them; rewires the rest. */
export function mergeNodes(graph: Graph, ctx: ImportContext, nodeIds: string[], summary: ImportSummary): string; // kept id
/** Splits an edge (and its pair) at one of its control points, which becomes a new node. */
export function splitEdgeAtPoint(graph: Graph, ctx: ImportContext, edgeId: string, pointIndex: number): string; // new node id
export function removeEdgeAndPair(graph: Graph, ctx: ImportContext, edgeId: string): void;
```

Rules for `mergeNodes`: never merge an `inflow_outflow` node; the kept node gets every member's `osmIds` (sorted) and `graphNodeOf` points all of them at it; type precedence `traffic_light`, then `stop_sign`, then `none`; `phaseTimings` reset to `{}`; name recomputed (7.7). After rewiring, a repeated directed pair is resolved with the duplicate rule of 7.7 (split at a middle control point, or drop when straight), and edges that became loops are dropped. Both OSM-03's 20 m junction merge and OSM-04's signal clustering call this one function, so clustering happens in one place.

`joinAtNode` refuses when the join would create a loop or a repeated directed pair (keep the node), and requires equal `name`, `highway`, `speedLimit`, `speedSource`, `lanes`, `turnLanes` on both sides and the same one-way or two-way shape. New edges keep the first edge's id; `osmWayIds` are concatenated without repeats.

A **real junction** from here on: a node with at least three distinct neighbouring nodes, or a boundary node, or a dead end (one neighbour). After OSM-03, every other node has two neighbours and was kept because the join was refused (different attributes).

### 8.2 Controls (OSM-04): signals, stops, give-way

Runs after `simplifyTopology`. Distances are measured along `ctx.edgePoints`, projected with `ctx.projection`.

**Walking ahead.** `walkAhead(from: pointId on edge e, limit)`: distance from the point to the end of `e`; if the end node is not a real junction, carry on along its single onward edge (not the U-turn), and so on, until a real junction, a boundary node, a dead end, or `limit`. Returns `{ nodeId, lastEdgeId, distance } | null`.

**Is edge `e` running with way `W` at point `s`?** Let `next` be the point after `s` in `ctx.edgePoints[e]` (or the one before, if `s` is last, reversing the answer). If `W.nodes[k + 1] === next` where `W.nodes[k] === s`, it runs with the way; if `W.nodes[k - 1] === next`, against it. Use the original (unreversed) OSM node order of `W`.

**Signals.** Every node with `highway=traffic_signals`, in id order, whatever its `crossing` tag. Ignore nodes with only `highway=crossing` (count `ignoredCrossing`). For a signal node `s`:

1. If `ctx.graphNodeOf` has `s` and it is a real junction (not a boundary): that node is signalised (`onJunction`).
2. Otherwise collect candidates: for every edge `e` whose points contain `s` as an interior point, `walkAhead(s on e, 40 m)`. Ending at a boundary node or a dead end is no candidate.
3. Direction: `d = tags['traffic_signals:direction'] ?? tags.direction`. If `d` is `forward` (or `backward`), keep only candidates whose edge runs with (or against) the way at `s`. Any other value (`both`, a number, a compass point, missing) keeps all.
4. None left: ignore, count `ignoredMidBlock` (the Harfield Road signals). One left: signalise its node (`snapped`). Two or more: take the nearest; if the second is within `ambiguousWithin` (5 m) of it, signalise both and add the OSM id and both node names to `summary.signals.ambiguous`.
5. Set `type = 'traffic_light'` on each signalised node, leave `phaseTimings` `{}` (15 s default, BUG-08 shape).
6. **Cluster:** union every pair of signalised nodes joined by an edge (either direction) whose length is at most `clusterDistance` (30 m). For each group of two or more whose largest pairwise distance is at most `clusterMaxSpan` (60 m), `mergeNodes`. Larger groups are not merged; list them in `summary.signals.clustersTooLarge`.
7. Add the warning: "<n> traffic lights were imported with default timings (15 s green, no right-turn arrows). OpenStreetMap does not hold real timings: please check them." Large clusters and 5 or more arms get "This junction has <n> roads; check its phases." (CORE-10 improves phase grouping.)

**Stop and give-way signs.** Every node with `highway=stop` or `highway=give_way`, in id order:

1. On a real junction with `stop=all` (stops only): the junction is an all-way stop.
2. On a real junction with `direction=forward|backward`: mark the incoming edges at that node that lie on the node's way(s) and arrive with (forward) or against (backward) the way.
3. On a real junction with no usable direction (missing or `both`): if its ways differ in class, mark the incoming edges of the lowest-ranked class; otherwise count it in `ambiguous` and mark nothing.
4. Not on a junction: candidates and direction filter as for signals (steps 2 and 3); mark the `lastEdgeId` of the chosen walk. No candidate within 40 m: `ignored` (the Edward Street stops at 76 m and 85 m).
5. Marking sets `endControl = 'stop'` or `'give_way'` on the edge; `'stop'` beats `'give_way'`. Never mark an edge that ends at a `traffic_light` node (count `ignoredAtSignal`).
6. **All-way stops:** a junction from rule 1, or a junction with at least three incoming edges where every incoming edge is now `'stop'`, gets `type = 'stop_sign'` and all its incoming edges `endControl = 'stop'`. A `traffic_light` node is never changed.
7. Add the note: "Stop and yield signs were recorded. Vehicles do not obey them yet (CORE-06, CORE-07)." until CORE-06 and CORE-07 have landed.

### 8.3 Restrictions (OSM-09) and stops (OSM-08)

- Read `type=restriction` relations. Skip (count `notImported`, with the reason) when: `except` lists `motorcar`; the key is `restriction:conditional` or a vehicle-specific `restriction:<vehicle>` other than `motorcar`; the `via` is a way (5 in the M3 fixture); a member is missing; or the `from`, `via` and `to` cannot be found in the simplified graph. Map with `ctx`: the via node is `ctx.graphNodeOf.get(via)`; the from edge is the incoming edge at that node whose `osmWayIds` contain the `from` way, and the to edge the outgoing edge whose `osmWayIds` contain the `to` way. Then as the brief.
- Stops (as built): `applyStops` runs after `simplifyGeometry` so the distance along the road is measured on the final line. Candidates: `highway=bus_stop` nodes (bus), `public_transport=platform` + `bus=yes` nodes (bus; dropped when a `highway=bus_stop` node is within 25 m, the same stop mapped twice) and `amenity=taxi` nodes, ways and areas (taxi; the way's or area's `center`). Each snaps to the nearest road line within 25 m, else it is counted skipped (`tooFar`). On a two-way road the half that has the stop on its left (we drive on the left) owns it; a one-way road takes it from either side. The stop is stored as an ADV-05 `RoadStop` (`s` metres along that road, moved into `stopRange`; `bay` is true for any `bus_bay` value but `no`; dwell the kind's default; optional `name` from the `name` tag). A stop within `MIN_STOP_GAP` (8 m) of one already on that road is merged into it (it lends its name if the first has none). The brief's `offsetM` is not used: ADV-05's `s` is the same thing. Summary: `summary.stops` and a warning when any were skipped. Add to my map (`mergeGraphs`) carries stops of new roads and adds the imported ones to a road that is already there if no stop of the map is within 8 m.

---

## 9. File format, version and attribution

New fields, all optional, so every existing file still loads. `Graph`, `Node`, `Edge`, `toJSON` and `fromJSON` carry them; the simulation ignores them (`buildNetwork` must copy only the fields it knows).

```ts
// on Edge
name?: string;                 // road name or ref
highway?: HighwayClass;        // OSM class
lanes?: number;                // 1..6, this direction only; absent = unknown (ADV-01 treats as 1)
turnLanes?: string;            // raw turn:lanes for this direction (ADV-03)
speedSource?: 'tag' | 'default';
osmWayIds?: number[];          // positive integers, in travel order
endControl?: 'stop' | 'give_way' | null;   // sim-core section 14; see below
// on Node
osmIds?: number[];             // positive integers, sorted
// top level
attribution?: string;          // "© OpenStreetMap contributors"
license?: string;              // "ODbL 1.0"
sources?: OsmSource[];         // one per import, oldest first
interface OsmSource { kind: 'overpass'; endpoint: string; osmTimestamp: string | null; fetchedAt: string; box: Bounds; classes: HighwayClass[] }
```

Rules:

- `toJSON` writes an optional field only when it is set (no `null` noise), except `endControl`, which follows CORE-06's rule. It writes `attribution`, `license` and `sources` whenever `sources` is non-empty.
- `fromJSON` validates each field: wrong types are dropped with a warning (for example "Road "edge_4" had an unreadable lane count, so it was dropped."); `lanes` clamped to 1 to 6; `highway` must be in `HIGHWAY_CLASSES`; ids must be positive integers. If `sources` is a non-empty valid array, `attribution` and `license` are set to the standard strings whatever the file says, so an edit cannot strip them.
- Editing keeps the fields: a split road keeps `name`, `highway` and `osmWayIds` on both parts; a new road drawn by hand has none. Changing a speed by hand **removes** `speedSource` (the value no longer comes from OSM, and the UI only highlights `'default'`).

**Version chain** (sim-core section 19: every format change bumps `MAP_FILE_VERSION` by one, whatever is next, with one migration):

| Task | Change | Migration |
|---|---|---|
| OSM-02 | edge `name`, `highway`, `lanes`, `turnLanes`, `speedSource`, `osmWayIds`; node `osmIds`; top-level `attribution`, `license`, `sources` | none needed (all optional); bump so an older app refuses the file instead of dropping the attribution on save |
| CORE-06 **or** OSM-04, whichever lands first | edge `endControl` | none; bump (sim-core's reason). The later task reuses the field and does not bump |
| OSM-08 | edge `stops` | none; bump |
| OSM-09 | node `bannedTurns` | none; bump |

If `src/sim/migrations.ts` does not exist yet when OSM-02 lands (BUG-08 converted version 1 inline in `fromJSON`), OSM-02 creates it as sim-core section 19 describes, with the identity migration for its step.

**Attribution in the app** (OSM-05): the import dialog and the map's attribution control show "© OpenStreetMap contributors" linked to the copyright page; the Help modal gets "Where the roads come from". The file fields above come with OSM-02.

**Publishing (Needs Toast 4).** Plain summary: OSM data is under the Open Database Licence. A saved map containing imported roads is a "derivative database". Using it privately needs nothing. Sharing the file publicly (for example as an example map on the site) needs the attribution kept and the file offered under ODbL too. Screenshots and simulation results are "produced works": they need the attribution line ("© OpenStreetMap contributors") but not the share-alike. Example maps (UX-07) that contain imported roads should therefore say so in the file and on the page.

---

## 10. Types

```ts
// types.ts
export interface Bounds { south: number; west: number; north: number; east: number }   // degrees; same shape as Graph.getBounds()
export interface QueryBlocks { restrictions: boolean; stops: boolean }

export interface OverpassNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
export interface OverpassWay { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string>; center?: { lat: number; lon: number } }
export interface OverpassRelation { type: 'relation'; id: number; members: { type: 'node' | 'way' | 'relation'; ref: number; role: string }[]; tags?: Record<string, string> }
export interface OverpassResponse {
  version?: number; generator?: string;
  osm3s?: { timestamp_osm_base?: string; copyright?: string };
  remark?: string;
  elements: (OverpassNode | OverpassWay | OverpassRelation)[];
}

export interface ImportOptions {
  box: Bounds;                    // the rounded box the query used (roundBox)
  classes: HighwayClass[];        // DEFAULT_CLASSES unless the user chose otherwise
  area: 'urban' | 'rural';        // default 'urban'
  source: { endpoint: string; osmTimestamp: string | null; fetchedAt: string };  // from FetchResult; keeps the converter pure
}

export interface ImportResult { graph: Graph; summary: ImportSummary }
export class OsmImportError extends Error {}    // message safe to show

export interface ImportContext {
  projection: Projection;                       // createProjection at the box centre (sim-core section 6)
  osmNodes: Map<number, { lat: number; lon: number; tags: Record<string, string> }>;  // includes cut points (negative ids)
  ways: Map<number, OverpassWay>;               // used ways, original node order
  relations: OverpassRelation[];                // id order
  extraNodes: OverpassNode[];                   // nodes and centres from the stops block, id order
  graphNodeOf: Map<number, string>;             // point id -> graph node id (only points that are graph nodes)
  edgePoints: Map<string, number[]>;            // edge id -> point ids in travel order, both ends included
}

export interface ImportWarning { code: string; message: string }

export interface ImportSummary {
  box: Bounds; areaKm2: number; osmTimestamp: string | null;
  ways: {
    received: number; used: number;
    skipped: { wrongClass: number; area: number; serviceKind: number; busOnly: number; private: number; noAccess: number; badGeometry: number; outsideBox: number };
  };
  nodes: number; edges: number; junctions: number; boundaryNodes: number; deadEnds: number;
  oneWayEdges: number; twoWayRoads: number; roundabouts: number;
  duplicatesSplit: number; duplicatesDropped: number; loopsSplit: number;
  speeds: { fromTag: number; defaulted: number; suspect: number; clamped: number };   // counted per edge
  lanes: { tagged: number; oddSplit: number };
  needsConfirmation: boolean;
  simplify?: { nodesBefore: number; edgesBefore: number; nodesAfter: number; edgesAfter: number; joined: number; junctionsMerged: number; stubsRemoved: number; componentsDropped: number; edgesDropped: number };  // OSM-03
  signals?: { found: number; onJunction: number; snapped: number; ignoredMidBlock: number; ignoredCrossing: number; ignoredBoundary: number; clustersMerged: number; clustersTooLarge: string[]; signalisedNodes: number; ambiguous: { osmId: number; nodeNames: string[] }[] };  // OSM-04
  signs?: { stops: number; giveWays: number; approachesMarked: number; allWayStops: number; ignored: number; ignoredAtSignal: number; ambiguous: number[] };  // OSM-04, OSM ids
  restrictions?: { found: number; imported: number; notImported: { osmId: number; reason: string }[] };  // OSM-09
  stops?: { found: number; snapped: number; skipped: number };  // OSM-08
  warnings: ImportWarning[];
}
```

`summary.ways.skipped.outsideBox` counts kept ways whose clip gave no run. `junctions` counts nodes that are neither boundary nodes nor dead ends.

---

## 11. Tests

Fixtures: `tests/fixtures/overpass-kenilworth.json` and `tests/fixtures/overpass-m3-newlands.json` (section 2). Never refetch them in a test; they are frozen. Small cases use a helper, `tests/osm/helpers.ts`:

```ts
/** Builds an Overpass-shaped response. Coordinates in degrees; put synthetic cases inside SYNTH_BOX. */
export const SYNTH_BOX = { south: -34.0100, west: 18.4600, north: -34.0000, east: 18.4720 };   // about 1.1 x 1.1 km
export function overpass(spec: { nodes: [id: number, lat: number, lon: number, tags?: Record<string, string>][]; ways: [id: number, nodeIds: number[], tags: Record<string, string>][]; relations?: OverpassRelation[]; remark?: string }): OverpassResponse;
export function options(over?: Partial<ImportOptions>): ImportOptions;   // SYNTH_BOX, DEFAULT_CLASSES, urban, a fixed source
```

For synthetic geometry, 0.0001 degrees is about 11 m north-south and 9.2 m east-west here.

**OSM-02** (`tests/osm/convert.test.ts`, `tests/osm/query.test.ts`, `tests/osm/tags.test.ts`, `tests/graph.test.js` or its TypeScript successor). The brief's nine, made concrete:

1. `convert: kenilworth fixture builds a graph with more than 50 edges and no edge with start === end` (options: the fixture box, default classes).
2. `convert: oneway=-1 reverses node order` (synthetic: way 1-2-3 with `oneway=-1` gives one edge from node 3's graph node to node 1's, control point at node 2).
3. `convert: roundabout ways are one-way and clockwise as tagged` (synthetic: a closed ring of 6 nodes drawn clockwise, `junction=roundabout`, two roads joining it; every ring edge is one-way; the signed area of the ring polygon in projected metres, `sum(x1*y2 - x2*y1) / 2`, is negative).
4. `convert: two-way way gives two edges with pairedEdgeId set both ways` (and the reverse edge's control points are the reverse of the forward one's).
5. `convert: parallel ways between the same junctions produce no null addEdge` (synthetic: two ways from A to B, one straight, one bent; plus a third straight duplicate; result: no repeated directed pair, `duplicatesSplit` 1, `duplicatesDropped` 1; also run on the Kenilworth fixture and assert no repeated directed pair).
6. `convert: maxspeed parses 60, 40 mph, ZA:urban and falls back to 60` (unit tests of `parseMaxspeed`: `'60'` 60, `'60 km/h'` 60, `'40 mph'` 64, `'ZA:urban'` 60, `'ZA:rural'` 100, `'50;40'` 40, `'none'`, `'signals'`, `'walk'`, `''`, `'abc'` null; and `speedFor` falls back to 60 urban, 100 rural, 30 for service).
7. `convert: motorway with no maxspeed gets 120` (synthetic: `highway=motorway` with no `oneway` is one edge at 120; `motorway` with `oneway=no` is two edges).
8. `convert: ways crossing the box are clipped and the cut end is inflow_outflow` (synthetic: a way from inside to 200 m outside; the last node lies on the box edge within 1e-9 degrees, has no `osmIds`, is `inflow_outflow` with `inflowRate` 0 and is named `"<name> (north edge)"`; and on the Kenilworth fixture, every node lies inside the box).
9. `graph: toJSON then fromJSON round-trips the new fields` (every field of section 9, including `sources`; and a version 2 file without them still loads with no warnings).

Also:

10. `convert: kenilworth result reloads through fromJSON with no warnings` (the import makes a valid file).
11. `convert: is deterministic, and element order does not matter` (same input twice gives identical `toJSON()`; a reversed `elements` array gives the same).
12. `convert: service roads only when chosen; parking aisles never` (Kenilworth: no `highway: 'service'` edge by default; with `service` chosen there are some, and none from a way tagged `service=parking_aisle` in a synthetic case).
13. `convert: private, no-access and bus-only ways are skipped and counted` (Kenilworth: `skipped.private > 0`; synthetic: `access=no` + `bus=yes` counts as `busOnly`).
14. `convert: a suspect maxspeed on a secondary road uses the default` (Kenilworth: every edge named `Rosmead Avenue` has `speedLimit` 60 or a tagged value of 30 or more, and a warning names Rosmead Avenue).
15. `convert: lanes split per direction` (synthetic: `lanes=3`, `lanes:forward=2`, `lanes:backward=1` gives 2 and 1; `lanes=4` gives 2 and 2; `lanes=3` alone gives 2 and 1 with `oddSplit`; `lanes=1` two-way gives 1 and 1; no `lanes` gives no field).
16. `convert: a runtime error remark is refused` (throws `OsmImportError`).
17. `query: boxes round outwards without float error` (`roundBox` keeps an east edge of 18.4840 and a north edge of -33.9895, turns an east edge of 18.48401 into 18.4841 and a west edge of 18.46609 into 18.4660).
18. `query: buildQuery refuses unknown classes and includes the service filter only with service` (and its output for the Kenilworth box and fixture classes equals the text in section 6 exactly).
19. `query: checkBox refuses 5 km² and a 3.5 km side, warns at 2.5 km², accepts 1.5 km²`.
20. `query: cacheKey ignores class order`.

**OSM-03**: the brief's six, plus `simplify: a join that would create a duplicate pair is refused` and `simplify: ctx.edgePoints still lists every OSM node of a joined edge in order`.

**OSM-04**: the brief's seven, on synthetic cases, plus these on the fixtures (assert, and if one fails, inspect the data and report rather than tuning a threshold):

- Kenilworth: the node whose `osmIds` include 31323424 (Mains Avenue / Main Road / Summerley Road) is `traffic_light`.
- Kenilworth: OSM nodes 6026682846 and 6026682847 (Harfield Road) are counted in `ignoredMidBlock`, and no `highway=crossing` node makes a signal.
- Kenilworth: the nodes whose `osmIds` include 94776653 (Baker Road / Morgenrood Road) and 94944325 (Richmond Road / Summerley Road) are `stop_sign`.
- M3: exactly one `traffic_light` node lies within 40 m of the centroid of OSM nodes 3924052462, 3924052464, 3924052465 and 6990246370 (the M3 at Newlands Avenue, four signalised carriageway crossings 17 to 37 m apart). Some of these signal nodes sit on way split points, so they may end up as control points that snap ahead rather than as nodes themselves.
- `controls: a signal on a way split point is snapped, not treated as a junction` (synthetic: two ways with the same tags meeting at a signal node 15 m before a crossroads).

**OSM-05**: the brief's three, plus `overpass: a 200 with a runtime error remark counts as a failure` and `overpass: a cancelled import is not retried or cached`.

**OSM-09**: the brief's three, plus, on the Kenilworth fixture, `restrictions: a restriction with except=motorcar is not imported`.

---

## 12. Proposed changes to the task list and to `sim-core.md`

Task list (`tasks.json` and brief 07; not edited here):

1. **Paths:** brief 07 says `test/fixtures/` and `test/osm/`; the repo uses `tests/`. Fix the brief, including OSM-01's node one-liner.
2. **OSM-02 also writes `attribution`, `license` and `sources` into the map file** (section 9), so no imported map is saved without attribution; OSM-05 keeps the UI, Help text and fair-use checks. OSM-02 also creates `src/osm/config.ts` (the brief gives it to OSM-05).
3. **OSM-02's motorway test uses a synthetic response**: the M3 at Newlands is `trunk` in OSM.
4. **OSM-04's brief text** says it depends on OSM-02 only; the tracker already has OSM-02 and OSM-03. Make the brief match, and state the pipeline order of section 3 (controls after OSM-03's topology pass, RDP last).
5. **OSM-03** gains the `ctx` bookkeeping (section 8.1) and the split between `simplifyTopology` and `simplifyGeometry`. Size stays M.
6. **OSM-09** must skip restrictions whose `except` includes `motorcar` (two of three in Kenilworth).
7. **OSM-02 field names:** `osmWayIds` and `osmIds` (arrays) instead of `osmWayId` and `osmId`.

`sim-core.md` (small, for whoever next edits it):

1. Section 19's version table: add OSM-02's row, and say `endControl` is added by CORE-06 **or OSM-04, whichever lands first**.
2. Section 6: `buildNetwork` copies only the fields it uses and ignores the OSM ones.
3. Section 14, automatic major road: when edges carry `highway`, rank arms by class (`HIGHWAY_CLASSES` order) first, then by speed and straightness. Imported maps then pick Main Road over a side street even when both are 60 km/h, which speed alone cannot.
4. Section 4 already gives the projection constants (111 320 and 110 574); the importer uses the same ones. BUG-10's planned `src/geo.js` (latitude-correct bearings) and CORE-15's `createProjection` should share them, so the import, the editor and the simulation measure alike.
