---
title: "Appendix: one-page summary template"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "3 min read"
task: DOC-08
---

# Appendix: one-page summary template

This is a template for the one-page summary described in [writing it up](32-writing-it-up.md). Print the sheet below on one A4 page, portrait, and fill in the square brackets. A worked example follows the sheet.

## How to print

1. Open your browser's Print command.
2. Choose A4, portrait, scale 100%, and turn off headers and footers. Only the sheet prints, not the notes on this page.
3. If you want a PDF, choose "Save as PDF" as the printer.
4. If your text is too long, cut words, not the limits.

<section class="sheet sheet-summary-page" aria-label="One-page summary template">
<p class="sheet-title"><strong>[Junction or road name], [suburb]: [the change, in a few words]</strong></p>
<p class="sheet-how"><strong>The question.</strong> [One line, for example: Would 8 s more green for the main road in the morning peak cut delay?] <strong>By:</strong> [your name or group]. <strong>Date:</strong> [date].</p>
<div class="sheet-head"><table><tbody>
<tr><th scope="row" class="lab">Where and when</th><td>[Junction, suburb] on [day or days, date], [start time] to [end time]. [School term or holiday.]</td></tr>
<tr><th scope="row" class="lab">The data</th><td>[Number] people counted [what: cars, taxis, buses] by hand, in 15-minute blocks, with [count sheets]. Lights timed by [stopwatch], [number] cycles. Counts could be about [percentage] out.</td></tr>
<tr><th scope="row" class="lab">Does the model match?</th><td>[What you compared, for example queue length at 07:45 on two mornings. How close it was, honestly. Anything that did not match.]</td></tr>
<tr><th scope="row" class="lab">The change</th><td>[One change in numbers, for example: main road green 35 s to 43 s, side road green 25 s to 17 s, cycle unchanged at 90 s.]</td></tr>
</tbody></table></div>
<p class="sheet-how"><strong>Result in the model</strong> ([number] runs of [minutes] min, run numbers [first] to [last], warm-up [minutes] min). Figures are the average with the 95% range of the difference.</p>
<div class="sheet-grid"><table><thead><tr><th scope="col" class="lab">Approach or figure</th><th scope="col" class="int">Today</th><th scope="col" class="int">With the change</th><th scope="col" class="int">Difference and 95% range</th><th scope="col" class="int">Verdict</th></tr></thead><tbody>
<tr><th scope="row" class="lab">[Main road, from west: delay, s a car]</th><td>[ ] s</td><td>[ ] s</td><td>[ ] s ([ ] to [ ] s)</td><td>[Better / Worse / No clear difference]</td></tr>
<tr><th scope="row" class="lab">[Main road, from east: delay]</th><td>[ ] s</td><td>[ ] s</td><td>[ ] s ([ ] to [ ] s)</td><td>[ ]</td></tr>
<tr><th scope="row" class="lab">[Side road, from south: delay]</th><td>[ ] s</td><td>[ ] s</td><td>[ ] s ([ ] to [ ] s)</td><td>[ ]</td></tr>
<tr><th scope="row" class="lab">[Side road, from north: delay]</th><td>[ ] s</td><td>[ ] s</td><td>[ ] s ([ ] to [ ] s)</td><td>[ ]</td></tr>
<tr><th scope="row" class="lab">[Journey time, whole map, s]</th><td>[ ] s</td><td>[ ] s</td><td>[ ] s ([ ] to [ ] s)</td><td>[ ]</td></tr>
</tbody></table></div>
<p class="sheet-how"><strong>Who gains and who loses.</strong> [Gains: who, and by about how much. Loses: who, and by about how much. Name every approach that got worse.]</p>
<div class="sheet-head"><table><tbody>
<tr><th scope="row" class="lab">Assumptions</th><td>Traffic from our counts on [date]. Fixed-time lights. Cars [and taxis, buses] only. No pedestrians, cyclists, weather or crashes. Model version [number].</td></tr>
<tr><th scope="row" class="lab">Limits</th><td>[1. Counts from one day only. 2. Model not checked on the days after the change. 3. Your own limit, for example neighbouring lights not modelled.] This is a model, not a promise.</td></tr>
<tr><th scope="row" class="lab">Our request</th><td>[One specific, low-cost request, for example: Please try the change for [number] weeks and measure the result.]</td></tr>
<tr><th scope="row" class="lab">Who we are</th><td>[Your name or group], [suburb], ward [number]. Contact: [email or phone]. Files on request: count sheets, map file, results CSV, report.</td></tr>
</tbody></table></div>
<p class="sheet-note">Made with the Traffic Simulator guide (CC BY 4.0). Model results are not measurements of the street.</p>
</section>

## Worked wording

This example uses figures from the Corridor example map, in the test run that [reading results honestly](31-reading-results.md#worked-example-reading-the-corridor-result) uses. Nothing in it is a real junction. The change is moving 5 s of green to the main road at Light 2, with the cycle unchanged. Use it to see the style, not to copy the numbers.

**The question.** Would moving 5 s of green from the side road to the main road at Light 2 cut delay?

**Result.** In the model, mean delay at junctions fell by about 2 s a car (95% range 1.8 to 2.4 s, 10 runs). On the main road, each car lost about 9 s less. On the side road, each car lost about 3 s more. Cars finishing their trip did not change clearly, because the map was not overloaded.

**Who gains and who loses.** Drivers on the main road gain. Drivers on the side road lose a little. We ask the City to weigh that.

**Limits.** The model has cars only. The counts are invented for this example. A real study would need real counts and a check against the street.

**Request.** Please try the change for a trial period and measure the result.

Wording tips:

- Say "in the model" at least once in each paragraph that has a number.
- Quote the range, not the second decimal place.
- Put the losers in the same table as the winners.
- Cut anything that is not needed to understand or check the result.
