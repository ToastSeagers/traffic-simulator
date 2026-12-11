import { describe, it, expect } from 'vitest';
import { boxAreaKm2, buildQuery, cacheKey, checkBox, roundBox } from '../../src/osm/query';
import { HIGHWAY_CLASSES } from '../../src/osm/config';
import type { HighwayClass } from '../../src/osm/config';
import { KENILWORTH_BOX } from './helpers';

const BLOCKS = { restrictions: true, stops: true };

describe('query', () => {
    it('rounds boxes outwards without float error', () => {
        const kept = roundBox({ south: -34.0025, west: 18.466, north: -33.9895, east: 18.484 });
        expect(kept).toEqual({ south: -34.0025, west: 18.466, north: -33.9895, east: 18.484 });
        const out = roundBox({ south: -34.0025, west: 18.46609, north: -33.9895, east: 18.48401 });
        expect(out.east).toBe(18.4841);
        expect(out.west).toBe(18.466);
    });

    it('refuses unknown classes and includes the service filter only with service', () => {
        expect(() => buildQuery(KENILWORTH_BOX, ['bridleway' as HighwayClass])).toThrow();
        const without = buildQuery(KENILWORTH_BOX, ['residential', 'primary']);
        expect(without).not.toContain('"service"');
        expect(without).toContain('^(primary|residential)$');
        expect(buildQuery(KENILWORTH_BOX, ['residential', 'service'])).toContain('"service"!~');
    });

    it('matches the design note exactly for the Kenilworth box and fixture classes', () => {
        const expected = [
            '[out:json][timeout:25][maxsize:67108864];',
            'way["highway"~"^(living_street|motorway|motorway_link|primary|primary_link|residential|secondary|secondary_link|service|tertiary|tertiary_link|trunk|trunk_link|unclassified)$"]["area"!="yes"]["service"!~"^(parking_aisle|driveway|drive-through|emergency_access)$"](-34.0025,18.4660,-33.9895,18.4840)->.roads;',
            '(.roads; node(w.roads););',
            'out body qt;',
            'rel(bw.roads)["type"="restriction"];',
            'out body qt;',
            '(',
            '  node["highway"="bus_stop"](-34.0025,18.4660,-33.9895,18.4840);',
            '  node["public_transport"="platform"]["bus"="yes"](-34.0025,18.4660,-33.9895,18.4840);',
            '  nwr["amenity"="taxi"](-34.0025,18.4660,-33.9895,18.4840);',
            ');',
            'out center qt;',
            '',
        ].join('\n');
        expect(buildQuery(KENILWORTH_BOX, [...HIGHWAY_CLASSES], BLOCKS)).toBe(expected);
    });

    it('leaves out the optional blocks when they are off', () => {
        const q = buildQuery(KENILWORTH_BOX, ['residential'], {
            restrictions: false,
            stops: false,
        });
        expect(q).not.toContain('restriction');
        expect(q).not.toContain('bus_stop');
    });

    it('refuses 5 km2 and a 3.5 km side, warns at 2.5 km2, accepts 1.5 km2', () => {
        const at = (w: number, h: number) => {
            // Centred on -34: a degree of longitude is about 92 km, of latitude about 110.6 km.
            const dLng = w / (111.32 * Math.cos((34 * Math.PI) / 180));
            return checkBox({ south: -34, west: 18, north: -34 + h / 110.574, east: 18 + dLng });
        };
        expect(at(2.5, 2).ok).toBe(false); // 5 km2
        expect(at(3.5, 0.5).ok).toBe(false); // long side
        const warn = at(1.7, 1.5); // about 2.5 km2
        expect(warn.ok).toBe(true);
        expect(warn.warn).toBe(true);
        const fine = at(1.2, 1.25);
        expect(fine.ok).toBe(true);
        expect(fine.warn).toBe(false);
        expect(fine.message).toBe('');
        expect(boxAreaKm2(KENILWORTH_BOX).areaKm2).toBeCloseTo(2.4, 1);
    });

    it('refuses boxes that make no sense', () => {
        expect(checkBox({ south: 1, west: 1, north: 0, east: 2 }).ok).toBe(false);
        expect(checkBox({ south: NaN, west: 1, north: 2, east: 2 }).ok).toBe(false);
        expect(checkBox({ south: 80, west: 1, north: 86, east: 1.01 }).ok).toBe(false);
    });

    it('builds a cache key that ignores class order', () => {
        const a = cacheKey(KENILWORTH_BOX, ['residential', 'primary'], BLOCKS);
        const b = cacheKey(KENILWORTH_BOX, ['primary', 'residential'], BLOCKS);
        expect(a).toBe(b);
        expect(a).toContain('q1|-34.0025,18.4660,-33.9895,18.4840|primary,residential|r1s1');
        expect(
            cacheKey(KENILWORTH_BOX, ['primary'], { restrictions: false, stops: true })
        ).not.toBe(cacheKey(KENILWORTH_BOX, ['primary'], BLOCKS));
    });
});
