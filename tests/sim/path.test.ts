import { describe, expect, it } from 'vitest';
import {
    Graph,
    Simulation,
    edgePath,
    getDistanceInMetres,
    nearestPointOnPath,
    PATH_STRAY_FLOOR_METRES,
    PATH_STRAY_FRACTION,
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

/** The most the path may stray from the polygon: a fraction of the shortest leg, at least the floor. */
function strayAllowed(edge: Edge): number {
    const polygon = [edge.startNode, ...edge.controlPoints, edge.endNode];
    let shortest = Infinity;
    for (let i = 0; i < polygon.length - 1; i++) {
        shortest = Math.min(
            shortest,
            getDistanceInMetres(
                polygon[i].lat,
                polygon[i].lng,
                polygon[i + 1].lat,
                polygon[i + 1].lng
            )
        );
    }
    return Math.max(PATH_STRAY_FLOOR_METRES, PATH_STRAY_FRACTION * shortest);
}

/** Where a path point is in metres east and north of the base point. */
function metres(p: { lat: number; lng: number }): [number, number] {
    return [(p.lng - BASE.lng) / M_LNG, (p.lat - BASE.lat) / M_LAT];
}

describe('the sampled road path (UX-15)', () => {
    it('path passes through every control point', () => {
        const { edge } = road(
            [0, 0],
            [400, 0],
            [
                [100, 12],
                [200, -10],
                [300, 15],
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
                expect(strayFromPolygon(edge, p)).toBeLessThanOrEqual(strayAllowed(edge) + 0.05);
            }
        }
    });

    it('a long gentle bend (280 m legs, about 11 degrees each side) rounds off, without overshoot', () => {
        // The road from (0, 0) to (560, 0) with its middle pushed 55 m south: the case of a
        // hand-drawn road with one bend point.
        const { edge } = road([0, 0], [560, 0], [[280, -55]]);
        const path = edgePath(edge);
        expect(path.length).toBeGreaterThan(100);
        const i = edgeControlIndices(edge)[1];
        let widest = 0;
        for (const p of path) {
            const [x, y] = metres(p);
            // Inside the bend (on the side the road turns towards) is allowed, outside is not.
            const lineY = x <= 280 ? (-55 * x) / 280 : (-55 * (560 - x)) / 280;
            expect(y).toBeGreaterThanOrEqual(lineY - 28.1); // under the 10% overshoot allowed (28 m)
            widest = Math.max(widest, getDistanceInMetres(p.lat, p.lng, path[i].lat, path[i].lng));
        }
        expect(widest).toBeLessThan(290); // the whole road is under 600 m: nothing runs off
        // Smooth at the bend point.
        const h = (a: number, b: number) =>
            Math.atan2(path[b].lat - path[a].lat, (path[b].lng - path[a].lng) * 0.83);
        expect(Math.abs(h(i, i + 1) - h(i - 1, i))).toBeLessThan(0.05);
        expect(strayFromPolygon(edge, path[Math.floor(path.length / 4)])).toBeLessThan(15);
    });

    it('a right angle with 250 m legs does not bulge outside the corner', () => {
        const { edge } = road([0, 0], [250, 250], [[250, 0]]);
        const allowed = Math.max(1, 0.1 * 250); // the overshoot rule: 10% of the legs, at least 1 m
        for (const p of edgePath(edge)) {
            const [x, y] = metres(p);
            expect(y).toBeGreaterThanOrEqual(-allowed - 0.05); // not south of the first leg
            expect(x).toBeLessThanOrEqual(250 + allowed + 0.05); // not east of the second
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
