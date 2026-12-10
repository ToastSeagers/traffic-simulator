# 09: User documentation

**Goal**
Documentation that teaches ordinary people to use the Traffic Simulator, and then goes further: it teaches them how to turn "this junction annoys me" into a finding they can defend in front of a ward councillor or the City of Cape Town's transport department. The second part is the real product. A tool that only draws cars is a toy. A tool with a method around it is something a ratepayers' association can use.

**Why it matters**
- The audience is not engineers. Residents, ward-level activists, students and hobbyists will open the app, see a map and a panel, and have no idea what a "phase" is or why their first run looks wrong.
- The numbers the app shows today do not all mean what their labels say (see "What the app really does today" below). Anyone who quotes them in a letter to the City would be embarrassed. The docs must say so plainly, until the code is fixed.
- The code will change a lot (trips, scenarios, comparison, OpenStreetMap import). Docs that are not kept in step will lie. So this brief also sets up the rule and the checks that keep them honest (DOC-12, DOC-18).
- Toast does not write code. Agents write the code and the docs. Docs must therefore live in the repo as Markdown, with clear markers of what is true for which version.

**Current state** (verified against the source at commit `6bd969f`; check line numbers again before you cite them)
- The only user documentation is `public/README.md` (identical to the root `README.md`, 111 lines). The Help button (`index.html:30`, handler `ui.js:79`) fetches `./README.md` and renders it with a chain of regexes (`ui.js:485-509`). Escape does not close the modal, the modal has no dialog role (`index.html:132-139`), and a `-` list becomes one `<ul>` per item.
- It opens with "high-performance" (`public/README.md:3`) and a developer-only "How to Run the Project" section (`:7-11`) that does not belong in help for residents. It has an empty "Getting Started" heading in spirit: no first-network walkthrough at all.
- It describes things that do not work (4-way stop, `:54`), things that mean something else (Avg Journey, Bottleneck, `:86-87`) and says Reset "resets the traffic light cycles" (`:79`), which is not what the code does (see the table below).
- There is no glossary, FAQ, troubleshooting, data-collection guidance, example map in the live app (`traffic_map.json` and `test.json` are repo-root files and return 404 on the live site, see `docs/review/01-live-vs-repo.md`), or any guidance on what the numbers can and cannot support.
- `GEMINI.md` (to become `AGENTS.md`, REPO-03) is for developers and says IDM and yielding are still to do. It is not user documentation.
- The footer says "v0.5 · 28 April 2026" (`index.html:112`), `package.json` says `1.0.0`, the project page says "v1". Pick one number (REPO-01 territory) and have the docs read it from one place.

## Audiences and reading paths

None of them are engineers by default. Write for the least technical reader and put the depth in clearly marked "Going deeper" sections.

| Audience | What they want | Path through the docs |
|---|---|---|
| **Curious resident** | Play with the map, see cars queue, understand why their road jams | Quick start, tour of the screen, "How it works", FAQ. Stop there if they like. |
| **Ratepayers' association / ward activist** | A defensible case for one change ("lengthen the green on X by 8 s", "ban the right turn at Y") | Everything under "Make it useful": plan the study, collect data, enter it, calibrate, compare fairly, read honestly, write it up, take it to the City. Needs the count sheets. |
| **Student learning traffic engineering** | Feel flow, density, headway, cycle length, delay; exercises to try | "How it works", "Learning traffic engineering" (exercises), glossary, limits. |
| **Hobbyist / builder** | Every control, the file format, what the model does and does not do | Reference pages, file format, "How it works", known limits, contributing. |

## What a user can do today (inventory, for DOC-02 and DOC-03)

Everything below is in `index.html` and `src/ui.js`. Document each item once in the reference and teach the common ones in the guides.

**Screen layout:** a 350 px side panel (`index.css:33`) and a full-height Leaflet map with a canvas on top. The map opens on Kenilworth (`map.js:6-9`: -33.9958, 18.4750, zoom 16). There is no search box and no zoom buttons (`map.js:13-15`); users pan by dragging, zoom with the wheel or a pinch, and must scroll to their own area. Tiles need internet. Attribution is "© OpenStreetMap".

**Top panel:** Edit Mode / Simulation Mode toggle; Export Map; Import Map; Read Me / Help.

**Edit Mode tools:**
- *Select*: click a node or road to select it (yellow). Drag a node to move it. Drag a blue control point to bend a road. Double-click a selected road to add a control point (`ui.js:204-225`). Curves are straight segments joined at control points, not smooth curves. There is no way to remove a single control point.
- *Draw Road*: click empty map to place a node, and if a previous node is active, a one-way road is drawn from it to the new node (`ui.js:289-297`). Click an existing node to start or finish a road. Roads run in the direction you click (A then B gives A to B). Esc stops the current chain (`ui.js:118-123`). A click within about 13 px of a node picks that node instead of making a new one (`renderer.js:236`, `NODE_RADIUS` 8 + 5).
- Roads only connect at nodes. A road drawn across another road with no shared node does not intersect it. There is no way to end a road in the middle of another one (no edge splitting). Every junction needs a node.
- *Node panel*: Name; Type (None, Traffic Light, 4-Way Stop, Spawn/Exit Point); Inflow (veh/min, whole numbers 0 to 100, `index.html:57` and `ui.js:379`); Phase green times (one box per phase, 5 to 120 s, `ui.js:356`); Update Node; Delete Node. Changes only apply when you click Update Node.
- *Road panel*: Speed Limit (10 to 120 km/h); Direction (One-Way, Two-Way); Update Road; Delete Road. Two-way creates a second road in the opposite direction on the same line, with the same speed limit, and deleting either deletes both.
- *Keys* (Edit Mode only): Esc clears selection and stops drawing; Delete or Backspace deletes the selected node or road (not when a text box or dropdown has focus; it does fire when a button has focus, a known bug). No undo.
- *Saving*: Export Map downloads `traffic_map.json` (nodes, roads, curves, speed limits, light timings; no map position, no file version). Import Map replaces the whole map. There is no autosave: a refresh loses your work.

**Simulation Mode:** Start, Pause, Reset, and the Dashboard (5 numbers). Cars are orange rectangles. Traffic-light nodes show coloured wedges (green, amber, red) per approach, but only after the first Start; before that they are a grey dot (`renderer.js:109-115`). Hovering a phase box in the node panel highlights its roads in cyan. Real time only: no speed control. Edit Mode and Simulation Mode can be switched while a run is going; the run keeps going.

**Node types, what they actually do:**

| Node type | What the user is told | What the code does |
|---|---|---|
| None | A pass-through point | Cars drive through. No priority, no conflict handling: cars from different roads pass through each other. |
| Traffic Light | Signal with phases | Real. Incoming roads are grouped into pairs of opposite approaches (45 degree tolerance, `trafficLights.js:162-171`); each group is a phase. Phases run in the order the roads were created. Each phase gets its green time, then a fixed 3 s amber and 2 s all-red (`trafficLights.js:61-62`, not editable). Cycle = sum of greens + 5 s per phase. All lights start together at Start. |
| 4-Way Stop | Cars stop and give way | **Does nothing.** `getState` returns green for it (`trafficLights.js:38-41`). It is only drawn as a small pink square. |
| Spawn/Exit Point | Entry and exit | Spawns cars at the set rate onto one of its outgoing roads (`physics.js:116-150`). It is also where cars leave: any car that reaches *any* Spawn/Exit node, or a dead end, despawns (`physics.js:254-258`). So a Spawn/Exit node in the middle of a route eats through traffic. |

## What the app really does today (be honest in the docs)

This is the most important section for the writers. Until the CORE tasks land, the docs must tell users the truth. Each row says what to document now and what changes later.

| Dashboard label | What it really measures today | Source | Say in the docs now | Fixed by |
|---|---|---|---|---|
| Active Vehicles | Number of cars in the network right now | `physics.vehicles.length`, `engine.js:82` | Reliable. | n/a |
| System Inflow | Cars spawned in the last 60 s of wall-clock time | `physics.js:96-110`, `performance.now()` | Reads low for the first minute (it is a count, not a rate). Frozen while paused. Not demand: if the entry road is full, cars are not spawned and the number falls below what you typed (`physics.js:144-146`). | CORE-02, CORE-11 |
| System Outflow | Cars that reached an exit in the last 60 s | same | Same caveats. Not a measure of how well the junction works. | CORE-11 |
| Avg Journey | Mean time from spawn to despawn of every car since the page was loaded, in *wall-clock* seconds | `physics.js:216-221`, `engine.js:86-90` | Each car does a **random walk**: at every junction it picks a random exit road, never the road it came from unless forced (`physics.js:251-277`), and leaves at the first Spawn/Exit node it reaches, which may be where it started. So this is the length of a random wander, not a trip time. It includes time while paused. Reset does not clear it (`engine.js:58-63`). Do **not** quote it. | CORE-04, CORE-11, BUG-03 |
| Bottleneck | The node with the most cars below 1 m/s on roads leading into it, shown only if 3 or more (`physics.js:279-301`) | | It is "where the longest queue is this instant". It flickers and is not delay. Ties go to the first node created. | CORE-11 |

Other facts the docs must state plainly now:
1. **Turns are random and equal.** At a junction with two ways on, half the cars take each (`physics.js:271`). You cannot set "60% turn left". A quiet side street gets as many cars as the main road.
2. **No conflicts at junctions.** Cars on crossing roads, merging roads and right turns against oncoming traffic pass through each other (review 03, finding B4). Only a red light stops anyone. In South Africa we drive on the left, so the right turn across oncoming traffic is the movement this hurts most.
3. **Amber is treated as red** (`physics.js:191`). There is no start-up delay at green. Only straight-through opposing pairs are grouped, so there are no right-turn arrows and no pedestrian phases.
4. **Every car is the same:** 4.5 m long, drives at the road's speed limit when free, same braking and following (`physics.js:312-317`). The limit is used as free-flow speed, which in real life is usually different. There are no minibus taxis, trucks, bicycles or pedestrians. The car rectangle is drawn about 4.5 px long at every zoom level (`renderer.js:127-142`), so it is not to scale.
5. **Runs are not repeatable.** `Math.random()` and wall-clock steps (`physics.js:130, 271`; `engine.js:65-72`). Two runs of the same map give different numbers. Comparing two runs by eye is comparing noise.
6. **Inflow is whole vehicles per minute, 0 to 100.** 1 per minute is 60 per hour. You cannot enter 90 vehicles an hour. Real counts are per 15 minutes or per hour, so the docs need a conversion table until CORE-04 brings veh/h.
7. **Pause then Start restarts every signal.** `start()` rebuilds the light controllers whenever the sim is not running (`engine.js:46-52`), so every light goes back to phase 1 with a fresh timer. Pausing therefore resets the signal cycle, while Reset does not clear the light state until the next Start (`engine.js:58-63`).
8. **Editing after a run is unsafe.** Road lengths are cached by road id and never cleared (`physics.js:36-49`). Move a node or change a curve after running and the old length is still used until you reload the page. Importing a map with the same ids keeps the old lengths. Safe workflow: Export Map, reload the page, Import Map.
9. **A bad import wipes your map** before it checks the file (`graph.js:153-182`). Always keep an exported copy.
10. **Light timings can silently move.** Timings are stored by position in the phase list, and the list is rebuilt when roads change (`ui.js:346-356`, review 03 B10). Re-check timings after any road edit at a signalised junction. The green time box is *green only*. The 3 s amber and 2 s all-red are added by the code. To match a real cycle, enter real green + real amber + real all-red minus 5 s.
11. **Only 4 default timings exist** (`graph.js:17`). A junction with more than 4 phases falls back to 15 s for the rest.
12. **Tab in the background:** the time step is not clamped (`engine.js:65-72`). Cars and lights can jump when you come back to the tab. Keep the tab in front during a run.

Doc rule: every one of these statements goes in the Limits page and the relevant reference entry with a **"Status"** line. When a fix lands, the DOC-12 rule makes the author change the page, not leave a lie.

## Layers: what can be written now, and what each page needs

Write the docs in three layers. Each page carries a `status` and a `needs` list in its front matter and shows a banner (see "Conventions").

- **Layer A: write now, for v0.5.** True of the current code. Method pages that do not depend on the tool (collecting data, safety, writing up) are also layer A, because they are valuable the day they are published.
- **Layer B: needs the new core.** Needs CORE-02 (clock, speed), CORE-03 (seed), CORE-04 (trip demand), CORE-11 (metrics). Entering demand, calibration and results pages. Write the *method* now, mark the tool steps "planned", finish later (DOC-17, DOC-19).
- **Layer C: needs experiments.** Needs EXP-01 (scenarios), EXP-03 (comparison), EXP-05 (export), EXP-06 (share), OSM-02/04 (import). Finish with DOC-20 and DOC-21.

## Conventions every writer follows

**Style (Toast's rules):**
- Plain South African English: colour, metre, organise, kerb, robot is fine as a colloquial word for traffic light but say "traffic light (robot)" once per page. "Taxi" means minibus taxi, say so once.
- Second person ("you"). Short sentences, aim for about 15 words, never more than 25. One idea per paragraph.
- **No em-dashes** (use commas, colons or brackets). No en-dash for ranges: write "5 to 120 s".
- Metric units only: metres, kilometres per hour, seconds. Vehicles per hour (veh/h), per minute (veh/min) always spelled out in full on first use.
- Dates "10 December 2026". Times in 24-hour form: 07:30.
- No jargon without a glossary link. Link the first use on each page: `[phase](glossary.md#phase)`. Do not explain terms in a way that needs another undefined term.
- Headings in sentence case. Put the answer first, the reasons after. Use numbered steps for procedures and tables for reference.
- Do not use "simply", "just", "obviously". Do not promise what the model cannot do. Say "indicative" and "in this model", not "will".
- Reading level: aim for roughly Grade 8 on a readability check (DOC-18 can run one).

**Front matter on every page:**
```yaml
---
title: "Counting vehicles with your phone"
audience: [resident, advocate, student, hobbyist]   # who it is for
status: ready | partial | planned                    # ready = true for the current version
applies_to: "0.5"                                    # app version the page is true for
last_verified: 2026-12-10
needs: []                                            # task IDs that must land before this is complete, e.g. [CORE-04]
time: "15 min read"
---
```

**Banners.** Generated from `status` by the docs build (DOC-13):
- `partial`: "Part of this page describes features that are not built yet. Those parts are marked **Planned** and say which update they wait for."
- `planned`: "This page is a plan. The simulator cannot do this yet."
- Always, on pages with numbers: a link to "What the numbers mean and do not mean".

**Verification comments.** After every factual claim about behaviour, add an invisible Markdown comment naming the source: `<!-- verified: src/physics.js:251 -->`. Agents use these to find pages affected by a code change. DOC-12 and DOC-18 use them.

**Source map.** Keep `docs/user/_sources.json`: for each source file or feature (e.g. `src/trafficLights.js`, `node type: stop_sign`, `metric: avg journey`), the pages that describe it. DOC-12 and DOC-18 read it.

**Images.** `docs/user/img/NN-short-name.png` with alt text that says what the picture shows, 1000 px wide at most, `.webp` where possible (see DOC-11). No text only in an image.

**Glossary seed** (create the file in DOC-01, finish in DOC-09): approach, phase, cycle, cycle length, green, amber, all-red, effective green, lost time, saturation flow, headway, gap, queue, residual queue, discharge, demand, volume, flow, density, free-flow speed, delay, travel time, throughput, origin-destination, turning movement, peak hour, peak-hour factor, warm-up, seed, run, scenario, baseline, calibration, validation, node, road (edge), control point, spawn/exit point, level of service, give way, filter turn, protected turn, right-turn arrow, pedestrian phase, minibus taxi, load-shedding (signals out).

## DOC-01 is a decision: where the docs live

Options (this is the decision for Toast; my recommendation is marked):

| | A. In the app only | **B. A docs section on traffic.seagers.co.za, built from Markdown (recommended)** | C. Pages on seagers.co.za |
|---|---|---|---|
| Where | Help modal and `public/help/*.html` | `docs/user/*.md` in the simulator repo, built to `dist/docs/` and served at `traffic.seagers.co.za/docs/`. The Help button opens a short quick start in the app and links to the full guide. | `personal-website/content/...` as pages or posts |
| Same deploy as the app | Yes | Yes (docs are in `dist/`, same FTPS upload, OPS-02) | No, a second repo and deploy |
| Agents keep it in step with code | Easy | Easy (same commit as the code change) | Hard: two repos, drift is certain |
| Printable, linkable to a councillor, searchable | Poor | Good: real pages, print CSS, stable URLs, anchors | Good |
| Versioning | Ships with app | Ships with app; version in every page header; old versions kept by git tag and a frozen `/docs/v1/` copy when v2 ships | Separate |
| Cost | Cheapest | A small build script (about 100 lines) | Low, but wrong place |

**Recommendation: B with a thin A.** Source of truth is Markdown in the repo at `docs/user/`, so agents can edit it in the same pull request as the code. A build script turns it into static HTML (same Markdown libraries as the main site: remark and remark-gfm are fine; check current versions) with a left-hand contents list, print styles and a small search. The in-app Help button shows the Quick Start (rendered at build time from `docs/user/01-quick-start.md`) in an accessible dialog and links to the full guide; contextual "?" links in each panel open the matching page and anchor in a new tab (DOC-10). The main site's project page links to `https://traffic.seagers.co.za/docs/` (WEB-03).

Other decisions to record in `docs/user/about-these-docs.md`:
- **Versioning:** docs are versioned with the app (`applies_to`). A "What's new" page (`whats-new.md`) lists user-visible changes in plain words. When v2 ships, freeze v1 docs at `/docs/v1/`.
- **Licence for the docs:** suggest Creative Commons Attribution (CC BY 4.0) so residents' groups can reuse the sheets freely. Tie to REPO-02; Toast decides.
- **Languages:** English only for now. Plain sentences make Afrikaans and isiXhosa versions easy later. Ask Toast whether he wants them (no task yet).
- **Who answers questions:** where a user reports a docs error (GitHub issues link, or the contact page on seagers.co.za). Toast decides.

### Proposed table of contents (every page)

Folder `docs/user/`. Lengths are rough words. "Layer" is A (now), B (needs core), C (needs experiments). Page order in the sidebar is the order below.

| # | File | Purpose | Audience | Words | Layer | Task |
|---|---|---|---|---|---|---|
| | `index.md` | Start here: what the simulator is, what it is for, what it is **not** for, the three reading paths | all | 450 | A | DOC-02 |
| 1 | `01-quick-start.md` | Your first network in 10 minutes: draw a T-junction, add a light, run | resident | 800 | A (then B) | DOC-02 |
| 2 | `02-tour-of-the-screen.md` | Every part of the screen, labelled screenshot | all | 600 | A | DOC-02 |
| 3 | `03-building-a-network.md` | Nodes, roads, curves, one-way and two-way, speed limits, deleting, save and load, safe workflow | all | 1200 | A | DOC-02 |
| 4 | `04-junctions-and-lights.md` | Node types, traffic lights, phases and how they are grouped, setting green times, spawn/exit points | all | 1300 | A | DOC-02 |
| 5 | `05-running-a-simulation.md` | Start, pause, reset, reading the screen, the dashboard in plain words, what Reset really does | all | 900 | A (then B) | DOC-02 |
| 6 | `06-reference-controls.md` | Every control and key, one table, with limits, defaults and quirks | hobbyist | 1000 | A | DOC-03 |
| 7 | `07-reference-numbers.md` | Every number the app shows: what it is, units, how worked out, what it does not tell you, status | all | 1000 | A (then B) | DOC-03 |
| 8 | `08-reference-file-format.md` | The JSON file: fields, ranges, an example, hand-editing, version | hobbyist | 500 | A | DOC-03 |
| 9 | `09-how-it-works.md` | The model in plain words: network, cars, following, lights, spawning, time; with pictures | all | 1500 | A (then B) | DOC-04 |
| 10 | `10-limits-and-known-issues.md` | What it cannot do, what is wrong today, with status and the update that fixes it | all | 800 | A | DOC-04 |
| 11 | `11-what-the-numbers-mean.md` | One-page honesty guide: what you can and cannot claim | advocate | 600 | A | DOC-04 |
| 20 | `20-from-annoyance-to-question.md` | Turning "this junction annoys me" into a testable question; what the tool can and cannot answer | advocate | 1200 | A | DOC-15 |
| 21 | `21-study-area-and-period.md` | Choosing the junction or corridor, the boundary, the peak period, which days and weeks to avoid | advocate | 1000 | A | DOC-15 |
| 22 | `22-safety-ethics-privacy.md` | Staying safe and legal while counting, POPIA and number plates, no drones, asking permission | advocate | 600 | A | DOC-15 |
| 23 | `23-counting-vehicles.md` | Turning movement counts with a phone and a sheet, 15-minute intervals, classes, two people, video method, checking totals | advocate | 1800 | A | DOC-05 |
| 24 | `24-timing-the-lights.md` | Stopwatch method for green, amber, all-red, cycle, actuated signals, load-shedding | advocate | 1100 | A | DOC-05 |
| 25 | `25-queues-and-travel-times.md` | Measuring queues in cars, residual queues, travel times by driving or stopwatch | advocate | 1100 | A | DOC-05 |
| 26 | `26-sanity-checks.md` | Using Google Maps typical traffic and similar as a rough check, with its limits and terms | advocate | 700 | A | DOC-05 |
| 27 | `27-entering-your-data.md` | Building the real junction and entering counts, signal timings, speeds | advocate | 1200 | B | DOC-17 |
| 28 | `28-calibration.md` | Does the simulated queue match what you saw? What you may adjust and what you may not | advocate, student | 1400 | B | DOC-17 |
| 29 | `29-changing-one-thing.md` | Designing alternatives, scenarios, one change at a time | advocate | 900 | C | DOC-06, DOC-20 |
| 30 | `30-fair-comparison.md` | Same demand, same seeds, warm-up, several runs, how many | advocate, student | 1500 | C | DOC-06, DOC-20 |
| 31 | `31-reading-results.md` | Reading results honestly: spread, size of effect, what to ignore | advocate, student | 1400 | C | DOC-06, DOC-20 |
| 32 | `32-writing-it-up.md` | The one-page summary, before and after, assumptions and limits stated | advocate | 1200 | A (method), C (exports) | DOC-08 |
| 33 | `33-talking-to-the-city.md` | Ward councillor, sub-council, the City's transport department, public participation; what they expect; how to follow up | advocate | 1200 | A | DOC-08 |
| 34 | `34-worked-example-kenilworth.md` | A full study from start to proposal at one Kenilworth junction | advocate | 3000 | C | DOC-07 |
| 40 | `40-learning-traffic-engineering.md` | Concepts and 8 exercises: flow, headway, saturation flow, cycle length, delay | student | 2000 | A (some B) | DOC-16 |
| A1 | `appendix-count-sheet.md` | Printable turning-movement count sheet and summary sheet | advocate | sheet | A | DOC-14 |
| A2 | `appendix-signal-timing-sheet.md` | Printable signal timing sheet | advocate | sheet | A | DOC-14 |
| A3 | `appendix-queue-and-travel-time-sheet.md` | Printable queue and travel time sheets | advocate | sheet | A | DOC-14 |
| A4 | `appendix-one-page-summary.md` | Template with worked wording | advocate | 400 | A | DOC-08 |
| A5 | `appendix-councillor-email.md` | Email and letter templates (placeholders only) | advocate | 500 | A | DOC-08 |
| | `faq.md` | Questions people actually ask | all | 1000 | A | DOC-09 |
| | `glossary.md` | Every term, plain, with a South African example where possible | all | 1500 | A | DOC-01 (stub), DOC-09 |
| | `troubleshooting.md` | "Cars overlap", "nothing happens", "my map vanished", "numbers differ every run" | all | 900 | A | DOC-09 |
| | `whats-new.md` | User-visible changes, newest first | all | grows | A | DOC-12 |
| | `about-these-docs.md` | How the docs are organised, status labels, versions, licence, how to report an error | hobbyist | 400 | A | DOC-01 |

Sums to roughly 38,000 words plus the sheets. That is a lot: the layers and tasks below let it be written in pieces.

### Proposed changes to the dependency graph

The listed dependencies let a writer *start* these tasks, but several pages cannot be *finished* before the code exists. Rather than block everything, I propose "finish" tasks (DOC-17 to DOC-21) and a few edits to existing tuples. See the end of the brief for the full list in `tasks.json` form.

## Tasks

Order of work I recommend: DOC-01 (Toast decides) first. Then DOC-12 (the rule, cheap, stops drift from day one) and DOC-13 (build) in parallel with DOC-02, DOC-03, DOC-04, DOC-05, DOC-15. Then DOC-14, DOC-09, DOC-10, DOC-16, DOC-11. DOC-06, DOC-08 and the layer B and C tasks follow the code.

### DOC-01 Documentation plan and where it lives
- **What to change:** Make the decision above and write it down. (1) Present the options table to Toast, with the recommendation (B with a thin A), and record his choice in `docs/user/about-these-docs.md`. (2) Create the skeleton: `docs/user/` with every file in the table of contents as a stub that has correct front matter (`status: planned`), a one-paragraph purpose and an empty outline; `docs/user/_sources.json` (empty map to be filled); `docs/user/glossary.md` with the seed terms as headings (DOC-09 fills the definitions); `docs/user/img/.gitkeep`. (3) Write the conventions section of this brief as `docs/user/STYLE.md` (style rules, front matter, banners, verification comments) so later agents do not need to read this brief. (4) Note the licence and language decisions (see above) as "open" until Toast answers.
- **Files:** `docs/user/*`, `docs/user/STYLE.md`, `docs/user/_sources.json`
- **Done when:** The skeleton exists; each stub has valid front matter; `about-these-docs.md` names the chosen option, the build plan (DOC-13) and the versioning rule; Toast's decision is recorded.
- **Size:** S
- **Suggested model:** opus
- **Depends on:** none
- **Needs Toast:** choose A, B or C (recommend B); choose a docs licence (recommend CC BY 4.0, ties to REPO-02); say whether Afrikaans or isiXhosa versions are wanted later; say where users should report errors.
- **Notes / pitfalls:** Do not write page content here. Do not commit to a docs generator that needs a server (the host is shared Apache, static files only).

### DOC-02 Getting started: your first network
- **What to change:** Write `index.md`, `01-quick-start.md`, `02-tour-of-the-screen.md`, `03-building-a-network.md`, `04-junctions-and-lights.md` and `05-running-a-simulation.md` for the **current** version, honestly. The quick start walks a person with no knowledge through: open the app, pan and zoom to your own area (no search box), switch to Draw Road, build a T-junction (three nodes and a middle node, with a Spawn/Exit node on each of the three arms), make the main road two-way, set the middle node to Traffic Light, read the phase list, set greens, press Simulation Mode then Start, and watch. Explain in each step what they should see and what to do if they do not (for example "the lights show a grey dot until you press Start"). Include the safe workflow: export first, reload before importing if you have run the sim, export again before big changes. Tell the user plainly that their first run will look wrong in these ways: cars pass through each other at the junction, turns are random, 4-way stop does nothing. Link to the Limits page. Use the repo's `traffic_map.json` as an example only if it has been moved to a served path (REPO-01, UX-07); until then describe how to build it. When `traffic_map.json` is served, add "Load the example map" to the quick start. Every behavioural sentence gets a `<!-- verified: ... -->` comment. Fill `_sources.json` for these pages.
- **Files:** `docs/user/index.md`, `01` to `05`
- **Done when:** (1) A person who has never used the app follows `01-quick-start.md` and has a running T-junction in under 15 minutes (test with one real person, Toast or a friend; record their stumbles in the PR and fix them). (2) `grep -rnP "\x{2014}" docs/user` (the em-dash character) finds nothing. (3) Every control named in `index.html` appears in `02` or `06`. (4) No page claims 4-way stops work.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-01
- **Notes / pitfalls:** Check each sentence against the running app (`npm run dev`), not against the old README. `public/README.md` is wrong in places. Keep screenshot placeholders as `![alt](img/NN-name.png)` with `<!-- TODO screenshot -->`; DOC-11 fills them.

### DOC-03 Full reference: every tool, setting and metric
- **What to change:** Write `06-reference-controls.md`, `07-reference-numbers.md`, `08-reference-file-format.md`. Controls: one table row per control with its id in `index.html`, what it does, allowed range, default, what happens at the limits, keyboard equivalent, and a "Gotcha" column (for example "Update Node must be clicked", "Backspace deletes with a button focused"). Numbers: for each of the five dashboard values give the definition, unit, how it is computed in plain words, what it does *not* tell you, how it changes with the update that fixes it, and a status chip (Reliable, Misleading today, Planned). Use the table in "What the app really does today" as the starting point and verify every line. Add the unit conversion table (veh/15 min to veh/h to veh/min, and the whole-number limit on inflow) and the formula for matching a real cycle (real green + amber + all-red minus 5 s). File format: document `graph.js:119-150` field by field (ids, `lat`, `lng`, `name`, `type`, `inflowRate`, `phaseTimings`, `speedLimit`, `controlPoints`, `pairedEdgeId`, counters), ranges the UI allows, what happens with missing or bad fields (only valid bad-file behaviour is "your map is wiped"), and a short example. Mark planned fields (version) as planned (BUG-01).
- **Files:** `docs/user/06-reference-controls.md`, `07-reference-numbers.md`, `08-reference-file-format.md`
- **Done when:** A script (or DOC-18 later) lists every `id=` in `index.html` and finds it in `06` or `07`; each dashboard metric has a status chip; the example JSON loads in the app (test it).
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-01
- **Notes / pitfalls:** Where the code and the in-app label disagree, document what the code does and say so. Do not copy marketing words ("intelligently", "high-performance").

### DOC-04 How the simulation works, and its limits
- **What to change:** Write `09-how-it-works.md`, `10-limits-and-known-issues.md` and `11-what-the-numbers-mean.md`. How it works, in plain words with simple diagrams: the network (nodes and one-way roads, two-way is a pair), a car (4.5 m, follows the car in front using the Intelligent Driver Model, explain it in four sentences with the parameters: gap 2 m, time gap 1.2 s, max acceleration 1.5 m/s², comfortable braking 2.0 m/s², `physics.js:312-317`), lights (phases, amber, all-red, treated as a stopped car at the stop line, `physics.js:183-196`), spawning (rate, clearance 8 m, entry speed 5 m/s), exits, routing (**random today**, planned: trips), time (real time today, planned: simulated clock and speed control). Each section has two parts: "Today" and "Planned" (with task IDs hidden behind plain wording such as "in a later update"). Limits page: a table of every limit with columns Limit, What you will see, Status (Open, Planned, Fixed in version X), Workaround. Start from the 12 facts above and the review findings. "What the numbers mean" is a one-page guide: what you may say ("on this model, with these inputs, the queue on the Rosmead approach is about N cars"), what you may not say ("the City must..." based on today's Avg Journey), and a short list of questions to ask of any simulation result.
- **Files:** `docs/user/09`, `10`, `11`
- **Done when:** Every limit in the 12-point list above is on the Limits page with a workaround; each "Today" paragraph has a verification comment; a reviewer who knows traffic engineering (or an agent with that brief) reads it and finds no claim that is false for commit `6bd969f`.
- **Size:** L (propose M to L)
- **Suggested model:** opus
- **Depends on:** DOC-01
- **Notes / pitfalls:** Do not describe planned behaviour as if it exists. Check `docs/review/03-simulation-core.md` for the current list of known defects and re-verify each against the live code; some may be fixed by the time you write.

### DOC-05 Collecting real data (counts, timings, speeds)
- **What to change:** Write `23-counting-vehicles.md`, `24-timing-the-lights.md`, `25-queues-and-travel-times.md` and `26-sanity-checks.md`. All layer A: they do not depend on the tool. Cover the following, with step-by-step method, equipment list, common mistakes and a "check your numbers" step at the end of each page.
  1. **Counting vehicles with a phone.** What a turning-movement count is: for each approach, how many vehicles turn left, go straight and turn right (a 4-way junction has 12 movements, a T has 6). Count in **15-minute intervals** for at least the peak hour plus 30 minutes either side (two hours total). Classes: car and light van, minibus taxi, bus, heavy vehicle, motorcycle; pedestrians and cyclists crossing as a separate line. Two people for a 4-way junction (one watches two approaches). Tools: printed sheet and pencil (best), a free tally-counter app, or a spreadsheet on the phone. Method B: video the junction from a safe public spot and count afterwards at half speed (privacy and permission, see page 22). How to check: the sum of counts out of each exit should roughly match the sum in. How to find the peak hour (the four consecutive 15-minute intervals with the highest total) and the **peak-hour factor** (peak-hour volume divided by 4 times the busiest 15 minutes). Convert to what the simulator needs: veh/15 min x 4 = veh/h; veh/h divided by 60 = veh/min (and that today the box takes whole numbers).
  2. **Which days and times.** Tuesday to Thursday, avoid public holidays, school holidays and the days either side (Western Cape school terms change traffic a lot), avoid events and weather extremes, and note them anyway. Count morning and afternoon peaks separately. Repeat on a second day if you can. Write down the date, weather, whether schools were open, whether anything unusual happened (accident, roadworks, a signal out).
  3. **Timing the signals with a stopwatch.** Per approach: the length of green, amber and red, the cycle length, and the order of phases. Record at least 5, ideally 10, full cycles per approach. Use the phone stopwatch lap button, or video the signal head and read the timestamps. Note whether the signal is **fixed-time** (every cycle identical) or **vehicle-actuated** (varies; record the range), whether there are right-turn arrows, pedestrian phases or a different plan in the peak. Record the *clock time* of the start of green on each approach for 10 cycles: this also gives the offset to the next junction. Note load-shedding: signals that are out behave like 4-way stops, and a count taken then is not a normal-day count. The sheet from DOC-14 is the template.
  4. **Queues.** Count the cars stopped on the approach at the end of red (the longest queue), and how many are still waiting at the end of green (the **residual queue**: a queue that does not clear in one green is the sign the junction is over capacity). Count in cars, not metres; the simulator treats a queued car as about 6.5 m of road (4.5 m car + 2 m gap), real queues are often 6 to 8 m per car. Record for 10 cycles per approach.
  5. **Travel times.** Floating-car method: drive the same stretch several times in the peak (at least 6 runs) with a stopwatch or a GPS tracking app that exports GPX, recording start and end time and number of stops. Or a pair of observers with synchronised phone clocks recording passage time at two landmarks. Record the *free-flow* time too (off-peak, early morning) so delay can be computed.
  6. **Sanity checks with maps apps.** Google Maps "typical traffic" for the same weekday and hour as a rough check on whether your peak looks like a normal peak. It shows speed bands, not counts, so it **cannot** replace your counts. Say what it is good for (is today's count in line with a normal day?) and bad for (calibration). Warn against scraping and against republishing screenshots: tell the agent to check Google's current terms and attribution rules (start at https://www.google.com/permissions/geoguidelines/) and write the page from what they say, not from memory. Mention that other sources (the City's own count data, if public) are worth asking for.
- **Files:** `docs/user/23`, `24`, `25`, `26`
- **Done when:** (1) Each page ends with a checklist the reader can tick. (2) A reader can go from "I stand at the corner" to a filled sheet without further instructions (test with one real person if possible). (3) The units conversion is correct (test: 120 vehicles in 15 min is 480 veh/h and 8 veh/min). (4) Every external fact (Google terms, any City data) was checked against the live page and the URL is in the doc with the date checked.
- **Size:** L (propose; was M)
- **Suggested model:** opus
- **Depends on:** DOC-01
- **Needs Toast:** a sanity check: has he counted traffic before? His own practical experience at a Kenilworth junction would improve this page. Optional.
- **Notes / pitfalls:** Do not invent South African standards. If you mention manuals (for example the Committee of Transport Officials' TMH series on traffic signals, trip data and traffic impact assessment), look up the exact titles and numbers first and say "see" rather than "required". Counting vehicles from a pavement is legal in public places but personal safety comes first (page 22).

### DOC-06 Running a fair comparison and reading results
- **What to change:** Write `29-changing-one-thing.md`, `30-fair-comparison.md` and `31-reading-results.md`. The method is the same whatever the tool does; the steps that need the tool are marked **Planned** until the code arrives and are finished by DOC-20. Content: (1) *Baseline first*: you cannot judge a change without a calibrated "today" (link to 28). (2) *Change one thing at a time*: a green-time change, a turn ban, a new slip lane, and why not three at once. (3) *Same demand*: both options get the same trips. (4) *Warm-up*: the first few simulated minutes fill the network and must be thrown away; how long (rule of thumb: about as long as the longest trip, then check the queue has stopped growing). (5) *Several runs*: random variation means one run proves nothing; run the same scenario with at least 10 different seeds, report the average and the range. (6) *Is the difference real?* A change is only credible if it is larger than the spread between runs of the *same* scenario; teach this with a simple picture (two ranges that overlap or do not). (7) *Which numbers*: delay per approach, maximum and average queue, vehicles still waiting at the end, throughput. Not "Avg Journey" as it stands today. (8) *What not to read into it*: tiny decimals, a single run, anything caused by the model's limits (no turn conflicts, no taxis). (9) *Honest wording* examples. Today (before CORE-03, EXP-01, EXP-03), say clearly: "In this version you cannot do a fair comparison, because runs are not repeatable. Do not publish before-and-after numbers from this version."
- **Files:** `docs/user/29`, `30`, `31`
- **Done when:** A reviewer can follow the page to design a comparison without the tool; the banner says which parts are planned; the page includes one worked table of invented example numbers, clearly labelled as invented, showing overlapping and non-overlapping ranges.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** DOC-04
- **Notes / pitfalls:** Do not give statistical formulas; use ranges and "do the ranges overlap?". If you give the number of runs, justify it simply and say more is better.

### DOC-07 Worked example: a Kenilworth junction study
- **What to change:** Write `34-worked-example-kenilworth.md`: a complete study of one real junction, from the annoyance to the one-page summary. Structure: the problem in the author's own words, the question, the study area and period, the data collection (with the filled-in sheets as pictures or tables), building and entering it, calibration, the proposal, the comparison, the result with ranges, the limits, the one-page summary, the letter to the councillor. Use the same pages' method, link to them rather than repeating. Because the full tool is not ready, write it in two passes. Pass 1 (now): with clearly labelled **illustrative numbers** (a box at the top says "These numbers are invented to show the method. They are not measurements of the real junction."). Pass 2 (after EXP-03): replace with real counts from Toast or a volunteer and real result screenshots. Never present invented numbers as real.
- **Files:** `docs/user/34-worked-example-kenilworth.md`, `docs/user/examples/kenilworth-junction.json` (a map file that loads in the app), `docs/user/examples/kenilworth-count-sheet.csv`
- **Done when:** (1) The map file loads in the app. (2) Every step links to the method page. (3) A reader could repeat the study at their own junction using only the page and its links. (4) The invented-numbers notice is visible at the top and on every table.
- **Size:** L
- **Suggested model:** opus
- **Depends on:** DOC-02, DOC-05, DOC-06 (propose also EXP-03 for pass 2)
- **Needs Toast:** choose the junction (the project notes mention the area around Murray Road, Kenilworth); say whether he or a volunteer will collect real counts for pass 2. Propose changing "needs owner" to true in `tasks.json`.
- **Notes / pitfalls:** Do not name real businesses or individuals. Choose a junction that is public and well known. If you use real counts, say who collected them, when, and how.

### DOC-08 Turning results into a proposal
- **What to change:** Write `32-writing-it-up.md`, `33-talking-to-the-city.md`, `appendix-one-page-summary.md` and `appendix-councillor-email.md`. (1) The **one-page summary**: title, the question in one line, where and when (with a map picture), what you measured (a small table of counts, timings, queues), what the model says today versus the proposal (a before-and-after table with ranges, not single numbers), **assumptions stated** (a boxed list: demand from your counts on a named date, fixed-time signals, cars only, no pedestrians, etc.), **limits** (a short list), the specific request ("extend the Rosmead green by 8 seconds in the morning peak"), and who you are. A filled-in example. (2) The before-and-after picture: same scale, same y-axis, ranges visible, no truncated axes. (3) What to attach: the map file, the count sheets, the signal timing sheet, the settings used (seed list, run length, warm-up). (4) **Talking to the City:** who to approach and in what order (ward councillor, then the sub-council, then the City's transport department; check the City's current site for the right route, contact point, service-request process and public participation windows, and give the page URL and the date checked, because these change). What a transport engineer will look for and the usual objections (data too thin, one day only, cars only, model not calibrated) and how to answer each honestly. Why a *modest, specific, low-cost* request (a timing change) is more likely to be taken up than a large one (a new flyover). How to follow up. (5) The templates have **placeholders only** (`[name]`, `[ward number]`). Never include invented contact details.
- **Files:** `docs/user/32`, `33`, `appendix-one-page-summary.md`, `appendix-councillor-email.md`
- **Done when:** The one-page summary template fits on one A4 page when printed; the email template contains no real names, phone numbers or addresses; every external link was checked and has a "checked on" date; a reviewer rates the objections section as fair (it must not coach readers to overstate).
- **Size:** M
- **Suggested model:** opus
- **Depends on:** DOC-06
- **Needs Toast:** whether his name and contact are to appear anywhere in the templates (recommend: no).
- **Notes / pitfalls:** Be careful with advice about governance: describe, do not assert. If unsure how a City process works, say what the reader should ask.

### DOC-09 FAQ, glossary and troubleshooting
- **What to change:** Finish `glossary.md` (every seed term, one or two plain sentences each, a South African example where it helps, an anchor for each term), write `faq.md` (at least 25 real questions: "Why do cars drive through each other?", "Can I put in my real counts?", "Why do two runs differ?", "Is this accurate enough to send to the City?", "Do I need to be an engineer?", "Can I use it on my phone?", "Does it work offline?", "Where is my map saved?") and `troubleshooting.md` (symptom, cause, fix: blank map, map vanished after import, cars overlap, nothing spawns because no Spawn/Exit node has outgoing roads, lights stay grey, timings changed after editing roads, numbers weird after a pause, bad file import, tab in background).
- **Files:** `docs/user/glossary.md`, `faq.md`, `troubleshooting.md`
- **Done when:** Every term in the seed list is defined; every glossary link in other pages resolves (DOC-18 check, or manual); troubleshooting entries are each reproduced against the real app.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** DOC-03

### DOC-10 In-app help: proper rendering and contextual links
- **What to change:** Replace the regex renderer in `ui.js:485-509` with something safe. If the DOC-01 decision is B: build the Quick Start page to static HTML at build time (DOC-13) and show it in the modal, and link "Full guide" to `/docs/`. Make the modal accessible: `role="dialog"`, `aria-modal`, a real close `<button>`, focus moved in and returned, Escape closes (overlaps UX-06; coordinate: UX-06 does the shared dialog component, this task wires the help content). Remove the developer "How to Run the Project" section from user help (move to the root `README.md`; REPO-01 dedupes). Add small "?" links next to the node type, phases, inflow, speed limit and each dashboard value that open the right docs page and anchor in a new tab. Anchors need to be stable: write the list in `docs/user/_anchors.md`. Fetch nothing at runtime that was not built (no raw README fetch). Keep one source of truth for text: the Markdown.
- **Files:** `src/ui.js` (or the new `ui/help.js` after UX-10), `index.html`, `index.css`, `public/` (remove old `README.md` copy)
- **Done when:** Help opens with Escape to close, focus trapped, screen-reader reads a dialog title; the "?" link next to Inflow opens `docs/07-reference-numbers.html#inflow` (or the equivalent); no `innerHTML` is used with fetched Markdown; lint passes.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-01 (propose also DOC-13, UX-06, REPO-06)
- **Notes / pitfalls:** The app's base path: use relative links, and check them under `vite preview` and on a sub-path (REPO-06 sets `base: './'`).

### DOC-11 Screenshots and short clips
- **What to change:** Capture the screenshots that DOC-02 and DOC-03 placed as TODOs: labelled full-screen tour, node panel with each type selected, road panel, phase list with hover highlight, a running junction showing green and red wedges, the dashboard, the file dialogs. Use a fixed window size (1440 x 900), a light overlay of numbered arrows where the text refers to numbers, and the OSM attribution visible. Save as `.webp` under `docs/user/img/` with the naming `NN-short-name.webp` and alt text written in the page. Make the capture repeatable: a short `scripts/capture-docs.md` listing the exact steps (and, if the owner agrees, a small headless-browser script, check current Playwright docs) so screenshots can be refreshed when the UI changes. Record two short clips (draw a T-junction; edit a light and watch the effect) at no more than 15 s each, as `.webm` or `.mp4`, under 2 MB each. Check OSM tile use (limited screenshots for documentation are fine; check the tile usage policy at https://operations.osmfoundation.org/policies/tiles/).
- **Files:** `docs/user/img/*`, `scripts/capture-docs.md`
- **Done when:** Every `<!-- TODO screenshot -->` is gone; each image has alt text; total image size under 3 MB; the capture steps are written well enough for another agent to repeat.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** DOC-02, DOC-03 (propose also UX-07)
- **Notes / pitfalls:** If UX-11 (visual refresh) is not done yet, screenshots will go out of date. Flag it to Toast and keep the capture steps repeatable.

### DOC-12 Keep the docs in step with the code
- **What to change:** Add a rule to `AGENTS.md` (REPO-03) and a pull request checklist so no user-visible change lands without a docs change. (1) In `AGENTS.md` add a "Documentation" section: "Any change that a user can see or that changes what a number means must update `docs/user/` in the same pull request: the reference page, the guide page, `whats-new.md`, the page's `applies_to` and `last_verified`, the `_sources.json` entry, and any `<!-- verified: ... -->` comment whose line changed. If a limit is fixed, update `10-limits-and-known-issues.md` and `status`. If you add a feature that is not yet documented, add the page or mark it `planned`. No em-dashes, South African English, plain words. If nothing user-visible changed, say so in the pull request." (2) `.github/pull_request_template.md` with the checklist: user-visible change? docs updated? `whats-new.md` line added? glossary link for any new term? screenshots still correct? limits page updated? (3) Optionally a small CI step (REPO-08) that warns (does not block) when `src/` or `index.html` changed and `docs/user/` did not, unless the pull request body contains `docs: n/a (reason)`. (4) A one-paragraph "docs impact" line in each brief's definition of done: tell the tracker maintainers to mention it in every new task. (5) Backfill `_sources.json` so the lookup works.
- **Files:** `AGENTS.md`, `.github/pull_request_template.md`, `.github/workflows/*` (if CI exists), `docs/user/whats-new.md`
- **Done when:** A test pull request that edits `src/trafficLights.js` without touching docs gets the warning; the template shows the checklist; `AGENTS.md` has the section.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** REPO-03
- **Notes / pitfalls:** Keep the rule short, or agents will skip it.

### DOC-13 Docs site build from Markdown (new)
- **What to change:** If DOC-01 chooses B: write `scripts/build-docs.js` (Node, run before or as part of `vite build`) that reads `docs/user/**/*.md`, parses front matter, converts Markdown to HTML (remark, remark-gfm, remark-html, as on seagers.co.za; check current versions at https://github.com/remarkjs/remark), builds a left navigation from the table of contents order, a status banner from `status` and `needs`, a "last verified" line, a "Print this page" stylesheet (A4, no navigation, tables and sheets readable in black and white), heading anchors that match the glossary and `_anchors.md`, relative links that work under `base: './'`, a tiny client-side search (a prebuilt JSON index, no server), a dark and light theme that follows the app's CSS variables, and copies `img/` and `examples/`. Output goes to `dist/docs/`. Fail the build on a broken internal link or missing front matter. Add `npm run docs` and `npm run docs:dev`. Use the app's own look (UX-11 may change it; keep colours in variables).
- **Files:** `scripts/build-docs.js`, `package.json`, `docs/user/_template.html`, `docs/user/_docs.css`
- **Done when:** `npm run build` produces `dist/docs/index.html` and a page for each Markdown file; a deliberately broken link fails the build; printing `appendix-count-sheet` from a browser gives one clean A4 landscape page; the Lighthouse accessibility score on a docs page is at least 95.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-01, REPO-06
- **Notes / pitfalls:** The host is static Apache (OPS-02, OPS-03): no server-side anything. If DOC-01 chooses another option, drop this task.

### DOC-14 Printable count sheet, signal timing sheet and queue sheet (new)
- **What to change:** Design and write the printable sheets as pages that print cleanly (DOC-13 print styles) and as downloadable CSV for typing results into a spreadsheet. Provide the exact layouts below (they are the minimum). Add a short "how to fill it in" box at the top of each, and a "keep this sheet with your results" note.
  - **A1 Count sheet** (A4 landscape, one sheet per approach). Header: junction name, approach name and direction of travel, date, day, start and end time, observer, weather, school term or holiday, signal working normally (yes, no, flashing, dark), notes. Grid: rows for Left, Straight, Right, each repeated for the classes Car/van, Minibus taxi, Bus, Heavy, Motorcycle (15 rows), plus Pedestrians crossing and Cyclists. Columns: eight 15-minute intervals (for example 06:30 to 08:30), each cell big enough for tally marks, then a Total column. A second sheet **summary**: all approaches by movement by interval in a table of totals, a place to mark the peak hour and compute the peak-hour factor, a "check" row (sum in versus sum out) and a conversion row (veh/15 min x 4 = veh/h; /60 = veh/min).
  - **A2 Signal timing sheet** (one per approach). Header as above plus signal head description and whether it is fixed-time or vehicle-actuated. Rows for cycles 1 to 10. Columns: clock time green starts, clock time amber starts, clock time red starts, next green start. Calculated columns (by hand): green = amber start minus green start; amber = red start minus amber start; red/all-red gap; cycle = next green start minus green start. A box for the phase order, pedestrian phase (yes/no and length), right-turn arrow (yes/no), different plan in the peak (yes/no), and an "average" row.
  - **A3 Queue and travel-time sheet.** Queue table: cycle number, clock time, cars queued at end of red, cars that went through in the green, cars still queued at end of green (residual), cleared in one green (yes/no). Travel-time table: run number, clock time start, start point, end point, clock time end, number of stops, notes; plus a free-flow run line.
  - Also provide `docs/user/examples/count-sheet-template.csv`, `signal-timing-template.csv` and `queue-travel-template.csv` with the headers and one example row each.
- **Files:** `docs/user/appendix-*.md`, `docs/user/examples/*.csv`
- **Done when:** Each sheet prints on one A4 page (landscape for the count sheet) with legible text in black and white; each CSV opens in a spreadsheet with correct columns; the sheets are referenced from pages 23, 24 and 25.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** DOC-05
- **Notes / pitfalls:** Use a large font; people fill these in at the roadside in poor light. Leave room for notes. Keep boxes large enough for tally marks.

### DOC-15 Study planning, safety and privacy pages (new)
- **What to change:** Write `20-from-annoyance-to-question.md`, `21-study-area-and-period.md` and `22-safety-ethics-privacy.md`. (20) Turn a complaint into a question: from "that light is too short" to "does adding 8 s of green to the east-west phase in the morning peak reduce the queue on the east approach without making the north approach worse?". A fill-in "question card". What the simulator can answer (relative effect of a signal timing change at a junction or short corridor, in a model of cars only) and what it cannot (whether a flyover is worth building, effects on pedestrians, rat-running, long-term behaviour change, safety). When *not* to use the simulator at all. (21) Study area: start with one junction, then at most two to three connected ones; how far the network must extend so queues have room (queue back to the next junction); the boundary and where to put Spawn/Exit nodes; peak period selection (use Google Maps typical traffic and your own observation); which weekdays and weeks to avoid; "what is the same in both options". (22) Safety (do not stand in the road, stay on the pavement, stay visible, work in pairs, do not count from a moving car), the law (public pavements are fine, do not film private property or people unfairly), privacy (do not record or publish number plates or faces; POPIA applies to personal information, so say what is safe and tell the reader to check the Information Regulator's guidance at https://inforegulator.org.za/), do not use a drone (check Civil Aviation Authority rules, https://www.caa.co.za), ask permission from a property owner if you count from private land, and be honest and kind with people who ask what you are doing. Check each external fact and cite the URL and date.
- **Files:** `docs/user/20`, `21`, `22`
- **Done when:** The question card is included; the safety page has a one-line "before you go" checklist; each external reference has been opened and dated.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-01
- **Notes / pitfalls:** This is advice, not legal advice. Say so.

### DOC-16 Learning traffic engineering with the simulator (new)
- **What to change:** Write `40-learning-traffic-engineering.md` for students and teachers. Concepts in plain words with a simulator picture for each: flow, density and speed; headway and gap; saturation flow (the steady discharge from a queue at a green, usually quoted at about 1,800 to 1,900 vehicles per hour per lane for a normal lane; check a current reference before quoting); lost time; cycle length and how green splits share it; degree of saturation; delay; queue; level of service; why a junction fails when demand reaches capacity. Eight exercises, each with the setup (a ready map file in `examples/`), the question, what to measure, what to expect, and what the model *cannot* show: (1) free-flow speed and speed limit; (2) one car stopping at a light; (3) a queue discharging: measure headway per car; (4) cycle length versus delay for a simple two-phase junction; (5) unequal demand and the green split; (6) the effect of a slow road in a series; (7) a one-lane bottleneck; (8) why a longer cycle is not always better. Mark exercises that need the new core (trip demand, clock, speed control) as planned. Include a short "check your answer" section, and a reading list (check titles and URLs: the Highway Capacity Manual, the South African traffic signal manuals, a free course such as MIT OpenCourseWare traffic flow notes; verify each link opens).
- **Files:** `docs/user/40-learning-traffic-engineering.md`, `docs/user/examples/exercise-*.json`
- **Done when:** Each exercise map loads and runs; for each exercise the "expect" statement was checked in the app (and if the current model gives something odd, the page says so honestly); layer B exercises are labelled planned.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** DOC-04, DOC-03
- **Notes / pitfalls:** Today there is no clock, no seed and random turns, so exercises 3 to 8 are rough. Say what is possible now and what waits for the update.

### DOC-17 Entering your data and calibrating (new)
- **What to change:** Write `27-entering-your-data.md` and `28-calibration.md` (layer B; write the method now, finish the tool steps after the core lands). Entering: build the junction to scale from a satellite or map view (trace carefully; node at every junction; correct one-way and two-way; free-flow speed rather than the posted limit if you measured it); enter demand per origin and destination from the movement counts (after CORE-04: a table in veh/h by 15-minute profile; before it: not possible, say so); enter the signal plan from your timing sheet (green per phase; note the fixed 3 s amber and 2 s all-red until CORE-10 and the formula to match the cycle); note which things the model does not represent (taxi stops, pedestrians). Calibration: compare simulated against observed on four things: queue length at end of red, residual queue, discharge (cars per green), and travel time over a measured stretch. Accept the model if each is within about 20 percent (a rule of thumb: say so and explain why it is a rule of thumb). What you **may** adjust (demand within the error of your counts, free-flow speed, start-up delay if the tool offers it) and what you may **not** (anything to make the proposal look good; any parameter after you have seen the proposal's result). Record every adjustment in a calibration log (a table at the end of the page). Validate against a second period or day not used to calibrate. State what to do if the model cannot match (the model's limits, not your data): say so in the write-up. Include a calibration log template.
- **Files:** `docs/user/27`, `28`
- **Done when:** A reader can calibrate their own junction from the page; every tool step is either verified in the app or marked planned with the needed update named; the calibration log template is included.
- **Size:** M
- **Suggested model:** opus
- **Depends on:** DOC-05, DOC-04 (propose adding CORE-04, CORE-11; coordinate with ADV-07 which builds calibration into the tool)
- **Notes / pitfalls:** Do not duplicate ADV-07's algorithm. This page is the human method.

### DOC-18 Docs checks: links, glossary and control coverage (new)
- **What to change:** Add `scripts/check-docs.js` (and `npm run docs:check`) that fails on: any em-dash character (U+2014) in `docs/user`; broken internal links and anchors; a glossary link to a missing term; a page with missing or invalid front matter (`status`, `applies_to`, `last_verified`); a `<!-- verified: file:line -->` comment that points at a file or line that no longer exists; an `id=` in `index.html` that is not in `06-reference-controls.md`; a metric label in `index.html` not in `07-reference-numbers.md`; pages whose `applies_to` is older than `package.json`'s version; and a rough readability score above a set limit (warn only). Run in CI (REPO-08).
- **Files:** `scripts/check-docs.js`, `package.json`, `.github/workflows/*`
- **Done when:** Planting each kind of error in a scratch copy makes the script fail with a clear message; the script passes on the real docs.
- **Size:** S
- **Suggested model:** haiku
- **Depends on:** DOC-13, DOC-03 (propose adding DOC-12)

### DOC-19 Docs pass for the trip-based core (new)
- **What to change:** When CORE-04 to CORE-11 have landed, update every layer B page: `01`, `05`, `07`, `09`, `10`, `11`, `27`, `28`, the glossary, FAQ and troubleshooting. Replace the "random walk", "whole veh/min", "no conflicts" and "4-way stop does nothing" statements with the new truth; add the new metrics (delay per approach, queue length, vehicles waiting to enter, throughput per exit, warm-up), the simulation clock and speed control, seed, and give-way behaviour. Re-verify every `verified` comment. Update `status` fields and `whats-new.md`.
- **Files:** `docs/user/*`
- **Done when:** `npm run docs:check` passes; no page says "planned" for something that now exists; the Limits page lists only things that are still open.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** CORE-04, CORE-07, CORE-08, CORE-11, DOC-03, DOC-04

### DOC-20 Docs pass for scenarios, comparison and export (new)
- **What to change:** When EXP-01, EXP-03, EXP-05 (and EXP-06 if built) have landed, finish `29`, `30`, `31`, `32` and the worked example (`34`, pass 2): exact button names, screenshots, how to set the seeds and run length, how to read the comparison table, how to export CSV and the report, and how to share a link. Re-run the worked example end to end with real numbers if available.
- **Files:** `docs/user/29` to `32`, `34`, `img/*`
- **Done when:** Following the pages in the live app reproduces the example; `docs:check` passes.
- **Size:** M
- **Suggested model:** sonnet
- **Depends on:** EXP-03, EXP-05, DOC-06

### DOC-21 Docs pass for OpenStreetMap import and editor changes (new)
- **What to change:** When OSM-02 to OSM-04 and the UX tasks (UX-01 undo, UX-02 autosave, UX-05 touch, UX-07 welcome and examples, UX-09 messages) have landed, update `01`, `02`, `03`, `04`, `06`, `08`, troubleshooting and FAQ: import a suburb by drawing a box, what OSM data gives (one-way, speed limits, signal locations) and what it does not (turn restrictions may be incomplete, signal timings are never in OSM), attribution and fair use (OSM-05), undo and autosave, phone use. Remove the "export, reload, import" warnings that no longer apply.
- **Files:** `docs/user/*`
- **Done when:** `docs:check` passes; the quick start uses the welcome flow and the example map; the file-format page lists the file version.
- **Size:** S
- **Suggested model:** sonnet
- **Depends on:** OSM-04, UX-07, UX-09 (and DOC-03)

## Appendix: proposed `tasks.json` changes

Tuple form `[id, title, size, model, depends on, needs owner]`.

Changed:
- `["DOC-04","How the simulation works, and its limits","L","opus",["DOC-01"],false]` (was M: three pages and the honesty work)
- `["DOC-05","Collecting real data (counts, timings, speeds)","L","opus",["DOC-01"],false]` (was M: four pages)
- `["DOC-07","Worked example: a Kenilworth junction study","L","opus",["DOC-02","DOC-05","DOC-06","EXP-03"],true]` (real results need the comparison; Toast chooses the junction and may supply counts)
- `["DOC-10","In-app help: proper rendering and contextual links","M","sonnet",["DOC-01","DOC-13","UX-06","REPO-06"],false]`
- `["DOC-11","Screenshots and short clips","S","haiku",["DOC-02","DOC-03","UX-07"],false]`
- `["DOC-12","Keep the docs in step with the code","S","haiku",["REPO-03"],false]` (unchanged; do it early)

New:
- `["DOC-13","Docs site build from Markdown","M","sonnet",["DOC-01","REPO-06"],false]`
- `["DOC-14","Printable count, signal timing and queue sheets","S","sonnet",["DOC-05"],false]`
- `["DOC-15","Study planning, safety and privacy pages","M","sonnet",["DOC-01"],false]`
- `["DOC-16","Learning traffic engineering with the simulator","M","sonnet",["DOC-03","DOC-04"],false]`
- `["DOC-17","Entering your data and calibrating","M","opus",["DOC-05","DOC-04","CORE-04","CORE-11"],false]`
- `["DOC-18","Docs checks: links, glossary and control coverage","S","haiku",["DOC-13","DOC-03","DOC-12"],false]`
- `["DOC-19","Docs pass for the trip-based core","M","sonnet",["CORE-04","CORE-07","CORE-08","CORE-11","DOC-03","DOC-04"],false]`
- `["DOC-20","Docs pass for scenarios, comparison and export","M","sonnet",["EXP-03","EXP-05","DOC-06"],false]`
- `["DOC-21","Docs pass for OpenStreetMap import and editor changes","S","sonnet",["OSM-04","UX-07","UX-09","DOC-03"],false]`

Questioned: none of the original twelve is unnecessary. DOC-06 and DOC-08 can be started (method) before their code, which is why their dependencies stay as they are and the "finish" tasks carry the code dependencies.

## Audit notes (things found while reading, outside this brief's tasks)

These need a task or a decision elsewhere (put in the report as well):
- Inflow takes whole veh/min (`ui.js:379`). Real demand is per 15 minutes or per hour and not whole numbers per minute. CORE-04 should take veh/h, with decimals, and optionally a 15-minute profile.
- Pause then Start restarts every signal (`engine.js:46-52`). BUG-04 or CORE-02 should keep the signal state across pause.
- The speed limit is used as the free-flow speed (`physics.js:276, 313`). Calibration needs a separate free-flow speed (CORE-04 or ADV-04).
- Amber 3 s and all-red 2 s are fixed (`trafficLights.js:61-62`), phase order is the order roads were created, and there is no way to enter lost time. CORE-10 should expose amber, all-red and phase order.
- No edge splitting: you cannot end a road on another road, so a T-junction needs a node at the join; no way to remove a single control point (UX-08 covers the latter only).
- The exported file has no map view and no version (BUG-01 covers the version).
