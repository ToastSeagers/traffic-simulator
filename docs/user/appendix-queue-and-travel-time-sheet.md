---
title: "Appendix: queue and travel time sheets"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "Printable"
task: DOC-14
---

# Appendix: queue and travel time sheets

These are the sheets for [queues and travel times](25-queues-and-travel-times.md): a queue sheet for one [approach](glossary.md#approach), and a travel-time sheet for one route and direction. Each prints on its own A4 portrait page. On this page, "traffic light (robot)" means the signal at a junction.

## How to print

1. Open the Print command in your browser.
2. Choose A4, portrait, scale 100%, and turn off headers and footers. Only the sheets print.
3. The print has two pages. Page 1 is the queue sheet and page 2 the travel-time sheet. Copy page 1 once for each approach you watch, and page 2 once for each route and direction.

Name the junction and the approach the way the map does. The junction is the name the editor shows, such as `Light 1`. The approach, and the two ends of a route, are junctions or boundary points as the map names them. <!-- verified: src/sim/observations.ts:28, src/sim/observations.ts:356 --> More on the names is in the [count sheet notes](appendix-count-sheet.md#name-the-approaches-the-way-the-map-does).

## The queue sheet and the travel-time sheet

<section class="sheet sheet-queue" aria-label="Queue sheet, one per approach">
<p class="sheet-title"><strong>Queue sheet</strong> (one sheet for each approach)</p>
<p class="sheet-how"><strong>How to fill it in.</strong> At the moment the light turns green, count every car standing or creeping in the queue, in all lanes. When the green ends, count those that were in the queue at the start and are still waiting. Do 10 cycles. Average the queue at the start of green.</p>
<div class="sheet-head"><table><tbody>
<tr><th scope="row" class="lab">Junction (name on the map)</th><td></td><th scope="row" class="lab">Approach: comes from (name on the map)</th><td></td></tr>
<tr><th scope="row" class="lab">Date (YYYY-MM-DD)</th><td></td><th scope="row" class="lab">Day, start to end time</th><td></td></tr>
<tr><th scope="row" class="lab">Observer</th><td></td><th scope="row" class="lab">Weather</th><td></td></tr>
<tr><th scope="row" class="lab">Signal working normally</th><td>[&nbsp;&nbsp;] yes [&nbsp;&nbsp;] no [&nbsp;&nbsp;] flashing [&nbsp;&nbsp;] dark</td><th scope="row" class="lab">Lanes counted</th><td>[&nbsp;&nbsp;] all lanes [&nbsp;&nbsp;] not all (say which)</td></tr>
</tbody></table></div>
<div class="sheet-grid tally queue"><table><thead><tr><th scope="col" class="lab">Cycle</th><th scope="col" class="int">Clock time green started</th><th scope="col" class="int">Cars queued when the green started (all lanes)</th><th scope="col" class="int">Cars through in the green (optional)</th><th scope="col" class="int">Cars still queued when the green ended (residual)</th><th scope="col" class="int">Cleared in one green?<br>yes / no</th><th scope="col" class="int">Back of the queue hidden? (then "at least")<br>yes / no</th></tr></thead><tbody><tr><th scope="row" class="lab">1</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">2</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">3</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">4</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">5</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">6</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">7</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">8</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">9</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">10</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">11</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">12</th><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Average</th><td class="grey"></td><td></td><td></td><td></td><td class="grey"></td><td class="grey"></td></tr><tr><th scope="row" class="lab">Largest</th><td class="grey"></td><td></td><td></td><td></td><td class="grey"></td><td class="grey"></td></tr></tbody></table></div>
<p class="sheet-note"><strong>Typing it in:</strong> one <code>queue</code> row for the approach. <code>site</code> is the junction, <code>from</code> the approach, <code>value</code> the average queue at the start of green, <code>start</code> the time you began. Leave <code>to</code> and <code>class</code> empty. The residual queue is a check for yourself, not a row. Keep this sheet with your results.</p>
</section>
<section class="sheet sheet-travel" aria-label="Travel-time sheet, one per route">
<p class="sheet-title"><strong>Travel-time sheet</strong> (one sheet for each route and direction)</p>
<p class="sheet-how"><strong>How to fill it in.</strong> Time each run from the first stop line to the last, in the hours you counted. Write the clock time at the start and end, and the seconds. Do at least 6 runs in the peak, and a free-flow run when the road is quiet. The driver never touches the phone.</p>
<div class="sheet-head"><table><tbody>
<tr><th scope="row" class="lab">Route label (your own)</th><td></td><th scope="row" class="lab">Method</th><td>[&nbsp;&nbsp;] floating car [&nbsp;&nbsp;] two observers [&nbsp;&nbsp;] GPS</td></tr>
<tr><th scope="row" class="lab">Starts at junction (name on the map)</th><td></td><th scope="row" class="lab">Ends at junction (name on the map)</th><td></td></tr>
<tr><th scope="row" class="lab">Date (YYYY-MM-DD)</th><td></td><th scope="row" class="lab">Day, start to end time</th><td></td></tr>
<tr><th scope="row" class="lab">Driver</th><td></td><th scope="row" class="lab">Timer</th><td></td></tr>
<tr><th scope="row" class="lab">Weather</th><td></td><th scope="row" class="lab">Notes</th><td></td></tr>
</tbody></table></div>
<div class="sheet-grid tally travel"><table><thead><tr><th scope="col" class="lab">Run</th><th scope="col" class="int">Clock time start</th><th scope="col" class="int">Start point</th><th scope="col" class="int">End point</th><th scope="col" class="int">Clock time end</th><th scope="col" class="int">Seconds (end − start)</th><th scope="col" class="int">Stops</th><th scope="col" class="int">Notes</th></tr></thead><tbody><tr><th scope="row" class="lab">1</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">2</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">3</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">4</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">5</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">6</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">7</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">8</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">9</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">10</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Average of the peak runs</th><td class="grey"></td><td class="grey"></td><td class="grey"></td><td class="grey"></td><td></td><td></td><td class="grey"></td></tr><tr><th scope="row" class="lab">Free-flow run 1</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr><tr><th scope="row" class="lab">Free-flow run 2</th><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody></table></div>
<p class="sheet-note"><strong>Typing it in:</strong> one <code>travel</code> row. <code>site</code> is your route label, <code>from</code> and <code>to</code> are the two junctions (they must differ), <code>value</code> is the average of the peak runs in seconds, <code>start</code> is the time of the first run. Leave <code>class</code> empty. The free-flow runs are for your own delay sum, not a row. Keep this sheet with your results.</p>
</section>

## From the queue sheet to the calibration file

A queue is one row with `kind` set to `queue`. <!-- verified: src/sim/observations.ts:300 -->

| On the sheet | In the file |
|---|---|
| Junction | `site` <!-- verified: src/sim/observations.ts:301 --> |
| Approach: comes from | `from`, which a queue needs <!-- verified: src/sim/observations.ts:302 --> |
| (nothing) | `to` stays empty <!-- verified: src/sim/observations.ts:303 --> |
| (nothing) | `class` stays empty, because a queue counts every class <!-- verified: src/sim/observations.ts:304 --> |
| Average of "cars queued when the green started" | `value`, from 0 to 500 <!-- verified: src/sim/observations.ts:306 --> |
| Date and the time you began | `date` and `start`. `end` may stay empty <!-- verified: src/sim/observations.ts:22 --> |

The residual queue and "cars through in the green" are for your own checks. They are not rows. <!-- verified: src/sim/observations.ts:23 -->

## From the travel-time sheet to the calibration file

A travel time is one row with `kind` set to `travel`. <!-- verified: src/sim/observations.ts:309 -->

| On the sheet | In the file |
|---|---|
| Route label | `site`, which is only a label <!-- verified: src/sim/observations.ts:13 --> |
| Starts at junction | `from` <!-- verified: src/sim/observations.ts:310 --> |
| Ends at junction | `to`. It must differ from `from` <!-- verified: src/sim/observations.ts:314 --> |
| (nothing) | `class` stays empty <!-- verified: src/sim/observations.ts:317 --> |
| Average of the peak runs | `value`, in seconds above 0 <!-- verified: src/sim/observations.ts:319 --> |
| Date and time of the first run | `date` and `start` <!-- verified: src/sim/observations.ts:21 --> |

The free-flow runs are for your own delay sum. They are not rows.

A template with the right columns and an example queue row and travel row is [queue-travel-template.csv](examples/queue-travel-template.csv). [Entering your data](27-entering-your-data.md) builds a full file step by step.

## Where to go next

- [Queues and travel times](25-queues-and-travel-times.md)
- [Signal timing sheet](appendix-signal-timing-sheet.md)
- [Entering your data](27-entering-your-data.md)
