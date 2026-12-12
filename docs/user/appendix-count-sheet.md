---
title: "Appendix: turning-movement count sheet"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "Printable"
task: DOC-14
---

# Appendix: turning-movement count sheet

This is the sheet for [counting vehicles](23-counting-vehicles.md). It has two printable pages: a count sheet for one [approach](glossary.md#approach), and a summary sheet for the whole junction. Both print on A4 landscape. On this page, "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

## How to print

1. Open the Print command in your browser.
2. Choose A4, landscape, scale 100%, and turn off headers and footers. Only the sheets print, not the notes on this page.
3. The print has two pages. Page 1 is the count sheet: copy it once for each approach and for each 2-hour block. Page 2 is the summary sheet: you need one for the junction.
4. Take a clipboard and two pencils. Fill in the header before you start.

## Name the approaches the way the map does

The calibration file matches your counts to junctions and roads by the names on the map. <!-- verified: src/sim/observations.ts:28 --> Before you print, write down the names from your map:

- The **junction** is the name the editor shows, for example `Light 1`. A junction with no name shows as `Junction 3`. <!-- verified: src/sim/observations.ts:356 --> You can type a name in the **Name** box when you select a junction. <!-- verified: index.html:543 -->
- An **approach** is named by the junction or boundary point at the *other* end of the road, for example "from Main road west". <!-- verified: src/sim/observations.ts:29 --> Write that in the sheet's "comes from" box.
- A road's own name works only when one road at that junction has it. <!-- verified: src/sim/observations.ts:30 --> The junction at the other end is safer.

Use the same spelling on every sheet.

## The count sheet

<section class="sheet sheet-count" aria-label="Count sheet, one per approach">
<p class="sheet-title"><strong>Turning-movement count sheet</strong> (one sheet for each approach)</p>
<p class="sheet-how"><strong>How to fill it in.</strong> Write the interval start times (for example 06:30, 06:45) in the column heads. Make one stroke for each vehicle that crosses the stop line, in the row for its turn and class. Groups of five: four strokes and a slash. Change column on the quarter hour, even mid-vehicle. If you miss some, write "missed about 5" in the notes. Add up each row before you leave.</p>
<div class="sheet-head h8"><table><tbody>
<tr><th scope="row" class="lab">Junction (map name)</th><td></td><th scope="row" class="lab">Approach, from (map name)</th><td></td><th scope="row" class="lab">Direction of travel</th><td></td><th scope="row" class="lab">Date (YYYY-MM-DD)</th><td></td></tr>
<tr><th scope="row" class="lab">Day</th><td></td><th scope="row" class="lab">Start to end time</th><td></td><th scope="row" class="lab">Observer</th><td></td><th scope="row" class="lab">Weather</th><td></td></tr>
<tr><th scope="row" class="lab">School</th><td>[&nbsp;&nbsp;] term [&nbsp;&nbsp;] holiday</td><th scope="row" class="lab">Signal normal?</th><td>[&nbsp;&nbsp;] yes [&nbsp;&nbsp;] no [&nbsp;&nbsp;] flashing [&nbsp;&nbsp;] dark</td><th scope="row" class="lab">Notes</th><td colspan="3"></td></tr>
</tbody></table></div>
<div class="sheet-grid tally"><table><thead><tr><th scope="col" class="lab">Turn</th><th scope="col" class="lab">Vehicle</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Total</th></tr></thead><tbody><tr><th scope="rowgroup" rowspan="5" class="lab move">Left</th><th scope="row" class="lab">Car / van</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Taxi (minibus)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Bus</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Heavy (truck)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Motorcycle</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="rowgroup" rowspan="5" class="lab move">Straight</th><th scope="row" class="lab">Car / van</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Taxi (minibus)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Bus</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Heavy (truck)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Motorcycle</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="rowgroup" rowspan="5" class="lab move">Right</th><th scope="row" class="lab">Car / van</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Taxi (minibus)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Bus</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Heavy (truck)</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Motorcycle</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" colspan="2" class="lab">Pedestrians crossing</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" colspan="2" class="lab">Cyclists</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody></table></div>
<p class="sheet-note"><strong>Typing it in:</strong> junction is <code>site</code>, approach is <code>from</code>, Left, Straight and Right are <code>to</code> = left, through, right. Class is car, taxi, bus or heavy truck (leave motorcycles, cyclists and pedestrians out). Keep this sheet with your results.</p>
</section>
<section class="sheet sheet-summary" aria-label="Summary sheet">
<p class="sheet-title"><strong>Count summary sheet</strong> (junction: ______________________ date: ____________ )</p>
<p class="sheet-how"><strong>How to fill it in.</strong> Copy the row totals from each approach's count sheet, one column for each quarter hour. Add each column in the last row. Find the peak hour: the highest total of four quarter hours in a row. Then do the checks below the table.</p>
<div class="sheet-grid summary tally"><table><thead><tr><th scope="col" class="lab">Approach: comes from</th><th scope="col" class="lab">Turn</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Starts<br>__ : __</th><th scope="col" class="int">Total</th></tr></thead><tbody><tr><th scope="rowgroup" rowspan="3" class="lab move">1.<br>&nbsp;</th><th scope="row" class="lab">Left</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Straight</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Right</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="rowgroup" rowspan="3" class="lab move">2.<br>&nbsp;</th><th scope="row" class="lab">Left</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Straight</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Right</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="rowgroup" rowspan="3" class="lab move">3.<br>&nbsp;</th><th scope="row" class="lab">Left</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Straight</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Right</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="rowgroup" rowspan="3" class="lab move">4.<br>&nbsp;</th><th scope="row" class="lab">Left</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Straight</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Right</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" colspan="2" class="lab">All approaches</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody></table></div>
<div class="sheet-peak"><table><tbody>
<tr><th scope="row" class="lab">Peak hour starts at</th><td></td><th scope="row" class="lab">Peak-hour total (4 quarter hours in a row)</th><td></td><th scope="row" class="lab">Busiest quarter hour</th><td></td><th scope="row" class="lab">Peak-hour factor = total ÷ (4 × busiest)</th><td></td></tr>
</tbody></table></div>
<div class="sheet-check tally"><table><thead><tr><th scope="col" class="lab">Road</th><th scope="col" class="int">Entered on it (its left, straight and right)</th><th scope="col" class="int">Left on it (turns that end here)</th><th scope="col" class="int">Difference</th><th scope="col" class="int">% apart (about 5% or less)</th></tr></thead><tbody><tr><td></td><td></td><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td><td></td><td></td></tr></tbody></table></div>
<p class="sheet-note"><strong>Convert:</strong> vehicles in 15 minutes × 4 = vehicles per hour (veh/h). Veh/h ÷ 60 = vehicles per minute (veh/min). Keep this sheet with your results.</p>
</section>

## From the sheet to the calibration file

Each cell of the count grid becomes one row of the calibration file. <!-- verified: src/sim/observations.ts:11 --> The columns are `kind`, `site`, `from`, `to`, `class`, `date`, `start`, `end`, `value` and `set`. <!-- verified: src/sim/observations.ts:68 -->

| On the sheet | In the file |
|---|---|
| (always the same) | `kind` is `count` <!-- verified: src/sim/observations.ts:192 --> |
| Junction | `site` <!-- verified: src/sim/observations.ts:13 --> |
| Approach: comes from | `from` <!-- verified: src/sim/observations.ts:14 --> |
| Left, Straight, Right | `to` is `left`, `through` or `right`, or the junction the vehicles go to <!-- verified: src/sim/observations.ts:16 --> |
| Car / van, Taxi, Bus, Heavy | `class` is `car`, `taxi`, `bus`, or `heavy truck` (`light truck` if you split the trucks) <!-- verified: src/sim/observations.ts:174 --> |
| Date | `date`, as YYYY-MM-DD <!-- verified: src/sim/observations.ts:278 --> |
| Column head | `start`, and `end` 15 minutes later, such as 07:15 and 07:30 <!-- verified: src/sim/observations.ts:280, src/sim/observations.ts:293 --> |
| Tally total | `value`, a whole number of vehicles <!-- verified: src/sim/observations.ts:297 --> |
| (your choice) | `set` is `fit` or `check` <!-- verified: src/sim/observations.ts:24 --> |

Leave out motorcycles, cyclists and pedestrians: the simulator has none. <!-- verified: src/sim/vehicleTypes.ts:69 --> If you have only a total for all vehicles, leave `class` empty. Do not give the same interval both ways, because the simulator refuses it. <!-- verified: src/sim/observations.ts:650 -->

For straight on, the simulator's word is `through`, and `straight` also works. <!-- verified: src/sim/observations.ts:473, src/sim/observations.ts:474 -->

A template with the right columns and one example row is [count-sheet-template.csv](examples/count-sheet-template.csv). [Entering your data](27-entering-your-data.md) builds a full file step by step.

## Where to go next

- [Counting vehicles](23-counting-vehicles.md)
- [Signal timing sheet](appendix-signal-timing-sheet.md)
- [Entering your data](27-entering-your-data.md)
