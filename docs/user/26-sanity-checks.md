---
title: "Sanity checks with map apps"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "5 min read"
task: DOC-05
---

# Sanity checks with map apps

A map app's "typical traffic" view can tell you whether the hour you counted was an ordinary busy hour. It cannot give you counts, queues or signal timings. Use it as a rough check on your own data, never as the data.

On this page, "traffic light (robot)" means the signal at a junction. Your own counts, timings and queues are in [counting vehicles](23-counting-vehicles.md), [timing the lights](24-timing-the-lights.md) and [queues and travel times](25-queues-and-travel-times.md).

## What typical traffic can tell you

Google Maps can show typical traffic for a day of the week and an hour. You switch the traffic layer from live traffic to typical traffic and pick a day and time. Google described this feature in a [2012 post on typical traffic](https://maps.googleblog.com/2012/04/get-typical-traffic-for-roads-not-just.html), and its [Maps help](https://support.google.com/maps/answer/3092439) describes the layers (checked 12 December 2026). The menus change, so look for the traffic layer and the "typical" option.

Google's help says the colours run from green for no delays to red for delays, and a darker red means slower traffic. The colours show speed, not the number of vehicles.

Use it for three checks:

1. **Was my hour a normal busy hour?** Open typical traffic for your weekday and time. Compare it with a quieter hour. If your road is red at your counted hour and green an hour later, the busy hour you found looks reasonable.
2. **Is the peak where I think it is?** If the typical view shows the worst slowing at 07:30 on your road, and your count peaks then too, the two agree.
3. **Which approach is worse?** The slower direction on the app should be the direction with the longer queues on your sheet. If it is the other way round, find out why before you go on.

## What it cannot tell you

- **How many vehicles.** A road can be red because of a crawling queue of 200 cars or 600. The colour is the same.
- **Why traffic slows.** Slow traffic may come from a light, a parked delivery truck, a taxi rank or a crash.
- **Turning movements.** It does not show how many vehicles turn right.
- **Signal timings.** It does not show green times.
- **A particular day.** Typical traffic is an average over many weeks. Your count is one day.
- **The effect of a change.** It cannot say what a longer green would do.

It also cannot calibrate the simulator. [Calibration](28-calibration.md) needs counts, queues and travel times that you collected. Do not type a speed from a map app into the simulator as if it were a measurement.

## Terms and attribution

Google's rules on using its maps are on its [geo guidelines page](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) (checked 12 December 2026). The points that matter here:

- Printing a screenshot is allowed for personal, non-commercial use.
- You must not remove, hide or crop out the attribution. Keep it with the screenshot.
- You must not alter significantly how Google Maps looks.
- You may capture a screenshot to add your own labels or graphics.
- The page does not mention traffic layers, so we cannot say that a traffic-layer screenshot is covered. If you plan to publish one, ask Google, or describe what you saw in words and give the day and time.
- Street View has stricter rules: it forbids screenshots for any purpose, and forbids using software to pull information out of its imagery.

We did not check what Google's terms say about collecting map data automatically. Do not scrape map apps or write a program to read them. Look by eye, and write down what you see.

This page is not legal advice. The guidelines can change, so read the current page before you publish anything. The simulator's own map uses OpenStreetMap, and it shows the credit "© OpenStreetMap contributors". Copy nothing from a Google map into the simulator or into your report.

## Other sources

- **The City of Cape Town's open data portal.** When we looked on 11 December 2026, it had no traffic counts, no signal timings and no layer of signalised junctions. It had crash data, road centre lines and taxi routes. <!-- verified: docs/calibration.md:217 --> Look again, because this may change.
- **Asking the City.** The City may hold counts and signal plans that are not public. Ask in writing, say which junction and which years, and say what you will use them for. [Talking to the City](33-talking-to-the-city.md) gives the steps.
- **Traffic congestion indexes.** City-wide indexes give an overall picture of congestion. They are not counts for your junction.

## Checklist

- [ ] I looked at typical traffic for my weekday and hour.
- [ ] My counted peak agrees with the app's idea of a busy time, or I know why not.
- [ ] I did not use a map app's speeds or colours as data.
- [ ] If I use a screenshot, the attribution is still in it, and it is for non-commercial use.
- [ ] I did not scrape or automate a map app.
- [ ] I looked for City data, and I know what it does and does not contain.

## Where to go next

- [Entering your data](27-entering-your-data.md)
- [Talking to the City](33-talking-to-the-city.md)
