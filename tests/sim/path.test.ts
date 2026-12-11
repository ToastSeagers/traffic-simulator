import { describe, expect, it } from 'vitest';
import {
    Graph,
    Simulation,
    edgePath,
    getDistanceInMetres,
    nearestPointOnPath,
    MAX_PATH_STRAY_METRES,
} from '../../src/sim';
import {
    controlSegmentOfPath,
    edgeControlIndices,
    positionAlongEdge,
} from '../../src/sim/geometry';
import type { Edge } from '../../src/sim';
import { BASE, must } from './helpers';

// UX-15: one smooth path per road, for drawing, picking, driving and length.

const M_LAT = 1 / 111_320;
const M_LNG = 1 / (111_320 * Math.cos((BASE.lat * Math.PI) / 180));
const at = (x: number, y: number) => ({ lat: BASE.lat + y * M_LAT, lng: BASE.lng + x * M_LNG });

/** One road from (x0, y0) to (x1, y1) metres with bend points between. */
function road(from: [number, number], to: [number, number], bends: [number, number][]) {
    const graph = new Graph();
    const a = graph.addNode(at(...from).lat, at(...from).lng);
    const b = graph.addNode(at(...to).lat, at(...to).lng);
    const edge = must(graph.addEdge(a, b, 60), 'a road');
    edge.controlPoints = bends.map(([x, y]) => at(x, y));
    graph.invalidateEdge(edge);
    return { graph, edge };
}

/** Distance in metres from a point to the polygon through the road's control points. */
function strayFromPolygon(edge: Edge, p: { lat: number; lng: number }): number {
    const polygon = [edge.startNode, ...edge.controlPoints, edge.endNode];
    const n = nearestPointOnPath(polygon, p.lat, p.lng);
    return getDistanceInMetres(p.lat, p.lng, n.lat, n.lng);
}

describe('the sampled road path (UX-15)', () => {
    it('path passes through every control point', () => {
        const { edge } = road(
            [0, 0],
            [400, 0],
            [
                [100, 30],
                [200, -20],
                [300, 40],
            ]
        );
        const path = edgePath(edge);
        const idx = edgeControlIndices(edge);
        expect(idx).toHaveLength(edge.controlPoints.length + 2);
        const polygon = [edge.startNode, ...edge.controlPoints, edge.endNode];
        polygon.forEach((p, i) => {
            expect(path[idx[i]].lat).toBe(p.lat);
            expect(path[idx[i]].lng).toBe(p.lng);
        });
        expect(path.length).toBeGreaterThan(polygon.length * 5); // sampled, not the polygon
    });

    it('path length is at least the straight chord length and finite', () => {
        const { edge, graph } = road([0, 0], [400, 0], [[200, 60]]);
        const chord = getDistanceInMetres(
            edge.startNode.lat,
            edge.startNode.lng,
            edge.endNode.lat,
            edge.endNode.lng
        );
        const length = positionAlongEdge(edge, 1e9); // forces the table
        expect(length).toBeDefined();
        expect(Number.isFinite(edge.lengthMetres)).toBe(true);
        expect(edge.lengthMetres as number).toBeGreaterThanOrEqual(chord);
        expect(edge.lengthMetres as number).toBeLessThan(chord * 1.2);
        expect(graph.edges.size).toBe(1);
    });

    it('a road with no control points is a straight line of two points', () => {
        const { edge } = road([0, 0], [250, 80], []);
        const path = edgePath(edge);
        expect(path).toHaveLength(2);
        expect(path[0]).toBe(edge.startNode);
        expect(path[1]).toBe(edge.endNode);
        // The length is exactly the haversine distance, as before the smooth paths.
        positionAlongEdge(edge, 0);
        expect(edge.lengthMetres).toBe(
            getDistanceInMetres(
                edge.startNode.lat,
                edge.startNode.lng,
                edge.endNode.lat,
                edge.endNode.lng
            )
        );
    });

    it('a sharp control point does not stray more than the limit from the control polygon', () => {
        const cases: [number, number][][] = [
            [[200, 300]], // a right angle with long legs
            [[400, 20]], // nearly a U-turn
            [
                [150, 0],
                [150, 5],
                [300, 5],
            ], // a zig-zag
        ];
        for (const bends of cases) {
            const { edge } = road([0, 0], [400, 0], bends);
            for (const p of edgePath(edge)) {
                expect(strayFromPolygon(edge, p)).toBeLessThanOrEqual(MAX_PATH_STRAY_METRES + 0.05);
            }
        }
    });

    it('a gentle bend is a smooth curve: no sharp corner at the bend point', () => {
        const { edge } = road([0, 0], [200, 0], [[100, 15]]);
        const path = edgePath(edge);
        const i = edgeControlIndices(edge)[1];
        const heading = (a: number, b: number) =>
            Math.atan2(path[b].lat - path[a].lat, (path[b].lng - path[a].lng) * 0.83);
        expect(Math.abs(heading(i, i + 1) - heading(i - 1, i))).toBeLessThan(0.1);
    });

    it('the path is rebuilt after a control point moves', () => {
        const { edge, graph } = road([0, 0], [400, 0], [[200, 20]]);
        const before = edgePath(edge);
        const lengthBefore = positionAlongEdge(edge, 0) && (edge.lengthMetres as number);
        edge.controlPoints[0].lat = BASE.lat + 90 * M_LAT;
        graph.invalidateEdge(edge); // what dragging a bend point does
        const after = edgePath(edge);
        expect(after).not.toBe(before);
        expect(edge.lengthMetres as number).toBeGreaterThan(lengthBefore);
        // Moving a node clears it too.
        edge.controlPoints[0].lat = BASE.lat + 10 * M_LAT; // a gentle bend again
        graph.invalidateEdge(edge);
        const near = edgePath(edge).at(-2);
        edge.endNode.lat += 50 * M_LAT;
        graph.invalidateNode(edge.endNode);
        const moved = edgePath(edge);
        expect(moved[moved.length - 2]).not.toEqual(near);
        expect(moved[moved.length - 1]).toBe(edge.endNode);
    });

    it('maps a segment of the path to the pair of control points it lies between', () => {
        const { edge } = road(
            [0, 0],
            [300, 0],
            [
                [100, 10],
                [200, -10],
            ]
        );
        const idx = edgeControlIndices(edge);
        expect(controlSegmentOfPath(edge, 0)).toBe(0);
        expect(controlSegmentOfPath(edge, idx[1] - 1)).toBe(0);
        expect(controlSegmentOfPath(edge, idx[1])).toBe(1);
        expect(controlSegmentOfPath(edge, idx[2])).toBe(2);
        expect(controlSegmentOfPath(edge, idx[3] - 1)).toBe(2);
    });
});

describe('traffic on a curved road (UX-15)', () => {
    function build(): Graph {
        const graph = new Graph();
        const node = (
            x: number,
            y: number,
            type: 'none' | 'traffic_light' | 'stop_sign' | 'inflow_outflow'
        ) => {
            const n = graph.addNode(at(x, y).lat, at(x, y).lng);
            n.type = type;
            return n;
        };
        const a = node(0, 0, 'inflow_outflow');
        const j1 = node(500, 0, 'stop_sign');
        const j2 = node(900, 0, 'traffic_light');
        const b = node(1400, 0, 'inflow_outflow');
        const s = node(500, -400, 'inflow_outflow');
        const twoWay = (p: typeof a, q: typeof a, bends: [number, number][]) => {
            const f = must(graph.addEdge(p, q, 60));
            const r = must(graph.addEdge(q, p, 60));
            f.controlPoints = bends.map(([x, y]) => at(x, y));
            r.controlPoints = [...f.controlPoints].reverse().map((c) => ({ ...c }));
            f.pairedEdgeId = r.id;
            r.pairedEdgeId = f.id;
        };
        twoWay(a, j1, []);
        twoWay(j1, j2, [
            [620, 70],
            [780, 60],
        ]); // the curved road between the two junctions
        twoWay(j2, b, []);
        twoWay(s, j1, []);
        graph.setDemand([
            { from: a.id, to: b.id, vehPerHour: 700 },
            { from: b.id, to: a.id, vehPerHour: 700 },
            { from: s.id, to: b.id, vehPerHour: 300 },
        ]);
        return graph;
    }

    it('has no overlaps and no gridlock, and every vehicle is on its road path', () => {
        const graph = build();
        const sim = new Simulation(graph, { seed: 4242 });
        sim.init();
        const curved = [...graph.edges.values()].filter((e) => e.controlPoints.length > 0);
        expect(curved).toHaveLength(2);
        let seenOnCurve = 0;
        let minGap = Infinity;
        let worstOffPath = 0;
        for (let t = 0; t < 600; t++) {
            sim.runFor(1);
            const byEdge = new Map<Edge, { progress: number; length: number }[]>();
            for (const v of sim.physics.vehicles) {
                const list = byEdge.get(v.edge) ?? [];
                list.push({ progress: v.progress, length: v.length });
                byEdge.set(v.edge, list);
                if (t % 5 !== 0) continue;
                const pos = sim.physics.getVehiclePosition(v);
                const near = nearestPointOnPath(edgePath(v.edge), pos.lat, pos.lng);
                worstOffPath = Math.max(
                    worstOffPath,
                    getDistanceInMetres(pos.lat, pos.lng, near.lat, near.lng)
                );
                if (v.edge.controlPoints.length > 0) seenOnCurve++;
            }
            for (const list of byEdge.values()) {
                list.sort((p, q) => p.progress - q.progress);
                for (let i = 1; i < list.length; i++) {
                    minGap = Math.min(
                        minGap,
                        list[i].progress - list[i].length - list[i - 1].progress
                    );
                }
            }
        }
        expect(seenOnCurve).toBeGreaterThan(20);
        expect(minGap).toBeGreaterThan(-0.01);
        expect(worstOffPath).toBeLessThan(0.01); // metres
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.getMetrics().totals.completed).toBeGreaterThan(20);
    });
});
