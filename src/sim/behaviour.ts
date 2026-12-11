/**
 * Driver behaviour that calibration may change (ADV-07). Four values, each with the default the
 * simulation has always used, so a map that carries none runs exactly as before:
 *
 *  - `carT`: the car's safe time headway (IDM `T`, s). Sets how closely cars follow, and so the
 *    discharge rate of a queue and the capacity of a lane.
 *  - `carA`: the car's maximum acceleration (IDM `a`, m/s squared). Sets how quickly a queue gets
 *    going and so, with the reaction time, the start-up lost time.
 *  - `speedFactorMean`: the mean of each driver's desired-speed factor (CORE-14): 1 drives at the
 *    limit on average. Sets free-flow travel times.
 *  - `startReactionTime`: how long a stopped driver waits before moving off when the way clears
 *    (s, a multiple of the 0.1 s step). This model's equivalent of start-up lost time: with the
 *    defaults a queue loses about 2 to 2.5 s at the start of green.
 *
 * Only cars change: the other vehicle types keep their own figures (vehicleTypes.ts). The map file
 * carries the values as `behaviour` (version 13) and a scenario may override them. Pure data.
 */
import { DEFAULT_PARAMS } from './params';
import { CAR } from './vehicleTypes';
import type { VehicleType } from './vehicleTypes';

export interface Behaviour {
    carT: number;
    carA: number;
    speedFactorMean: number;
    startReactionTime: number;
}

export type BehaviourKey = keyof Behaviour;

export const BEHAVIOUR_KEYS: readonly BehaviourKey[] = [
    'carT',
    'carA',
    'speedFactorMean',
    'startReactionTime',
];

/** The values the simulation uses when a map carries none. */
export const DEFAULT_BEHAVIOUR: Readonly<Behaviour> = {
    carT: CAR.T,
    carA: CAR.a,
    speedFactorMean: DEFAULT_PARAMS.driver.speedFactorMean,
    startReactionTime: DEFAULT_PARAMS.signal.startReactionTime,
};

/** What a file or a scenario may hold: anything outside is clamped (file) or dropped (scenario). */
export const BEHAVIOUR_LIMITS: Readonly<Record<BehaviourKey, { min: number; max: number }>> = {
    carT: { min: 0.5, max: 3 },
    carA: { min: 0.5, max: 3 },
    speedFactorMean: { min: 0.8, max: 1.2 },
    startReactionTime: { min: 0, max: 1.5 },
};

/** Plain names and units, for the screen and exports. */
export const BEHAVIOUR_LABELS: Readonly<Record<BehaviourKey, { label: string; unit: string }>> = {
    carT: { label: 'Car time headway', unit: 's' },
    carA: { label: 'Car acceleration', unit: 'm/s²' },
    speedFactorMean: { label: 'Speed factor (mean)', unit: '' },
    startReactionTime: { label: 'Start-up reaction time', unit: 's' },
};

/** Rounds a value the way it is stored: 3 decimals, and the reaction time to the 0.1 s step. */
export function roundBehaviourValue(key: BehaviourKey, value: number): number {
    if (key === 'startReactionTime') return Math.round(value * 10) / 10;
    return Math.round(value * 1000) / 1000;
}

export function sameBehaviour(a: Behaviour | null, b: Behaviour | null): boolean {
    const x = a ?? DEFAULT_BEHAVIOUR;
    const y = b ?? DEFAULT_BEHAVIOUR;
    return BEHAVIOUR_KEYS.every((k) => x[k] === y[k]);
}

export function isDefaultBehaviour(b: Behaviour | null): boolean {
    return sameBehaviour(b, null);
}

export function cloneBehaviour(b: Behaviour): Behaviour {
    return {
        carT: b.carT,
        carA: b.carA,
        speedFactorMean: b.speedFactorMean,
        startReactionTime: b.startReactionTime,
    };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads behaviour from a file. A missing value takes its default; a value out of range is clamped
 * and an unreadable one takes its default, each with a warning. Returns null when the result is the
 * default (so such a map writes no field) or when there is nothing to read.
 */
export function readBehaviour(raw: unknown, warnings: string[]): Behaviour | null {
    if (raw === undefined || raw === null) return null;
    if (!isObject(raw)) {
        warnings.push('The saved driver behaviour could not be read, so the defaults are used.');
        return null;
    }
    const out = cloneBehaviour(DEFAULT_BEHAVIOUR);
    for (const key of BEHAVIOUR_KEYS) {
        const value = raw[key];
        if (value === undefined) continue;
        const { label } = BEHAVIOUR_LABELS[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            warnings.push(
                `The saved ${label.toLowerCase()} could not be read, so the default is used.`
            );
            continue;
        }
        const { min, max } = BEHAVIOUR_LIMITS[key];
        const clamped = roundBehaviourValue(key, Math.min(max, Math.max(min, value)));
        if (clamped !== value) {
            warnings.push(
                `The saved ${label.toLowerCase()} was outside ${min} to ${max} or too precise, so it was set to ${clamped}.`
            );
        }
        out[key] = clamped;
    }
    return isDefaultBehaviour(out) ? null : out;
}

/** Strict check for a scenario override: every value present, in range and stored precision. */
export function isValidBehaviour(raw: unknown): raw is Behaviour {
    if (!isObject(raw)) return false;
    return BEHAVIOUR_KEYS.every((key) => {
        const v = raw[key];
        const { min, max } = BEHAVIOUR_LIMITS[key];
        return (
            typeof v === 'number' &&
            Number.isFinite(v) &&
            v >= min &&
            v <= max &&
            roundBehaviourValue(key, v) === v
        );
    });
}

/**
 * The car type with this behaviour's headway and acceleration. The table's own car object when
 * they are the defaults, so a default run uses exactly the same object as before.
 */
export function carTypeFor(b: Behaviour | null): VehicleType {
    if (!b || (b.carT === CAR.T && b.carA === CAR.a)) return CAR;
    return { ...CAR, T: b.carT, a: b.carA };
}

/** One value in words with its unit: "1.4 s", "1.05". */
export function behaviourValueText(key: BehaviourKey, value: number): string {
    const { unit } = BEHAVIOUR_LABELS[key];
    const digits = key === 'startReactionTime' ? 1 : 2;
    const text = value.toFixed(digits);
    return unit ? `${text} ${unit}` : text;
}

/** The values in words: "car time headway 1.40 s, car acceleration 1.50 m/s², ...". */
export function behaviourText(b: Behaviour | null): string {
    const v = b ?? DEFAULT_BEHAVIOUR;
    return BEHAVIOUR_KEYS.map(
        (k) => `${BEHAVIOUR_LABELS[k].label.toLowerCase()} ${behaviourValueText(k, v[k])}`
    ).join(', ');
}
