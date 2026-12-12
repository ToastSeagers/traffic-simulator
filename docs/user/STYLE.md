# Style guide for the user guide

For anyone (person or agent) who writes or edits a page in `docs/user/`. You do not need the original brief (`docs/handoff/09-user-documentation.md`) to follow it. This file is not published with the guide.

## The audience

Write for the least technical reader and put depth in clearly marked "Going deeper" sections. The four audiences are:

- **resident**: a curious person who wants to play with the map and see why their road jams.
- **advocate**: a ratepayers' association or ward activist who needs a defensible case for one change.
- **student**: someone learning traffic engineering.
- **hobbyist**: a builder who wants every control and the file format.

## Writing rules

- Plain South African English: colour, metre, organise, kerb. "Robot" is fine as a colloquial word for a traffic light, but write "traffic light (robot)" once per page. "Taxi" means minibus taxi, and say so once per page.
- Second person ("you"). Short sentences, about 15 words, never more than 25. One idea per paragraph.
- **No em-dashes.** Use commas, colons or brackets. No en-dash for ranges: write "5 to 120 s". No arrows such as the right-pointing arrow: write "to" or "then".
- Metric units only: metres, kilometres per hour, seconds. Spell out vehicles per hour (veh/h) and vehicles per minute (veh/min) on first use.
- Dates as "10 December 2026". Times in 24-hour form: 07:30.
- No jargon without a glossary link. Link the first use on each page: `[phase](glossary.md#phase)`. Do not explain a term in a way that needs another undefined term.
- Headings in sentence case. Put the answer first and the reasons after. Use numbered steps for procedures and tables for reference.
- Do not use "simply", "just" or "obviously". Do not promise what the model cannot do. Say "indicative" and "in this model", not "will".
- Do not copy marketing words ("intelligently", "high-performance").
- Aim for roughly Grade 8 on a readability check.
- Where the code and the in-app label disagree, document what the code does and say so.
- Describe planned behaviour only under a **Planned** label. Never write it as if it works.

## Front matter

Every page starts with this block. The docs build and the docs checks read it.

```yaml
---
title: "Counting vehicles with your phone"
audience: [resident, advocate, student, hobbyist]   # who it is for
status: ready | partial | planned                    # ready = true for the current version
applies_to: "0.5"                                    # app version the page is true for
last_verified: 2026-12-12                            # date you last checked it against the app
needs: []                                            # task IDs that must land before the page is complete, e.g. [EXP-06]
time: "15 min read"
task: DOC-05                                         # the documentation task that writes or finishes the page
---
```

- `status: planned` means a stub: purpose and outline only. `partial` means some of it is written and some is marked **Planned**. `ready` means it is true for `applies_to`.
- `applies_to` is the app version in `package.json`. Update it, and `last_verified`, whenever you check or change the page.
- `task` is an addition made in DOC-01 so each page names who finishes it. The brief's other fields are as above.
- When a page changes status, update the table in `about-these-docs.md` if the page list changes.

## Banners

The docs build (DOC-13) adds these from `status`, so do not write them by hand:

- `partial`: "Part of this page describes features that are not built yet. Those parts are marked **Planned** and say which update they wait for."
- `planned`: "This page is not written yet. The outline shows what it will cover."
- Always, on pages that show numbers: a link to "What the numbers mean and do not mean" (`11-what-the-numbers-mean.md`).

## Verification comments

After every factual claim about how the app behaves, add an invisible Markdown comment naming the source file and line:

```markdown
A new car waits 0.3 s before it moves off. <!-- verified: src/physics.ts:251 -->
```

Agents use these to find the pages a code change affects. `npm run docs:check` (and the test in `tests/docs/docsChecks.test.ts`) read every one. Write the reference in one of these forms:

| Form | Use it for | What the check confirms |
|---|---|---|
| `path:12` or `path:12-30` | Source files in `src/` and docs files | The file exists and the line (or the last line of the range) is inside it |
| `index.html#element-id` | **Anything in `index.html`** | The file has an element with that `id` |
| `path:SymbolName` | A constant or function whose line moves | The file contains that text |
| `path` or `path (note)` | A whole file | The file exists |

Why the id form for `index.html`: lines in that file move whenever a panel gains a box, and a stale line number still looks valid. An id does not move. Pick the id of the control the sentence is about (for example `index.html#fast-warmup` for the Fast run warm-up box). Never write `index.html:N`.

A comment can hold several references, separated by commas: `<!-- verified: src/sim/params.ts:12, index.html#seed-input -->`. A line number only proves the line exists, so read the line again when you move a sentence or change the code it describes. The check cannot tell that for you.

## Source map

`docs/user/_sources.json` maps each source file or feature to the pages that describe it. Use the path or a short name as the key and a list of page file names as the value:

```json
{
  "src/trafficLights.ts": ["04-junctions-and-lights.md", "15-actuated-lights-and-green-waves.md"],
  "metric: mean delay": ["07-reference-numbers.md"]
}
```

Add or change the entry in the same pull request as the page. It starts empty.

## Images

- Put images in `docs/user/img/` and name them `NN-short-name.webp`. App screenshots come from `npm run docs:capture` (see `scripts/capture-docs.md`) at 1440 x 900; other images are at most 1000 px wide.
- Alt text says what the picture shows. No text only in an image.
- Never copy map tiles or screenshots from other services. Screenshots of the app show the OpenStreetMap credit.

## Glossary

Add each new term to `glossary.md` as a heading in alphabetical order, with a plain definition and a South African example where possible. Link to it from the first use on each page.

## Checking your work

- Run `npm run docs:check`. It fails on em-dashes and arrows, bad front matter, broken verified comments, duplicate glossary headings and glossary links that do not resolve.
- Every number and behaviour claim has a verification comment.
- `npm run format:check` passes. Markdown is excluded from Prettier (`*.md` in `.prettierignore`), so check front matter by eye.
