import { describe, it, expect } from 'vitest';
import { TRIPS_HINT, describeImport, prepareImport, sizeLine } from '../../src/app/osmImport';
import type { FetchRoads } from '../../src/app/osmImport';
import { OverpassError } from '../../src/osm/overpass';
import { OsmImportError } from '../../src/osm';
import { Graph } from '../../src/sim';
import { KENILWORTH_BOX, loadFixture } from '../osm/helpers';

const fixture = (): FetchRoads => async () => ({
    json: loadFixture('overpass-kenilworth'),
    endpoint: 'https://example.test/api',
    fromCache: false,
    osmTimestamp: '2026-12-11T07:16:59Z',
    fetchedAt: '2026-12-11T08:00:00.000Z',
});

describe('app: import roads', () => {
    it('turns a fetched response into a map file that loads cleanly, with the source recorded', async () => {
        const prepared = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        expect(prepared.loadWarnings).toEqual([]);
        const g = new Graph();
        g.fromJSON(prepared.text);
        expect(g.edges.size).toBe(prepared.summary.edges);
        expect(g.sources[0].endpoint).toBe('https://example.test/api');
        expect(g.demand).toEqual([]);
        expect(JSON.parse(prepared.text).scenarios).toBeUndefined();
    });

    it('writes the credit, the licence and where and when the roads were fetched into the file', async () => {
        const { text } = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const data = JSON.parse(text) as Record<string, unknown>;
        expect(data.attribution).toBe('\u00a9 OpenStreetMap contributors');
        expect(data.license).toBe('ODbL 1.0');
        expect(data.sources).toMatchObject([
            { endpoint: 'https://example.test/api', fetchedAt: '2026-12-11T08:00:00.000Z' },
        ]);
    });

    it('is byte-identical for the same input', async () => {
        const a = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const b = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        expect(b.text).toBe(a.text);
    });

    it('refuses a box that is too big without asking the network', async () => {
        let asked = false;
        const spy: FetchRoads = async (...args) => {
            asked = true;
            return fixture()(...args);
        };
        const big = { south: -34.1, west: 18.3, north: -33.9, east: 18.6 };
        await expect(prepareImport(big, { fetchRoads: spy })).rejects.toThrow(OsmImportError);
        expect(asked).toBe(false);
    });

    it('passes a network failure on with its own message', async () => {
        const failing: FetchRoads = async () => {
            throw new OverpassError('unavailable');
        };
        await expect(prepareImport(KENILWORTH_BOX, { fetchRoads: failing })).rejects.toThrow(
            /try again in a few minutes/
        );
    });

    it('describes the result and says how to start traffic', async () => {
        const { summary } = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const lines = describeImport(summary);
        expect(lines[0]).toMatch(/roads, .* junctions and .* boundary points imported\./);
        expect(lines.some((l) => l.startsWith('Left out:'))).toBe(true);
        expect(lines[lines.length - 1]).toBe(TRIPS_HINT);
    });

    it('words the size line for ok, large and too big views', () => {
        expect(sizeLine(KENILWORTH_BOX).kind).toBe('warning');
        expect(sizeLine({ south: -34, west: 18.4, north: -33.995, east: 18.405 }).kind).toBe('ok');
        expect(sizeLine({ south: -35, west: 18, north: -33, east: 19 })).toMatchObject({
            kind: 'error',
        });
    });
});
