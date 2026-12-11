import { describe, it, expect } from 'vitest';
import { DEFAULT_CLASSES } from '../../src/osm/config';
import {
    lanesFor,
    parseDirection,
    parseMaxspeed,
    roadName,
    speedFor,
    turnLanesFor,
    wayVerdict,
} from '../../src/osm/tags';

describe('tags: maxspeed', () => {
    it('parses 60, 40 mph, ZA:urban and the rest', () => {
        expect(parseMaxspeed('60')).toBe(60);
        expect(parseMaxspeed('60 km/h')).toBe(60);
        expect(parseMaxspeed('40 mph')).toBe(64);
        expect(parseMaxspeed('ZA:urban')).toBe(60);
        expect(parseMaxspeed('ZA:rural')).toBe(100);
        expect(parseMaxspeed('50;40')).toBe(40);
        for (const bad of ['none', 'signals', 'walk', '', 'abc', '0', undefined]) {
            expect(parseMaxspeed(bad)).toBeNull();
        }
    });

    it('falls back to 60 urban, 100 rural and 30 for service roads', () => {
        expect(speedFor({}, 'residential', 'forward', 'urban').speed).toBe(60);
        expect(speedFor({}, 'residential', 'forward', 'rural').speed).toBe(100);
        expect(speedFor({}, 'service', 'forward', 'urban').speed).toBe(30);
        expect(speedFor({}, 'motorway', 'forward', 'urban').speed).toBe(120);
        expect(speedFor({}, 'residential', 'forward', 'urban').source).toBe('default');
    });

    it('reads zone tags, the direction suffix, and distrusts low limits on main roads', () => {
        expect(
            speedFor({ 'source:maxspeed': 'ZA:urban' }, 'primary', 'forward', 'rural').speed
        ).toBe(60);
        expect(
            speedFor({ maxspeed: '80', 'maxspeed:backward': '50' }, 'primary', 'backward', 'urban')
                .speed
        ).toBe(50);
        const odd = speedFor({ maxspeed: '15' }, 'secondary', 'forward', 'urban');
        expect(odd).toMatchObject({ speed: 60, source: 'default', suspect: 15 });
        expect(speedFor({ maxspeed: '15' }, 'residential', 'forward', 'urban')).toMatchObject({
            speed: 15,
            source: 'tag',
            suspect: null,
        });
        expect(speedFor({ maxspeed: '5' }, 'residential', 'forward', 'urban').clamped).toBe(true);
    });
});

describe('tags: direction', () => {
    it('follows the oneway rules', () => {
        expect(parseDirection({ oneway: 'yes' }).dir).toBe('forward');
        expect(parseDirection({ oneway: '-1' }).dir).toBe('backward');
        expect(parseDirection({ oneway: 'reversible' })).toEqual({
            dir: 'both',
            warn: 'reversible',
        });
        expect(parseDirection({ junction: 'roundabout' }).dir).toBe('forward');
        expect(parseDirection({ junction: 'roundabout', oneway: 'no' })).toEqual({
            dir: 'both',
            warn: 'roundaboutTwoWay',
        });
        expect(parseDirection({ highway: 'motorway' }).dir).toBe('forward');
        expect(parseDirection({ highway: 'motorway', oneway: 'no' }).dir).toBe('both');
        expect(parseDirection({ oneway: 'maybe', highway: 'motorway' })).toEqual({
            dir: 'forward',
            warn: 'unknownOneway',
        });
        expect(parseDirection({ highway: 'residential' })).toEqual({ dir: 'both', warn: null });
    });
});

describe('tags: ways, lanes and names', () => {
    it('gives each skipped way one reason', () => {
        const v = (tags: Record<string, string>) => wayVerdict(tags, DEFAULT_CLASSES);
        expect(v({ highway: 'residential' })).toBe('use');
        expect(v({ highway: 'footway' })).toBe('wrongClass');
        expect(v({ highway: 'service' })).toBe('wrongClass');
        expect(v({ highway: 'residential', area: 'yes' })).toBe('area');
        expect(v({ highway: 'residential', access: 'private' })).toBe('private');
        expect(v({ highway: 'residential', motorcar: 'no' })).toBe('noAccess');
        expect(v({ highway: 'residential', access: 'no', psv: 'yes' })).toBe('busOnly');
        expect(v({ highway: 'residential', access: 'destination' })).toBe('use');
        expect(v({ highway: 'residential', psv: 'no' })).toBe('use');
        expect(wayVerdict({ highway: 'service', service: 'driveway' }, ['service'])).toBe(
            'serviceKind'
        );
    });

    it('reads lanes, turn lanes and names', () => {
        expect(lanesFor({ lanes: '2' }, 'forward', 'forward').lanes).toBe(2);
        expect(lanesFor({ lanes: '9' }, 'forward', 'forward').lanes).toBe(6);
        expect(lanesFor({ lanes: 'two' }, 'both', 'forward').lanes).toBeUndefined();
        expect(turnLanesFor({ 'turn:lanes': 'left|through' }, 'forward', 'forward')).toBe(
            'left|through'
        );
        expect(turnLanesFor({ 'turn:lanes:backward': 'through' }, 'both', 'backward')).toBe(
            'through'
        );
        expect(roadName({ ref: 'M3' })).toBe('M3');
        expect(roadName({ name: 'Main Road', ref: 'M4' })).toBe('Main Road');
        expect(roadName({})).toBeNull();
    });
});
