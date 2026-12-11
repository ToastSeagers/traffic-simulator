import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim';
import { mapContents, itemCentre } from '../../src/app/ui/contents';
import { snapNumber } from '../../src/app/ui/fields';

const speed = { label: 'Speed limit', min: 10, max: 120, unit: 'km/h' };

describe('snapNumber', () => {
    it('keeps a good number and says nothing', () => {
        expect(snapNumber('60', speed)).toEqual({ ok: true, value: 60, note: null });
    });

    it('snaps a number that is too big to the most allowed, with a message', () => {
        const result = snapNumber('500', speed);
        expect(result).toEqual({
            ok: true,
            value: 120,
            note: 'Speed limit snapped to 120 km/h, the most allowed.',
        });
    });

    it('snaps a number that is too small to the least allowed', () => {
        const result = snapNumber('-3', speed);
        expect(result.ok && result.value).toBe(10);
    });

    it('rounds a fraction in a whole-number field', () => {
        const result = snapNumber('59.6', speed);
        expect(result.ok && result.value).toBe(60);
    });

    it('still refuses blank and non-numeric text', () => {
        expect(snapNumber('', speed).ok).toBe(false);
        expect(snapNumber('fast', speed).ok).toBe(false);
    });
});

describe('mapContents', () => {
    function mapWithTwoWayRoad() {
        const graph = new Graph();
        const a = graph.addNode(-33.98, 18.47);
        const b = graph.addNode(-33.99, 18.49);
        a.name = 'Murray Road';
        b.name = 'Rondebosch Road';
        a.type = 'traffic_light';
        const forward = graph.addEdge(a, b, 50);
        const back = graph.addEdge(b, a, 50);
        if (!forward || !back) throw new Error('the test roads were not created');
        graph.pairEdges(forward, back);
        return { graph, a, b, forward };
    }

    it('lists junctions with their type, in plain words', () => {
        const { graph } = mapWithTwoWayRoad();
        const { nodes } = mapContents(graph);
        expect(nodes.map((n) => n.label)).toEqual(['Murray Road (lights)', 'Rondebosch Road']);
    });

    it('lists a two-way road once, with its speed limit', () => {
        const { graph } = mapWithTwoWayRoad();
        const { roads } = mapContents(graph);
        expect(roads).toHaveLength(1);
        expect(roads[0].label).toBe(
            'Two-way road between Murray Road and Rondebosch Road, 50 km/h'
        );
    });

    it('lists one-way roads separately', () => {
        const graph = new Graph();
        const a = graph.addNode(-33.98, 18.47);
        const b = graph.addNode(-33.99, 18.49);
        graph.addEdge(a, b);
        graph.addEdge(b, a);
        expect(mapContents(graph).roads).toHaveLength(2);
    });

    it('gives the middle of a road to pan to', () => {
        const { graph } = mapWithTwoWayRoad();
        const road = mapContents(graph).roads[0];
        expect(itemCentre(road).lat).toBeCloseTo(-33.985);
    });
});
