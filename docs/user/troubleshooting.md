---
title: "Troubleshooting"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "10 min read"
task: DOC-09
---

# Troubleshooting

Each entry has a symptom, the usual cause and a fix. The entries were tried in the running app (version 0.5.0) on 12 December 2026, on the Corridor example and on other maps with more than one junction. Each entry ends with a line on how far it was checked. Where something could not be reproduced, the line says so.

On this page "traffic light (robot)" means the signal at a junction. For questions that are not faults, see the [FAQ](faq.md). For what the model leaves out, see [limits and known issues](10-limits-and-known-issues.md).

## The map will not load

**Symptom.** The background is grey or blank, and a notice says "Map tiles could not load. Check your connection. The simulation still works." <!-- verified: src/app/map.ts:TILE_NOTICE_TEXT -->

**Cause.** The map pictures come from OpenStreetMap over the internet. The notice appears after three failed pictures within 10 seconds, or when the browser reports that it is offline. It clears when a picture loads or the connection returns. <!-- verified: src/app/map.ts:96-123 -->

**Fix.**

1. Check your connection, then wait a moment or reload the page.
2. Your roads and trips are not lost. The simulation runs without the pictures.
3. If the page does not start at all, the browser may have JavaScript off. The page says "Traffic Simulator needs JavaScript to run." <!-- verified: index.html:69 -->

**Checked.** The notice, and its clearing, appeared when the browser's offline and online events were triggered. A real network failure was not tried. The JavaScript message is from the page source.

## A road will not connect

**Symptom.** You click two junctions in Draw Road and no road appears, or two roads cross on the map but cars do not turn from one to the other.

**Causes and fixes.**

| What you see | Cause | Fix |
|---|---|---|
| Nothing is drawn and the status says "Main road west is where this road starts. Click somewhere else to carry on." | You clicked the junction you started from. <!-- verified: src/app/ui/mapInput.ts:drawAt --> | Click a different junction or open ground. |
| "Two-way road between Main road west and Light 1 already exists." | A road already runs that way. <!-- verified: src/app/ui/mapInput.ts:connectOrSay --> | Use the existing road. Select it to change it. |
| Two roads cross on screen but cars never turn | A road is a line between two junctions. A road drawn across another one does not join it unless you click the other road, which splits it and makes a junction. <!-- verified: src/app/ui/mapInput.ts:drawAt, index.html#btn-tool-draw --> | Undo, then click the road you want to join, so the app splits it. |
| A new junction appears beside the old one | The click was not on the junction. A new junction may not sit within 12 pixels of another or of a road. <!-- verified: src/app/ui/drawSnap.ts:MIN_NODE_GAP_PX --> | Zoom in and click the junction itself. |
| In a scenario, a road you drew disappears and a message says "Roads and junctions can only be changed in the Base map." | Roads and junctions belong to the Base map. <!-- verified: src/sim/scenario.ts:LAYOUT_LOCKED_MESSAGE --> | Switch to the Base map, draw there, then return to the scenario. |
| On a touch screen the drawing tools are missing | They are hidden on a phone. <!-- verified: src/app/ui/phoneLayout.ts:24-33 --> | Press **Edit anyway**, or use a bigger screen. |

**Checked.** The first three rows were reproduced on the Corridor map with real clicks. The crossing roads were drawn on screen with no junction at the crossing. The scenario and touch-screen rows are from the code and were not tried.

## Cars do not appear

**Symptom.** You press Start and nothing enters the map.

**Causes and fixes.** Start shows a warning when the map cannot make its cars. <!-- verified: src/app/ui/startCheck.ts:startWarning -->

| The warning | Cause | Fix |
|---|---|---|
| "No cars will start. Select a Spawn/Exit Point and say where its cars go under "Where do cars from here go?"." | No trip has a rate above zero. | Select a Spawn/Exit Point and add a trip. See [building a network](03-building-a-network.md#trips). |
| "1 trip has no road to its destination, so those cars will not start. The rest will run." | A trip's destination cannot be reached by road. The roads may be one-way the wrong way, or broken. | Check the roads between the two points and the direction of each. |
| "No car can get anywhere: no road leads to where the cars are meant to go." | No trip can run. | Check "Where do cars from here go?" on every spawn point. |
| "There are no roads yet." | The map is empty. | Draw roads, or import a map. |

If there is no warning and still nothing moves, check that the browser tab is in front and that you pressed Start. A long frame is capped at 0.25 s of simulated time, so a background tab runs slowly instead of jumping. <!-- verified: src/app/loop.ts:25 -->

**Checked.** The first two rows were reproduced by loading the Corridor map with all trips removed, and with every road into one destination removed. The last two rows are from the code.

## The app reports gridlock, or queues only grow

**Symptom.** A red line says "Gridlock at ...: no car crossed a junction or finished for 5 minutes. Treat these figures with care." Or **Waiting to enter** keeps rising and the figures change with every run length. <!-- verified: src/app/ui/metricsText.ts:75-78 -->

**Cause.** Usually the trips ask for more than the roads can carry. Less often, a movement never gets green or a trip cannot finish. A map in this state has no steady state, so a short run and a long run give very different answers. <!-- verified: docs/user/10-limits-and-known-issues.md:55-56 -->

**Fix.**

1. Lower the trip rates until **Waiting to enter** stays near zero.
2. Check the light timings. Look for a movement with no green.
3. Open **Charts** and watch **Queues over time**. A queue that clears each cycle is healthy.
4. In Compare, a gridlocked run is left out and the figure is marked unreliable, so do not quote it. <!-- verified: src/sim/compare.ts:26 -->

See [running a simulation](05-running-a-simulation.md#gridlock).

**Checked.** The overload was reproduced. With the Corridor example's trips multiplied by four, a 35-minute Fast run had a mean delay of 74 s and 2,006 cars still waiting to enter. The red gridlock line itself did not appear in the tries on the Corridor, loop, merge, crossing and Kenilworth maps, even at up to 30 times the trips, so it was not seen on screen. The wording is from the code.

## The import is too big or fails

**Symptom.** Importing roads or opening a map file is refused.

| Message | Cause | Fix |
|---|---|---|
| "This area is too big to import (4.5 km²). Zoom in until it is under 4 km²." The import button is greyed out. | The view must be under 4 km² and no side over 3 km. <!-- verified: src/osm/query.ts:64, src/osm/config.ts:47-49 --> | Zoom in. See [importing from OpenStreetMap](14-importing-from-openstreetmap.md#large-areas). |
| The import gives up after a while | The public OpenStreetMap service was busy. The app waits up to 50 s. <!-- verified: src/osm/config.ts:36 --> | Try again later. Keep your map in a saved file. |
| A warning that the simulator may be slow | The preview found more than 3,000 road sections. <!-- verified: src/osm/config.ts:51 --> | Choose fewer kinds of road, or import a smaller area. |
| "The map was not loaded. This map is too big (the limit is 5000 nodes and 20000 roads)." | The file has too many junctions or roads. <!-- verified: src/sim/graph.ts:MAX_NODES --> | Split it into smaller maps. |
| "The map was not loaded. This file is not valid JSON, so it cannot be a saved map." | The file is not a map file. <!-- verified: src/app/io/mapFile.ts:40-44 --> | Open a file made by **Export Map**. |
| "This file is not a saved map: it needs a list of nodes and a list of edges." | The file is JSON but not this app's format. | See [the file format](08-reference-file-format.md). |

A file that is refused leaves your map as it was. <!-- verified: src/app/io/mapFile.ts:40-44 -->

**Checked.** The "too big to import" message was reproduced by zooming out. The 5,001-junction file and both file errors were reproduced by opening test files. A live OpenStreetMap fetch, a time-out and the slow-map warning were not tried here.

## A share link is too long

**Symptom.** You press **Copy link** and the app says "This project is too big for a link. Download the file instead." <!-- verified: src/app/io/share.ts:TOO_BIG_MESSAGE -->

**Cause.** A link holds at most 8,000 characters of packed text. A map with many junctions, such as an OpenStreetMap import, goes over. <!-- verified: src/app/io/share.ts:MAX_LINK_CHARS -->

**Fix.** Press **Export Map** and send the file. The other person opens it with **Import Map**. Chat apps also cut long links short, which gives "This link could not be opened". Send the file in that case too. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md#when-a-link-will-not-work). <!-- verified: src/app/io/share.ts:27-28 -->

**Checked.** Reproduced with a test map of 1,200 junctions. The other chat cut-off cause is from the code.

## Autosave restored the wrong map

**Symptom.** You open the app and see an old map, with the notice "Restored your map from" and a time. Or you open it and your map is gone.

**Causes.** Autosave keeps the last map in this browser, for this address. It puts that map back each time. If you opened a different map in another browser or profile, or another address, that copy is separate. <!-- verified: src/app/autosave.ts:5-9 --> If the saved text cannot be read, the app clears it and says "The map saved in this browser could not be read, so it was cleared." <!-- verified: src/app/startup.ts:61-72 -->

**Fix.**

1. Press **Start fresh** in the notice if you want a blank map. Undo brings the old one back. <!-- verified: src/app/startup.ts:49-53 -->
2. To go back to a map you saved, press **Import Map** and choose your file. Import is one Undo step.
3. If two tabs are open, the second asks "This map was changed in another tab." Choose **Reload it** or **Keep this one**. Close the extra tab to avoid this. <!-- verified: src/app/startup.ts:77-101 -->
4. If clearing site data wiped it, there is no recovery. Export a file before big changes.

**Checked.** The restore notice, with a scenario included, was reproduced by reloading the page. The unreadable-storage message was reproduced by damaging the saved text. The two-tab prompt is from the code.

## The calibration file was rejected

**Symptom.** After **Load observations**, the window says "No usable observations in that file. The list under Observations says why." <!-- verified: src/app/ui/calibrationPanel.ts:378 -->

**Cause.** The whole file cannot be read, or every row is left out. The list says which line and why. A file with a bad row but some good ones keeps the good ones. <!-- verified: src/sim/observations.ts:213-216 -->

| Line message | Cause | Fix |
|---|---|---|
| "The header must name the columns kind, site, start, value." | The first row is wrong or missing. <!-- verified: src/sim/observations.ts:REQUIRED_COLUMNS --> | Use the header in [entering your data](27-entering-your-data.md#the-columns-one-by-one). |
| "Site: there is no junction "Nowhere Road" on this map." | The site name does not match a junction name on the map. | Copy the names from the map exactly. |
| "The date "12/01/2026" is not YYYY-MM-DD." | The date is in the wrong form. | Write 2026-12-01. |
| "That file is too big for observations (the limit is 2 MB)." | The file is over 2 MB or 20,000 rows. <!-- verified: src/sim/observations.ts:MAX_CHARS --> | Cut the file down. |

**Checked.** The header, site and date messages were reproduced with three test files on the Corridor map. The size limit is from the code.

## The optimiser refuses to run

**Symptom.** **Find better timings** is greyed out, or it stops at once with a message.

| What you see | Cause | Fix |
|---|---|---|
| The button is greyed out and the **Light** list is empty | The map has no traffic light with roads in and out. <!-- verified: src/app/ui/optimisePanel.ts:401 --> | Set a junction to Traffic Light. |
| "The trips ask for more than Junction (lights) can serve with any timing: its flow ratio Y is 1.00, and no plan can serve more than 1. Lower the trip rates through it, then try again." | The light is overloaded. <!-- verified: src/sim/optimise.ts:293-301 --> | Lower the trips through it. The two examples **One crossing with a light** and **T-junction with a light** do this on purpose. |
| "No trips pass through these lights, so there is nothing to optimise. Add trips on the spawn points first." | Nothing is routed through the light. | Add trips. |
| "...too many phases or too much amber and all red to fit 7 s greens into a 120 s cycle." | The phases and their clearance times do not fit. | Shorten amber or all-red, or remove a phase. |

If it runs but says **No clear improvement found**, it kept your plan, which is a valid result. See [finding better signal timings](16-optimising-signal-timings.md#how-it-decides).

**Checked.** The overload and no-trips messages were reproduced on the T-junction example and the Corridor with its trips removed. The greyed button was seen on the loop example, which has no lights. One thing looked odd: after that, the old "No trips pass..." message stayed under the button while it was greyed out. The "too many phases" message is from the code.

## The docs links say "run npm run docs"

**Symptom.** In a development copy, a "?" link or **Read the full guide** opens a plain page saying "The guide is not built yet. Run npm run docs, then reload."

**Cause.** The guide is built into `dist/docs/`, and the dev server only serves what is there. `npm run dev` builds it first, so you see this if you started Vite another way, or if the build failed or `dist/` was deleted. <!-- verified: package.json:predev, vite.config.ts:serveBuiltDocs -->

**Fix.** Run `npm run docs`, then reload. For a guide that rebuilds when you save a page, use `npm run docs:serve`. A built site (`npm run build`) does not have the problem. <!-- verified: scripts/build-docs.mjs:1-30 -->

**Checked.** Reproduced by starting Vite directly, with no `dist/docs/`.

## Compare says "No clear difference" every time

**Symptom.** Every row of the comparison reads **No clear difference**, whatever you try.

**Causes and fixes.**

1. **The scenario is not different.** A scenario with no changes has the same figures as the Base map to the last digit. Check what you changed. See [changing one thing](29-changing-one-thing.md).
2. **The change is small or the map is noisy.** A small change gives a difference that is hidden by run-to-run variation. Use more runs (20 or more), a longer run, or a bigger change. See [a fair comparison](30-fair-comparison.md).
3. **The change does not touch the figure.** For example, a green change on a road with few cars barely moves throughput. Look at the approach figures and the figure the change should move.
4. **The map is overloaded.** If the map has no steady state, figures swing with run length. Lower the trips first. <!-- verified: docs/user/10-limits-and-known-issues.md:55-56 -->

A verdict reads Better or Worse only when the whole 95% range of the difference is on one side of zero, and the difference is large enough to matter. <!-- verified: src/sim/stats.ts:185-198 -->

**Checked.** Reproduced with an unchanged scenario on the Corridor map: 10 runs of 30 minutes gave a difference of exactly 0.0 s in all six figures. The small-change and overload causes are from [the optimiser page](16-optimising-signal-timings.md#run-it-on-the-corridor-example), where throughput read "No clear difference" while delay was clearly better, and from the code.

## The app is slow

**Symptom.** Cars move jerkily, the page lags, or a Fast run takes a long time.

**Causes and fixes.**

- **A very big map.** More than 3,000 road sections gives a warning. Import less, or turn off the kinds of road you do not need. <!-- verified: src/osm/config.ts:51 -->
- **Heavy traffic.** More cars means more work. Lower the trips, or use a Fast run instead of watching.
- **Charts open.** The charts update only while their box is open, so close it when you do not need it. <!-- verified: src/app/ui/liveCharts.ts:27 -->
- **The tab is in the background.** The browser slows hidden tabs. The app caps a long frame at 0.25 s, so the run slows instead of jumping. <!-- verified: src/app/loop.ts:25 -->
- **The optimiser and Compare run many simulations.** The optimiser stops searching after 2 minutes on the clock, but its re-runs and check still finish. <!-- verified: src/sim/optimise.ts:93 -->

**Checked.** Partly. A 35-minute Fast run on the Corridor with four times its trips took about 4 seconds. A live frame rate was not measured, because the browser pane was hidden and did not draw frames. The causes above are from the code.

## Still stuck

Check the [limits and known issues](10-limits-and-known-issues.md), then the [glossary](glossary.md) for a word you do not know. If you think the guide is wrong, see [about these docs](about-these-docs.md) for how to report it.
