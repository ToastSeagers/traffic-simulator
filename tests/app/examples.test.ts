import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Graph, MAP_FILE_VERSION, Simulation } from '../../src/sim';
import { parseExampleIndex } from '../../src/app/io/examples';

const dir = new URL('../../public/examples/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, dir), 'utf8');
const mapFiles = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json');

describe('example maps', () => {
    it('has the six maps and they are all in the index', () => {
        const index = parseExampleIndex(JSON.parse(read('index.json')));
        expect(index.map((e) => e.file).sort()).toEqual(mapFiles.sort());
        expect(mapFiles).toHaveLength(6);
        expect(index.filter((e) => e.featured).length).toBeGreaterThanOrEqual(2);
        for (const e of index) {
            expect(e.description.length, e.file).toBeGreaterThan(10);
            expect(e.teaches.length, e.file).toBeGreaterThan(10);
        }
    });

    for (const file of mapFiles) {
        describe(file, () => {
            it('passes Graph.fromJSON with zero warnings and saves no view (BUG-19)', () => {
                const graph = new Graph();
                const { warnings } = graph.fromJSON(read(file));
                expect(warnings).toEqual([]);
                // No saved view: the app fits the network to the screen instead (MapManager.showView).
                expect(graph.view).toBeNull();
                expect(graph.getBounds()).not.toBeNull();
                expect(graph.nodes.size).toBeGreaterThan(2);
                expect(JSON.parse(read(file)).meta.title).toEqual(expect.any(String));
            });

            it('spawns vehicles and lets them leave', () => {
                const graph = new Graph();
                graph.fromJSON(read(file));
                const sim = new Simulation(graph, { seed: 7 });
                sim.init();
                sim.runFor(240);
                expect(sim.physics.completedJourneys).toBeGreaterThan(0);
            });
        });
    }

    it('are what Graph.toJSON writes, apart from the title', () => {
        for (const file of mapFiles.filter((f) => f !== 'kenilworth.json')) {
            const graph = new Graph();
            graph.fromJSON(read(file));
            const { meta, ...saved } = JSON.parse(read(file));
            expect(meta).toBeDefined();
            // The examples were saved before version 7 and are not rewritten: they must still load and
            // save to the same map, apart from the version number (CORE-10).
            expect(JSON.parse(graph.toJSON()), file).toEqual({
                ...saved,
                version: MAP_FILE_VERSION,
            });
        }
    });

    it('kenilworth.json has the same roads and lights as the map the golden test uses', () => {
        const original = JSON.parse(
            readFileSync(
                new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        const copy = JSON.parse(read('kenilworth.json'));
        // The copy is in the version 4 layout: the old per-node inflowRate became trips and the
        // old positional light timings became timings per road, so compare what was drawn.
        type DrawnNode = { id: string; lat: number; lng: number; name: string; type: string };
        const drawn = (nodes: DrawnNode[]) =>
            nodes.map(({ id, lat, lng, name, type }) => ({ id, lat, lng, name, type }));
        expect(drawn(copy.nodes)).toEqual(drawn(original.nodes));
        expect(copy.edges).toEqual(original.edges);
        expect(copy.demand.length).toBeGreaterThan(0);
    });
});
