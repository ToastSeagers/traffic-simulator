---
title: "Importing roads from OpenStreetMap"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "7 min read"
task: DOC-21
---

# Importing roads from OpenStreetMap

You can bring the real roads of the part of the map you can see into the simulator. This page shows how, what comes in, what you must add yourself, and the credit the data needs.

OpenStreetMap is a free map that volunteers edit. The simulator asks its public road service for the roads in view, shows you a preview, and changes your map only when you choose. <!-- verified: index.html#osm-import, src/app/ui/importRoads.ts:204 -->

## Import the visible area

1. In Edit Mode, zoom the map to the area you want. You can use "Search for a place" on the map to get there. <!-- verified: index.html#place-search-input -->
2. Open **Import roads from OpenStreetMap** in the side panel. It says how big your view is, in square kilometres. <!-- verified: index.html#osm-size, src/app/osmImport.ts:216 -->
3. Tick the kinds of road you want (see the next section) and pick the assumed speed.
4. Press **Find roads in view**. A progress line shows while the roads are fetched, and **Cancel** stops it. <!-- verified: index.html#btn-osm-import, index.html#btn-osm-cancel -->
5. Read the preview. The roads that would come in are drawn in orange on the map. <!-- verified: index.html#osm-preview -->
6. Choose **Add to my map**, **Replace my map** or **Cancel**. Undo brings back either change. <!-- verified: index.html#btn-osm-merge, index.html#btn-osm-replace, src/app/ui/importRoads.ts:209 -->

Nothing on your map changes until step 6. <!-- verified: src/app/ui/importRoads.ts:48-52 -->

### Road kinds

The panel offers five kinds of road. The first three are ticked when it opens. <!-- verified: src/osm/filters.ts:22-66 -->

| Kind | Ticked at first | What it covers |
|---|---|---|
| Main roads | Yes | Highways and the big roads between suburbs, with their slip roads |
| Local through roads | Yes | Roads that collect traffic from the streets around them |
| Residential streets | Yes | The ordinary streets between houses |
| Slow shared streets | No | Streets where people and cars share the space at walking pace |
| Service lanes and car parks | No | Back lanes and the roads inside parking areas, which adds many small roads |

If you tick none, the import button is switched off. <!-- verified: src/app/ui/importRoads.ts:140 -->

Private roads, roads closed to cars and bus-only roads are left out, and the preview says how many. <!-- verified: src/app/osmImport.ts:117-121 -->

## What OpenStreetMap gives you

| What comes in | How the simulator uses it |
|---|---|
| One-way roads | A one-way road becomes a single road in one direction. Other roads become a pair, one for each direction. <!-- verified: src/osm/tags.ts:39-51 --> |
| Speed limits | A tagged limit is used. Where there is none, the simulator guesses from the kind of road, using the 60 km/h or 100 km/h choice you made. <!-- verified: src/osm/config.ts:75-83, src/osm/filters.ts:90-93 --> |
| Lanes | A road tagged with more than one lane per direction gets that many lanes, up to 6, and unusual turn arrows are kept. A road with no lane count gets one lane. <!-- verified: src/osm/config.ts:88, src/app/osmImport.ts:138-148 --> |
| Merges | A plain junction where two or more motorway, motorway link, trunk or trunk link roads come in and one goes out is marked as a [merge](12-lanes-and-turn-arrows.md#freeway-merges), unless a road in has a stop or give way sign. Cars there join side by side and take turns instead of giving way. The summary says "Merges: N junction(s) join motorway or trunk roads side by side". <!-- verified: src/osm/index.ts:53-58, src/app/osmImport.ts:136-141 --> |
| Traffic signal locations | A signal on a junction makes it a [traffic light (robot)](glossary.md#phase) junction. A signal in the middle of a block, usually a pedestrian crossing, is ignored. <!-- verified: src/osm/controls.ts, src/app/osmImport.ts:174-178 --> |
| Stop and give-way signs | A sign marks the road that reaches the junction. A junction where every road has a stop sign becomes an all-way stop. A sign on only some roads makes those roads [give way](glossary.md#give-way) to the others. <!-- verified: src/osm/controls.ts, src/sim/junctions.ts:545-548 --> |
| Turn restrictions | "No left turn" and similar relations for cars become banned turns, so cars do not make them. Restrictions it cannot match are counted as not imported. <!-- verified: src/osm/restrictions.ts:94, src/app/osmImport.ts:179-189 --> |
| Bus stops and formal taxi ranks | They become stops on the nearest road. <!-- verified: src/osm/stops.ts, src/app/osmImport.ts:190-212 --> |

"Taxi" on this page means minibus taxi.

## What it does not give you

- **Signal timings.** OpenStreetMap does not hold them. Every imported traffic light gets default timings of 15 s green, with no right-turn arrows and no offsets, and the preview warns you. Set the real plan in the light's panel. <!-- verified: src/osm/controls.ts:374-375 -->
- **Trips.** A boundary point is where roads leave your imported area. Cars start only after you add trips on a [spawn and exit point](glossary.md#spawn-and-exit-point), under "Where do cars from here go?". <!-- verified: src/app/osmImport.ts:21 -->
- **Accurate lanes everywhere.** Many roads have no lane tag, so they come in with one lane. Check the busy ones. <!-- verified: src/app/osmImport.ts:138-142 -->
- **Informal taxi stops.** Only formal ranks are on OpenStreetMap. Add the rest with the Add stop tool. <!-- verified: src/app/osmImport.ts:211 -->
- **Real speed limits, sometimes.** Guessed limits can be too high. The preview warns that Cape Town's signed limits are often lower. <!-- verified: src/app/osmImport.ts:136-137 -->

The preview lists what was guessed, for example how many speed limits came from the map and how many were guessed. <!-- verified: src/app/osmImport.ts:131-135 -->

## Add to my map or Replace my map

- **Add to my map** keeps everything you have and joins the new roads on where they meet. Your trips and scenarios stay. <!-- verified: src/app/ui/importRoads.ts:209 -->
- **Replace my map** swaps your map for the new roads and removes your roads and trips. <!-- verified: src/app/ui/importRoads.ts:209 -->

If your map is empty, the button reads **Import these roads** and there is nothing to merge. <!-- verified: src/app/ui/importRoads.ts:204, src/app/ui/importRoads.ts:219 -->

When you add, a new junction within 10 m of an old junction joins it. One within 10 m of the middle of an old road cuts that road and joins there. Old road and junction numbers do not change. <!-- verified: src/osm/merge.ts:41, src/osm/merge.ts:8-9 -->

A road that is already on your map is skipped, so adding the same area twice does not double it. <!-- verified: src/osm/merge.ts:62-64 -->

## Large areas

The view must be under 4 km² and no side may be over 3 km. Over 2 km² you get a warning that the import may be slow. <!-- verified: src/osm/config.ts:47-49 -->

If the preview finds more than 3,000 road sections, it warns that the simulator may be slow. <!-- verified: src/osm/config.ts:51, src/app/osmImport.ts:208-212 -->

The public service can be slow when busy. After 50 s in all the import gives up, and you can try again later. <!-- verified: src/osm/config.ts:36, src/app/ui/importRoads.ts:157 -->

The app waits at least 5 s between requests that reach the network, and it remembers results for 7 days, so repeating the same view sends nothing. <!-- verified: src/osm/config.ts:40, src/osm/config.ts:44 -->

## A worked example: Main Road and Kenilworth Road

This is one real import, made on 12 December 2026, so your numbers will differ as the map is edited. The view was Main Road at Kenilworth Road in Kenilworth, Cape Town, 0.2 km², with the first three kinds ticked and the built-up speed choice. The preview said:

- 44 roads, 21 junctions and 17 boundary points found, with 1 private road left out.
- 56 speed limits came from the map and 43 were guessed.
- 1 road with more than one lane in a direction, and 1 road with unusual turn arrows.
- 1 traffic light, 1 all-way stop and 6 stop signs.
- Two things to check: the guessed speeds, and the traffic light's default timings.

Adding it to an existing map of 5 junctions and 4 roads gave a map of 47 junctions and 48 roads. The preview counted 21 junctions but the merge line said 25 new ones, because at the time the first line left out dead ends. Both lines now count every point that is not a boundary point, bends and dead ends included, and say so. On an empty map they give the same number. When you add to a map, the second can be lower, because points that join your junctions are not new. <!-- verified: src/app/osmImport.ts:107-136, src/app/osmMerge.ts:38, src/osm/merge.ts:200 -->

## Cleaning up afterwards

1. Open "Where do cars from here go?" on each boundary point you want as an entrance, and add trips.
2. Open each imported traffic light and set its real plan.
3. Check the speed limits of main roads against the signs you see.
4. Check lane counts and turn arrows on the busy approaches. See [Lanes and turn arrows](12-lanes-and-turn-arrows.md).
5. Add informal taxi stops. See [Vehicle types and stops](13-vehicle-types-and-stops.md).
6. Delete roads you do not need, such as roads at the edge that lead nowhere. Press Delete with the road selected. <!-- verified: index.html#selection-info -->

The importer also tidies the network: it removes tiny dead-end stubs, merges junctions that are very close, and drops bend points that barely bend a road. <!-- verified: src/osm/config.ts:97-111, src/app/osmImport.ts:150-163 -->

## Credit and licence (ODbL)

OpenStreetMap data is under the Open Data Commons Open Database Licence (ODbL). Anyone who uses it must credit OpenStreetMap, and a database built from it may be shared only under the same licence. This is from the OpenStreetMap copyright page, <https://www.openstreetmap.org/copyright>, read on 12 December 2026.

The simulator helps with the credit:

- While your map holds imported roads, the map credit says "Roads © OpenStreetMap contributors (ODbL)". <!-- verified: src/app/map.ts:78-79 -->
- A saved map file with imported roads keeps the credit, and editing the file does not remove it. <!-- verified: src/sim/graph.ts:653 -->
- The panel reminds you that you must keep the credit if you share the map. <!-- verified: index.html#osm-import -->

If you publish screenshots or results from an imported map, keep the OpenStreetMap credit visible.

This is general information, not legal advice.

## Going deeper

- The import asks the public Overpass service. It tries a main server first and one fallback, and sends one request at a time. <!-- verified: src/osm/config.ts:18-21, src/osm/config.ts:36-40 -->
- A box is rounded outwards to about 11 m before the request. <!-- verified: src/osm/config.ts:56 -->
- See [Limits and known issues](10-limits-and-known-issues.md) for what the import cannot do, and [the file format](08-reference-file-format.md) for the fields an imported map stores.
