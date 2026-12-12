/**
 * Writes the teaching maps in public/examples/ (UX-07): single-light, t-junction, loop and merge.
 * Nodes are given in metres east (x) and north (y) of one anchor point, so the shapes are easy to
 * read and change. Run it with `node scripts/make-examples.mjs`; it rewrites those four files and
 * public/examples/index.json. kenilworth.json is the real Murray Road map and is not touched.
 *
 * The files follow the layout Graph.toJSON() writes (map file version 6). tests/app/examples.test.ts
 * loads every file through Graph.fromJSON, checks it gives no warnings, and checks that saving it
 * again gives the same map, so the two cannot drift apart.
 *
 * Moving the maps: change ANCHOR only. It is the open ground of Kenilworth Racecourse, close to the
 * default view; check it on the map and nudge it if the roads land on buildings.
 *
 * The files save no map view (BUG-19): with none, the app fits the whole network on the screen,
 * whatever its size, and leaves room for the phone's bottom sheet.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ANCHOR = { lat: -34.0012, lng: 18.4732 };
const METRES_PER_DEG_LAT = 111_320;
const SEED = 1; // DEFAULT_SEED in src/sim/rng.ts

const outDir = fileURLToPath(new URL('../public/examples/', import.meta.url));

/** Metres east and north of the anchor to latitude and longitude. */
function toLatLng(x, y) {
    const lat = ANCHOR.lat + y / METRES_PER_DEG_LAT;
    const lng = ANCHOR.lng + x / (METRES_PER_DEG_LAT * Math.cos((ANCHOR.lat * Math.PI) / 180));
    // Six decimals is about 10 cm, and keeps the files short and steady.
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

/** Collects nodes and roads, then writes them in the shape Graph.toJSON() uses. */
class MapBuilder {
    nodes = [];
    edges = [];
    rates = new Map();
    /** When set, these trips are written as they are instead of the rate-based ones. */
    fixedTrips = null;

    node(name, x, y, type = 'none', inflowRate = 0) {
        const id = `node_${this.nodes.length}`;
        this.nodes.push({ id, ...toLatLng(x, y), name, type, phaseTimings: {} });
        // Cars a minute leaving here, turned into trips by demand() below. Not written to the file.
        this.rates.set(id, inflowRate);
        return id;
    }

    /** One one-way road. `bends` are [x, y] points between the two nodes. */
    road(from, to, speedLimit, bends = []) {
        const id = `edge_${this.edges.length}`;
        this.edges.push({
            id,
            startNodeId: from,
            endNodeId: to,
            speedLimit,
            controlPoints: bends.map(([x, y]) => toLatLng(x, y)),
            pairedEdgeId: null,
        });
        return id;
    }

    /** A two-way road: two roads that point at each other, as the editor makes them. */
    twoWay(a, b, speedLimit, bends = []) {
        const forward = this.road(a, b, speedLimit, bends);
        const back = this.road(b, a, speedLimit, [...bends].reverse());
        this.edges.find((e) => e.id === forward).pairedEdgeId = back;
        this.edges.find((e) => e.id === back).pairedEdgeId = forward;
    }

    /** Spawn and exit points reachable by road from `from`, in node order. */
    reachableExits(from) {
        const seen = new Set([from]);
        const queue = [from];
        while (queue.length > 0) {
            const at = queue.shift();
            for (const e of this.edges) {
                if (e.startNodeId === at && !seen.has(e.endNodeId)) {
                    seen.add(e.endNodeId);
                    queue.push(e.endNodeId);
                }
            }
        }
        return this.nodes
            .filter((n) => n.id !== from && n.type === 'inflow_outflow' && seen.has(n.id))
            .map((n) => n.id);
    }

    /**
     * Trips: each spawn point's cars a minute, times 60, shared evenly between the spawn and exit
     * points it can reach. This is the same rule the app uses to convert an old map file.
     */
    demand() {
        const trips = [];
        for (const n of this.nodes) {
            const rate = this.rates.get(n.id) ?? 0;
            if (n.type !== 'inflow_outflow' || rate <= 0) continue;
            const exits = this.reachableExits(n.id);
            for (const to of exits)
                trips.push({ from: n.id, to, vehPerHour: (rate * 60) / exits.length });
        }
        return trips;
    }

    toFile(meta) {
        return {
            version: 6,
            nodes: this.nodes,
            edges: this.edges,
            nodeCounter: this.nodes.length,
            edgeCounter: this.edges.length,
            run: { seed: SEED },
            demand: this.fixedTrips ?? this.demand(),
            meta,
        };
    }
}

/** A four-way crossing with a light and a spawn and exit point on each arm. */
function singleLight() {
    const m = new MapBuilder();
    const centre = m.node('Crossing (lights)', 0, 0, 'traffic_light');
    const arms = [
        ['North arm', 0, 150],
        ['East arm', 150, 0],
        ['South arm', 0, -150],
        ['West arm', -150, 0],
    ];
    for (const [name, x, y] of arms) {
        const end = m.node(name, x, y, 'inflow_outflow', 20);
        m.twoWay(end, centre, 60);
    }
    return m.toFile({
        title: 'One crossing with a light',
        description:
            'A four-way crossing with one traffic light and a spawn and exit point on each arm.',
    });
}

/** A main road with a side road joining it from the south, and a light at the join. */
function tJunction() {
    const m = new MapBuilder();
    const junction = m.node('Junction (lights)', 0, 0, 'traffic_light');
    const west = m.node('Main road west', -200, 0, 'inflow_outflow', 20);
    const east = m.node('Main road east', 200, 0, 'inflow_outflow', 20);
    const side = m.node('Side road', 0, -150, 'inflow_outflow', 10);
    m.twoWay(west, junction, 60);
    m.twoWay(east, junction, 60);
    m.twoWay(side, junction, 50);
    return m.toFile({
        title: 'T-junction with a light',
        description:
            'A main road with a side road joining it from one side, and a light at the join.',
    });
}

/** Four one-way roads in a ring, with a two-way arm and a spawn and exit point at each corner. */
function loop() {
    const m = new MapBuilder();
    const radius = 50;
    const corners = [0, 1, 2, 3].map((i) => {
        const angle = (i * Math.PI) / 2;
        return {
            ring: m.node(`Ring ${i + 1}`, radius * Math.cos(angle), radius * Math.sin(angle)),
            angle,
        };
    });
    corners.forEach(({ ring, angle }, i) => {
        const outer = m.node(
            `Arm ${i + 1}`,
            (radius + 120) * Math.cos(angle),
            (radius + 120) * Math.sin(angle),
            'inflow_outflow',
            8
        );
        m.twoWay(outer, ring, 50);
    });
    // Anticlockwise, bowed outwards through the middle of each quarter so the ring looks round.
    corners.forEach(({ ring }, i) => {
        const next = corners[(i + 1) % 4].ring;
        const mid = i * (Math.PI / 2) + Math.PI / 4;
        const bulge = radius / Math.cos(Math.PI / 4);
        m.road(ring, next, 30, [[bulge * Math.cos(mid), bulge * Math.sin(mid)]]);
    });
    return m.toFile({
        title: 'Loop (not yet a roundabout)',
        description:
            'Four one-way roads in a ring with a spawn and exit point on each arm. Cars joining the ring give way to cars already on it, but it has no roundabout rules of its own, so treat it as a loop and not a real roundabout.',
    });
}

/** Two one-way roads joining into one, side by side (a merge). */
function merge() {
    const m = new MapBuilder();
    const north = m.node('North entry', -180, 60, 'inflow_outflow', 12);
    const south = m.node('South entry', -180, -60, 'inflow_outflow', 12);
    const join = m.node('Merge point', 0, 0);
    // Marked as a merge (ADV-09): the roads take turns instead of one giving way.
    m.nodes.find((n) => n.id === join).merge = true;
    const exit = m.node('Exit', 220, 0, 'inflow_outflow', 0);
    m.road(north, join, 60, [[-90, 30]]);
    m.road(south, join, 60, [[-90, -30]]);
    m.road(join, exit, 60);
    return m.toFile({
        title: 'Merge',
        description:
            'Two one-way roads joining into one, side by side: the two roads take turns, and nobody gives way. Untick Roads join side by side on the junction to see the south road wait for gaps in the north road instead.',
    });
}

const MAIN_RATE = 600; // veh/h each way, end to end on the corridor's main road
const SIDE_RATE = 100; // veh/h each way on every side road
const CORRIDOR_GREEN = 25; // s of green per road: a 60 s cycle with 3 s amber and 2 s all red

/** A main road with three lights 300 m apart, each crossed by a side road: for green waves (ADV-06). */
function corridor() {
    const m = new MapBuilder();
    const west = m.node('Main road west', -300, 0, 'inflow_outflow');
    const east = m.node('Main road east', 1200, 0, 'inflow_outflow');
    const lights = [0, 300, 600].map((x, i) =>
        m.node(`Light ${i + 1}`, x + 150, 0, 'traffic_light')
    );
    const chain = [west, ...lights, east];
    for (let i = 0; i + 1 < chain.length; i++) m.twoWay(chain[i], chain[i + 1], 50);
    lights.forEach((light, i) => {
        const x = 150 + i * 300;
        const south = m.node(`Side road ${i + 1} south`, x, -150, 'inflow_outflow');
        const north = m.node(`Side road ${i + 1} north`, x, 150, 'inflow_outflow');
        m.twoWay(south, light, 50);
        m.twoWay(light, north, 50);
    });
    // Mostly end to end on the main road, so there is a platoon for a green wave to serve.
    const trips = [
        { from: west, to: east, vehPerHour: MAIN_RATE },
        { from: east, to: west, vehPerHour: MAIN_RATE },
    ];
    m.nodes
        .filter((n) => n.name.startsWith('Side road') && n.name.endsWith('south'))
        .forEach((south) => {
            const north = m.nodes.find((n) => n.name === south.name.replace('south', 'north'));
            trips.push({ from: south.id, to: north.id, vehPerHour: SIDE_RATE });
            trips.push({ from: north.id, to: south.id, vehPerHour: SIDE_RATE });
        });
    m.fixedTrips = trips;
    // A green of GREEN seconds each way makes a (2 x (GREEN + 3 + 2)) second cycle.
    for (const e of m.edges) {
        const end = m.nodes.find((n) => n.id === e.endNodeId);
        if (end.type === 'traffic_light') end.phaseTimings[e.id] = CORRIDOR_GREEN;
    }
    return m.toFile({
        title: 'Corridor with three lights',
        description:
            'A main road with three traffic lights 300 m apart, each crossed by a side road. About 600 vehicles an hour drive the whole main road each way and about 100 an hour use each side road. The lights run a 60 s cycle.',
    });
}

const maps = {
    corridor: corridor(),
    'single-light': singleLight(),
    't-junction': tJunction(),
    loop: loop(),
    merge: merge(),
};

mkdirSync(outDir, { recursive: true });
for (const [name, data] of Object.entries(maps)) {
    writeFileSync(`${outDir}${name}.json`, `${JSON.stringify(data, null, 2)}\n`);
}

// The picker lists all of these. "featured" ones are also offered in the welcome.
const index = [
    {
        file: 'kenilworth.json',
        title: 'Kenilworth, Murray Road',
        description:
            'A simple T-junction with one traffic light, roughly where Murray Road meets Main Road in Kenilworth, Cape Town. The trips are set below what the light can carry, so raising them shows the junction failing.',
        teaches:
            'How one light shares its time between three roads, and how queues build up and clear.',
        featured: true,
    },
    {
        file: 'single-light.json',
        title: maps['single-light'].meta.title,
        description: maps['single-light'].meta.description,
        teaches: 'How one traffic light splits time between roads, and how the queues grow.',
        featured: true,
    },
    {
        file: 't-junction.json',
        title: maps['t-junction'].meta.title,
        description: maps['t-junction'].meta.description,
        teaches:
            'How the side road waits while the main road has green, and what that does to journey times.',
        featured: true,
    },
    {
        file: 'corridor.json',
        title: maps.corridor.meta.title,
        description: maps.corridor.meta.description,
        teaches:
            'How lights that share a cycle and start at the right moments make a green wave. Make a group under Green waves and press Suggest offsets.',
        featured: false,
    },
    {
        file: 'loop.json',
        title: maps.loop.meta.title,
        description: maps.loop.meta.description,
        teaches: 'How traffic flows round a ring of one-way roads.',
        featured: false,
    },
    {
        file: 'merge.json',
        title: maps.merge.meta.title,
        description: maps.merge.meta.description,
        teaches: 'What happens where two lanes of traffic become one.',
        featured: false,
    },
];
writeFileSync(`${outDir}index.json`, `${JSON.stringify(index, null, 2)}\n`);
console.log(`Wrote ${Object.keys(maps).length} maps and index.json to ${outDir}`);
