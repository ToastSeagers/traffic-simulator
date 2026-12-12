---
title: "Reference: the map file format"
audience: [hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "10 min read"
task: DOC-03
---

# Reference: the map file format

The file you get from **Export** is plain JSON. It holds your map and, if you made any, your [scenarios](glossary.md#scenario). This page lists every field, its range, and what the app does with a missing or bad value. The current version is 14. <!-- verified: src/sim/graph.ts:24 -->

You can edit the file in a text editor. The app checks everything on load, so a mistake cannot break your open map. A "traffic light (robot)" is `traffic_light` in the file, and "taxi" means minibus taxi.

## What happens when you open a file

- The file is checked and built aside. Only if every check passes does it replace your map, in one undo step. <!-- verified: src/sim/graph.ts:1096-1107 -->
- A file that cannot be read gives a message beginning "The map was not loaded." and your map stays as it was. <!-- verified: src/app/ui.ts (load message) -->
- A file with small problems loads, repairs them, and lists warnings: "Map loaded with N warnings", the first three, then "and N more". <!-- verified: src/app/ui.ts (warnings message) -->

Hard limits, each of which refuses the whole file:

- Larger than 5 MB of text. <!-- verified: src/sim/graph.ts:28 -->
- More than 5000 nodes or 20000 roads. <!-- verified: src/sim/graph.ts:29-30, src/sim/graph.ts:697-700 -->
- Not valid JSON, not an object, or `nodes` or `edges` is not a list. <!-- verified: src/sim/graph.ts:686-696 -->
- `version` is not a number, or is above 15. The message says the map was "saved by a newer version of the simulator". <!-- verified: src/sim/graph.ts:707-711 -->

## Version history

| Version | Added |
|---|---|
| 4 | Trips (`demand`) in place of a per-node inflow rate |
| 5 | Scenarios |
| 6 | OpenStreetMap fields |
| 7 | `signalPlan` |
| 8 | `bannedTurns` |
| 9 | Vehicle mix on a trip |
| 10 | `laneCount` |
| 11 | Actuated plans and coordination groups |
| 12 | `laneArrows`, and `lanes` on plan movements |
| 13 | `behaviour` |
| 14 | `stops` |
| 15 | `merge` on a junction, `laneDrop` on a road, and up to 6 lanes each way (it was 4) |

<!-- verified: src/sim/graph.ts:1-23 -->

A file with no version, or one below 4, has the old per-node `inflowRate`. It is turned into trips, limited to 0 to 100 vehicles per minute (veh/min), with a warning. <!-- verified: src/sim/graph.ts (legacyRates) -->

In the source, `src/sim/types.ts` says behaviour came in version 12 and stops in 13. The loader and `behaviour.ts` say 13 and 14. This page follows the loader.

## Top level

| Field | Type | Meaning | If missing or bad |
|---|---|---|---|
| `version` | number | File version, 15 now. Version 14 files open unchanged, with no merges. | Missing is treated as old. Not a number refuses the file. |
| `nodes` | list | Junctions. | Required. |
| `edges` | list | Roads. | Required. |
| `nodeCounter`, `edgeCounter` | number | Next number for new ids. | Worked out again as the larger of the file value and the highest `node_N` or `edge_N` plus 1. <!-- verified: src/sim/graph.ts:1096-1107 --> |
| `run` | `{ "seed": n }` | The [run number](glossary.md#seed). | A whole number 0 to 4294967295, else 1 with a warning. |
| `demand` | list | Trips. | Not a list is ignored with a warning. |
| `view` | `{ lat, lng, zoom }` | Where the map was looking. | Zoom is limited to 1 to 19. Invalid is ignored with a warning. |
| `sources` | list | Where imported roads came from. | An invalid one is dropped with a warning. The credit "(c) OpenStreetMap contributors" and licence "ODbL 1.0" are always written back when there are sources. |
| `coordination` | list | [Green wave](glossary.md#green-wave) groups. | See below. |
| `behaviour` | object | Car behaviour values. | See below. |
| `scenarios` | list | Named changes. Project file only. | See below. |
| `activeScenario` | string | Id of the open scenario. | Must match a scenario id, else none. <!-- verified: src/sim/scenario.ts:556-600 --> |

The project file is the map file plus `scenarios` and `activeScenario`. They are written only if scenarios exist, and the loader for the map ignores them. <!-- verified: src/app/scenarios.ts:160-200 -->

## Nodes

<!-- verified: src/sim/graph.ts:724-799 -->

| Field | Type | Range | If missing or bad |
|---|---|---|---|
| `id` | string | Unique. | The node is skipped with a warning. |
| `lat` | number | -90 to 90 | The node is skipped. |
| `lng` | number | -180 to 180 | The node is skipped. |
| `name` | string | Free text. | Optional. |
| `type` | string | `none`, `traffic_light`, `stop_sign`, `inflow_outflow` | Unknown becomes `none` with a warning. |
| `osmIds` | list of numbers | | Optional. |
| `phaseTimings` | `{ roadId: seconds }` | 5 to 120 each | Clamped. A road that does not enter the node is dropped with a warning. An old list form is accepted. |
| `signalPlan` | object | See below. | An unusable plan means the automatic plan runs. |
| `bannedTurns` | list of `[fromRoadId, toRoadId]` | | Bad pairs are dropped. |
| `merge` | `true` | Only written when true. | Roads join side by side here (a [freeway merge](12-lanes-and-turn-arrows.md#freeway-merges)). An unreadable value is dropped with the warning "Node \"id\" had an unreadable merge setting, so it was dropped." It does nothing unless the junction is type `none` with two or more roads in and one out. <!-- verified: src/sim/graph.ts:810-812, src/sim/merges.ts:41-43 --> |

`inflow_outflow` is the "Spawn/Exit Point". `stop_sign` is the "4-Way Stop".

### Signal plan

<!-- verified: src/sim/signalPlan.ts -->

| Field | Meaning | Range | If missing or bad |
|---|---|---|---|
| `offset` | Seconds into the cycle the light starts at. | 0 to 300 | Clamped. Used by fixed plans only. |
| `mode` | `fixed` or `actuated`. | | Unreadable runs as fixed. |
| `phases` | List of [phases](glossary.md#phase), at most 12. | | Extras are dropped. No usable phase means the automatic plan runs. |
| `detectors` | `{ stopLine, advance }`, metres back from the line. | 1 to 20 and 10 to 100 | Defaults 2 and 40. |

Each phase:

| Field | Meaning | Range | Default |
|---|---|---|---|
| `id` | Phase id. | Unique | Renumbered `phase_N` if missing or repeated. |
| `name` | Name. | Up to 40 characters | "Phase N" |
| `movements` | Roads that move together, each with `from`, `to` and optional `lanes`. | `lanes` are whole numbers 0 to 3 | A movement naming a road not at the node is dropped. Repeats are removed. Unreadable `lanes` means all lanes. |
| `green` | Green seconds. | 5 to 120 | 15 |
| `amber` | Amber seconds. | 1 to 10 | 3 |
| `allRed` | All-red seconds. | 0 to 10 | 2 |
| `actuated` | `{ minGreen, maxGreen, extension, recall }`. | 3 to 60, 5 to 120, 1 to 10, `none`, `min` or `max` | 7, 40, 3, `none` |

The cycle length is the sum of green, amber and all-red over the phases. <!-- verified: src/sim/signalPlan.ts (cycleSeconds) -->

## Roads

<!-- verified: src/sim/graph.ts:803-882 -->

| Field | Type | Range | If missing or bad |
|---|---|---|---|
| `id` | string | Unique. | Skipped with a warning. |
| `startNodeId`, `endNodeId` | string | Both must exist and differ. | The road is skipped. A second road between the same ordered pair is skipped. |
| `speedLimit` | km/h | 10 to 120 | Default 60. Clamped with a warning. |
| `controlPoints` | list of `{ lat, lng }` | | Unreadable points are dropped with a warning. |
| `laneCount` | whole number | 1 to 6 | A non-number gives 1. Out of range is clamped. Both warn. |
| `laneArrows` | list per lane | | A bad one is dropped with a warning. See [lanes](12-lanes-and-turn-arrows.md). |
| `stops` | list | | See below. |
| `laneDrop` | `kerb` | Only written when set. | Where the road ends a lane: on the kerb side, as at the end of an on-ramp. `centre` is the default and is not written. Anything else is dropped with an "unreadable lane drop side" warning. <!-- verified: src/sim/graph.ts:878-880 --> |
| `pairedEdgeId` | string | Must be mutual and reversed. | Otherwise the road becomes one-way with a warning. |
| `name`, `highway`, `lanes`, `turnLanes`, `speedSource`, `osmWayIds`, `endControl` | OpenStreetMap details | `lanes` 1 to 6, `endControl` is `stop` or `give_way` | A bad one is dropped with a warning. |

### Stops

<!-- verified: src/sim/stops.ts -->

Each stop needs `s` (metres from the road start, 0 to 1000000) and `kind` (`taxi` or `bus`). Others are optional: `dwellMean` (5 to 300 s, default 15 for a taxi and 25 for a bus), `bay` (true or false, default false), `pStop` (0 to 1, clamped; defaults 0.5 for a taxi, 1 for a bus) and `name` (up to 80 characters). At most 40 stops a road. Extras and unreadable ones are dropped, and the list is sorted by `s`.

## Trips

<!-- verified: src/sim/graph.ts:1024-1070 -->

| Field | Meaning | Range | If bad |
|---|---|---|---|
| `from`, `to` | Node ids. | Both exist and differ. | The trip is skipped with a warning. |
| `vehPerHour` | Cars per hour. | 0 to 10000 | The trip is skipped. |
| `mix` | Share of each vehicle type, such as `{ "taxi": 0.12 }`. | Each share a positive number, any total | Unknown types and non-positive shares are dropped. The rest are scaled to total 1 and rounded to 4 decimals. All cars is stored as no `mix`. Unreadable gives "could not be read, so it was set to all cars". |

A second trip for the same pair is skipped.

## Behaviour and green waves

- `behaviour`: `carT` 0.5 to 3, `carA` 0.5 to 3, `speedFactorMean` 0.8 to 1.2, `startReactionTime` 0 to 1.5. Out of range values are clamped with a warning. If all equal the defaults, nothing is written. <!-- verified: src/sim/behaviour.ts -->
- `coordination`: at most 20 groups. Each needs a joined-up route and at least 2 lights, else it is dropped with a warning. The cycle is rounded and held to 20 to 180 s (default 60). The name is up to 40 characters (default "Group N"). Offsets are wrapped into the cycle. <!-- verified: src/sim/coordinationFile.ts:10-118 -->

## Scenarios

<!-- verified: src/sim/scenario.ts:36-60, src/sim/scenario.ts:375-600 -->

At most 50. A scenario with no `id`, or a repeated one, is skipped with a warning.

| Field | Meaning | Range | Default |
|---|---|---|---|
| `id`, `name`, `notes` | Identity. | Name up to 60, notes up to 2000 characters | Name "Scenario N" |
| `run` | `{ seed, warmupSeconds, durationSeconds, runs }` | seed valid, warm-up 0 to 86400, duration 1 to 86400, runs 1 to 1000 | 1, 300, 1800, 10 |
| `overrides` | The changes. | See below. | None |

Override keys: `lights` (junction, then road, to green seconds, 5 to 120), `plans` (node to a plan, or null), `bans`, `speeds` (10 to 120), `lanes` (1 to 6), `arrows`, `stops`, `closed` (list of road ids), `demand` (a list of trips) and `behaviour` (an object, or null). Roads and junctions are not in this list: they change in the base map only.

An override that does not fit the map or the limits is dropped. The scenario gets one warning with the count. A closed road cannot also have a speed, lane, arrow or stop change.

## Example

A west spawn point, a traffic light and an east exit, with 600 veh/h from west to east and one scenario that lowers a speed limit. This block is loaded by a test, so it stays in step with the loader.

```json
{
  "version": 15,
  "nodes": [
    { "id": "node_1", "lat": -33.9958, "lng": 18.474, "name": "West", "type": "inflow_outflow" },
    { "id": "node_2", "lat": -33.9958, "lng": 18.475, "name": "Main and Oak", "type": "traffic_light" },
    { "id": "node_3", "lat": -33.9958, "lng": 18.476, "name": "East", "type": "inflow_outflow" }
  ],
  "edges": [
    {
      "id": "edge_1",
      "startNodeId": "node_1",
      "endNodeId": "node_2",
      "speedLimit": 60,
      "laneCount": 2
    },
    { "id": "edge_2", "startNodeId": "node_2", "endNodeId": "node_3", "speedLimit": 60 }
  ],
  "nodeCounter": 4,
  "edgeCounter": 3,
  "run": { "seed": 7 },
  "demand": [{ "from": "node_1", "to": "node_3", "vehPerHour": 600 }],
  "scenarios": [
    {
      "id": "scenario_1",
      "name": "Slower approach",
      "notes": "Lower the limit on the west road.",
      "overrides": { "speeds": { "edge_1": 40 } },
      "run": { "seed": 1, "warmupSeconds": 300, "durationSeconds": 1800, "runs": 10 }
    }
  ],
  "activeScenario": null
}
```

## What breaks

- A road id used in `demand`, `bannedTurns` or an override must exist, or that entry is dropped.
- A file edited by hand with a latitude above 90 loses that node, and the roads on it are skipped with it.
- Keep a copy before you hand-edit. The app does not keep the old file.
