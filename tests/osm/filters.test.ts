import { describe, it, expect } from 'vitest';
import {
    AREA_CHOICES,
    DEFAULT_CLASSES,
    HIGHWAY_CLASSES,
    ROAD_KINDS,
    buildQuery,
    classesForKinds,
    defaultKinds,
    isAreaChoice,
} from '../../src/osm';
import { KENILWORTH_BOX } from './helpers';

describe('filters: road kinds', () => {
    it('cover every road class exactly once', () => {
        const all = ROAD_KINDS.flatMap((k) => [...k.classes]).sort();
        expect(all).toEqual([...HIGHWAY_CLASSES].sort());
    });

    it('start with the same roads the import always brought in', () => {
        expect(classesForKinds(defaultKinds())).toEqual(DEFAULT_CLASSES);
    });

    it('leave service lanes and shared streets off until asked for', () => {
        expect(defaultKinds()).not.toContain('service');
        expect(defaultKinds()).not.toContain('shared');
        expect(classesForKinds(['service'])).toEqual(['service']);
    });

    it('unticking residential streets takes only residential out', () => {
        const without = classesForKinds(defaultKinds().filter((k) => k !== 'residential'));
        expect(without).not.toContain('residential');
        expect(without).toContain('primary');
        expect(without).toContain('unclassified');
        expect(without.length).toBe(DEFAULT_CLASSES.length - 1);
    });

    it('gives nothing for nothing, and ignores ids it does not know', () => {
        expect(classesForKinds([])).toEqual([]);
        expect(classesForKinds(['main', 'x"];out;//'])).toEqual(classesForKinds(['main']));
    });

    it('only ever puts known classes in the query', () => {
        const q = buildQuery(KENILWORTH_BOX, classesForKinds(['main', 'service', "bad';drop"]));
        expect(q).toContain('motorway');
        expect(q).toContain('service');
        expect(q).not.toContain('drop');
    });

    it('names the kinds in everyday words, with no OpenStreetMap tags', () => {
        for (const kind of ROAD_KINDS) {
            expect(`${kind.label} ${kind.hint}`).not.toMatch(
                /highway|=|_link|unclassified|tertiary/
            );
            expect(`${kind.label} ${kind.hint}`).not.toContain('\u2014');
        }
    });

    it('offers two ways to guess a missing speed', () => {
        expect(AREA_CHOICES.map((a) => a.id)).toEqual(['urban', 'rural']);
        expect(isAreaChoice('rural')).toBe(true);
        expect(isAreaChoice('motorway')).toBe(false);
    });
});
