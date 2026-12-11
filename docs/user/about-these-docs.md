---
title: "About these docs"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "3 min read"
task: DOC-01
---

# About these docs

This guide teaches you to use the Traffic Simulator. It also shows you how to turn "this junction annoys me" into a finding you can defend in front of a ward councillor or the City of Cape Town's transport department.

## Where the guide lives

The guide is written as Markdown files in the `docs/user/` folder of the [Traffic Simulator repository](https://github.com/ToastSeagers/traffic-simulator). A build step (task DOC-13) turns them into static pages in `dist/docs/`. They are shipped with the app and served at <https://traffic.seagers.co.za/docs/>. The in-app Help shows a short quick start and links to the full guide.

This is **option B with a thin A** from the documentation plan: a docs section built from Markdown, plus a short quick start inside the app. Agents update the guide in the same pull request as the code, so the guide cannot drift from the app.

Toast Seagers asked Claude to make the choices below on his behalf, and they were made on 12 December 2026. They are recorded, with their reasons and how to undo them, in [the decisions file](../decisions.md). He can overturn any of them.

## How the guide is built

You do not need this to read the guide. It is here for people who edit it.

Run `npm run docs` to build the guide into `dist/docs/`, or `npm run build` to build the app and the guide together. `npm run docs:serve` builds it, shows it at <http://localhost:4174/docs/> and rebuilds when you save a page. The build turns each Markdown file into one page, adds the contents list, the heading links, the page banners and the search index, and removes the hidden verification comments. It stops with an error if a page has no front matter or a link points at a page that does not exist.

## Versions

- Every page says which app version it is true for (`applies_to`) and when it was last checked against the app (`last_verified`).
- [What's new](whats-new.md) lists the changes you can see, newest first, in plain words.
- The guide is versioned with the app. When version 2 ships, the version 1 guide is frozen at `/docs/v1/` and the current guide carries on at `/docs/`.

## Page status

Each page has a status. The docs build shows a banner for pages that are not yet complete.

- **ready**: true for the version in `applies_to`.
- **partial**: part of the page describes features that are not built yet. Those parts are marked **Planned**.
- **planned**: the page is a stub. It has a purpose and an outline, and no content yet.

## Pages

Most pages are still stubs, so their status is `planned`. The order below is the order in the sidebar. Page numbers are not consecutive, because a gap leaves room for new pages. Pages 12 to 17 cover features added after the plan was first drawn up (lanes, vehicle types and stops, OpenStreetMap import, actuated lights, the optimiser, and saving and sharing).

| Page | Title |
|---|---|
| [`index.md`](index.md) | Start here |
| [`01-quick-start.md`](01-quick-start.md) | Your first network in 10 minutes |
| [`02-tour-of-the-screen.md`](02-tour-of-the-screen.md) | Tour of the screen |
| [`03-building-a-network.md`](03-building-a-network.md) | Building a network |
| [`04-junctions-and-lights.md`](04-junctions-and-lights.md) | Junctions and traffic lights |
| [`05-running-a-simulation.md`](05-running-a-simulation.md) | Running a simulation |
| [`06-reference-controls.md`](06-reference-controls.md) | Reference: every control and key |
| [`07-reference-numbers.md`](07-reference-numbers.md) | Reference: every number the app shows |
| [`08-reference-file-format.md`](08-reference-file-format.md) | Reference: the map file format |
| [`09-how-it-works.md`](09-how-it-works.md) | How the simulation works |
| [`10-limits-and-known-issues.md`](10-limits-and-known-issues.md) | Limits and known issues |
| [`11-what-the-numbers-mean.md`](11-what-the-numbers-mean.md) | What the numbers mean and do not mean |
| [`12-lanes-and-turn-arrows.md`](12-lanes-and-turn-arrows.md) | Lanes, lane changing and turn arrows |
| [`13-vehicle-types-and-stops.md`](13-vehicle-types-and-stops.md) | Taxis, buses, trucks and stops |
| [`14-importing-from-openstreetmap.md`](14-importing-from-openstreetmap.md) | Importing roads from OpenStreetMap |
| [`15-actuated-lights-and-green-waves.md`](15-actuated-lights-and-green-waves.md) | Actuated lights and green waves |
| [`16-optimising-signal-timings.md`](16-optimising-signal-timings.md) | Finding better signal timings |
| [`17-saving-sharing-and-exporting.md`](17-saving-sharing-and-exporting.md) | Saving, sharing and exporting |
| [`20-from-annoyance-to-question.md`](20-from-annoyance-to-question.md) | From annoyance to question |
| [`21-study-area-and-period.md`](21-study-area-and-period.md) | Study area and period |
| [`22-safety-ethics-privacy.md`](22-safety-ethics-privacy.md) | Safety, ethics and privacy |
| [`23-counting-vehicles.md`](23-counting-vehicles.md) | Counting vehicles with your phone |
| [`24-timing-the-lights.md`](24-timing-the-lights.md) | Timing traffic lights with a stopwatch |
| [`25-queues-and-travel-times.md`](25-queues-and-travel-times.md) | Queues and travel times |
| [`26-sanity-checks.md`](26-sanity-checks.md) | Sanity checks with map apps |
| [`27-entering-your-data.md`](27-entering-your-data.md) | Entering your data |
| [`28-calibration.md`](28-calibration.md) | Calibrating to what you saw |
| [`29-changing-one-thing.md`](29-changing-one-thing.md) | Changing one thing at a time |
| [`30-fair-comparison.md`](30-fair-comparison.md) | A fair comparison |
| [`31-reading-results.md`](31-reading-results.md) | Reading results honestly |
| [`32-writing-it-up.md`](32-writing-it-up.md) | Writing it up |
| [`33-talking-to-the-city.md`](33-talking-to-the-city.md) | Talking to the City |
| [`34-worked-example-kenilworth.md`](34-worked-example-kenilworth.md) | Worked example: a Kenilworth junction |
| [`40-learning-traffic-engineering.md`](40-learning-traffic-engineering.md) | Learning traffic engineering with the simulator |
| [`appendix-count-sheet.md`](appendix-count-sheet.md) | Appendix: turning-movement count sheet |
| [`appendix-signal-timing-sheet.md`](appendix-signal-timing-sheet.md) | Appendix: signal timing sheet |
| [`appendix-queue-and-travel-time-sheet.md`](appendix-queue-and-travel-time-sheet.md) | Appendix: queue and travel time sheets |
| [`appendix-one-page-summary.md`](appendix-one-page-summary.md) | Appendix: one-page summary template |
| [`appendix-councillor-email.md`](appendix-councillor-email.md) | Appendix: councillor email and letter templates |
| [`faq.md`](faq.md) | Frequently asked questions |
| [`troubleshooting.md`](troubleshooting.md) | Troubleshooting |
| [`whats-new.md`](whats-new.md) | What's new |
| [`glossary.md`](glossary.md) | Glossary |
| [`about-these-docs.md`](about-these-docs.md) | About these docs |

Writers follow the rules in [`STYLE.md`](STYLE.md). It is for the people and agents who write the guide, and is not part of the published pages.

## Licence

The guide, including the printable count sheets, is licensed under [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Residents' groups, students and councillors may copy and adapt it, with credit to Toast Seagers and a link to <https://traffic.seagers.co.za/docs/>.

The code is licensed separately, under the MIT licence. Roads imported from OpenStreetMap are © OpenStreetMap contributors and covered by the ODbL licence, not by CC BY.

## Language

English only for now. The guide is written in plain sentences so that Afrikaans or isiXhosa versions would be easy to make later. There is no plan for them yet.

## Report a mistake

If a page is wrong, unclear or out of date:

- Open an issue at <https://github.com/ToastSeagers/traffic-simulator/issues>, or
- If you do not have a GitHub account, use the contact page at <https://www.seagers.co.za/contact/>.

Say which page and which sentence, and what you expected. A screenshot helps.
