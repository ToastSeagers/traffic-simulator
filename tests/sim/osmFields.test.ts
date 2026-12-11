import { describe, it, expect } from 'vitest';
import { Graph, MAP_FILE_VERSION } from '../../src/sim';

function sample(): Graph {
    const g = new Graph();
    const a = g.addNode(-34, 18.4);
    const b = g.addNode(-34, 18.401);
    a.osmIds = [5, 9];
    const e = g.addEdge(a, b, 50);
    if (!e) throw new Error('edge');
    e.name = 'Main Road';
    e.highway = 'primary';
    e.lanes = 2;
    e.turnLanes = 'left|through';
    e.speedSource = 'tag';
    e.osmWayIds = [11, 12];
    g.sources.push({
        kind: 'overpass',
        endpoint: 'https://example.test/api',
        osmTimestamp: null,
        fetchedAt: '2026-12-11T08:00:00.000Z',
        box: { south: -34.01, west: 18.39, north: -33.99, east: 18.41 },
        classes: ['primary', 'residential'],
    });
    return g;
}

describe('graph: OpenStreetMap fields', () => {
    it('round-trips every new field, with the credit and licence', () => {
        const text = sample().toJSON();
        const data = JSON.parse(text);
        expect(data.version).toBe(MAP_FILE_VERSION);
        expect(data.attribution).toBe('\u00a9 OpenStreetMap contributors');
        expect(data.license).toBe('ODbL 1.0');
        const back = new Graph();
        expect(back.fromJSON(text).warnings).toEqual([]);
        expect(back.toJSON()).toBe(text);
        const edge = [...back.edges.values()][0];
        expect(edge).toMatchObject({
            name: 'Main Road',
            highway: 'primary',
            lanes: 2,
            turnLanes: 'left|through',
            speedSource: 'tag',
            osmWayIds: [11, 12],
        });
        expect([...back.nodes.values()][0].osmIds).toEqual([5, 9]);
        expect(back.sources[0].classes).toEqual(['primary', 'residential']);
    });

    it('writes nothing extra for a hand-drawn map, and still loads a version 2 file', () => {
        const g = new Graph();
        const a = g.addNode(-34, 18.4);
        g.addEdge(a, g.addNode(-34, 18.401));
        const data = JSON.parse(g.toJSON());
        expect(data.sources).toBeUndefined();
        expect(data.attribution).toBeUndefined();
        expect(data.edges[0].name).toBeUndefined();
        const old = JSON.stringify({ version: 2, nodes: [], edges: [] });
        expect(new Graph().fromJSON(old).warnings).toEqual([]);
    });

    it('puts the credit back when a file with sources has had it removed', () => {
        const data = JSON.parse(sample().toJSON());
        data.attribution = 'mine';
        delete data.license;
        const g = new Graph();
        g.fromJSON(JSON.stringify(data));
        const again = JSON.parse(g.toJSON());
        expect(again.attribution).toBe('\u00a9 OpenStreetMap contributors');
        expect(again.license).toBe('ODbL 1.0');
    });

    it('drops unreadable fields with a warning instead of failing', () => {
        const data = JSON.parse(sample().toJSON());
        data.edges[0].lanes = 'two';
        data.edges[0].highway = 'spaceport';
        data.edges[0].osmWayIds = [0, -1];
        data.nodes[0].osmIds = 'x';
        data.sources.push({ kind: 'overpass' });
        const g = new Graph();
        const { warnings } = g.fromJSON(JSON.stringify(data));
        expect(warnings.length).toBe(5);
        expect([...g.edges.values()][0].lanes).toBeUndefined();
        expect(g.sources).toHaveLength(1);
    });

    it('clamps lanes to 1 to 6', () => {
        const data = JSON.parse(sample().toJSON());
        data.edges[0].lanes = 9;
        const g = new Graph();
        g.fromJSON(JSON.stringify(data));
        expect([...g.edges.values()][0].lanes).toBe(6);
    });

    it('keeps the details on both halves of a split road', () => {
        const g = sample();
        const edge = [...g.edges.values()][0];
        g.splitEdge(edge, -34, 18.4005);
        const halves = [...g.edges.values()];
        expect(halves).toHaveLength(2);
        for (const h of halves) {
            expect(h).toMatchObject({ name: 'Main Road', highway: 'primary', osmWayIds: [11, 12] });
        }
    });
});
