import { describe, it, expect } from 'vitest';
import { makeGraph, must } from './helpers';

// A to B and B to A as two separate, unpaired roads, plus a third node C.
function twoOpposite() {
    return makeGraph({
        nodes: [
            [0, 0],
            [0.01, 0],
            [0.01, 0.01],
        ],
        edges: [
            [0, 1, 40],
            [1, 0, 70],
            [1, 2],
        ],
    });
}

describe('two-way pairing', () => {
    it("removeEdge clears the partner's pairedEdgeId", () => {
        const { graph, edges } = twoOpposite();
        expect(graph.pairEdges(edges[0], edges[1])).toBe(true);
        graph.removeEdge(edges[0]);
        expect(edges[1].pairedEdgeId).toBeNull();
        expect(graph.edges.has(edges[1].id)).toBe(true);
    });

    it('removeNode clears pairedEdgeId on surviving edges', () => {
        const { graph, nodes, edges } = twoOpposite();
        graph.pairEdges(edges[0], edges[1]);
        graph.removeNode(nodes[0]);
        expect(graph.edges.size).toBe(1);
        for (const edge of graph.edges.values()) {
            expect(edge.pairedEdgeId).toBeNull();
        }
    });

    it('leaves no dangling pairedEdgeId after any removal', () => {
        const { graph, nodes, edges } = twoOpposite();
        graph.pairEdges(edges[0], edges[1]);
        graph.removeNode(nodes[1]);
        for (const edge of graph.edges.values()) {
            expect(edge.pairedEdgeId === null || graph.edges.has(edge.pairedEdgeId)).toBe(true);
        }
    });

    it('pairEdges links two opposite edges and reverses control points', () => {
        const { graph, edges } = twoOpposite();
        const p1 = { lat: -33.9, lng: 18.1 };
        const p2 = { lat: -33.8, lng: 18.2 };
        edges[0].controlPoints = [p1, p2];
        edges[1].controlPoints = [{ lat: 1, lng: 1 }];
        expect(graph.pairEdges(edges[0], edges[1])).toBe(true);
        expect(edges[0].pairedEdgeId).toBe(edges[1].id);
        expect(edges[1].pairedEdgeId).toBe(edges[0].id);
        expect(edges[1].controlPoints).toEqual([p2, p1]);
        // Copies, not shared objects, and the first edge is untouched.
        expect(edges[1].controlPoints[0]).not.toBe(p2);
        expect(edges[0].controlPoints).toEqual([p1, p2]);
        expect(edges[1].speedLimit).toBe(40);
    });

    it('pairEdges forgets the cached length of the road that took new bend points', () => {
        const { graph, edges } = twoOpposite();
        edges[1].lengthMetres = 123;
        graph.pairEdges(edges[0], edges[1]);
        expect(edges[1].lengthMetres).toBeNull();
    });

    it('pairEdges refuses edges that are not opposite', () => {
        const { graph, edges } = twoOpposite();
        expect(graph.pairEdges(edges[0], edges[2])).toBe(false);
        expect(graph.pairEdges(edges[0], edges[0])).toBe(false);
        expect(edges[0].pairedEdgeId).toBeNull();
        expect(edges[2].pairedEdgeId).toBeNull();
    });

    it('pairEdges refuses an edge that is already paired', () => {
        const { graph, edges } = twoOpposite();
        expect(graph.pairEdges(edges[0], edges[1])).toBe(true);
        const before = JSON.stringify(
            [edges[0], edges[1]].map((e) => [e.pairedEdgeId, e.controlPoints, e.speedLimit])
        );
        expect(graph.pairEdges(edges[0], edges[1])).toBe(false);
        expect(graph.pairEdges(edges[1], edges[0])).toBe(false);
        expect(
            JSON.stringify(
                [edges[0], edges[1]].map((e) => [e.pairedEdgeId, e.controlPoints, e.speedLimit])
            )
        ).toBe(before);
    });

    it('un-pairing and pairing again leaves one road each way and no orphan', () => {
        const { graph, edges } = twoOpposite();
        graph.pairEdges(edges[0], edges[1]);
        // One-way: the UI removes the reverse road, then two-way adds one and pairs it.
        graph.removeEdge(edges[1]);
        expect(edges[0].pairedEdgeId).toBeNull();
        const rev = must(graph.addEdge(edges[0].endNode, edges[0].startNode));
        expect(graph.pairEdges(edges[0], rev)).toBe(true);
        const between = [...graph.edges.values()].filter(
            (e) =>
                (e.startNode === edges[0].startNode && e.endNode === edges[0].endNode) ||
                (e.startNode === edges[0].endNode && e.endNode === edges[0].startNode)
        );
        expect(between).toHaveLength(2);
        expect(graph.edges.get(must(rev.pairedEdgeId))).toBe(edges[0]);
    });
});

describe('Graph.batch', () => {
    it('tells the listeners once for several edits', () => {
        const { graph, edges } = twoOpposite();
        let calls = 0;
        graph.onChange(() => calls++);
        graph.batch(() => {
            graph.pairEdges(edges[0], edges[1]);
            graph.removeEdge(edges[1]);
            graph.notifyChanged();
        });
        expect(calls).toBe(1);
    });

    it('stays quiet when nothing changed', () => {
        const { graph } = twoOpposite();
        let calls = 0;
        graph.onChange(() => calls++);
        graph.batch(() => {});
        expect(calls).toBe(0);
    });
});
