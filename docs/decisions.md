# Decisions

Choices that the hand-off briefs left to Toast. On 12 December 2026 Toast asked Claude to make them, so each one below was made on his behalf and gives its reason and how to undo it. Toast can overturn any of them: change the line here, and the task it affects.

The briefs' own recommendation was taken wherever there was one, unless something learnt since says otherwise (marked **changed**).

## Licences (REPO-02, DOC-01)

- **Code: MIT.** `LICENSE` (the same text as Cattleitics), `"license": "MIT"` in `package.json`, and a Licence section in `README.md`. The repo is public, and with no licence nobody could legally reuse it. MIT is the simplest licence that lets anyone learn from it and build on it. To undo: replace `LICENSE`. Copies already taken stay under MIT.
- **User guide (`docs/user/`): CC BY 4.0**, so residents' groups, students and councillors may copy and adapt the guide and the count sheets, with credit.
- **OpenStreetMap data stays ODbL.** Imported roads and the saved Overpass responses in `tests/fixtures/` are © OpenStreetMap contributors and are covered by neither licence. The app already credits them on the map and in saved files.

## Where the user guide lives (DOC-01)

- **Option B with a thin A.** The guide is Markdown in `docs/user/`, built into static pages at `traffic.seagers.co.za/docs/` and shipped with the app. The in-app Help shows a short quick start and links to the full guide. Agents update the guide in the same pull request as the code, so it cannot drift.
- **Versioning:** the guide is versioned with the app. When v2 ships, v1's guide is frozen at `/docs/v1/`.
- **Language:** English only for now, written plainly so Afrikaans or isiXhosa versions are easy later. No task for them yet.
- **Reporting mistakes:** GitHub issues on this repo (turned on, see below), with the contact page on seagers.co.za for people without a GitHub account.

## GitHub repository settings (REPO-11)

- Description, homepage (`https://traffic.seagers.co.za`) and topics as in the brief. Issues on, Wiki and Projects off, head branches deleted after a merge, Dependabot security updates on. Checked with `gh` on 12 December 2026: all in place, plus Dependabot alerts, secret scanning and push protection.
- **No branch protection rule.** There is one maintainer, and every merge already waits for CI.
- **Author email: no history rewrite.** One early commit, `6bd969f`, carries a work address. Rewriting history would change every commit id and break the links in 60-odd pull requests and the tracker, and the address would stay in forks and caches anyway. New commits used the personal address until 12 December 2026. That day Toast ticked GitHub's "Block command line pushes that expose my email", so both repositories now commit as his GitHub noreply address (`61140937+ToastSeagers@users.noreply.github.com`, set in each clone's local `git config`).
- **Dependabot PR #21** (`@types/node` 24 to 26): **closed.** The app runs on Node 22 or 24 (`engines`, CI uses 24), and types for Node 26 would allow APIs that do not exist at run time. `.github/dependabot.yml` now ignores major updates of `@types/node`. Raise it with the Node version, not before.

## Hosting and deploy (OPS-01, OPS-02, OPS-03, OPS-06)

What can be seen from outside (checked 11 December 2026):

- `traffic.seagers.co.za` and `www.seagers.co.za` both resolve to `41.185.8.132`, the same 1-grid server, with DNS at 1-grid (`ns1.hostserv.co.za`, `ns2.hostserv.co.za`). The BitNinja WAF is in front (`Server: BitNinja-WafPro`).
- The live app is still the April version (`Last-Modified: 28 Apr 2026`, `assets/index-CpZp2Civ.js`). Everything built since is not live.
- Plain `http://` is served without a redirect to HTTPS, and `/.htaccess` returns 403.

Decided:

- **A separate FTP account limited to the subdomain's folder**, so a wrong path can never overwrite seagers.co.za. Toast creates it in the 1-grid panel (Claude does not handle passwords) and puts it in this repo's `.env.local` with the same keys as the main site.
- **No probe upload.** The main site's `.htaccess` already runs on this same server, so OPS-03 uses only the directives that file proves work, which makes the probe in OPS-01 part 3 unnecessary. **Changed** from the brief, which predates knowing it was the same server.
- **Analytics: Cloudflare Web Analytics**, as on the main site. It is cookie-free and loads only in a production build that has a token, so it does nothing until Toast adds the site in Cloudflare and puts `VITE_CF_BEACON_TOKEN` in `.env.local`.
- **The first deploy needs Toast to say go.** It replaces the April app with the new one.

## Look and layout (UX-11, UX-05, UX-14)

- **Visual refresh: C, the hybrid.** A neutral, compact, map-first layout, with seagers.co.za's navy, gold and type ("Showman") only in the header, primary buttons and accents. Dark by default with a light option, like the main site. The map and road colours stay readable.
- **Phones: view and run.** On a phone the panel becomes a bottom sheet. You can open a map, run it, pan, zoom, read the results and change a timing, but drawing roads sits behind "Edit anyway". Tablets and desktops can do everything.
- **Leaving the page: warn only when work would really be lost**, that is when the map has changes since it was last saved to a file and autosave is not working. Autosave already keeps the map through a refresh, so a warning on every exit would be noise.

## Features (EXP-06, ADV-08)

- **Sharing: build it as briefed.** Save and open a project file, and a "Copy link" that packs the map into the part of the address after `#`, which browsers never send to the server. It asks before replacing your map, and above 8,000 characters it says to download the file instead.
- **Hospital Bend case study: yes, later, labelled as illustrative.** It waits until the guide and the deploy are done. It uses the OpenStreetMap import and published figures (about 7,000 vehicles an hour at peak), and every page says plainly that the flows are estimates, not counts. Local knowledge from Toast would improve it but does not block it.
- **Hospital Bend scope (ADV-08, decided 12 December 2026 once the guide was done):** (a) go ahead; the question is how much 10% less morning inbound traffic shortens travel time and the queue through the bend, and what closing one inbound lane costs; (b) no local knowledge yet, so every page says illustrative; (c) published figures only, with the split between entries stated as an assumption; (d) no contact with the City; (e) the write-up lives in `docs/case-studies/`, without Toast's name, and goes on the website only through WEB-04, which he reviews. If the model cannot represent a freeway merge and weave sensibly, saying so is an acceptable result.

## Website (WEB-01, WEB-02, WEB-04)

- **The Traffic Simulator page PR (personal-website #1) is not merged yet.** It was written on 10 December, against the April app, and much of what it says is missing has been built since. But the live app is still the April one, so describing the new features now would be untrue too. The page is rewritten in the same step as the first deploy, from what is then live.
- **Share image: a dedicated `og-traffic-simulator.jpg`** (1200 by 630), because the site's rule is that share images stay JPG. It is made after the visual refresh, so it shows the final look.
- **The v2 write-up** is drafted as a blog post pull request after the deploy, in Toast's voice, for him to read before it is deployed.

## Simulation questions

- **4-way stop tie-break:** keep "the vehicle on your right goes first" for a true tie. No official South African text for simultaneous arrivals was found. It is a common driving-school rule and it is documented as a convention.
- **Taxi hailing (1.5 hails per km):** keep it as the default, and list it in the guide's limits as an estimate to check against real taxi timings.
- **Queue discharge (about 1,680 cars an hour per lane):** keep it. It comes from the driver settings, which Calibrate drivers can fit to real counts. The guide explains why the optimiser's cycles can be longer than Webster's formula.
- **Car settings:** keep the current values (headway 1.2 s, acceleration 1.5 m/s²) rather than the brief's 1.4 and 1.4. They pass the HCM checks in the tests, and calibration can change them per map.
- **Faster IDM (`Math.pow`, CORE-12): no.** About 25% more speed is not worth changing every seeded result and the golden snapshot. Runs are already fast enough for 50-run comparisons.
- **Kenilworth example overload:** the example map's demand is more than the junction can carry (flow ratio Y of 1 or more). **Lower its demand** so that it runs below capacity, with a note that raising it shows the junction failing.
- **Imported light positions (OSM-04), import clean-up target (OSM-03), "Longest queue" on an overloaded map (EXP-03), print and Excel output:** accepted as they are. Each has a note in the tracker, and none is wrong, only unchecked by eye. They are listed under "Known issues" in the guide.

## Worked example and screenshots (DOC-07, DOC-11)

- **Worked example junction: Main Road at Murray Road, Kenilworth** (a T-junction with a light). It is public and well known, it was the brief's own suggestion, and it is the junction in the app's Kenilworth example map. (This line first said Kenilworth Road, the nearby junction DOC-21 imported for page 14; the example map, and so page 34, use Murray Road.) Pass 1 uses clearly labelled invented counts; the simulation results on the page are real outputs from those inputs. To change it, pick another junction and redo page 34.
- **Real counts for pass 2:** wait for Toast or a volunteer (see "Still needs Toast", item 4). Nothing else in the guide depends on them.
- **Screenshots: a small capture script, no new dependency if possible.** `npm run docs:capture` drives headless Chrome through its debugging protocol and saves WebP at 1440 x 900, so screenshots can be redone after a visual change instead of going stale. Numbered-arrow overlays are skipped unless a page refers to numbers. To undo, delete the script; the images stay.

## Side-road gaps (CORE-18)

- **Keep the cautious give-way rule; document it.** Side roads pass 18 to 42% fewer cars than the HCM gap formula at main flows of 400 to 800 veh/h, mainly because a side car also waits for the main car ahead to clear (about 2.3 s). Lowering the gap closes most of it but makes 8 to 11% of main-road cars brake harder than 3 m/s². Pages 10 and 40 explain it; the measurements are in `docs/review/core-18-gap-acceptance.md`. To revisit: the write-up's "least risky" option (faster minor-road start plus a 1 s shorter gap) reaches 80 to 91% of the formula, changes the bench digest, and needs its own task.

## Freeway merges and weaves (ADV-09)

Decided by the agent on 12 December 2026, under Toast's standing instruction to make owner-level choices; the design is `docs/design/merges.md`.

- **A merge is marked, never guessed.** A junction becomes a zip merge only with the "Roads join side by side" setting (`merge` in the map file), which the OpenStreetMap import sets on motorway and trunk merges with no sign. Every unmarked junction keeps the CORE-18 give-way rule, so saved maps run exactly as before.
- **Up to six lanes a direction** (was four), for five-lane freeways such as Hospital Bend.
- **Acceleration lanes are a road setting ("lane ends on the kerb side")**, not a new kind of road, and the weave lane choice looks up to 1,000 m ahead (unsourced, to be checked against counts).
- **Gradients are left out**: no heights in the map and no truck power model. Listed in the guide's limits.
- **Merges are not a scenario setting.** To compare a merge with a give-way junction, copy the map.
- **Hospital Bend's 89 m fifth lane is modelled at the merge.** OpenStreetMap ends the M3's second lane 89 m after the merge, into the N2's kerb lane. The study map gives that road four lanes, so the merge's own seam zip makes the same join 89 m earlier. A setting for "this lane merges into the next" would be needed to draw it exactly; not worth it for 89 m.
- **The roads into a merge are dashboard approaches**, as the roads into a give-way junction were, so the queue on each road still shows.

## Painted lanes at a shallow split (ADV-13)

Decided by the agent on 22 December 2026, under the same standing instruction; the design is `docs/design/merges.md` section 13.

- **Only painted lanes count.** Where every exit turns less than 30 degrees, painted arrows are matched to the exits from left to right. A road nobody painted still lets any lane take any exit, so those maps do not change.
- **Cars make room for each other before such a split** instead of being let through from the wrong lane or swapped in place at the line. Either would have hidden the jam, not modelled it.
- **Two new guesses, labelled as guesses:** the last point where a car asks for room (150 m before the line) and how far back sorting starts when no merge comes first (400 m). They were set so the test weave flows, not from a count, and they affect the capacity of a weave.
- **The Hospital Bend peak may be quoted as what the model says**, about 4,700 vehicles an hour with assumed demand (4,000 before ADV-14), and never as a figure for the real road.
- **A merge followed by a steep exit is left as it was**, so that maps without a shallow split stay the same.
- **A car waiting to move over falls back no more than 2 m/s below the lane it wants (ADV-14).** Before, it slowed to a crawl and jammed its own lane. This puts the 600 m test weave 13% above the Highway Capacity Manual (it was 5%), and brings the short weave and Hospital Bend closer to it. The rule was kept because it removes a fault, and was not tuned to match.

## Still needs Toast

Only actions that need his accounts:

1. Create the FTP account for the subdomain in the 1-grid panel and add it to `.env.local`.
2. Say go for the first deploy.
3. Optional: add the site in Cloudflare Web Analytics and put the token in `.env.local`.
4. Optional, any time: traffic counts at a real junction, to replace the guide's invented example numbers.
