/**
 * Vehicle types (ADV-04): a car, a minibus taxi, two kinds of bus and two kinds of truck, each
 * with its own size and driving style. A trip's `mix` says what share of its vehicles is of each
 * type; no mix means all cars.
 *
 * THE NUMBERS ARE STARTING VALUES, NOT MEASUREMENTS. The brief (docs/handoff/08-advanced-modelling.md,
 * ADV-04) took them from Treiber and Kesting, "Traffic Flow Dynamics" (Springer 2013), ch. 11 for
 * the general shape (trucks slower, with longer headways and gentler braking) and from judgement
 * for South Africa. ADV-07 must check them against counted Cape Town traffic. Marked below:
 *
 *  - SOURCED (shape only): the idea that a truck has a longer time headway and a lower
 *    acceleration than a car.
 *  - JUDGEMENT, check in ADV-07: every taxi figure (0.9 s headway, 1.2 m minimum gap, 3.0 m/s2
 *    braking, driving 5% over the limit), the bus and truck speed caps (the 80 km/h truck cap is
 *    the rule for goods vehicles over 9 000 kg GVM, which still has to be read in the National
 *    Road Traffic Regulations), the 22 m length of a heavy truck (an interlink; a rigid heavy
 *    truck is nearer 16 m), the MOBIL figures (stored for ADV-02, nothing reads them yet).
 *  - THE CAR is the old single-vehicle model unchanged (4.5 m, T 1.2 s, s0 2 m, a 1.5, b 2.0),
 *    so a map with no mix gives the same results as before. The brief's table suggests T 1.4 and
 *    a 1.4 for cars; that would change every existing result, so it waits for ADV-07.
 *
 * Plain data and functions, no DOM: colours are named by their CSS variable and drawn by the app.
 */
import type { Rng } from './rng';

export type VehicleTypeId = 'car' | 'taxi' | 'bus' | 'articulatedBus' | 'lightTruck' | 'heavyTruck';

/** What the lane-changing model (ADV-02) will need. Stored now, not used yet. */
export interface MobilParams {
    /** Politeness: 0 is purely selfish, 1 weighs others as much as yourself. */
    p: number;
    /** m/s squared. The gain a change must beat, to stop flip-flopping. */
    deltaAth: number;
    /** m/s squared. The hardest braking a change may force on the new follower. */
    bSafe: number;
}

export interface VehicleType {
    id: VehicleTypeId;
    /** Plain sentence-case name for the screen, singular: "Minibus taxi". */
    label: string;
    /** Metres, bumper to bumper. */
    length: number;
    /** Metres. */
    width: number;
    /**
     * The desired speed before the driver's own factor is applied: the road's limit times this.
     * Taxis drive a little over the limit.
     */
    limitFactor: number;
    /** km/h. The most this type will ever want to drive, whatever the limit: Infinity for none. */
    speedCapKmh: number;
    /** s. Safe time headway. */
    T: number;
    /** m. Minimum gap. */
    s0: number;
    /** m/s squared. Maximum acceleration. */
    a: number;
    /** m/s squared. Comfortable deceleration. */
    b: number;
    mobil: MobilParams;
    /** The CSS custom property (in index.css) that holds this type's colour on the map. */
    colourVar: string;
}

const mobil = (p: number, bSafe = 4): MobilParams => ({ p, deltaAth: 0.1, bSafe });

/** Every type, in the order they are listed on screen and in exports. The first is the default. */
export const VEHICLE_TYPES: readonly VehicleType[] = [
    {
        id: 'car',
        label: 'Car',
        length: 4.5,
        width: 1.8,
        limitFactor: 1,
        speedCapKmh: Infinity,
        T: 1.2,
        s0: 2,
        a: 1.5,
        b: 2,
        mobil: mobil(0.2),
        colourVar: '--vehicle-car',
    },
    {
        id: 'taxi',
        label: 'Minibus taxi',
        length: 5.3, // a Toyota Quantum; check against the data sheet
        width: 1.95,
        limitFactor: 1.05,
        speedCapKmh: Infinity,
        T: 0.9,
        s0: 1.2,
        a: 1.8,
        b: 3,
        mobil: mobil(0),
        colourVar: '--vehicle-taxi',
    },
    {
        id: 'bus',
        label: 'Bus',
        length: 12,
        width: 2.55,
        limitFactor: 1,
        speedCapKmh: 70,
        T: 1.6,
        s0: 2.5,
        a: 1,
        b: 1.5,
        mobil: mobil(0.4, 3),
        colourVar: '--vehicle-bus',
    },
    {
        id: 'articulatedBus',
        label: 'Articulated bus',
        length: 18, // MyCiTi articulated buses; check against the City's fleet page
        width: 2.55,
        limitFactor: 1,
        speedCapKmh: 70,
        T: 1.6,
        s0: 2.5,
        a: 0.9,
        b: 1.5,
        mobil: mobil(0.4, 3),
        colourVar: '--vehicle-articulated-bus',
    },
    {
        id: 'lightTruck',
        label: 'Light truck',
        length: 9,
        width: 2.4,
        limitFactor: 1,
        speedCapKmh: 80,
        T: 1.6,
        s0: 3,
        a: 0.9,
        b: 1.5,
        mobil: mobil(0.3, 3),
        colourVar: '--vehicle-light-truck',
    },
    {
        id: 'heavyTruck',
        label: 'Heavy truck',
        length: 22, // an interlink; a rigid heavy truck is about 16 m
        width: 2.6,
        limitFactor: 1,
        speedCapKmh: 80,
        T: 1.8,
        s0: 3,
        a: 0.6,
        b: 1.3,
        mobil: mobil(0.3, 3),
        colourVar: '--vehicle-heavy-truck',
    },
];

export const VEHICLE_TYPE_IDS: readonly VehicleTypeId[] = VEHICLE_TYPES.map((t) => t.id);

const byId = new Map<string, VehicleType>(VEHICLE_TYPES.map((t) => [t.id, t]));

/** The car: what every vehicle was before types, and what a trip with no mix produces. */
export const CAR: VehicleType = VEHICLE_TYPES[0];

export function isVehicleTypeId(value: unknown): value is VehicleTypeId {
    return typeof value === 'string' && byId.has(value);
}

/** The type with this id. Throws for an id that is not in the table. */
export function vehicleType(id: VehicleTypeId): VehicleType {
    const type = byId.get(id);
    if (!type) throw new RangeError(`Unknown vehicle type "${id}"`);
    return type;
}

/**
 * Share of a trip's vehicles by type, as fractions that add up to 1. A type that is missing has
 * none. No mix at all means every vehicle is a car.
 */
export type VehicleMix = Partial<Record<VehicleTypeId, number>>;

/** Whether the mix is nothing but cars (so no random draw is needed to choose a type). */
export function isAllCars(mix: VehicleMix | undefined): boolean {
    if (!mix) return true;
    for (const id of VEHICLE_TYPE_IDS) {
        if (id !== 'car' && (mix[id] ?? 0) > 0) return false;
    }
    return true;
}

/** The "Cape Town typical" starting mix. A guess until ADV-07 replaces it with counted values. */
export const CAPE_TOWN_TYPICAL_MIX: Readonly<VehicleMix> = {
    car: 0.8,
    taxi: 0.12,
    bus: 0.01,
    lightTruck: 0.04,
    heavyTruck: 0.03,
};

/**
 * Cleans a mix read from a file or typed in: keeps only known types with a positive finite
 * share, scales the shares to add up to 1 and rounds to 4 decimals. Returns undefined for all
 * cars (nothing left, or only cars), so a trip with no real mix stores no mix.
 */
export function normaliseMix(raw: unknown): VehicleMix | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
    const source = raw as Record<string, unknown>;
    let total = 0;
    const kept: [VehicleTypeId, number][] = [];
    for (const id of VEHICLE_TYPE_IDS) {
        const share = source[id];
        if (typeof share === 'number' && Number.isFinite(share) && share > 0) {
            kept.push([id, share]);
            total += share;
        }
    }
    if (total <= 0) return undefined;
    const mix: VehicleMix = {};
    for (const [id, share] of kept) mix[id] = Math.round((share / total) * 10000) / 10000;
    return isAllCars(mix) ? undefined : mix;
}

/** The share of each type as a full list, in table order (all cars for no mix). */
function shares(mix: VehicleMix | undefined): number[] {
    if (isAllCars(mix)) return VEHICLE_TYPE_IDS.map((id) => (id === 'car' ? 1 : 0));
    return VEHICLE_TYPE_IDS.map((id) => mix?.[id] ?? 0);
}

/** True when two mixes give the same shares (a missing mix is all cars). */
export function sameMix(a: VehicleMix | undefined, b: VehicleMix | undefined): boolean {
    const x = shares(a);
    const y = shares(b);
    return x.every((share, i) => Math.abs(share - y[i]) < 1e-9);
}

/**
 * Chooses a type for one new vehicle. Draws one number from `rng`, unless the mix is all cars, in
 * which case it draws none. Types are taken in table order, so the same number always gives the
 * same type.
 */
export function pickVehicleType(mix: VehicleMix | undefined, rng: Rng): VehicleType {
    if (isAllCars(mix) || !mix) return CAR;
    let total = 0;
    for (const id of VEHICLE_TYPE_IDS) total += mix[id] ?? 0;
    let point = rng.next() * total;
    for (const type of VEHICLE_TYPES) {
        const share = mix[type.id] ?? 0;
        if (share <= 0) continue;
        if (point < share) return type;
        point -= share;
    }
    return CAR; // only reached through rounding at the very top of the range
}

/**
 * The desired speed in m/s of a vehicle of this type on a road with this limit, for a driver with
 * this speed factor: the limit times the type's factor times the driver's, but never above the
 * type's own cap (a loaded truck does not do 100 because the driver is in a hurry).
 */
export function desiredSpeed(type: VehicleType, limitKmh: number, driverFactor: number): number {
    const free = (limitKmh / 3.6) * type.limitFactor * driverFactor;
    return Math.min(free, type.speedCapKmh / 3.6);
}
