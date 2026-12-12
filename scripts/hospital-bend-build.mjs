/**
 * `node scripts/hospital-bend-build.mjs` (ADV-08): turns the raw OpenStreetMap import of the
 * Hospital Bend area (examples/data/hospital-bend-osm-import.json) into the study map
 * examples/hospital-bend.json. Every hand edit is in this file, so the case study can list them
 * and anyone can redo them. See docs/case-studies/hospital-bend.md. Illustrative, not counted.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rel = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const raw = JSON.parse(readFileSync(rel('examples/data/hospital-bend-osm-import.json'), 'utf8'));

/** Total inbound morning peak, veh/h. Published: "over seven thousand (7000) vehicles per hour". */
export const TOTAL_INBOUND = 7000;
/** Assumed shares. Entries: by lanes (N2 3, M3 2) with a small ramp. Exits: by lanes (2 to the M3, 3 to the N2). */
export const ENTRY_SHARE = { node_66: 0.55, node_61: 0.4, node_67: 0.05 };
export const EXIT_SHARE = { node_47: 0.4, node_1: 0.6 };
/** The app's "Cape Town typical" mix (src/sim/vehicleTypes.ts), unchanged. */
export const MIX = { car: 0.8, taxi: 0.12, bus: 0.01, lightTruck: 0.04, heavyTruck: 0.03 };

/** The inbound carriageway only: Settlers Way and Rhodes Drive merge, then split to Nelson Mandela Boulevard and Philip Kgosana Drive. */
const KEEP_EDGES = [
    'edge_50', // Settlers Way (N2 from the east), 3 lanes
    'edge_44', // Rhodes Drive (M3 from the south), 2 lanes
    'edge_13', // Hospital Bend after the merge, 5 lanes in OSM for 89 m (4 here, see below)
    'edge_39',
    'edge_49',
    'edge_53', // the pre-selection approach to the split
    'edge_17', // to Philip Kgosana Drive (the M3 to Gardens)
    'edge_33',
    'edge_51', // to Nelson Mandela Boulevard (the N2 to the Foreshore)
    'edge_59', // ramp from the south
    'edge_62',
    'edge_65', // joins the carriageway at node_34
];
const NAMES = {
    node_66: 'Settlers Way (N2 from the east)',
    node_61: 'Rhodes Drive (M3 from the south)',
    node_67: 'Ramp from the south',
    node_1: 'Nelson Mandela Boulevard (N2 to the Foreshore)',
    node_47: 'Philip Kgosana Drive (M3 to Gardens)',
};

const map = structuredClone(raw);
map.edges = map.edges.filter((e) => KEEP_EDGES.includes(e.id));
const used = new Set(map.edges.flatMap((e) => [e.startNodeId, e.endNodeId]));
map.nodes = map.nodes.filter((n) => used.has(n.id));
for (const n of map.nodes) if (NAMES[n.id]) n.name = NAMES[n.id];

const edge = (id) => map.edges.find((e) => e.id === id);
const node = (id) => map.nodes.find((n) => n.id === id);
// Lanes: the import (version 14) stored at most 4; the OSM \`lanes\` tag is up to 6 from ADV-09.
for (const e of map.edges) if (typeof e.lanes === 'number') e.laneCount = Math.min(e.lanes, 6);
for (const e of map.edges) if (e.laneCount === 1) delete e.laneCount;
// ADV-09: the carriageways join side by side, they do not give way. The importer marks motorway
// merges itself from version 15; this file was imported before, so the build marks them.
node('node_24').merge = true; // Settlers Way (N2, 3 lanes) and Rhodes Drive (M3, 2 lanes): 5 lanes
node('node_34').merge = true; // the ramp from the south joins on the centre side: 4 + 1 lanes
// Hospital Bend (edge_13) is tagged 5 lanes for its first 89 m, then 4. OSM tags the second lane
// from the kerb merge_to_right: the M3's second lane ends by merging into the N2's kerb lane. The
// map gives edge_13 4 lanes instead, so 2 + 3 lanes meet 4 at the merge itself: the M3 keeps its
// two lanes and the N2's kerb lane takes turns with the M3's second, the same zip 89 m earlier.
edge('edge_13').laneCount = 4;
// Pre-selection (OSM turn:lanes slight_left|slight_left|through|through|through): the two kerb
// lanes go to the M3 exit, the other three to the N2 exit.
edge('edge_53').laneArrows = [['left'], ['left'], ['through'], ['through'], ['through']];
// The ramp is one lane in OSM after the first stretch; keep its tagged speed and lanes.
map.view = { lat: -33.9437, lng: 18.4625, zoom: 16 };

const trips = [];
for (const [from, a] of Object.entries(ENTRY_SHARE)) {
    for (const [to, b] of Object.entries(EXIT_SHARE)) {
        trips.push({ from, to, vehPerHour: Math.round(TOTAL_INBOUND * a * b), mix: { ...MIX } });
    }
}
map.demand = trips;
map.run = { seed: 1 };

// Scenarios: stored as data, so the app can run them too.
const trim = (arr, n) => arr.slice(0, n);
map.scenarios = [
    {
        id: 'scenario_1',
        name: '10% less demand',
        notes: 'Every trip at 90% of the base (a "work from home" day). Illustrative.',
        overrides: {
            lights: {},
            speeds: {},
            closed: [],
            demand: trips.map((t) => ({ ...t, vehPerHour: Math.round(t.vehPerHour * 0.9) })),
        },
        run: { seed: 1, warmupSeconds: 300, durationSeconds: 1800, runs: 10 },
    },
    {
        id: 'scenario_2',
        name: 'One inbound lane closed',
        notes: 'One lane fewer on the three roads through the bend (edge_39, edge_49, edge_53). Illustrative.',
        overrides: {
            lights: {},
            speeds: {},
            closed: [],
            demand: [],
            lanes: { edge_39: 3, edge_49: 4, edge_53: 4 },
            arrows: { edge_53: trim([['left'], ['left'], ['through'], ['through']], 4) },
        },
        run: { seed: 1, warmupSeconds: 300, durationSeconds: 1800, runs: 10 },
    },
];
map.activeScenario = null;
map.version = 15;
map.nodeCounter = Math.max(map.nodeCounter ?? 0, 70);
map.edgeCounter = Math.max(map.edgeCounter ?? 0, 80);

writeFileSync(rel('examples/hospital-bend.json'), JSON.stringify(map, null, 1) + '\n');
console.log(`${map.nodes.length} junctions, ${map.edges.length} roads, ${trips.length} trips`);
