---
title: "Frequently asked questions"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "9 min read"
task: DOC-09
---

# Frequently asked questions

The questions people ask most, with short answers that link to the full pages. In this guide "traffic light (robot)" means the signal at a junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi). If your problem is that something does not work, go to [troubleshooting](troubleshooting.md).

## About the tool

### Do I need to be an engineer?

No. You need a curiosity about one road and a willingness to count cars. The guide has a path for each kind of reader. Start with the [quick start](01-quick-start.md) to build a first junction in about ten minutes. If you want to learn the ideas, see [learning traffic engineering](40-learning-traffic-engineering.md).

### What is it for, and what is it not for?

It is for asking "what if" questions, seeing why a queue forms and comparing two ideas fairly. It is not for safety decisions, official traffic studies or designing a junction for building. See [limits and known issues](10-limits-and-known-issues.md).

### Why did cars drive through each other in the first version?

They no longer do. In older versions cars chose random turns and ignored each other at junctions. Version 0.5 has give way, all-way stops and right-turn rules. See [how it works](09-how-it-works.md#giving-way-and-all-way-stops). <!-- verified: src/sim/junctions.ts:550 -->

### Can I use it on my phone?

Yes, for looking and light changes. On a touch screen you can open a map, run it, pan, zoom, read results and change a timing or a speed limit. The tools that draw and delete roads are hidden until you press **Edit anyway**. See [the tour of the screen](02-tour-of-the-screen.md#phones-and-tablets). <!-- verified: src/app/ui/layoutMode.ts:27-28, src/app/ui/phoneLayout.ts:24-33 -->

### Does it work offline?

Not fully. You need the internet to load the page and the map pictures. If the pictures stop loading after that, the app says "Map tiles could not load" and the simulation still works. Importing roads and searching for a place also need the internet. <!-- verified: src/app/map.ts:TILE_NOTICE_TEXT -->

### Does it cost anything, and does it track me?

It is free to use. The map and its settings stay in your browser. The site counts visits with a cookie-free service and sets no cookies. <!-- verified: src/app/analytics.ts:1-6 -->

## Getting started

### Can I put in my real counts?

Yes. Enter each count as a trip on a spawn point, in vehicles per hour. Take care with the conversion: a 15-minute count is multiplied by four. See [entering your data](27-entering-your-data.md) and [counting vehicles](23-counting-vehicles.md#convert-counts-to-what-the-simulator-needs).

### How do I show my own street?

Zoom the map to your street and draw roads over it, or import the roads from OpenStreetMap and then tidy them. Neither gives you light timings or traffic, so enter those yourself. See [building a network](03-building-a-network.md) and [importing from OpenStreetMap](14-importing-from-openstreetmap.md).

### Where is my map saved?

In your browser on this computer, about half a second after your last change. It is not on a server and it is not a backup. Use **Export Map** to keep a file. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md#autosave). <!-- verified: src/app/autosave.ts:11-15, src/app/autosave.ts:5-9 -->

### Why is the map I opened not the one I expected?

The app puts back the last map autosaved in that browser, and tells you "Restored your map from" with the time. Press **Start fresh** for a blank map. See [troubleshooting](troubleshooting.md#autosave-restored-the-wrong-map). <!-- verified: src/app/startup.ts:61-65 -->

### Can I load an example?

Yes. Under **Example maps**, choose one and press **Load**. There are six, including the Corridor with three lights and a T-junction near Murray Road in Kenilworth. <!-- verified: public/examples/index.json:1-44, index.html#btn-example-load -->

## About the numbers

### Why do two runs give different numbers?

Each run uses a run number that fixes its random choices. The same map and run number always give the same result. Different run numbers give a little different traffic, as on different days. That is why Compare runs many. See [running a simulation](05-running-a-simulation.md#the-run-number). <!-- verified: src/sim/simulation.ts:11 -->

### What does the "95% range" mean?

It is the span in which the true average probably lies, worked out from the runs you made. A wide range means the runs varied a lot. If the range of a difference includes zero, the difference is not clear. See [reading results](31-reading-results.md) and the [glossary](glossary.md#95-range). <!-- verified: src/sim/stats.ts:185-198 -->

### Why does it say "No clear difference"?

Because the runs do not show a difference that is bigger than their own variation. It does not prove the two are the same. See [troubleshooting](troubleshooting.md#compare-says-no-clear-difference-every-time).

### Is this accurate enough to send to the City?

It is accurate enough to ask a good question, not to prove a case. The model has not been checked against local counts, and every figure depends on the counts you enter. Send your question, your data and the map file, and say "in this model". See [what the numbers mean](11-what-the-numbers-mean.md) and [talking to the city](33-talking-to-the-city.md). <!-- verified: docs/calibration.md:217 -->

### Can I use a result as evidence in a legal or tender process?

No. A traffic impact assessment, a tender or a legal case needs a qualified traffic engineer and data the authority accepts. See [limits and known issues](10-limits-and-known-issues.md#what-it-must-not-be-used-for).

### How do I know the model matches my junction?

Compare it with a count and with queues you saw. The calibration box shows observed and simulated figures side by side and checks the fit on rows it did not use. See [calibration](28-calibration.md) and [sanity checks](26-sanity-checks.md).

### What does Fit demand do, and can it make things worse?

**Fit demand** scales your trips until the flows at your count points match your counts. Yes, it can make other figures worse. In one Corridor test it matched the flows but pushed the trips past what the lights could carry, so queues grew. Always read queues and travel times before you press **Apply**. See [calibration](28-calibration.md#a-caution-about-fit-demand). <!-- verified: src/sim/calibrate.ts:27, src/sim/calibrate.ts:910 -->

### Why did the optimiser make a side road worse?

The optimiser scores the average over all vehicles, so it can give the busy road a large gain by taking green from the quiet one. In the Corridor example, delay at one light fell from about 37 s to about 10 s from the main road and rose from about 11 s to about 30 s from the side road. Read **Each approach to a junction** before you propose a plan. See [finding better signal timings](16-optimising-signal-timings.md#run-it-on-the-corridor-example). <!-- verified: src/sim/optimise.ts:50-55 -->

### Why does the optimiser pick a longer cycle than the textbook?

In this model cars leave a green a little slower than the 1,800 vehicles an hour the formula assumes, so short greens waste more of each cycle. See [finding better signal timings](16-optimising-signal-timings.md#why-its-cycles-are-longer-than-websters). <!-- verified: docs/decisions.md:63 -->

### Why did the optimiser refuse my map?

Most often because a light is overloaded, so no timing can serve its trips. Lower the trips, then try again. See [troubleshooting](troubleshooting.md#the-optimiser-refuses-to-run). <!-- verified: src/sim/optimise.ts:293-301 -->

### Does it model pedestrians, cyclists or load-shedding?

No. There are no pedestrians, no cyclists or motorbikes, and traffic lights never fail. A green that is fine for cars may be too short for people to cross. See [limits and known issues](10-limits-and-known-issues.md#limits-of-the-model-what-it-leaves-out). <!-- verified: src/sim/signalPlan.ts:20, src/sim/signals.ts:26 -->

## Data and privacy

### Where does the map data come from?

The background map and the roads you import come from OpenStreetMap, which volunteers edit. The data is under the ODbL licence, so the map credit must stay visible, and a database built from it may be shared only under the same licence. See [importing from OpenStreetMap](14-importing-from-openstreetmap.md#credit-and-licence-odbl). <!-- verified: src/app/map.ts:78-79 -->

### Are imported roads and lights correct?

They are a first draft. Volunteers may have missed a lane or a light, and light timings are not on OpenStreetMap at all, so every imported light gets 15 s defaults. Check each junction against the street. See [importing from OpenStreetMap](14-importing-from-openstreetmap.md#what-it-does-not-give-you). <!-- verified: src/osm/controls.ts:374-375 -->

### Can I film a junction to count cars?

You can film a public road from a safe public spot, but faces and number plates are personal information under POPIA. Do not use a drone. Count vehicles, not people. See [safety, ethics and privacy](22-safety-ethics-privacy.md).

### Who can see my map?

Nobody, unless you send it. The app stores nothing on a server. A shared link holds your whole map, so anyone with the link can read all of it, including scenario names and notes. See the next section.

## Sharing and saving

### Is a share link private?

The map is packed into the web address after the `#`. A browser does not send that part to a website, and nothing is stored on a server. But anyone you give the link to can open it and read everything. Share it only with people you trust. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md#copy-link). <!-- verified: src/app/io/share.ts:2-6, index.html#share-hint -->

### Does a link hold my results?

No. It holds the map, the scenarios, the run number and the view. The other person runs the figures again, and with the same version and run numbers they match. <!-- verified: src/app/io/share.ts:2-4 -->

### What do I do when the link is too long?

Send the file instead. Press **Export Map** and send `traffic_map.json`. See [troubleshooting](troubleshooting.md#a-share-link-is-too-long).

### How do I print the count and timing sheets?

Open an appendix page, choose Print in your browser, pick A4 landscape at 100% and turn off headers and footers. Only the sheets print. See the [count sheet](appendix-count-sheet.md), the [signal timing sheet](appendix-signal-timing-sheet.md) and the [queue and travel time sheet](appendix-queue-and-travel-time-sheet.md). <!-- verified: docs/user/appendix-count-sheet.md:16-20 -->

### How do I print or save a report of my results?

After a Fast run, or in Comparison results, press **Print report**, then choose **Save as PDF** as the printer. There is no PDF library in the app. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md#the-printed-report). <!-- verified: index.html#btn-fast-print, index.html#btn-compare-print, src/app/export/reportView.ts:112-127 -->

### Can I get the figures into a spreadsheet?

Yes. After a run or a comparison, press a **Download (CSV)** button. The file opens in Excel and Google Sheets. See [saving, sharing and exporting](17-saving-sharing-and-exporting.md#results-as-csv). <!-- verified: index.html#btn-fast-csv, index.html#btn-compare-csv -->

## Where to go next

- [Troubleshooting](troubleshooting.md)
- [Glossary](glossary.md)
- [What the numbers mean](11-what-the-numbers-mean.md)
