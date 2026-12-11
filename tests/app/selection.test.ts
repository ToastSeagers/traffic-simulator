import { describe, it, expect, vi } from 'vitest';
import { Graph } from '../../src/sim';
import { SelectionModel } from '../../src/app/ui/selection';

function twoNodesAndARoad() {
    const graph = new Graph();
    const a = graph.addNode(-33.98, 18.47);
    const b = graph.addNode(-33.99, 18.48);
    const edge = graph.addEdge(a, b);
    if (!edge) throw new Error('the test road was not created');
    return { a, b, edge };
}

describe('SelectionModel', () => {
    it('starts with nothing selected', () => {
        const selection = new SelectionModel();
        expect(selection.node).toBeNull();
        expect(selection.edge).toBeNull();
        expect(selection.hasSelection).toBe(false);
        expect(selection.drawingStart).toBeNull();
        expect(selection.highlightedNode).toBeNull();
    });

    it('selecting a node drops the selected road', () => {
        const { a, edge } = twoNodesAndARoad();
        const selection = new SelectionModel();
        selection.selectEdge(edge);
        selection.selectNode(a);
        expect(selection.node).toBe(a);
        expect(selection.edge).toBeNull();
        expect(selection.hasSelection).toBe(true);
    });

    it('selecting a road drops the selected node', () => {
        const { a, edge } = twoNodesAndARoad();
        const selection = new SelectionModel();
        selection.selectNode(a);
        selection.selectEdge(edge);
        expect(selection.edge).toBe(edge);
        expect(selection.node).toBeNull();
    });

    it('clear selects nothing', () => {
        const { a } = twoNodesAndARoad();
        const selection = new SelectionModel();
        selection.selectNode(a);
        selection.clear();
        expect(selection.node).toBeNull();
        expect(selection.edge).toBeNull();
        expect(selection.hasSelection).toBe(false);
    });

    it('tells every subscriber on select and clear, even when nothing changed', () => {
        const { a, edge } = twoNodesAndARoad();
        const selection = new SelectionModel();
        const first = vi.fn();
        const second = vi.fn();
        selection.subscribe(first);
        selection.subscribe(second);

        selection.selectNode(a);
        selection.selectEdge(edge);
        selection.clear();
        selection.clear();

        expect(first).toHaveBeenCalledTimes(4);
        expect(second).toHaveBeenCalledTimes(4);
    });

    it('lets a subscriber read the new selection when it is called', () => {
        const { a } = twoNodesAndARoad();
        const selection = new SelectionModel();
        const seen: Array<string | null> = [];
        selection.subscribe(() => seen.push(selection.node?.id ?? null));
        selection.selectNode(a);
        selection.clear();
        expect(seen).toEqual([a.id, null]);
    });

    it('stops telling a subscriber after it unsubscribes', () => {
        const { a } = twoNodesAndARoad();
        const selection = new SelectionModel();
        const listener = vi.fn();
        const unsubscribe = selection.subscribe(listener);
        selection.selectNode(a);
        unsubscribe();
        selection.clear();
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('highlights the selected node, else the road being drawn from', () => {
        const { a, b } = twoNodesAndARoad();
        const selection = new SelectionModel();
        selection.setDrawingStart(b);
        expect(selection.highlightedNode).toBe(b);
        selection.selectNode(a);
        expect(selection.highlightedNode).toBe(a);
        selection.clear();
        expect(selection.highlightedNode).toBe(b);
        selection.setDrawingStart(null);
        expect(selection.highlightedNode).toBeNull();
    });

    it('does not notify when the drawing start changes, and clear leaves it alone', () => {
        const { b } = twoNodesAndARoad();
        const selection = new SelectionModel();
        const listener = vi.fn();
        selection.subscribe(listener);
        selection.setDrawingStart(b);
        expect(listener).not.toHaveBeenCalled();
        selection.clear();
        expect(selection.drawingStart).toBe(b);
    });
});

describe('SelectionModel bend point', () => {
    it('remembers the selected bend point, and drops it with the road', () => {
        const { a, edge } = twoNodesAndARoad();
        const selection = new SelectionModel();
        selection.selectBendPoint(edge, 1);
        expect(selection.edge).toBe(edge);
        expect(selection.bendPoint).toBe(1);
        selection.selectEdge(edge);
        expect(selection.bendPoint).toBeNull();
        selection.selectBendPoint(edge, 0);
        selection.selectNode(a);
        expect(selection.bendPoint).toBeNull();
        selection.selectBendPoint(edge, 0);
        selection.clear();
        expect(selection.bendPoint).toBeNull();
    });
});
