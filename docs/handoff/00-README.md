# Traffic Simulator hand-off: start here

This folder holds everything needed to pick up a piece of Traffic Simulator work without the history. It was written on 10 December 2026 after a full review of the code and the live site.

Each numbered file is a brief for one sub-project. Each brief lists tasks with an ID, what to change, the files, a "Done when" check, a size, a suggested model and what it depends on. Progress is tracked on the project tracker page (link at the bottom), which also shows every brief's text.

## What the Traffic Simulator is

A browser-based traffic simulator: draw a road network on an OpenStreetMap map, set up junctions (traffic lights, stops, spawn and exit points), run vehicles through it and read throughput, journey times and bottlenecks. The aim is to test real changes to real Cape Town junctions ("what if that light was 10 seconds longer?") and back a proposal with numbers.

Vite 5, vanilla JavaScript ES modules, HTML5 Canvas over Leaflet 1.9.4. No backend. Live at https://traffic.seagers.co.za (1-grid shared hosting, uploaded by hand). GitHub: `ToastSeagers/traffic-simulator` (public, branch `main`). Owner: Toast Seagers. He directs the work; AI agents write the code.

## Where things stand

- **Code:** two commits, the last on 28 April 2026 (`6bd969f`). The live site is a byte-identical build of `main`.
- **What works:** drawing roads, curves, two-way roads, speed limits, JSON save and load, traffic lights with phases, amber and all-red, IDM car-following, a live dashboard.
- **What doesn't yet:** vehicles wander at random instead of making trips, junctions have no conflicts (cars drive through each other), metrics use wall-clock time, runs can't be repeated, the 4-way stop does nothing. So the numbers can't yet be trusted to compare two designs. Brief 04 fixes this.
- **Background:** the review notes in `docs/review/` (00 to 03) explain the findings. The briefs supersede them where they differ.

## The briefs

| # | File | What it covers | Task IDs |
|---|---|---|---|
| 01 | `01-repo-foundations.md` | Tidy repo, licence, AGENTS.md, tests, TypeScript, CI, sim/app split | REPO |
| 02 | `02-hosting-and-deploy.md` | Deploy script, .htaccess, icons, share metadata, analytics | OPS |
| 03 | `03-bugs-and-safety.md` | Fixes for what is broken today, each with a regression test | BUG |
| 04 | `04-simulation-core.md` | Clock, seeds, trips and routing, junction conflicts, metrics | CORE |
| 05 | `05-editor-and-interface.md` | Undo, autosave, sharp canvas, phone, accessibility, onboarding | UX |
| 06 | `06-experiments.md` | Scenarios, fast runs, honest A/B comparison, export, sharing | EXP |
| 07 | `07-openstreetmap-import.md` | Import real roads, one-ways, speeds and signals from OSM | OSM |
| 08 | `08-advanced-modelling.md` | Lanes, lane changing, taxis, coordinated lights, Hospital Bend | ADV |
| 09 | `09-user-documentation.md` | Thorough user docs: how to use it and how to make it useful | DOC |
| 10 | `10-website-project-page.md` | The project page on seagers.co.za | WEB |

## Suggested order

1. **Now, in parallel:** REPO-01 (tidy), REPO-02 (licence, Toast), WEB-01 (fix the project page), OPS-01 (Toast confirms hosting), CORE-01 (core design, Opus), DOC-01 (docs plan, Toast decides), OSM-01 (import spike).
2. **Next:** REPO-04 (tests), then the BUG tasks. Small UI fixes (BUG-05, 06, 07, 09, 10) and UX-03, UX-06, UX-12 can run any time.
3. **Then:** REPO-05 (TypeScript) once the listed BUG tasks are merged, then REPO-09 (split sim from UI). Don't run REPO-05 or REPO-09 alongside other code tasks: they touch every file.
4. **Then:** brief 04 (core) in its dependency order. This is the heart of the project.
5. **Then:** brief 06 (experiments) and brief 07 (OSM import), in parallel.
6. **Later:** brief 08 (advanced modelling).
7. **Alongside from step 1:** brief 09 (docs). Write for the current version first; finish each page when the features it describes land. Brief 02 (hosting) whenever Toast has the FTP details to hand.

## Ground rules for any agent working here

1. **One task per session.** Read this file, then the one brief, then do the one task. Don't fix neighbouring things; write them up as new tasks instead (in your report).
2. **Branch per task**, named `task/<ID>-short-name`, cut from `main`. Never commit to `main` directly.
3. **Ask Toast before:** pushing, merging, deploying, deleting anything, or anything that costs money. Tasks marked "Needs Toast" need his decision or action.
4. **Tests come with changes** once Vitest exists (REPO-04). Simulation changes need a test that shows the behaviour, not just that the code runs.
5. **The simulation core stays free of the DOM** once REPO-09 lands: nothing in `src/sim/` touches `document`, Leaflet, `performance.now()` or `Math.random()` directly. Time comes from the sim clock, randomness from the seeded generator.
6. **Saved maps keep loading.** Never break an existing `traffic_map.json`. If the file format changes, bump its version and convert older files on load.
7. **Docs move with the code.** Any change a user can see updates the user docs (see brief 09, DOC-12) in the same branch.
8. **South Africa drives on the left.** Right turns cross oncoming traffic; two-way roads draw on the left; slower traffic keeps left.
9. **Verify, then report.** Run the task's "Done when" check. In your report say exactly what you verified, what you did not, and anything you noticed but left alone. If a brief is wrong about the code, say so and correct the brief.
10. **Writing style** for anything a user reads: plain South African English (colour, behaviour, metres), short sentences, no em-dashes, metric units.
11. **Update the tracker** when you start, finish or get blocked: set the status and add a one-line note (branch, pull request link, or what is blocking). If you can't open the tracker, put the status change in your final message instead.
12. **Design work uses the frontend-design skill.** Any task that changes how something looks or is laid out (the editor, panels, dashboard, charts, help pages, icons, share images, the printable report) starts by invoking the `frontend-design:frontend-design` skill. The tracker marks these tasks "Design skill", and their copied prompt says so. In short, the skill asks for:
    - **A short design plan first:** palette as named hex values, typefaces and their roles, a layout sketch and the principles. Check the plan against generic defaults and revise it before coding.
    - **Ideas from the subject:** road signs, markings, signal heads and maps. No stock dashboard look.
    - **Boldness in one place:** one memorable element, everything around it quiet.
    - **A quality floor:** works on a phone, visible keyboard focus, reduced motion respected, accessible contrast.
    - **Screenshots for self-critique** while building.

    UX-11 sets the visual direction for the simulator. Until Toast has chosen one, other design tasks keep to the current look and make no theme-wide changes.

## Choosing a model

Each task has a suggested model. Use it as a default, not a rule.

- **haiku:** mechanical and fully specified (move files, add a config, apply a list of small edits).
- **sonnet:** normal engineering with a clear acceptance check. Most tasks.
- **opus:** decisions with long-lived consequences (simulation design, lane model, calibration method) and writing that needs judgement (the "making it useful" docs).
- **owner:** Toast has to do or decide it himself.

## How to hand a task to an agent

Open the tracker, choose "Ready to start" in the Show filter, open a task to read its brief, and press "Copy agent prompt". Paste that into a new Claude Code session opened on this repo. The prompt points the agent at this file and at the task.

## Files in this folder

- `00-README.md` to `10-*.md`: this index and the briefs.
- `tracker/`: the source of the tracker page. `tasks.json` is the task list; `build.cjs` combines it with the briefs, `tracker.css` and `tracker.js` into `index.html`. `status.json` holds a copy of the live statuses.

## Changing the task list

Statuses live in the published page, not in the files. To add or change tasks:

1. Copy the current statuses from the live tracker into `tracker/status.json` (an agent with artifact access can read the page's embedded state; otherwise ask Toast).
2. Edit `tasks.json` and the brief.
3. Run `node docs/handoff/tracker/build.cjs`. It refuses duplicate IDs, unknown dependencies and cycles, and warns when a brief and `tasks.json` disagree.
4. Republish `tracker/index.html` to the tracker artifact.

## Tracker

https://claude.ai/artifact/3RNHhhFxHdppCyTEEARX6Z

The tracker is private to Toast unless he shares it.
