---
title: "Writing it up"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-08
---

# Writing it up

You have a comparison you trust. Now you need a short document that someone with no time can read and check. This page shows what goes on that one page, how to get the files out of the app, and what you must not claim.

If you have not yet checked your Base map against what you saw, stop here and do that first. See [sanity checks](26-sanity-checks.md), [calibrating to what you saw](28-calibration.md) and [reading results honestly](31-reading-results.md). Fill in the [one-page summary template](appendix-one-page-summary.md) as you read.

## What a good one page contains

Aim for one A4 page. A taxi in this guide means a minibus taxi, and a robot is a traffic light. A councillor or a transport engineer will read the top third and decide whether to read on. Put the answer first.

| Part | What to write |
|---|---|
| The question | One line. "Would 8 s more green for the main road in the morning peak cut delay at [junction]?" |
| The data | Who counted, where, which day and which hours, and for how long. Say if it was one day only. |
| The base-case check | How you checked that the model of today looks like the street: a queue you saw, a time on a stopwatch, counts in against counts out. Give the result, even if the match was rough. |
| The change | One change, in numbers. "Main road green 35 s to 43 s, side road green 25 s to 17 s, cycle unchanged." |
| The result with its range | The figure, the [95% range](glossary.md#95-range), and the number of runs, in the words on this page. |
| Who wins and who loses | A table with one row for each approach, including the ones that get worse. |
| The limits | What the model leaves out, and how thin your data is. |
| The request | One specific, low-cost thing you ask for, and who you are. |

A change to a timing plan is easier to say yes to than a new road. Ask for something modest that someone can test. A timing change can be put back if it does not work. A flyover cannot.

## Get the results out of the app

The comparison results have three exports. You must run a comparison first. The buttons do nothing until a result exists. <!-- verified: src/app/ui/comparePanel.ts:143, src/app/ui/comparePanel.ts:158 -->

1. In the **Compare scenarios** box, tick your scenarios, set **Runs**, **Warm-up (min)** and **Length (min)**, and press **Run comparison**. <!-- verified: index.html#compare-seeds, index.html#compare-warmup, index.html#compare-duration, index.html#btn-compare-run -->
2. When it finishes, the **Comparison results** window opens by itself. If you close it, press **Show results** to open it again. <!-- verified: src/app/ui/comparePanel.ts:294, index.html#btn-compare-show, index.html#compare-modal -->
3. At the top of that window you will find three buttons. <!-- verified: index.html#btn-compare-csv, index.html#btn-compare-csv-runs, index.html#btn-compare-print -->

| Button | What you get | Use it for |
|---|---|---|
| **Download summary (CSV)** | One row for each figure and scenario: the average, the spread, the 95% range, and for each scenario the difference from the Base map and the verdict. <!-- verified: src/app/export/comparisonExport.ts:SUMMARY_HEADER --> | Your own table or chart, and for anyone who wants to check your numbers. |
| **Download every run (CSV)** | One row for each scenario, run number and figure. <!-- verified: src/app/export/comparisonExport.ts:comparisonRunsCsv --> | Showing the spread between runs. |
| **Print report** | Opens your browser's print dialog. Choose "Save as PDF" there to make a PDF. The app has no PDF maker of its own. <!-- verified: src/app/export/reportView.ts:3-7 --> | Attaching a fixed copy to your email. |

A CSV file opens in a spreadsheet. Each file starts with lines that begin with "#". They hold the settings and the fingerprint, which someone else can use to repeat your result. <!-- verified: src/app/export/csv.ts:10, src/app/export/csv.ts:50-52 -->

A single run from the **Fast run** box has its own three buttons: **Download figures (CSV)**, **Download minute by minute (CSV)** and **Print report**. <!-- verified: index.html#btn-fast-csv, index.html#btn-fast-csv-series, index.html#btn-fast-print --> A single run is not a result you should quote. See [a fair comparison](30-fair-comparison.md).

### Name your files

Type a name in **Map name for downloads and reports** before you export. It goes into the file names and onto the top of the printed report. <!-- verified: index.html#export-map-name --> A file is then called something like `traffic-sim-[map name]-comparison-summary-[date].csv`. <!-- verified: src/app/export/meta.ts:124-126 --> The name is kept in your browser, not in the map file. <!-- verified: index.html#export-map-name -->

### Save the map too

Press **Export Map** to save a map file with all its scenarios. <!-- verified: index.html#btn-export, src/app/ui.ts:384-388 --> Do this after the comparison and before you change anything. Anyone with the file and the same app version can repeat your result.

The **Copy link** button puts the whole map in a link. Anyone with the link can see all of it, and nothing is stored on a server. <!-- verified: index.html#btn-share-link, index.html#share-hint --> Think before you post such a link in a public group.

### What the printed report holds

The comparison report lists the map, the scenarios, the number of runs and their run numbers, the warm-up and length, and the fingerprint. <!-- verified: src/app/export/reportData.ts:comparisonReport --> It shows warnings, such as too few runs or runs that were left out. <!-- verified: src/app/export/reportData.ts:248-250 --> It ends with a "How to repeat this result" section and three notes saying that the figures are simulated, that things the model does not do are not in them, and that they do not predict one particular day. <!-- verified: src/app/export/reportData.ts:REPORT_NOTES, src/app/export/reportData.ts:274-275 -->

The comparison report has no charts and no map picture. <!-- verified: src/app/export/reportData.ts:comparisonReport --> Take a screenshot of the map yourself. Keep the OpenStreetMap credit in the picture.

## Say it in plain words

Use these words for the range and the verdicts. They are the same as the app's, and they stay inside what the runs show.

| The app says | Say this | Do not say this |
|---|---|---|
| **Better** | "In the model, the change gave less delay on this approach. The runs agree, and the difference is clear." | "It will cut delay." |
| **Worse** | "In the model, the change gave more delay here." | "It makes things worse for everyone." |
| **No clear difference** | "These runs could not tell the two apart." | "It makes no difference." |
| **Unreliable** | "The model jammed in some runs, so I cannot give a verdict." | A number from the jammed runs. |
| 95% range, for example -2.4 to -1.8 s | "The average gain is probably between 1.8 and 2.4 s a car." | "The gain is exactly 2.1 s." |

The verdicts and what makes a run "unreliable" are explained on [a fair comparison](30-fair-comparison.md#the-verdicts). <!-- verified: src/sim/stats.ts:159-164, src/sim/compare.ts:319 -->

The **range** says how much the average moves because of the model's random draws. It does not include errors in your counts, in the timings you typed in, or in the model itself. <!-- verified: src/app/ui/compareResults.ts:168, src/app/ui/compareResults.ts:173 --> A narrow range is not the same as being right. If your counts could be 10% out, say so.

## The before and after picture

A picture helps, but it can mislead too. Keep to these rules.

- **Same scale.** Draw both bars or lines on the same axis.
- **Start at zero.** A cut-off axis makes a small gain look large.
- **Show the range.** Draw the 95% range as a line through each bar.
- **Show every approach.** Do not show only the one that improved.
- **Label the units.** Seconds for each car for each junction crossing, not "delay".

You can build such a chart from the summary CSV in any spreadsheet.

## What to attach

Attach what lets a stranger check you, and keep each file small.

1. The one-page summary, as a PDF.
2. The printed report, saved as a PDF.
3. The summary CSV, and the every-run CSV if you have space.
4. The map file from **Export Map**.
5. Your filled count sheets and signal timing sheet, as photographs or scans. See the [count sheet](appendix-count-sheet.md) and the [signal timing sheet](appendix-signal-timing-sheet.md).
6. A line with the settings: run numbers, warm-up, length and the app version, which the report already holds. <!-- verified: src/app/export/provenanceText.ts:provenanceRows -->

Cover the personal details first. Do not send photographs that show faces or number plates. See [safety, ethics and privacy](22-safety-ethics-privacy.md).

## What not to claim

- **Do not say the model proves anything.** It shows what its rules give with your inputs. Say "in this model".
- **Do not give one number for "the saving".** Say who gains, who loses, and by how much on each approach.
- **Do not quote a result from one run.**
- **Do not hide an approach that got worse.** An engineer will check, and you will lose trust.
- **Do not call a clear verdict a big gain.** "Better" can mean a small difference. <!-- verified: src/sim/stats.ts:185-217 -->
- **Do not claim "no difference" when the app says "No clear difference".**
- **Do not claim things the model leaves out.** It has no pedestrians, cyclists, weather or crashes, so say nothing about safety. <!-- verified: src/app/export/reportData.ts:REPORT_NOTES -->
- **Do not say your counts are the City's counts.** Name who counted, and when.
- **Do not blame a person, a driver or a taxi association.**
- **Do not promise a date or a saving to your neighbours.**

If you still want a check on your wording, see [how to word a finding fairly](11-what-the-numbers-mean.md#how-to-word-a-finding-fairly).

## Where to go next

- [One-page summary template](appendix-one-page-summary.md)
- [Councillor email template](appendix-councillor-email.md)
- [Talking to the City](33-talking-to-the-city.md)
