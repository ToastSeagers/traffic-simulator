import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { TRIPS_HINT, describeImport, prepareImport, sizeLine } from '../../src/app/osmImport';
import type { FetchRoads } from '../../src/app/osmImport';
import { OverpassError } from '../../src/osm/overpass';
import { OsmImportError } from '../../src/osm';
import { Graph } from '../../src/sim';
import { HIGHWAY_CLASSES } from '../../src/osm';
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
        expect(lines[0]).toMatch(
            /roads, .* junctions \(counting bends and dead ends\) and .* boundary points imported\./
        );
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

    it('asks only for the kinds of road that are ticked', async () => {
        let asked: string[] = [];
        const spy: FetchRoads = async (box, classes, opts) => {
            asked = [...classes];
            return fixture()(box, classes, opts);
        };
        await prepareImport(KENILWORTH_BOX, { fetchRoads: spy, kinds: ['main'] });
        expect(asked).toContain('primary');
        expect(asked).not.toContain('residential');
        expect(asked).not.toContain('service');
    });

    it('unticking residential streets gives only the bigger roads', async () => {
        const all = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const some = await prepareImport(KENILWORTH_BOX, {
            fetchRoads: fixture(),
            kinds: ['main', 'local'],
        });
        const kinds = (g: Graph): Set<string | undefined> =>
            new Set([...g.edges.values()].map((e) => e.highway));
        expect(kinds(all.graph).has('residential')).toBe(true);
        expect(kinds(some.graph).has('residential')).toBe(false);
        expect(some.graph.edges.size).toBeGreaterThan(0);
        expect(some.graph.edges.size).toBeLessThan(all.graph.edges.size);
        for (const h of kinds(some.graph)) expect(HIGHWAY_CLASSES).toContain(h);
        expect(some.loadWarnings).toEqual([]);
    });

    it('refuses to fetch when no kind is ticked', async () => {
        let asked = false;
        const spy: FetchRoads = async (...args) => {
            asked = true;
            return fixture()(...args);
        };
        await expect(prepareImport(KENILWORTH_BOX, { fetchRoads: spy, kinds: [] })).rejects.toThrow(
            /at least one kind of road/
        );
        expect(asked).toBe(false);
    });

    it('guesses faster speeds in open country when asked to', async () => {
        const urban = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const rural = await prepareImport(KENILWORTH_BOX, {
            fetchRoads: fixture(),
            area: 'rural',
        });
        const guessed = (g: Graph): number[] =>
            [...g.edges.values()]
                .filter((e) => e.speedSource === 'default' && e.highway === 'residential')
                .map((e) => e.speedLimit);
        expect(Math.max(...guessed(urban.graph))).toBeLessThan(Math.max(...guessed(rural.graph)));
    });

    it('preparing an import never changes the map that is open', async () => {
        const open = new Graph();
        open.fromJSON(
            readFileSync(new URL('../fixtures/minimal-map.json', import.meta.url), 'utf8')
        );
        const before = open.toJSON();
        await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        expect(open.toJSON()).toBe(before);
    });

    it('says how many speeds were guessed, and which signals were uncertain', async () => {
        const { summary } = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const lines = describeImport(summary);
        expect(lines.some((l) => /^Speed limits: \d+ came from the map/.test(l))).toBe(
            summary.speeds.defaulted > 0
        );
        expect(describeImport(summary, 'preview')).not.toContain(TRIPS_HINT);
    });

    it('says how many turns were banned and how many restrictions were not imported', async () => {
        const { summary } = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        summary.restrictions.bans = 2;
        summary.restrictions.notImported = { total: 1, viaWay: 1, unmatched: 0, unsupported: 0 };
        const lines = describeImport(summary);
        expect(lines).toContain('Turn restrictions: 2 turns banned, so cars will not make them.');
        expect(lines).toContain('Not imported: 1 turn restriction (see the things to check).');
    });

    it('counts the bus stops and taxi ranks, the skipped ones, and says informal stops are not on the map', async () => {
        const prepared = await prepareImport(KENILWORTH_BOX, { fetchRoads: fixture() });
        const lines = describeImport(prepared.summary);
        const stops = lines.find((l) => l.startsWith('Stops: '));
        expect(stops).toBe(
            'Stops: 3 bus stops and 1 taxi rank imported; 1 skipped (1 not within 25 m of an imported road).'
        );
        expect(lines.some((l) => /informal minibus stops are not/.test(l))).toBe(true);
        // The same stops are in the map file the app loads.
        const g = new Graph();
        g.fromJSON(prepared.text);
        expect([...g.edges.values()].flatMap((e) => e.stops ?? [])).toHaveLength(4);
    });
});
