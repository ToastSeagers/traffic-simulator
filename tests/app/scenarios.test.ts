import { describe, expect, it } from 'vitest';
import { Graph } from '../../src/sim';
import { GraphHistory } from '../../src/app/history';
import { ScenarioController } from '../../src/app/scenarios';
import { junctionGraph, must } from '../sim/helpers';
import { readFileSync } from 'node:fs';

function setup() {
    const graph = junctionGraph();
    const controller = new ScenarioController(graph);
    const blocked: string[] = [];
    controller.onBlocked = (reason) => blocked.push(reason);
    const history = new GraphHistory(graph, 100, {
        snapshot: () => controller.toProjectText(true),
        restore: (text) => {
            controller.loadProjectText(text, { keepRunAndView: true });
        },
    });
    controller.subscribe(() => history.record());
    return { graph, controller, history, blocked };
}

const green = (graph: Graph) => must(graph.nodes.get('node_1')).phaseTimings.edge_0;
const setGreen = (graph: Graph, seconds: number) => {
    must(graph.nodes.get('node_1')).phaseTimings.edge_0 = seconds;
    graph.notifyChanged();
};

describe('editing with scenarios', () => {
    it('a light change in a scenario stays in it, and the base keeps its value', () => {
        const { graph, controller } = setup();
        const proposal = must(controller.create('Proposal'));
        setGreen(graph, 30);
        expect(green(graph)).toBe(30);
        expect(proposal.overrides.lights).toEqual({ node_1: { edge_0: 30 } });

        controller.select(null);
        expect(green(graph)).toBe(15);
        controller.select(proposal.id);
        expect(green(graph)).toBe(30);
    });

    it('a base edit shows through in a scenario that did not change it', () => {
        const { graph, controller } = setup();
        const a = must(controller.create('A'));
        controller.select(null);
        must(graph.edges.get('edge_2')).speedLimit = 80;
        graph.notifyChanged();
        controller.select(a.id);
        expect(must(graph.edges.get('edge_2')).speedLimit).toBe(80);
    });

    it('refuses a layout edit in a scenario and puts the map back', () => {
        const { graph, controller, blocked } = setup();
        controller.create('A');
        graph.addNode(-34, 18);
        expect(graph.nodes.size).toBe(4);
        expect(blocked).toHaveLength(1);
        graph.removeNode(must(graph.nodes.get('node_3')));
        expect(graph.nodes.size).toBe(4);
        expect(blocked).toHaveLength(2);
        expect(controller.active?.overrides.closed).toEqual([]);
    });

    it('deleting a road in a scenario closes it, and Reopen brings it back', () => {
        const { graph, controller } = setup();
        const a = must(controller.create('A'));
        graph.removeEdge(must(graph.edges.get('edge_4')));
        expect(a.overrides.closed).toEqual(['edge_4']);
        expect(controller.changeLines()[0]?.reopenEdgeId).toBe('edge_4');
        controller.select(null);
        expect(graph.edges.has('edge_4')).toBe(true);
        controller.select(a.id);
        expect(graph.edges.has('edge_4')).toBe(false);
        expect(controller.reopenRoad('edge_4')).toBe(true);
        expect(graph.edges.has('edge_4')).toBe(true);
        expect(a.overrides.closed).toEqual([]);
    });

    it('a trip changed in a scenario is a trip override', () => {
        const { graph, controller } = setup();
        const a = must(controller.create('A'));
        graph.setDemand([{ from: 'node_0', to: 'node_2', vehPerHour: 100 }]);
        expect(a.overrides.demand).toEqual([
            { from: 'node_0', to: 'node_2', vehPerHour: 100 },
            { from: 'node_3', to: 'node_2', vehPerHour: 0 },
        ]);
        controller.select(null);
        expect(graph.demand).toHaveLength(2);
    });

    it('removing a road from the base drops the scenario change that pointed at it', () => {
        const { graph, controller } = setup();
        const a = must(controller.create('A'));
        graph.removeEdge(must(graph.edges.get('edge_4')));
        controller.select(null);
        let dropped = 0;
        controller.onPruned = (n) => (dropped += n);
        graph.removeEdge(must(graph.edges.get('edge_4')));
        expect(dropped).toBe(1);
        expect(a.overrides.closed).toEqual([]);
    });

    it('keeps the run number when switching', () => {
        const { graph, controller } = setup();
        graph.run.seed = 42;
        controller.create('A');
        expect(graph.run.seed).toBe(42);
        controller.select(null);
        expect(graph.run.seed).toBe(42);
    });
});

describe('managing scenarios', () => {
    it('duplicates, renames and deletes', () => {
        const { graph, controller } = setup();
        const a = must(controller.create('Proposal'));
        setGreen(graph, 30);
        const copy = must(controller.duplicate(a.id));
        expect(copy.name).toBe('Proposal copy');
        expect(copy.overrides).toEqual(a.overrides);
        expect(copy.overrides).not.toBe(a.overrides);
        expect(green(graph)).toBe(30);

        expect(controller.rename(copy.id, 'Proposal')).toEqual({
            ok: false,
            reason: 'Another scenario is already called "Proposal".',
        });
        expect(controller.rename(copy.id, '  Longer   greens ')).toEqual({ ok: true });
        expect(copy.name).toBe('Longer greens');

        controller.remove(copy.id);
        expect(controller.activeId).toBeNull();
        expect(controller.scenarios.map((s) => s.id)).toEqual([a.id]);
        expect(green(graph)).toBe(15);
    });
});

describe('the project file', () => {
    it('round-trips two scenarios and the open one', () => {
        const { graph, controller } = setup();
        controller.create('First');
        setGreen(graph, 30);
        controller.create('Second');
        must(graph.edges.get('edge_2')).speedLimit = 30;
        graph.notifyChanged();
        const text = controller.toProjectText();

        const other = new Graph();
        const loaded = new ScenarioController(other);
        expect(loaded.loadProjectText(text)).toEqual([]);
        expect(loaded.scenarios).toEqual(controller.scenarios);
        expect(loaded.activeId).toBe(controller.activeId);
        expect(other.toJSON()).toBe(graph.toJSON());
        expect(loaded.toProjectText()).toBe(text);

        loaded.select(null);
        expect(must(other.nodes.get('node_1')).phaseTimings.edge_0).toBe(15);
    });

    it('a loaded file brings its own view and run number (BUG-18)', () => {
        const source = junctionGraph();
        source.view = { lat: -34.0012, lng: 18.4732, zoom: 17 };
        source.run.seed = 42;
        const text = new ScenarioController(source).toProjectText();

        const graph = junctionGraph();
        graph.view = { lat: -33.995, lng: 18.467, zoom: 16 };
        graph.run.seed = 7;
        const controller = new ScenarioController(graph);
        controller.loadProjectText(text);
        expect(graph.view).toEqual({ lat: -34.0012, lng: 18.4732, zoom: 17 });
        expect(graph.run.seed).toBe(42);
    });

    it('undo keeps the view and run number the user has now', () => {
        const source = junctionGraph();
        source.view = { lat: -34.0012, lng: 18.4732, zoom: 17 };
        source.run.seed = 42;
        const text = new ScenarioController(source).toProjectText();

        const graph = junctionGraph();
        graph.view = { lat: -33.995, lng: 18.467, zoom: 16 };
        graph.run.seed = 7;
        new ScenarioController(graph).loadProjectText(text, { keepRunAndView: true });
        expect(graph.view).toEqual({ lat: -33.995, lng: 18.467, zoom: 16 });
        expect(graph.run.seed).toBe(7);
    });

    it('a file with no scenarios is the plain map file', () => {
        const { graph, controller } = setup();
        expect(JSON.parse(controller.toProjectText())).toEqual(JSON.parse(graph.toJSON()));
    });

    it('a version 4 file loads as a base map with no scenarios', () => {
        const graph = new Graph();
        const controller = new ScenarioController(graph);
        const v4 = { ...JSON.parse(junctionGraph().toJSON()), version: 4 };
        expect(controller.loadProjectText(JSON.stringify(v4))).toEqual([]);
        expect(controller.scenarios).toEqual([]);
        expect(controller.activeId).toBeNull();
        expect(graph.nodes.size).toBe(4);
    });

    it('an old file (no version) loads as a base map with no scenarios', () => {
        const graph = new Graph();
        const controller = new ScenarioController(graph);
        const text = readFileSync(new URL('../fixtures/minimal-map.json', import.meta.url), 'utf8');
        controller.loadProjectText(text);
        expect(controller.scenarios).toEqual([]);
        expect(graph.nodes.size).toBeGreaterThan(0);
    });

    it('a bad file changes nothing, scenarios included', () => {
        const { graph, controller } = setup();
        controller.create('Keep me');
        const before = controller.toProjectText();
        expect(() => controller.loadProjectText('{"nodes": 5}')).toThrow();
        expect(controller.toProjectText()).toBe(before);
        expect(graph.nodes.size).toBe(4);
    });
});

describe('undo', () => {
    it('undoes a scenario edit, then the scenario itself, and redo brings both back', () => {
        const { graph, controller, history } = setup();
        const a = must(controller.create('A'));
        setGreen(graph, 30);

        history.undo();
        expect(green(graph)).toBe(15);
        expect(controller.active?.overrides.lights).toEqual({});
        history.undo();
        expect(controller.scenarios).toEqual([]);
        expect(controller.activeId).toBeNull();
        history.redo();
        expect(controller.activeId).toBe(a.id);
        history.redo();
        expect(green(graph)).toBe(30);
    });

    it('switching scenario is an undo step that switches back, and a refused edit is not a step', () => {
        const { graph, controller, history } = setup();
        const a = must(controller.create('A'));
        controller.select(null);
        history.undo();
        expect(controller.activeId).toBe(a.id);
        history.redo();
        expect(controller.activeId).toBeNull();

        controller.select(a.id);
        history.undo();
        graph.addNode(-34, 18);
        const before = controller.toProjectText(true);
        controller.select(a.id);
        graph.addNode(-34, 18);
        expect(controller.toProjectText(true)).not.toBe('');
        history.undo();
        expect(controller.toProjectText(true)).toBe(before);
    });

    it('deleting a scenario can be undone', () => {
        const { graph, controller, history } = setup();
        const a = must(controller.create('A'));
        setGreen(graph, 30);
        controller.remove(a.id);
        expect(controller.scenarios).toEqual([]);
        history.undo();
        expect(controller.scenarios).toHaveLength(1);
        expect(controller.scenarios[0]?.overrides.lights).toEqual({ node_1: { edge_0: 30 } });
    });
});
