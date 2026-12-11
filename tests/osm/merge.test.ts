import { describe, it, expect } from 'vitest';
import { importOverpass, mergeGraphs } from '../../src/osm';
import type { OverpassResponse } from '../../src/osm/types';
import { Graph, Simulation, checkDemand, findRoute } from '../../src/sim';
import type { Node, NodeType } from '../../src/sim';
import { KENILWORTH_BOX, loadFixture, options, overpass } from './helpers';

const LAT = -34.005;
const LON = 18.466;
const M_PER_LON = 111320 * Math.cos((LAT * Math.PI) / 180);
const M_PER_LAT = 110574;
const road = { highway: 'residential', name: 'Test Road' };

/** A graph made by hand, in metres east and north of the base point. */
function hand(
    nodes: [east: number, north: number, type?: NodeType][],
    roads: [from: number, to: number, twoWay?: boolean][]
): { graph: Graph; nodes: Node[] } {
    const graph = new Graph();
    const made = nodes.map(([e, n, type]) => {
        const node = graph.addNode(LAT + n / M_PER_LAT, LON + e / M_PER_LON);
        if (type) node.type = type;
        return node;
    });
    for (const [a, b, twoWay] of roads) {
        const ab = graph.addEdge(made[a], made[b], 50);
        if (twoWay !== false) {
            const ba = graph.addEdge(made[b], made[a], 50);
            if (ab && ba) graph.pairEdges(ab, ba);
        }
    }
    return { graph, nodes: made };
}

/** A way along a line of nodes given in metres, as an Overpass response. */
function wayResponse(
    points: [east: number, north: number, tags?: Record<string, string>][],
    tags: Record<string, string> = road
): OverpassResponse {
    return overpass({
        nodes: points.map(([e, n, t], i) => [
            100 + i,
            LAT + n / M_PER_LAT,
            LON + e / M_PER_LON,
            ...(t ? [t] : []),
        ]) as [number, number, number, Record<string, string>?][],
        ways: [[1, points.map((_, i) => 100 + i), tags]],
    });
}

/** A crossroads with 120 m arms centred `east`, `north` metres from the base point. */
function crossroads(east = 0, north = 0, centreTags?: Record<string, string>): Graph {
    const p = (e: number, n: number): [number, number] => [
        LAT + (north + n) / M_PER_LAT,
        LON + (east + e) / M_PER_LON,
    ];
    const json = overpass({
        nodes: [
            [1, ...p(-120, 0)],
            [10, ...p(0, 0), ...(centreTags ? [centreTags] : [])],
            [2, ...p(120, 0)],
            [3, ...p(0, -120)],
            [4, ...p(0, 120)],
        ] as [number, number, number, Record<string, string>?][],
        ways: [
            [1, [1, 10, 2], road],
            [2, [3, 10, 4], road],
        ],
    });
    return importOverpass(json, options()).graph;
}

const mustNode = (g: Graph, id: string): Node => {
    const n = g.nodes.get(id);
    if (!n) throw new Error(`no node ${id}`);
    return n;
};
const near = (g: Graph, east: number, north: number, within = 1.5): Node | undefined =>
    [...g.nodes.values()].find(
        (n) =>
            Math.hypot((n.lng - LON) * M_PER_LON - east, (n.lat - LAT) * M_PER_LAT - north) <=
            within
    );

/** Every two-way pair points at each other and runs between the same two junctions. */
function expectConsistent(g: Graph): void {
    for (const e of g.edges.values()) {
        expect(g.nodes.get(e.startNode.id)).toBe(e.startNode);
        expect(g.nodes.get(e.endNode.id)).toBe(e.endNode);
        expect(e.startNode.edges).toContain(e);
        if (e.pairedEdgeId !== null) {
            const mate = g.edges.get(e.pairedEdgeId);
            expect(mate?.pairedEdgeId).toBe(e.id);
            expect(mate?.startNode).toBe(e.endNode);
            expect(mate?.endNode).toBe(e.startNode);
        }
    }
    const reloaded = new Graph().fromJSON(g.toJSON());
    expect(reloaded.warnings).toEqual([]);
}

describe('merge: ids and joining', () => {
    it('new graph ids do not collide with existing ids', () => {
        const base = hand(
            [
                [-300, 0, 'inflow_outflow'],
                [-200, 0],
            ],
            [[0, 1]]
        );
        const incoming = crossroads();
        const { graph } = mergeGraphs(base.graph, incoming);
        // The old map keeps its ids and places.
        for (const n of base.graph.nodes.values()) {
            const same = mustNode(graph, n.id);
            expect([same.lat, same.lng, same.type]).toEqual([n.lat, n.lng, n.type]);
        }
        for (const e of base.graph.edges.values()) {
            expect(graph.edges.get(e.id)?.startNode.id).toBe(e.startNode.id);
        }
        expect(graph.nodes.size).toBe(base.graph.nodes.size + incoming.nodes.size);
        expect(graph.edges.size).toBe(base.graph.edges.size + incoming.edges.size);
        expect(new Set(graph.nodes.keys()).size).toBe(graph.nodes.size);
        expectConsistent(graph);
    });

    it('nodes within 10 m are joined', () => {
        const base = hand(
            [
                [4, 3, 'none'], // 5 m from the crossroads centre
                [-200, 200, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const incoming = crossroads();
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.nodesJoined).toBeGreaterThanOrEqual(1);
        expect(graph.nodes.size).toBe(base.graph.nodes.size + incoming.nodes.size - 1);
        const joined = mustNode(graph, base.nodes[0].id);
        // The junction now has the imported roads (4 arms) as well as the hand-drawn one.
        const arms = new Set<string>();
        for (const e of graph.edges.values()) {
            if (e.startNode === joined) arms.add(e.endNode.id);
            if (e.endNode === joined) arms.add(e.startNode.id);
        }
        expect(arms.size).toBe(5);
        expectConsistent(graph);
    });

    it('nodes 15 m apart are not joined', () => {
        const base = hand(
            [
                [15, 0, 'none'],
                [200, 200, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const incoming = crossroads();
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.nodesJoined).toBe(0);
        expect(graph.nodes.size).toBe(base.graph.nodes.size + incoming.nodes.size);
    });

    it('two imported junctions never collapse into one existing junction', () => {
        const base = hand([[0, 0, 'none']], []);
        // Two imported ends 8 m apart, both within 10 m of the single existing junction.
        const incoming = importOverpass(
            wayResponse([
                [-4, 0],
                [4, 0],
            ]),
            options({ simplify: false })
        ).graph;
        const { graph } = mergeGraphs(base.graph, incoming);
        expect(graph.edges.size).toBe(incoming.edges.size);
        expectConsistent(graph);
    });

    it('cuts an existing road where an imported junction lies on it', () => {
        const base = hand(
            [
                [-300, 0, 'inflow_outflow'],
                [300, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        base.graph.setDemand([{ from: base.nodes[0].id, to: base.nodes[1].id, vehPerHour: 300 }]);
        // A side road starting 4 m north of the hand-drawn road.
        const incoming = importOverpass(
            wayResponse([
                [0, 4],
                [0, 150],
            ]),
            options()
        ).graph;
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.roadsSplit).toBe(1);
        const cut = near(graph, 0, 0, 6);
        expect(cut).toBeDefined();
        // The long road is now two pieces each way, meeting at the cut, with the side road joined on.
        const touching = [...graph.edges.values()].filter(
            (e) => e.startNode === cut || e.endNode === cut
        );
        expect(touching.length).toBe(4 + 2);
        expect(graph.nodes.has(base.nodes[0].id)).toBe(true);
        expect(graph.demand).toEqual(base.graph.demand);
        expectConsistent(graph);
    });

    it('joins a road end instead of cutting a tiny stub next to it', () => {
        const base = hand(
            [
                [-300, 0, 'inflow_outflow'],
                [0, 0, 'none'],
                [300, 0, 'inflow_outflow'],
            ],
            [
                [0, 1],
                [1, 2],
            ]
        );
        // A side road starting 8 m north of the middle junction: it joins that junction, no cut.
        const incoming = importOverpass(
            wayResponse([
                [0, 8],
                [0, 200],
            ]),
            options()
        ).graph;
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.roadsSplit).toBe(0);
        expect(summary.nodesJoined).toBe(1);
        expect(graph.nodes.size).toBe(base.graph.nodes.size + incoming.nodes.size - 1);
        expectConsistent(graph);
    });
});

describe('merge: duplicates and overlaps', () => {
    it('adding a map to itself adds nothing', () => {
        const incoming = importOverpass(loadFixture('overpass-kenilworth'), {
            ...options({ box: KENILWORTH_BOX }),
            simplify: {},
        }).graph;
        const base = new Graph();
        base.fromJSON(incoming.toJSON());
        const { graph, summary } = mergeGraphs(base, incoming);
        expect(summary.nodesAdded).toBe(0);
        expect(summary.edgesAdded).toBe(0);
        expect(summary.edgesAlreadyThere).toBe(incoming.edges.size);
        expect(graph.nodes.size).toBe(base.nodes.size);
        expect(graph.edges.size).toBe(base.edges.size);
        // The credit is listed for both fetches.
        expect(graph.sources.length).toBe(2);
        expectConsistent(graph);
    });

    it('overlapping the same area twice with a shifted box still adds no second copy of a road', () => {
        // The same crossroads drawn by hand 3 m off: its roads are already there.
        const base = hand(
            [
                [-120 + 3, 3, 'inflow_outflow'],
                [3, 3],
                [120 + 3, 3, 'inflow_outflow'],
                [3, -120 + 3, 'inflow_outflow'],
                [3, 120 + 3, 'inflow_outflow'],
            ],
            [
                [0, 1],
                [1, 2],
                [3, 1],
                [1, 4],
            ]
        );
        const { graph, summary } = mergeGraphs(base.graph, crossroads());
        expect(summary.edgesAdded).toBe(0);
        expect(summary.nodesAdded).toBe(0);
        expect(graph.edges.size).toBe(base.graph.edges.size);
        expect(graph.nodes.size).toBe(base.graph.nodes.size);
    });

    it('a road that runs along existing roads between joined junctions is left out', () => {
        // Hand-drawn: A to C to B in a gentle bend. Imported: one straight road A to B through the same places.
        const base = hand(
            [
                [-200, 0, 'inflow_outflow'],
                [0, 0, 'none'],
                [200, 0, 'inflow_outflow'],
            ],
            [
                [0, 1],
                [1, 2],
            ]
        );
        const incoming = importOverpass(
            wayResponse([
                [-202, 1],
                [202, 1],
            ]),
            options()
        ).graph;
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.edgesOverlapping).toBeGreaterThan(0);
        expect(summary.edgesAdded).toBe(0);
        expect(graph.edges.size).toBe(base.graph.edges.size);
        expect(graph.nodes.size).toBe(base.graph.nodes.size);
    });

    it('a parallel road 30 m away is kept', () => {
        const base = hand(
            [
                [-200, 0, 'inflow_outflow'],
                [200, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const incoming = importOverpass(
            wayResponse([
                [-200, 30],
                [200, 30],
            ]),
            options()
        ).graph;
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.edgesAdded).toBe(incoming.edges.size);
        expect(graph.edges.size).toBe(base.graph.edges.size + incoming.edges.size);
    });
});

/** x of the box's west edge in metres from the base point, where an imported road gets cut. */
const EDGE_W = (18.46 - LON) * M_PER_LON;

/** A road that crosses the west edge of the test box: it gets one boundary point there. */
const crossing = (): Graph =>
    importOverpass(
        wayResponse([
            [EDGE_W - 150, 0],
            [0, 0],
            [300, 0],
        ]),
        options()
    ).graph;

describe('merge: boundary points and controls', () => {
    it('a boundary point that lands on the old map is not a boundary point any more', () => {
        const incoming = crossing();
        expect(
            [...incoming.nodes.values()].filter((n) => n.type === 'inflow_outflow')
        ).toHaveLength(1);
        const base = hand(
            [
                [EDGE_W + 3, 2, 'none'],
                [EDGE_W - 300, 2, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.boundaryJoined).toBe(1);
        expect(summary.boundaryAdded).toBe(0);
        expect(mustNode(graph, base.nodes[0].id).type).toBe('none');
        // The old boundary point is still one, and it is the only one.
        expect(mustNode(graph, base.nodes[1].id).type).toBe('inflow_outflow');
        expect([...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow')).toHaveLength(
            1
        );
        expectConsistent(graph);
    });

    it('a boundary point that lands on nothing stays a boundary point', () => {
        const base = hand([[400, 400, 'none']], []);
        const { graph, summary } = mergeGraphs(base.graph, crossing());
        expect(summary.boundaryAdded).toBe(1);
        expect([...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow')).toHaveLength(
            1
        );
    });

    it('an old boundary point stays a boundary point when an imported junction lands on it', () => {
        const base = hand(
            [
                [0, 0, 'inflow_outflow'],
                [-200, 0, 'none'],
            ],
            [[0, 1]]
        );
        base.graph.setDemand([{ from: base.nodes[0].id, to: base.nodes[1].id, vehPerHour: 100 }]);
        const { graph } = mergeGraphs(base.graph, crossroads(2, 2));
        expect(mustNode(graph, base.nodes[0].id).type).toBe('inflow_outflow');
        expect(graph.demand).toEqual(base.graph.demand);
    });

    it('an imported traffic light goes onto a plain junction and brings its green times', () => {
        const base = hand([[3, 3, 'none']], []);
        const incoming = crossroads(0, 0, { highway: 'traffic_signals' });
        expect([...incoming.nodes.values()].some((n) => n.type === 'traffic_light')).toBe(true);
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.controlsTaken).toBe(1);
        const light = mustNode(graph, base.nodes[0].id);
        expect(light.type).toBe('traffic_light');
        for (const key of Object.keys(light.phaseTimings)) expect(graph.edges.has(key)).toBe(true);
    });

    it('a junction that already has a light or sign keeps it', () => {
        const base = hand([[3, 3, 'stop_sign']], []);
        const incoming = crossroads(0, 0, { highway: 'traffic_signals' });
        const { graph } = mergeGraphs(base.graph, incoming);
        expect(mustNode(graph, base.nodes[0].id).type).toBe('stop_sign');
    });
});

describe('merge: safety', () => {
    it('does not change either input', () => {
        const base = hand(
            [
                [-120, 0, 'none'],
                [-320, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const incoming = crossroads();
        const before = [base.graph.toJSON(), incoming.toJSON()];
        mergeGraphs(base.graph, incoming);
        expect([base.graph.toJSON(), incoming.toJSON()]).toEqual(before);
    });

    it('keeps trips, the run number and the saved map credit', () => {
        const base = hand(
            [
                [-120, 0, 'none'],
                [-320, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        base.graph.run.seed = 4242;
        base.graph.setDemand([{ from: base.nodes[1].id, to: base.nodes[0].id, vehPerHour: 120 }]);
        const { graph } = mergeGraphs(base.graph, crossroads());
        expect(graph.run.seed).toBe(4242);
        expect(graph.demand).toEqual(base.graph.demand);
        const data = JSON.parse(graph.toJSON()) as Record<string, unknown>;
        expect(data.attribution).toBe('\u00a9 OpenStreetMap contributors');
        expect(data.sources).toHaveLength(1);
    });

    it('merging into an empty map gives the import', () => {
        const incoming = crossroads();
        const { graph, summary } = mergeGraphs(new Graph(), incoming);
        expect(graph.nodes.size).toBe(incoming.nodes.size);
        expect(graph.edges.size).toBe(incoming.edges.size);
        expect(summary.nodesJoined).toBe(0);
    });

    it('is repeatable', () => {
        const base = hand(
            [
                [-120, 0, 'none'],
                [-320, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        const a = mergeGraphs(base.graph, crossroads()).graph.toJSON();
        const b = mergeGraphs(base.graph, crossroads()).graph.toJSON();
        expect(b).toBe(a);
    });

    it('stays consistent when several imported junctions cut the same road', () => {
        const base = hand(
            [
                [-400, 0, 'inflow_outflow'],
                [400, 0, 'inflow_outflow'],
            ],
            [[0, 1]]
        );
        // Four side roads leave the long road, at 60 m to 200 m from its middle.
        const incoming = new Graph();
        for (const x of [-200, -60, 60, 200]) {
            const near = incoming.addNode(LAT + 3 / M_PER_LAT, LON + x / M_PER_LON);
            const far = incoming.addNode(near.lat + 100 / M_PER_LAT, near.lng);
            const e = incoming.addEdge(near, far, 50);
            const back = incoming.addEdge(far, near, 50);
            if (e && back) incoming.pairEdges(e, back);
        }
        const { graph, summary } = mergeGraphs(base.graph, incoming);
        expect(summary.roadsSplit).toBe(4);
        expectConsistent(graph);
        const reach = (from: string, to: string): boolean => {
            const seen = new Set<string>([from]);
            const todo = [from];
            while (todo.length > 0) {
                const id = todo.pop() as string;
                if (id === to) return true;
                for (const e of mustNode(graph, id).edges) {
                    if (!seen.has(e.endNode.id)) {
                        seen.add(e.endNode.id);
                        todo.push(e.endNode.id);
                    }
                }
            }
            return false;
        };
        // The long road still runs end to end, in both directions, through the four cuts.
        expect(reach(base.nodes[0].id, base.nodes[1].id)).toBe(true);
        expect(reach(base.nodes[1].id, base.nodes[0].id)).toBe(true);
        expect(graph.nodes.size).toBe(2 + 4 + 4); // the long road's ends, the cuts, the far ends
    });
});

describe('merge: the merged map runs with trips across both parts', () => {
    function must<T>(v: T | null | undefined, what: string): T {
        if (v === null || v === undefined) throw new Error(`no ${what}`);
        return v;
    }

    /** Kenilworth with a two-way hand-drawn road bolted onto its west boundary point. */
    function bolted(): {
        base: Graph;
        merged: Graph;
        start: Node;
        farId: string;
        baseEdges: Set<string>;
    } {
        const incoming = importOverpass(loadFixture('overpass-kenilworth'), {
            ...options({ box: KENILWORTH_BOX }),
            simplify: {},
        }).graph;
        const boundary = [...incoming.nodes.values()].filter((n) => n.type === 'inflow_outflow');
        // The westmost boundary point that is part of the main network (a few are cut-off scraps).
        const wired = boundary.filter(
            (n) =>
                boundary.filter(
                    (m) =>
                        m !== n &&
                        findRoute(incoming, n.id, m.id) !== null &&
                        findRoute(incoming, m.id, n.id) !== null
                ).length >= 10
        );
        const west = must(
            wired.reduce<Node | null>((a, b) => (a === null || b.lng < a.lng ? b : a), null),
            'connected west boundary point'
        );
        const base = new Graph();
        const door = base.addNode(west.lat + 2 / M_PER_LAT, west.lng - 3 / M_PER_LON);
        const bend = base.addNode(west.lat + 2 / M_PER_LAT, west.lng - 150 / M_PER_LON);
        const start = base.addNode(west.lat + 2 / M_PER_LAT, west.lng - 400 / M_PER_LON);
        start.type = 'inflow_outflow';
        for (const [a, b] of [
            [start, bend],
            [bend, door],
        ] as const) {
            const ab = must(base.addEdge(a, b, 50), 'road');
            const ba = must(base.addEdge(b, a, 50), 'road back');
            base.pairEdges(ab, ba);
        }
        const baseEdges = new Set(base.edges.keys());
        const { graph, summary } = mergeGraphs(base, incoming);
        expect(summary.boundaryJoined).toBeGreaterThanOrEqual(1);
        expect(graph.nodes.get(start.id)?.type).toBe('inflow_outflow');
        expectConsistent(graph);
        // The boundary point furthest from the hand-drawn road that cars can reach and leave by.
        const reachable = [...graph.nodes.values()]
            .filter((n) => n.type === 'inflow_outflow' && n.id !== start.id)
            .filter(
                (n) =>
                    findRoute(graph, start.id, n.id) !== null &&
                    findRoute(graph, n.id, start.id) !== null
            )
            .sort((a, b) => b.lng - a.lng);
        return {
            base,
            merged: graph,
            start,
            farId: must(reachable[0], 'reachable boundary point').id,
            baseEdges,
        };
    }

    it('has trips that use roads from both parts', () => {
        const { merged, start, farId, baseEdges } = bolted();
        const route = must(findRoute(merged, start.id, farId), 'route');
        expect(route.edgeIds.some((id) => baseEdges.has(id))).toBe(true);
        expect(route.edgeIds.some((id) => !baseEdges.has(id))).toBe(true);
    });

    it('runs for 15 minutes with no overlaps and no gridlock', () => {
        const { merged, start, farId, baseEdges } = bolted();
        merged.setDemand([
            { from: start.id, to: farId, vehPerHour: 240 },
            { from: farId, to: start.id, vehPerHour: 240 },
        ]);
        expect(checkDemand(merged).problems).toEqual([]);
        const sim = new Simulation(merged, { seed: 7 });
        sim.init();
        let worstGap = Infinity;
        let onBase = 0;
        let onImport = 0;
        for (let i = 0; i < 20 * 900; i++) {
            sim.step();
            if (i % 20 !== 0) continue;
            for (const [edgeId, lanes] of sim.physics.occupancy) {
                if (lanes.some((occ) => occ.count > 0)) {
                    if (baseEdges.has(edgeId)) onBase++;
                    else onImport++;
                }
                for (const occ of lanes) {
                    for (let v = occ.first; v?.behind; v = v.behind) {
                        worstGap = Math.min(worstGap, v.progress - v.length - v.behind.progress);
                    }
                }
            }
        }
        const metrics = sim.getMetrics();
        expect(worstGap).toBeGreaterThan(0);
        expect(metrics.gridlocked).toBe(false);
        expect(metrics.totals.entered).toBeGreaterThan(40);
        expect(metrics.totals.completed).toBeGreaterThan(10);
        expect(onBase).toBeGreaterThan(0);
        expect(onImport).toBeGreaterThan(0);
    });
});
