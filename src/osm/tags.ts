/**
 * Reading OpenStreetMap tags: which ways to use, which way they run, how fast, how many lanes.
 * Pure functions (docs/design/osm-import.md sections 7.2 to 7.5).
 */
import { LIMITS } from '../sim';
import { DROPPED_SERVICE, HIGHWAY_CLASSES, LANES, MAJOR_CLASSES, SPEED } from './config';
import type { HighwayClass } from './config';

export type Tags = Record<string, string>;

export type WayVerdict =
    'use' | 'wrongClass' | 'area' | 'serviceKind' | 'busOnly' | 'private' | 'noAccess';

const isClass = (v: string | undefined): v is HighwayClass => HIGHWAY_CLASSES.some((c) => c === v);

/** The road class of a way, or null when it is not one of the classes the importer knows. */
export function highwayClass(tags: Tags): HighwayClass | null {
    return isClass(tags.highway) ? tags.highway : null;
}

/** Whether a way is used for cars, and if not, the first reason why not. */
export function wayVerdict(tags: Tags, classes: HighwayClass[]): WayVerdict {
    const highway = highwayClass(tags);
    if (!highway || !classes.includes(highway)) return 'wrongClass';
    if (tags.area === 'yes') return 'area';
    if (highway === 'service' && DROPPED_SERVICE.includes(tags.service ?? '')) return 'serviceKind';
    const cars = [tags.access, tags.motor_vehicle, tags.motorcar];
    const closed = cars.some((v) => v === 'no' || v === 'private');
    const bus = [tags.bus, tags.psv].some((v) => v === 'yes' || v === 'designated');
    if (closed && bus) return 'busOnly';
    if (cars.some((v) => v === 'private')) return 'private';
    if (cars.some((v) => v === 'no')) return 'noAccess';
    return 'use';
}

export type DirectionWarning = 'reversible' | 'roundaboutTwoWay' | 'unknownOneway';

/** Which way a way may be driven, as the order of its nodes. */
export function parseDirection(tags: Tags): {
    dir: 'forward' | 'backward' | 'both';
    warn: DirectionWarning | null;
} {
    const roundabout = tags.junction === 'roundabout' || tags.junction === 'circular';
    const oneway = tags.oneway?.trim().toLowerCase();
    let warn: DirectionWarning | null = null;
    if (oneway !== undefined) {
        if (['yes', 'true', '1'].includes(oneway)) return { dir: 'forward', warn };
        if (['-1', 'reverse'].includes(oneway)) return { dir: 'backward', warn };
        if (['reversible', 'alternating'].includes(oneway))
            return { dir: 'both', warn: 'reversible' };
        if (['no', 'false', '0'].includes(oneway)) {
            return { dir: 'both', warn: roundabout ? 'roundaboutTwoWay' : null };
        }
        warn = 'unknownOneway';
    }
    if (roundabout) return { dir: 'forward', warn };
    if (tags.highway === 'motorway' || tags.highway === 'motorway_link') {
        return { dir: 'forward', warn };
    }
    return { dir: 'both', warn };
}

/** Speed in km/h from a maxspeed tag value (the lowest of several), or null when unusable. */
export function parseMaxspeed(raw: string | undefined): number | null {
    if (raw === undefined) return null;
    let best: number | null = null;
    for (const part of raw.split(';')) {
        const text = part.trim().toLowerCase();
        let value: number | null = null;
        let m =
            /^(\d+(?:\.\d+)?)$/.exec(text) ?? /^(\d+(?:\.\d+)?)\s*(?:km\/h|kmh|kph)$/.exec(text);
        if (m) value = Math.round(Number(m[1]));
        else if ((m = /^(\d+(?:\.\d+)?)\s*mph$/.exec(text))) {
            value = Math.round(Number(m[1]) * SPEED.mphToKmh);
        } else if (Object.prototype.hasOwnProperty.call(SPEED.zones, text)) {
            value = SPEED.zones[text];
        }
        if (value !== null && value > 0 && (best === null || value < best)) best = value;
    }
    return best;
}

export interface SpeedResult {
    speed: number;
    source: 'tag' | 'default';
    /** The tagged value that was ignored as implausible (a major road tagged below 30 km/h). */
    suspect: number | null;
    clamped: boolean;
}

/** The speed limit for one direction of travel. `suffix` is 'forward' or 'backward'. */
export function speedFor(
    tags: Tags,
    highway: HighwayClass,
    suffix: 'forward' | 'backward',
    area: 'urban' | 'rural'
): SpeedResult {
    const tagged =
        parseMaxspeed(tags[`maxspeed:${suffix}`]) ??
        parseMaxspeed(tags.maxspeed) ??
        parseMaxspeed(tags['source:maxspeed']) ??
        parseMaxspeed(tags['maxspeed:type']);
    let suspect: number | null = null;
    let speed: number;
    let source: 'tag' | 'default';
    if (tagged !== null && tagged < SPEED.suspectBelow && MAJOR_CLASSES.includes(highway)) {
        suspect = tagged;
    }
    if (tagged !== null && suspect === null) {
        speed = tagged;
        source = 'tag';
    } else {
        source = 'default';
        if (highway === 'motorway' || highway === 'motorway_link') speed = SPEED.motorway;
        else if (highway === 'service' || highway === 'living_street') speed = SPEED.slow;
        else speed = area === 'rural' ? SPEED.rural : SPEED.urban;
    }
    const clampedSpeed = Math.min(LIMITS.speedLimit.max, Math.max(LIMITS.speedLimit.min, speed));
    return { speed: clampedSpeed, source, suspect, clamped: clampedSpeed !== speed };
}

const clampLanes = (n: number): number => Math.min(LANES.max, Math.max(LANES.min, n));
const parseLaneCount = (v: string | undefined): number | undefined =>
    v !== undefined && /^\d+$/.test(v.trim()) && Number(v) > 0 ? Number(v) : undefined;

/**
 * Lanes for one direction. A one-way way's `lanes` is for its one direction. On a two-way way,
 * `lanes:<suffix>` wins, else the total is shared (forward gets the extra lane). Untagged: undefined.
 */
export function lanesFor(
    tags: Tags,
    dir: 'forward' | 'backward' | 'both',
    suffix: 'forward' | 'backward'
): { lanes: number | undefined; oddSplit: boolean } {
    if (dir !== 'both') {
        const n = parseLaneCount(tags.lanes) ?? parseLaneCount(tags[`lanes:${suffix}`]);
        return { lanes: n === undefined ? undefined : clampLanes(n), oddSplit: false };
    }
    const own = parseLaneCount(tags[`lanes:${suffix}`]);
    if (own !== undefined) return { lanes: clampLanes(own), oddSplit: false };
    const total = parseLaneCount(tags.lanes);
    if (total === undefined) return { lanes: undefined, oddSplit: false };
    if (total === 1) return { lanes: 1, oddSplit: false };
    const share = suffix === 'forward' ? Math.ceil(total / 2) : Math.floor(total / 2);
    return { lanes: clampLanes(share), oddSplit: total % 2 === 1 };
}

/** The raw turn:lanes text for one direction, or undefined. */
export function turnLanesFor(
    tags: Tags,
    dir: 'forward' | 'backward' | 'both',
    suffix: 'forward' | 'backward'
): string | undefined {
    const text =
        dir === 'both'
            ? tags[`turn:lanes:${suffix}`]
            : (tags['turn:lanes'] ?? tags[`turn:lanes:${suffix}`]);
    return text === undefined || text === '' ? undefined : text;
}

/** The name of a road: its name tag, else its ref, else null. */
export function roadName(tags: Tags): string | null {
    const name = tags.name ?? tags.ref;
    return name === undefined || name.trim() === '' ? null : name;
}
