# Traffic Simulator

[![CI](https://github.com/ToastSeagers/traffic-simulator/actions/workflows/ci.yml/badge.svg)](https://github.com/ToastSeagers/traffic-simulator/actions/workflows/ci.yml)

A web-based 2D traffic simulator on a real map. Draw a road network over OpenStreetMap, set up junctions, run vehicles through it and read throughput, journey times and bottlenecks.

Live at https://traffic.seagers.co.za. User help is in the app (Read Me / Help) and in `public/help.md`.

## Getting started

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Starts the Vite dev server |
| `npm run build` | Builds the static site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |
| `npm run deploy:dry` | Builds and lists what a deploy would upload (does not connect to the server) |
| `npm run deploy` | Builds and uploads the changed files to the hosting over FTPS. Deploys are made only with this command, and only by the owner |
| `npm run check:live` | Checks the live site's redirect, security headers and cache headers (HTTP requests only) |

## Folder layout

- `index.html`, `index.css`: the page and its styles
- `src/sim/`: the simulation core (graph, physics, signals), plain TypeScript that needs no browser
- `src/app/`: the browser app (map, canvas, panels); `main.ts` starts it
- `tsconfig.sim.json`: compiles `src/sim` without DOM types, to keep the split honest
- `public/`: files copied as they are into the build, including `help.md`
- `examples/`: sample maps you can import (see `examples/README.md`)
- `tests/`: Vitest tests (`sim/`, `app/`, the golden snapshot) and `tests/fixtures/`, small maps for tests
- `docs/`: review notes and hand-off briefs for planned work

## Contributing

Read `AGENTS.md` before changing code. It explains the ground rules for this repo.

## Licence

The code is under the MIT licence (see `LICENSE`). The user guide in `docs/user/` is under Creative Commons Attribution 4.0 (CC BY 4.0), so residents' groups and students may copy and adapt it with credit.

Map tiles and map data are © OpenStreetMap contributors, available under the Open Database Licence (ODbL), and are not covered by either licence. That includes roads imported from OpenStreetMap and the saved Overpass responses in `tests/fixtures/`.

## Credits

Map data © OpenStreetMap contributors.

Author: Toast Seagers
