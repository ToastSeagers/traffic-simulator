---
title: "Tour of the screen"
audience: [resident, advocate, student, hobbyist]
status: partial
applies_to: "0.5"
last_verified: 2026-12-12
time: "6 min read"
task: DOC-02
needs: []
---

# Tour of the screen

A walk through every part of the screen, from the map on the right to the panel on the left. Use it to find a box or a button by its name. The full list of settings and their limits is in [Reference: controls](06-reference-controls.md).

<!-- TODO screenshot -->
![The whole screen: the side panel on the left, the map on the right, the search box top left of the map and the zoom buttons bottom right](img/02-screen-overview.png)

## The two halves

- **The map** fills the right side. It is a real street map. Your roads are drawn on top of it. <!-- verified: index.html#map-container -->
- **The side panel** is the 350 px column on the left. It holds every button and box. It scrolls, because the analysis boxes and the file buttons are below the tools. <!-- verified: index.css:56 --> <!-- verified: index.css:63 -->

Map tiles need an internet connection. If they fail to load, a notice on the map says so. The simulation still works without tiles. <!-- verified: src/app/map.ts:15 -->

## On the map

| What | Where | What it does |
|---|---|---|
| **Search for a place** | Top left | Type a street, suburb or town and press **Enter** or **Search**. Pick a result and the map moves there. Search works only in South Africa. <!-- verified: src/app/search.ts:65 --> |
| **Zoom buttons** (+ and -) | Bottom right | Zoom in and out. The mouse wheel and a two-finger pinch do the same. <!-- verified: src/app/map.ts:29 --> |
| **Vehicle key** | Top right | Names the colours of taxis, buses and trucks. It appears only when a run has more than cars. <!-- verified: index.html#vehicle-legend --> <!-- verified: src/app/ui/metricsText.ts:82 --> |
| **Hint** | Bottom, centre | "Click the map to place an intersection." It shows only while the map is empty. <!-- verified: src/app/ui.ts:493 --> |
| **Credit** | Bottom right corner | "OpenStreetMap contributors", which the map's licence requires. <!-- verified: src/app/map.ts:36 --> |

Click the map once and the arrow keys move it and **+** and **-** zoom it. <!-- verified: index.html#leaflet-map -->

### What the symbols mean

- **A white dot** is a junction (the app calls it a node, and names new ones "Intersection 0", "Intersection 1" and so on). <!-- verified: src/sim/graph.ts:153 --> <!-- verified: src/app/renderer.ts:88 -->
- **A yellow dot or road** is what you have selected. <!-- verified: src/app/renderer.ts:90 -->
- **Blue dots and small plus signs** on a selected road are bend points and the places to add one. <!-- verified: src/app/renderer.ts:97 -->
- **Coloured wedges** at a traffic light show green, amber or red for each road in. Before you press Start the light is a small grey dot. <!-- verified: src/app/renderer.ts:410 --> <!-- verified: src/app/renderer.ts:433 -->
- **A small pink-red square** marks a 4-way stop. <!-- verified: src/app/renderer.ts:440 -->
- **Yellow and blue blocks beside a road** are taxi and bus stops. <!-- verified: src/app/renderer.ts:448 -->
- **Orange roads** are a preview of roads you could import from OpenStreetMap. <!-- verified: src/app/renderer.ts:94 -->
- **Small coloured blocks** that move are vehicles, drawn to scale. <!-- verified: src/app/ui/roadScale.ts:3 -->

## The side panel, from top to bottom

The panel opens on the tools for the mode you are in, so the buttons you use most are at the top. Below them come the Scenario box, the analysis boxes, and one group for files, examples and help. The Edit Tools and the Simulation Controls take the same place: only the one for the current mode shows.

| Box | What it is for |
|---|---|
| **Edit Mode / Simulation Mode** | The two modes. Edit Mode builds the map. Simulation Mode runs traffic on it. Keys **1** and **2** switch. <!-- verified: src/app/ui/shortcuts.ts:74 --> |
| **Message line** | One line of feedback ("Saved: ...", "Undone."). It fades after six seconds. Errors stay until the next message. It shows just under the mode buttons. <!-- verified: src/app/ui/status.ts:6 --> <!-- verified: index.html#status --> |
| **Notice** | A question that needs an answer, such as "Restored your map" with **Start fresh**. It also shows just under the mode buttons, above the tools. <!-- verified: index.html#notice --> |
| **Edit Tools** (Edit Mode) or **Simulation Controls** (Simulation Mode) | The mode's own tools, described in the next two sections. In Edit Mode, **Selection** and **Map contents** follow the tools. In Simulation Mode, the **Dashboard** follows the controls. <!-- verified: index.html#edit-tools --> <!-- verified: index.html#sim-tools --> |
| **Scenario** | Try a change without losing today's map. Starts on **Base map**. Buttons: **New**, **Duplicate**, **Rename**, **Delete**. It sits right after the tools so it is easy to see which map you are changing. See [Scenarios and comparing](#scenarios-and-comparing-in-short). <!-- verified: index.html#scenarios --> |
| **Fast run** | Runs the open map without drawing it, so an hour of traffic takes seconds. **Warm-up (min)**, **Run length (min)**, **Run now (fast)**, **Cancel**. <!-- verified: index.html#fast-run --> |
| **Compare scenarios** | Runs the Base map and chosen scenarios many times and says whether a difference is clear. **Runs**, **Warm-up (min)**, **Length (min)**, **Run comparison**, **Show results**. <!-- verified: index.html#compare-run --> |
| **Signal timings** | Searches for green times that cut delay at a traffic light. **Light**, **Find better timings**, **Show results**, **Open the scenario**. <!-- verified: index.html#optimise-run --> |
| **Green waves** | Links lights along one road so a bunch of cars meets green at the next. <!-- verified: index.html#coordination-run --> |
| **Calibration** | Compares the simulation with real counts, queues and travel times. **Load observations**, **Open calibration**. <!-- verified: index.html#calibration-run --> |
| **Map name for downloads and reports** | The name used in file names and at the top of reports. Kept in this browser, not in the map file. The files and help group starts here, below a thin line. <!-- verified: index.html#export-name-box --> <!-- verified: index.html#export-map-name --> |
| **Export Map, Import Map, Copy link** | Save the map as a file, open a file, or copy a link that holds the whole project. A marker "Unsaved changes" shows next to Export Map only when autosave is not working. <!-- verified: src/app/ui.ts:201 --> <!-- verified: index.html#btn-export --> |
| **Example maps** | A list of six ready-made maps and a **Load** button. <!-- verified: index.html#example-select --> |
| **Read Me / Help, Shortcuts, Welcome** | Open the in-app help, the key list (also the **?** key), and the welcome window. The last row of the panel. <!-- verified: index.html#btn-readme --> |

The message line and the notice sit right under the mode buttons, so you see them without scrolling. The analysis boxes are in both modes, so you can start a Fast run from Edit Mode too.

### Edit Mode: Edit Tools

- **Undo** and **Redo**. <!-- verified: index.html#btn-undo -->
- **Select**, **Draw Road** and **Add stop**, the three tools. The line under them says what the lit tool does. <!-- verified: index.html#btn-tool-select, index.html#btn-tool-draw, index.html#btn-tool-stop --> <!-- verified: src/app/ui/status.ts:8 -->
- **Import roads from OpenStreetMap**, a folded box that turns the visible map into a road network. See [Importing from OpenStreetMap](14-importing-from-openstreetmap.md). <!-- verified: index.html#osm-import -->
- **Selection**: the properties of the junction or road you clicked. This is where you set **Name**, **Type**, **Speed Limit (km/h)**, **Direction**, **Lanes this way**, trips, light phases and banned turns. <!-- verified: index.html#selection-info -->
- **Map contents**: a list of every junction and road in words. Tab into a list, use the Up and Down arrows, and press Enter to select an item and move the map to it. Useful when a road is hard to click. <!-- verified: index.html#map-contents --> <!-- verified: src/app/ui/contentsList.ts:43 -->

### Simulation Mode: Simulation Controls

- **Start**, **Pause**, **Reset**. <!-- verified: index.html#btn-start -->
- **Speed**: 1x, 5x, 20x and Max. <!-- verified: src/app/loop.ts:5 -->
- **Run number**: the seed that decides when each car starts. Same number, same traffic. **Pick random** chooses another. <!-- verified: src/app/seedControl.ts:48 -->
- **Dashboard**: the live figures, and a **Charts** box under them. <!-- verified: index.html#live-charts -->

More in [Running a simulation](05-running-a-simulation.md).

## Windows that open over the map

| Window | Opens from |
|---|---|
| **Welcome** | First visit, or the **Welcome** button. <!-- verified: src/app/ui/welcome.ts:12 --> |
| **Help** | **Read Me / Help**. Press **Esc** to close it. <!-- verified: index.html#readme-modal --> |
| **Keyboard shortcuts** | **Shortcuts**, or the **?** key. <!-- verified: src/app/ui/shortcuts.ts:180 --> |
| **Open shared project?** | Opening a link made with **Copy link**. It asks before replacing your map. <!-- verified: index.html#share-open-modal --> |
| **Comparison results** and **Signal timing results** | After a comparison or a signal timing search. <!-- verified: index.html#compare-modal --> <!-- verified: index.html#optimise-modal --> |
| **Calibration** | **Open calibration**. <!-- verified: index.html#calibration-modal --> |
| **Time-space diagram** | From a Green waves group. <!-- verified: index.html#timespace-modal --> |

## Scenarios and comparing, in short

A scenario is a copy of your map with a few changes, such as a longer green. It lets you ask "what if?" and still keep the original. Compare scenarios then runs both several times and tells you whether the difference is real or just chance. Both are covered in [Changing one thing at a time](29-changing-one-thing.md) and [Running a fair comparison](30-fair-comparison.md). <!-- verified: index.html#scenarios -->

## Colours and themes

The app starts dark. The button at the top right of the panel, next to the title, switches to the light look and back. It says **Light** or **Dark**, naming the look you will get. On your first visit the app follows your device's light or dark setting, and after that it remembers your choice in this browser. <!-- verified: src/app/ui/theme.ts:1-5, src/app/ui/theme.ts:26-29 -->

The map's own colours stay the same in both looks, because the map underneath is always the pale OpenStreetMap map. A selected road is blue, a selected junction is gold, and traffic lights show red, amber and green. <!-- verified: index.css:96-113 -->

## Phones and tablets

On a screen narrower than 700 px the panel becomes a sheet along the bottom of the screen, and the map fills the rest. <!-- verified: src/app/ui/layoutMode.ts:6-7 --> Press **Hide panel** at the top of the sheet to fold it down to one row and see more of the map, and **Show panel** to open it again. Maps are framed in the part above the sheet, so your roads are not hidden behind it. <!-- verified: src/app/ui/viewOffset.ts -->

On a phone with a touch screen you can open a map, run it, pan, zoom, read the results and change a timing or a speed limit. The tools that draw and delete roads are hidden, because they are hard to use with a finger. A notice in Edit Tools says so, with an **Edit anyway** button that brings them back until you reload the page. <!-- verified: src/app/ui/layoutMode.ts:27-28, src/app/ui/phoneLayout.ts:24-33 --> When you draw on a touch screen, press **Finish road** to end a road (there is no double-click), and use **Add curve point** on a selected road to add a bend. One finger drags a junction; two fingers zoom the map.

On a tablet (700 to 999 px wide) the panel is a narrower column at the side and every tool works. On a touch screen the buttons are larger, so they are easier to tap.

See also [Limits and known issues](10-limits-and-known-issues.md).
