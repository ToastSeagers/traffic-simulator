Sample road networks for the simulator. Each file is a saved map.
Load one with the Import button in the app, or from the Example maps list in the panel.

`kenilworth-murray-road.json` here is the map the regression tests run on. The copy the app offers is
`public/examples/kenilworth.json`, which adds a map view and a title (tests/app/examples.test.ts checks
that its roads and lights are the same). The other example maps live in `public/examples/` and are
written by `node scripts/make-examples.mjs`.

`hospital-bend.json` is the ADV-08 study map (the inbound carriageway at Hospital Bend, Cape Town; illustrative demand). It loads and runs, but the demand is assumed, so its figures at peak are what the model says, not facts about the road: see `docs/case-studies/hospital-bend.md`. `data/hospital-bend-osm-import.json` is the raw OpenStreetMap import it was built from (ODbL, OpenStreetMap contributors).
