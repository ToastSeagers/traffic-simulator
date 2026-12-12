---
title: "Appendix: signal timing sheet"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "Printable"
task: DOC-14
---

# Appendix: signal timing sheet

This is the sheet for [timing the lights](24-timing-the-lights.md). Print one for each approach of the traffic light (robot). It prints on one A4 portrait page.

## How to print

1. Open the Print command in your browser.
2. Choose A4, portrait, scale 100%, and turn off headers and footers. Only the sheet prints.
3. Take a pencil, a phone with a stopwatch and a clipboard. Fill in the header before the first cycle.

Name the junction and the approach the way the map does. The junction is the name the editor shows, such as `Light 1`. The approach is the junction or boundary point at the other end of the road, such as "Main road west". <!-- verified: src/sim/observations.ts:28, src/sim/observations.ts:356 --> More on the names is in the [count sheet notes](appendix-count-sheet.md#name-the-approaches-the-way-the-map-does).

## The signal timing sheet

<section class="sheet sheet-signal" aria-label="Signal timing sheet, one per approach">
<p class="sheet-title"><strong>Signal timing sheet</strong> (one sheet for each approach)</p>
<p class="sheet-how"><strong>How to fill it in.</strong> Watch the signal head that faces this approach. Write the clock time at each change, for 10 full cycles (at least 5). Then work out the four columns on the right. Average the last four columns. Time it in the hour you counted.</p>
<div class="sheet-head"><table><tbody>
<tr><th scope="row" class="lab">Junction (name on the map)</th><td></td><th scope="row" class="lab">Approach: comes from (name on the map)</th><td></td></tr>
<tr><th scope="row" class="lab">Date (YYYY-MM-DD)</th><td></td><th scope="row" class="lab">Day, start to end time</th><td></td></tr>
<tr><th scope="row" class="lab">Observer</th><td></td><th scope="row" class="lab">Weather</th><td></td></tr>
<tr><th scope="row" class="lab">Signal head (which one you timed)</th><td></td><th scope="row" class="lab">Type</th><td>[&nbsp;&nbsp;] fixed-time [&nbsp;&nbsp;] vehicle-actuated</td></tr>
<tr><th scope="row" class="lab">Signal working normally</th><td>[&nbsp;&nbsp;] yes [&nbsp;&nbsp;] no [&nbsp;&nbsp;] flashing [&nbsp;&nbsp;] dark</td><th scope="row" class="lab">School</th><td>[&nbsp;&nbsp;] term [&nbsp;&nbsp;] holiday</td></tr>
</tbody></table></div>
<div class="sheet-grid tally signal"><table><thead><tr><th scope="col" class="lab" rowspan="2">Cycle</th><th scope="colgroup" colspan="4" class="int">Read off the clock (hh:mm:ss)</th><th scope="colgroup" colspan="4" class="int">Work out by hand (seconds)</th></tr><tr><th scope="col" class="int">Green starts</th><th scope="col" class="int">Amber starts</th><th scope="col" class="int">Red starts</th><th scope="col" class="int">Next green starts</th><th scope="col" class="int">Green = amber start − green start</th><th scope="col" class="int">Amber = red start − amber start</th><th scope="col" class="int">Red = next green − red start</th><th scope="col" class="int">Cycle = next green − green start</th></tr></thead><tbody><tr><th scope="row" class="lab">1</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">2</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">3</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">4</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">5</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">6</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">7</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">8</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">9</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">10</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Average</th><td class="grey"></td><td class="grey"></td><td class="grey"></td><td class="grey"></td><td></td><td></td><td></td><td></td></tr></tbody></table></div>
<div class="sheet-peak"><table><tbody>
<tr><th scope="row" class="lab">All-red between this phase and the next (s)</th><td>[&nbsp;&nbsp;] measured with two heads [&nbsp;&nbsp;] worked out from the cycle<br>&nbsp;</td><th scope="row" class="lab">Order of the phases</th><td></td></tr>
<tr><th scope="row" class="lab">Pedestrian phase</th><td>[&nbsp;&nbsp;] yes, ____ s [&nbsp;&nbsp;] no</td><th scope="row" class="lab">Right-turn arrow</th><td>[&nbsp;&nbsp;] yes, ____ s [&nbsp;&nbsp;] no</td></tr>
<tr><th scope="row" class="lab">Different plan in the peak</th><td>[&nbsp;&nbsp;] yes [&nbsp;&nbsp;] no [&nbsp;&nbsp;] not sure</td><th scope="row" class="lab">If actuated: shortest and longest green seen</th><td></td></tr>
<tr><th scope="row" class="lab">Notes</th><td colspan="3"></td></tr>
</tbody></table></div>
<p class="sheet-note"><strong>Typing it in:</strong> in the light's panel, type the average green, amber and all red for this phase. The cycle you get by adding every phase should be within a second or two of your cycle column. Keep this sheet with your results.</p>
</section>

## From the sheet to the simulator

Signal timings are not part of the calibration file. You type them into the light's panel instead. <!-- verified: public/help.md:136 -->

| On the sheet | In the light's panel |
|---|---|
| Average green | **green** for the phase this approach is in, 5 to 120 s <!-- verified: src/sim/validate.ts:28 --> |
| Average amber | **amber**, 1 to 10 s <!-- verified: src/sim/validate.ts:29 --> |
| All-red between phases | **all red**, 0 to 10 s <!-- verified: src/sim/validate.ts:30 --> |
| Order of the phases | The order of the blocks, set with **Earlier** and **Later** <!-- verified: public/help.md:136 --> |
| Right-turn arrow | A phase of its own that holds only the right turns <!-- verified: public/help.md:138 --> |
| Cycle column | A check only: the simulator adds green, amber and all red of every phase to get the cycle <!-- verified: src/sim/signalPlan.ts:173 --> |

If the cycle you get is far from your cycle column, one of the numbers is wrong. The simulator has no pedestrian time, so a pedestrian phase on the sheet is a note, not an input. <!-- verified: public/help.md:214 -->

A spreadsheet version of the table, for working out the averages, is [signal-timing-template.csv](examples/signal-timing-template.csv). It is for your own sums. It is not loaded into the calibration window.

## Where to go next

- [Timing the lights](24-timing-the-lights.md)
- [Queue and travel time sheets](appendix-queue-and-travel-time-sheet.md)
- [Entering your data](27-entering-your-data.md)
