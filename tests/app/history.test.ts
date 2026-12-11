import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim';
import { GraphHistory, History } from '../../src/app/history';

describe('History', () => {
    it('canUndo is false at the start', () => {
        const h = new History();
        h.reset('a');
        expect(h.canUndo).toBe(false);
        expect(h.canRedo).toBe(false);
        expect(h.undo()).toBeNull();
        expect(h.redo()).toBeNull();
    });

    it('undo returns the previous state', () => {
        const h = new History();
        h.reset('a');
        h.commit('b');
        expect(h.undo()).toBe('a');
        expect(h.canUndo).toBe(false);
    });

    it('redo returns the undone state', () => {
        const h = new History();
        h.reset('a');
        h.commit('b');
        h.undo();
        expect(h.canRedo).toBe(true);
        expect(h.redo()).toBe('b');
        expect(h.canRedo).toBe(false);
    });

    it('commit after undo discards the redo tail', () => {
        const h = new History();
        h.reset('a');
        h.commit('b');
        h.commit('c');
        h.undo();
        h.undo();
        h.commit('d');
        expect(h.canRedo).toBe(false);
        expect(h.undo()).toBe('a');
        expect(h.redo()).toBe('d');
    });

    it('identical consecutive commits are ignored', () => {
        const h = new History();
        h.reset('a');
        expect(h.commit('a')).toBe(false);
        expect(h.commit('b')).toBe(true);
        expect(h.commit('b')).toBe(false);
        expect(h.undo()).toBe('a');
        expect(h.canUndo).toBe(false);
    });

    it('drops the oldest state beyond the limit', () => {
        const h = new History(3);
        h.reset('0');
        for (const s of ['1', '2', '3', '4', '5']) h.commit(s);
        const seen: string[] = [];
        for (let s = h.undo(); s !== null; s = h.undo()) seen.push(s);
        // Three undo steps: 4, 3, 2. The older states are gone.
        expect(seen).toEqual(['4', '3', '2']);
        expect(h.canUndo).toBe(false);
    });
});

describe('GraphHistory', () => {
    it('undoes and redoes each node, one step per edit', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        const a = graph.addNode(-34, 18.4);
        const b = graph.addNode(-34.01, 18.41);
        graph.addEdge(a, b);
        expect(graph.nodes.size).toBe(2);
        expect(graph.edges.size).toBe(1);

        history.undo();
        expect(graph.edges.size).toBe(0);
        expect(graph.nodes.size).toBe(2);
        history.undo();
        history.undo();
        expect(graph.nodes.size).toBe(0);
        expect(history.canUndo).toBe(false);

        history.redo();
        history.redo();
        history.redo();
        expect(graph.nodes.size).toBe(2);
        expect(graph.edges.size).toBe(1);
        expect(history.canRedo).toBe(false);
    });

    it('a drag is one step however many moves it has', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        const node = graph.addNode(-34, 18.4);
        // A drag moves the node many times without telling the graph, then tells it once.
        for (let i = 1; i <= 50; i++) {
            node.lat = -34 + i * 0.0001;
            graph.invalidateNode(node);
        }
        graph.notifyChanged();

        history.undo();
        const back = [...graph.nodes.values()][0];
        expect(back.lat).toBeCloseTo(-34, 8);
        history.undo();
        expect(graph.nodes.size).toBe(0);
        expect(history.canUndo).toBe(false);
    });

    it('a click on a node that does not move adds no step', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        graph.addNode(-34, 18.4);
        graph.notifyChanged();
        history.undo();
        expect(graph.nodes.size).toBe(0);
        expect(history.canUndo).toBe(false);
    });

    it('a batch of edits is one step, and undo restores two-way pairing', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        const a = graph.addNode(-34, 18.4);
        const b = graph.addNode(-34.01, 18.41);
        graph.batch(() => {
            const ab = graph.addEdge(a, b);
            const ba = graph.addEdge(b, a);
            if (ab && ba) graph.pairEdges(ab, ba);
        });
        const [first] = [...graph.nodes.values()];
        graph.removeNode(first);
        expect(graph.edges.size).toBe(0);

        history.undo();
        expect(graph.nodes.size).toBe(2);
        expect(graph.edges.size).toBe(2);
        const [e1, e2] = [...graph.edges.values()];
        expect(e1.pairedEdgeId).toBe(e2.id);
        expect(e2.pairedEdgeId).toBe(e1.id);

        history.undo();
        expect(graph.edges.size).toBe(0);
        expect(graph.nodes.size).toBe(2);
    });

    it('a new edit after undo clears redo', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        graph.addNode(-34, 18.4);
        history.undo();
        expect(history.canRedo).toBe(true);
        graph.addNode(-35, 18.5);
        expect(history.canRedo).toBe(false);
        expect(history.redo()).toBe(false);
    });

    it('restoring does not add a step, and an import can be undone', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        graph.addNode(-34, 18.4);
        const other = new Graph();
        other.addNode(-33, 18.3);
        other.addNode(-33.1, 18.31);
        graph.fromJSON(other.toJSON());
        expect(graph.nodes.size).toBe(2);

        history.undo();
        expect(graph.nodes.size).toBe(1);
        expect(history.canRedo).toBe(true);
        history.redo();
        expect(graph.nodes.size).toBe(2);
    });

    it('keeps the current run number and map view through undo', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        graph.addNode(-34, 18.4);
        graph.run.seed = 99;
        graph.view = { lat: -34, lng: 18.4, zoom: 15 };
        history.undo();
        expect(graph.run.seed).toBe(99);
        expect(graph.view).toEqual({ lat: -34, lng: 18.4, zoom: 15 });
    });

    it('does not keep more than the limit', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph, 5);
        for (let i = 0; i < 20; i++) graph.addNode(-34 - i * 0.001, 18.4);
        let steps = 0;
        while (history.undo()) steps++;
        expect(steps).toBe(5);
        expect(graph.nodes.size).toBe(15);
    });

    it('reports changes through onUpdate', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        let calls = 0;
        history.onUpdate = () => calls++;
        graph.addNode(-34, 18.4);
        history.undo();
        history.redo();
        expect(calls).toBe(3);
    });
});

describe('GraphHistory bend points', () => {
    it('adding and removing a bend point on a two-way road are single undo steps', () => {
        const graph = new Graph();
        const a = graph.addNode(-33.98, 18.47);
        const b = graph.addNode(-33.99, 18.48);
        const forward = graph.addEdge(a, b);
        const back = graph.addEdge(b, a);
        if (!forward || !back) throw new Error('the test roads were not created');
        graph.pairEdges(forward, back);
        const history = new GraphHistory(graph);

        forward.controlPoints.splice(0, 0, { lat: -33.985, lng: 18.47 });
        back.controlPoints.splice(0, 0, { lat: -33.985, lng: 18.47 });
        graph.notifyChanged();
        expect(history.canUndo).toBe(true);

        forward.controlPoints.splice(0, 1);
        back.controlPoints.splice(0, 1);
        graph.notifyChanged();

        history.undo();
        const [f] = [...graph.edges.values()];
        expect(f.controlPoints).toHaveLength(1);
        history.undo();
        const [f2] = [...graph.edges.values()];
        expect(f2.controlPoints).toHaveLength(0);
        expect(history.canUndo).toBe(false);
    });
});

describe('GraphHistory amendLastStep (split then side road)', () => {
    it('folds the edit into the latest step, so one undo takes back both', () => {
        const graph = new Graph();
        const a = graph.addNode(-34, 18.5);
        const b = graph.addNode(-34, 18.51);
        const road = graph.addEdge(a, b);
        if (!road) throw new Error('road expected');
        const history = new GraphHistory(graph);
        const nodesBefore = graph.nodes.size;

        const split = graph.splitEdge(road, -34, 18.505); // one step
        history.amendLastStep(() => {
            graph.batch(() => {
                const side = graph.addNode(-34.001, 18.505);
                graph.addEdge(split, side);
            });
        });
        expect(graph.nodes.size).toBe(nodesBefore + 2);

        expect(history.undo()).toBe(true);
        expect(graph.nodes.size).toBe(nodesBefore);
        expect(graph.edges.size).toBe(1);
        // Both edits were one step, so the history is back at its start.
        expect(history.canUndo).toBe(false);
    });

    it('does not fold later edits', () => {
        const graph = new Graph();
        const history = new GraphHistory(graph);
        history.amendLastStep(() => graph.addNode(0, 0));
        graph.addNode(1, 1);
        history.undo();
        expect(graph.nodes.size).toBe(1);
    });
});

describe('lane counts and undo (ADV-01)', () => {
    it('a lane count change is one undo step, and redo brings it back', () => {
        const graph = new Graph();
        const a = graph.addNode(-34, 18.5);
        const b = graph.addNode(-33.999, 18.5);
        const road = graph.addEdge(a, b);
        if (!road) throw new Error('no road');
        const history = new GraphHistory(graph);
        road.laneCount = 3;
        graph.notifyChanged();
        expect(history.canUndo).toBe(true);
        history.undo();
        expect(graph.edges.get(road.id)?.laneCount).toBe(1);
        history.redo();
        expect(graph.edges.get(road.id)?.laneCount).toBe(3);
    });
});
