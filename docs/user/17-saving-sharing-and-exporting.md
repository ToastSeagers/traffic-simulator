---
title: "Saving, sharing and exporting"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-20
---

# Saving, sharing and exporting

There are four ways to keep or pass on your work. Autosave keeps the map in your browser. **Export Map** saves a file you control. **Copy link** puts the whole map in a web address. CSV files and the printed report carry results out of the app.

The buttons for files and links sit in the group at the bottom of the panel, under **Example maps** and above the help buttons. <!-- verified: index.html#btn-export, index.html#btn-share-link, index.html#example-select -->

## Autosave

The app keeps your map and scenarios in your browser, about half a second after your last change. <!-- verified: src/app/autosave.ts:11-15 --> The map view (where you have panned and zoomed to) is saved a second after you stop moving. <!-- verified: src/app/autosave.ts:17-18 --> When you open the page again, the app puts the map back and says "Restored your map from" and the time. <!-- verified: src/app/startup.ts:61-65 --> The notice has a **Start fresh** button that clears the map. <!-- verified: src/app/startup.ts:54-59, src/app/startup.ts:63-65 -->

Autosave is not a backup.

- It lives in this browser on this computer. Another browser, another profile or a private window does not see it. <!-- verified: src/app/autosave.ts:5-9 -->
- The browser can clear its storage, for example when you clear site data. <!-- verified: src/app/autosave.ts:5-9 -->
- If storage is blocked, the app says "Autosave is off in this browser" and an **Unsaved changes** marker appears next to **Export Map**. <!-- verified: src/app/startup.ts:27-30, src/app/ui.ts:214-219, index.html#unsaved-marker -->
- If you open the app in two tabs, the second tab asks whether to load the other tab's map (**Reload it**) or keep its own (**Keep this one**). <!-- verified: src/app/startup.ts:77-101 -->

Export a file before big changes and before anything you plan to quote.

## Export Map and Import Map

**Export Map** downloads one file. It holds the Base map, every scenario, the run number and the map view. <!-- verified: src/app/io/mapFile.ts:3-15, src/app/ui.ts:384-388, src/app/io/share.ts:2-3 --> The file is named after the **Map name for downloads and reports** box: with "Corridor" typed there it is `traffic-sim-corridor.json`, the same safe name the CSV files use. With the box empty it is `traffic_map.json`. <!-- verified: src/app/export/meta.ts:129-135, src/app/ui.ts:386 --> Your browser may rename it, for example to `traffic-sim-corridor (1).json`, if one is already in the folder. <!-- verified: src/app/io/mapFile.ts:7-14 -->

On the Corridor map with two optimiser scenarios, the file was 17 KB. It held 11 junctions, 20 road sections and 2 scenarios, file version 14. Maps saved now are file version 15, and older files open unchanged. <!-- verified: src/sim/graph.ts:26 -->

To open a file, press **Import Map** and choose it. There is no question first. <!-- verified: src/app/io/mapFile.ts:23-27, index.html#file-import --> Import replaces the map and the scenarios, and it is one step in **Undo**, so Undo brings your old map back. <!-- verified: src/app/io/mapFile.ts:23-27 --> If the file is not a map the app accepts, it says "The map was not loaded" with a reason and leaves your map alone. <!-- verified: src/app/io/mapFile.ts:43-47 --> If the loader had to repair something, it lists the warnings. <!-- verified: src/app/io/mapFile.ts:60-67 -->

The file format is described in [the file format reference](08-reference-file-format.md).

## Example maps

Under **Example maps**, choose one and press **Load**. <!-- verified: index.html#example-select, index.html#btn-example-load --> The app loads it and shows what it teaches. If you already had a map, Undo brings it back. <!-- verified: src/app/startup.ts:111-123 -->

| Example | What it is |
|---|---|
| Kenilworth, Murray Road | A T-junction with one light, roughly where Murray Road meets Main Road in Kenilworth, Cape Town. |
| One crossing with a light | A four-way crossing with one light. |
| T-junction with a light | A main road with a side road and a light at the join. |
| Corridor with three lights | A main road with three lights 300 m apart. Used in the worked examples. |
| Loop (not yet a roundabout) | Four one-way roads in a ring. It has no roundabout rules. |
| Merge | Two one-way roads joining into one. |

<!-- verified: public/examples/index.json:1-44 -->

Two examples, the crossing and the T-junction, have more trips than their light can carry. The [optimiser](16-optimising-signal-timings.md) refuses them until you lower the trips. <!-- verified: src/sim/optimise.ts:302-310 -->

## Copy link

**Copy link** packs the whole project into a web address and copies it. <!-- verified: src/app/ui/shareLink.ts:18, index.html#btn-share-link --> Nothing is stored on a server. <!-- verified: src/app/io/share.ts:2-6, index.html#share-hint --> The project sits after the `#` in the address, and a browser does not send that part to a website. <!-- verified: src/app/io/share.ts:5-6 -->

1. Press **Copy link**. The status area says "Link copied. It holds your whole map, so share it only with people you trust." <!-- verified: src/app/ui/shareLink.ts:47-49 -->
2. Paste the link into a message.
3. The other person opens it. A box titled **Open shared project?** says what the link holds, for example "This link holds 11 junctions, 20 road sections and 2 scenarios (made in version 0.5.0)." <!-- verified: src/app/ui/shareLink.ts:113-114, index.html#share-open-title -->
4. They press **Open project**, or **Keep my map** to refuse. <!-- verified: index.html#btn-share-open, index.html#btn-share-cancel -->

![The Open shared project dialog, saying what the link holds, with the Open project and Keep my map buttons](img/17-open-shared-project.webp)

This was tested on 12 December 2026. The link for the Corridor map with two scenarios was 2,057 characters long. Opened in a new tab, it asked first, then loaded the map and both scenarios. The app said "Shared project opened. Undo brings your old map back." <!-- verified: src/app/startup.ts:151-158 --> The address was cleared afterwards, so a refresh does not ask again. <!-- verified: src/app/ui/shareLink.ts:97 -->

### What a link holds, and what it does not

- **It holds:** the map, every scenario, the run number and the map view, the same text as the exported file. <!-- verified: src/app/io/share.ts:2-4 -->
- **Anyone with the link can read all of it.** That includes scenario names and notes. Do not paste a link where strangers can read it. <!-- verified: index.html#share-hint -->
- **It does not hold results.** Charts, comparison tables and figures are not stored. The other person runs them again. With the same version, map and run numbers, the figures match. <!-- verified: src/app/io/share.ts:2-4 -->
- **It does not hold your map name** for reports. That stays in your browser. <!-- verified: index.html#export-map-name -->
- **It is not an update.** Changing your map afterwards does not change a link you already sent. Copy a new link.

### When a link will not work

- **Too big.** A link holds at most 8,000 characters of packed text. A large map, such as an OpenStreetMap import, may be over that. The app says "This project is too big for a link. Download the file instead." <!-- verified: src/app/io/share.ts:12-13, src/app/io/share.ts:24 -->
- **Old browser.** A browser without compression cannot make or open links. Use **Export Map**. <!-- verified: src/app/io/share.ts:25-26 -->
- **Cut short or damaged.** Chat apps sometimes cut long links. The app says "This link could not be opened" and keeps your map. Ask for the link again, or ask for the file. <!-- verified: src/app/io/share.ts:27-28, src/app/ui/shareLink.ts:100-103 -->
- **Newer version.** A link from a newer version asks you to reload the page to get the latest version. <!-- verified: src/app/io/share.ts:190-195 -->
- **Clipboard blocked.** If the browser refuses to copy, the link appears in a box under the buttons, already selected. Copy it by hand. <!-- verified: src/app/ui/shareLink.ts:47-56 -->

## Results as CSV

A CSV file opens in Excel, Google Sheets and similar programs. The app writes UTF-8 with commas, a dot as the decimal point and no thousands separators. <!-- verified: src/app/export/csv.ts:1-8 --> Every file starts with comment lines that begin with "# ". They name the app version, the date, the map, the scenarios, the run numbers, the warm-up and the measured length. <!-- verified: src/app/export/meta.ts:89-109 --> Most spreadsheets show these as the first rows. Delete them before you make a chart.

The file name is `traffic-sim-` then the map name, what the file holds, and the date. <!-- verified: src/app/export/meta.ts:123-127 --> Type a name in **Map name for downloads and reports** to set it. <!-- verified: index.html#export-map-name, src/app/export/context.ts:11 --> It is kept in this browser, not in the map file.

| Where | Button | What you get |
|---|---|---|
| After a Fast run | **Download figures (CSV)** | One row per figure of one run. <!-- verified: index.html#btn-fast-csv, src/app/ui/fastRun.ts:233 --> |
| After a Fast run | **Download minute by minute (CSV)** | One reading a minute of simulated time. <!-- verified: index.html#btn-fast-csv-series, src/app/ui/fastRun.ts:235 --> |
| In Comparison results | **Download summary (CSV)** | Mean, spread, 95% range, difference and verdict per figure. <!-- verified: index.html#btn-compare-csv, src/app/export/comparisonExport.ts:7-13 --> |
| In Comparison results | **Download every run (CSV)** | One row per scenario, run number and figure. <!-- verified: index.html#btn-compare-csv-runs, src/app/export/comparisonExport.ts:104-126 --> |

### The columns

- **Figures of one run:** `scenario`, `run`, `metric`, `approach_or_exit`, `value`. <!-- verified: src/app/export/runExport.ts:104 --> The unit is in the metric name: `mean_delay_s` is seconds, `throughput_veh_per_h` is vehicles per hour and `longest_queue_cars` is a number of cars. <!-- verified: src/app/export/runExport.ts:43-69 -->
- **Minute by minute:** `scenario`, `run`, `time_s`, `series`, `value`. `time_s` counts from the start of the run, so it includes the warm-up. <!-- verified: src/app/export/runExport.ts:144, src/app/export/runExport.ts:142 -->
- **Comparison summary:** `metric`, `group`, `approach_or_exit`, `scenario`, `role`, `runs_used`, `runs_left_out`, `mean`, `sd`, `ci95_low`, `ci95_high`, `min`, `max`, `difference_mean`, `difference_ci95_low`, `difference_ci95_high`, `difference_percent`, `verdict`. <!-- verified: src/app/export/comparisonExport.ts:31-50 --> The `ci95` columns are the 95% range. The `verdict` is `better`, `worse` or `unclear`. <!-- verified: src/app/export/comparisonExport.ts:54-84 -->
- **Every run:** `scenario`, `run`, `metric`, `approach_or_exit`, `value`, `left_out`. A run left out of the averages has an empty `value` and a `left_out` of 1. <!-- verified: src/app/export/comparisonExport.ts:104-126 -->

On the Corridor map, the Base map and the optimiser scenarios, 10 runs of 30 minutes, gave a summary file with `mean_delay_s` for the Base map of 34.88 s (95% range 31.72 to 38.04 s). "Optimised: all lights" read 12.30 s, with a difference of -22.58 s and the verdict `better`. These are the same figures the dialog shows.

The files also repeat the settings that made the figures, so a result can be traced. See [what the numbers mean](11-what-the-numbers-mean.md) for the warm-up and what the figures are. <!-- verified: src/app/export/meta.ts:89-109 -->

## The printed report

**Print report** sits next to the CSV buttons, after a Fast run and in Comparison results. <!-- verified: index.html#btn-fast-print, index.html#btn-compare-print --> It opens your browser's print window. Choose **Save as PDF** as the printer to make a PDF. There is no PDF library in the app. <!-- verified: src/app/export/reportView.ts:3-9, src/app/export/reportView.ts:112-127 -->

A report holds:

- a title and the facts: the map, the scenarios, run numbers, warm-up, measured length, report date and simulator version; <!-- verified: src/app/export/reportData.ts:77-83, src/app/export/reportData.ts:279-288 -->
- a **Read this first** box when a run gridlocked, runs were left out or trips could not run; <!-- verified: src/app/export/reportData.ts:125-133, src/app/export/reportData.ts:246-255, src/app/export/reportView.ts:69-76 -->
- what each scenario changes from the Base map; <!-- verified: src/app/export/reportData.ts:85-94 -->
- the tables of figures, and for one run the charts over time; <!-- verified: src/app/export/reportData.ts:139-175, src/app/export/reportData.ts:192-194 -->
- **How to repeat this result**, with a fingerprint; <!-- verified: src/app/export/reportData.ts:96-107 -->
- three notes on what the numbers mean. <!-- verified: src/app/export/reportData.ts:67-71 -->

![The first page of a printed comparison report, with the facts, the Read this first box and a table of figures](img/17-printed-report.webp)

The report uses the same words as the screen. Attach it, with the map file, to anything you send to the city. See [writing it up](32-writing-it-up.md).

## A safe routine

1. Export the map before you run a comparison you plan to quote.
2. Run it. Download the summary CSV and print the report.
3. Keep the map file, the CSV and the report together, with the date.
4. Copy a link only for a quick look. Send the file when you need the other person to keep it.

Next: [the file format](08-reference-file-format.md), or [writing it up](32-writing-it-up.md).
