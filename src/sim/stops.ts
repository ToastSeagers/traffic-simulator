/**
 * Minibus taxi and bus stops (ADV-05; design docs/design/lanes.md section 14). A stop is a place on
 * a road where a taxi or a bus may pull up for passengers. This file holds the data (what is saved
 * on a road), reading and cleaning it, and the small pure helpers the physics uses. The behaviour
 * itself is in physics.ts. Pure, no DOM.
 *
 * THE DEFAULTS ARE GUESSES (see `DEFAULT_PARAMS.stops`): ADV-07 tunes them.
 */
import type { Edge } from './graph';
import { DEFAULT_PARAMS } from './params';
import type { Rng } from './rng';
import type { Vehicle } from './vehicle';

export type StopKind = 'taxi' | 'bus';

export const STOP_KINDS: readonly StopKind[] = ['taxi', 'bus'];

export function isStopKind(v: unknown): v is StopKind {
    return v === 'taxi' || v === 'bus';
}

/** A stop on one direction of a road, as saved in the map file (version 14). */
export interface RoadStop {
    /** Metres along the road (from its start) where the front of a stopped vehicle rests. */
    s: number;
    kind: StopKind;
    /** s. The mean time a vehicle stays; each stop draws its own around it (see `dwellSeconds`). */
    dwellMean: number;
    /** True: the vehicle leaves the lane and stops beside it, in the kerb margin. False: it stops in the kerb lane. */
    bay: boolean;
    /**
     * Chance a vehicle that passes it stops there, 0 to 1. Absent means the default for the kind
     * (`pStopTaxi`, `pStopBus`).
     */
    pStop?: number;
    /** A name to show, kept from OpenStreetMap by the import (OSM-08). Never read by the simulation. At most `MAX_STOP_NAME` characters. */
    name?: string;
}

/** The figures the stop behaviour reads. An engine has its own copy, so a test can change it. */
export interface StopSettings {
    pStopTaxi: number;
    pStopBus: number;
    hailRatePerKm: number;
    dwellMeanTaxi: number;
    dwellMeanBus: number;
    /** True: a taxi that is about to turn left may stop in the last metres before the line. Off by default (brief). */
    junctionMouth: boolean;
}

export function defaultStopSettings(): StopSettings {
    const p = DEFAULT_PARAMS.stops;
    return {
        pStopTaxi: p.pStopTaxi,
        pStopBus: p.pStopBus,
        hailRatePerKm: p.hailRatePerKm,
        dwellMeanTaxi: p.dwellMeanTaxi,
        dwellMeanBus: p.dwellMeanBus,
        junctionMouth: false,
    };
}

/** Lanes. How far a vehicle in a bay sits from the centre of the kerb lane, towards the kerb (drawn only). */
export const BAY_OFFSET_LANES = DEFAULT_PARAMS.stops.bayOffsetLanes;

/** The chance a vehicle stops at a stop of each kind when the stop has no chance of its own. */
export const DEFAULT_STOP_CHANCE: Record<StopKind, number> = {
    taxi: DEFAULT_PARAMS.stops.pStopTaxi,
    bus: DEFAULT_PARAMS.stops.pStopBus,
};

/** The smallest gap between two stops on one road, in metres (the editor refuses closer ones; the import merges them). */
export const MIN_STOP_GAP = 8;

/** The longest stop name kept. */
export const MAX_STOP_NAME = 80;

/** Most stops on one road: a sanity limit for files and the editor. */
export const MAX_STOPS_PER_ROAD = 40;

/** s. The shortest and longest mean dwell a stop may have. */
export const DWELL_LIMITS = { min: 5, max: 300 } as const;

/** The mean dwell a new stop of this kind starts with. */
export function defaultDwellMean(kind: StopKind): number {
    return kind === 'bus' ? DEFAULT_PARAMS.stops.dwellMeanBus : DEFAULT_PARAMS.stops.dwellMeanTaxi;
}

/** The stops of a road in order along it. Does not change the list given. */
export function sortedStops(list: readonly RoadStop[]): RoadStop[] {
    return [...list].sort((a, b) => a.s - b.s);
}

export function cloneStops(list: readonly RoadStop[]): RoadStop[] {
    return list.map((x) => ({ ...x }));
}

/** The stops as text, so two lists with the same stops compare equal. */
export function stopsKey(list: readonly RoadStop[] | undefined): string {
    if (list === undefined || list.length === 0) return '';
    return JSON.stringify(
        sortedStops(list).map((x) => [
            Math.round(x.s * 100) / 100,
            x.kind,
            x.dwellMean,
            x.bay,
            x.pStop ?? null,
        ])
    );
}

/** Where on a road of `length` metres a stop may be: clear of the start and of the junction. */
export function stopRange(length: number): { min: number; max: number } | null {
    const { minFromStart, minFromLine } = DEFAULT_PARAMS.stops;
    const max = length - minFromLine;
    return max >= minFromStart ? { min: minFromStart, max } : null;
}

/** `s` moved into the range of a road of `length` metres, or null when the road is too short for any stop. */
export function clampStopPosition(s: number, length: number): number | null {
    const range = stopRange(length);
    if (range === null) return null;
    return Math.min(range.max, Math.max(range.min, s));
}

/** Reads a stop from a file. Null when it cannot be read. */
function readStop(raw: unknown): RoadStop | null {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.s !== 'number' || !Number.isFinite(r.s) || r.s < 0 || r.s > 1e6) return null;
    if (!isStopKind(r.kind)) return null;
    const dwell =
        typeof r.dwellMean === 'number' && Number.isFinite(r.dwellMean) ? r.dwellMean : null;
    const stop: RoadStop = {
        s: Math.round(r.s * 100) / 100,
        kind: r.kind,
        dwellMean:
            dwell === null
                ? defaultDwellMean(r.kind)
                : Math.min(DWELL_LIMITS.max, Math.max(DWELL_LIMITS.min, dwell)),
        bay: r.bay === true,
    };
    if (typeof r.pStop === 'number' && Number.isFinite(r.pStop)) {
        stop.pStop = Math.min(1, Math.max(0, r.pStop));
    }
    if (typeof r.name === 'string' && r.name.trim() !== '') {
        stop.name = r.name.trim().slice(0, MAX_STOP_NAME);
    }
    return stop;
}

/**
 * Reads the list of stops of one road from a file or a scenario: the readable ones, in order along
 * the road, and how many entries were dropped. Not a list at all drops everything.
 */
export function readStopList(raw: unknown): { stops: RoadStop[]; dropped: number } {
    if (!Array.isArray(raw))
        return { stops: [], dropped: raw === undefined || raw === null ? 0 : 1 };
    const stops: RoadStop[] = [];
    let dropped = 0;
    for (const item of raw as unknown[]) {
        const stop = readStop(item);
        if (stop !== null && stops.length < MAX_STOPS_PER_ROAD) stops.push(stop);
        else dropped++;
    }
    return { stops: sortedStops(stops), dropped };
}

/** Whether taxis hail on this road: every road but a motorway (brief). */
export function isTaxiRoute(edge: Edge): boolean {
    return edge.highway !== 'motorway' && edge.highway !== 'motorway_link';
}

/** What a vehicle stops for, by its type: null for the vehicles that never stop. */
export function stopKindOfType(id: string): StopKind | null {
    if (id === 'taxi') return 'taxi';
    if (id === 'bus' || id === 'articulatedBus') return 'bus';
    return null;
}

/** Where a vehicle is in a stop. */
export type StopPhase = 'approach' | 'dwell' | 'rejoin';

/** The stop a vehicle is approaching, standing at, or (in a bay) waiting to leave. */
export interface StopState {
    phase: StopPhase;
    /** The road it is on. */
    edge: Edge;
    /** m. Where its front is to rest. */
    s: number;
    bay: boolean;
    /** False: a marked stop. True: a hail (anywhere on a taxi route). */
    hail: boolean;
    /** s. The dwell this stop will have, drawn when it stops. */
    dwell: number;
    /** Sim seconds when the dwell ends. */
    until: number;
    mean: number;
}

/** True while this vehicle stands in its lane at a stop: followers queue behind it. */
export function isDwelling(v: Vehicle): boolean {
    const stop = v.stop;
    return stop !== null && stop.phase === 'dwell' && !stop.bay;
}

/** s. The time a vehicle stays: max(dwellMin, N(mean, dwellSdFraction x mean)) (brief). */
export function dwellSeconds(rng: Rng, mean: number): number {
    const { dwellMin, dwellSdFraction } = DEFAULT_PARAMS.stops;
    return Math.max(dwellMin, rng.normal(mean, dwellSdFraction * mean));
}

/** m. How far a vehicle at `speed` needs to stop at its comfortable braking `b`. */
export function brakingDistance(speed: number, b: number): number {
    return (speed * speed) / (2 * b);
}
