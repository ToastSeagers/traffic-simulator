import {
    bearingRadians,
    controlPointDistance,
    edgeEndHeading,
    edgeStartHeading,
    getDistanceInMetres,
    positionAlongEdge,
} from './geometry';
import type { Edge } from './graph';
import { DEFAULT_PARAMS } from './params';
import type { Rng } from './rng';

/**
 * Turn and curve speeds (CORE-14). A driver does not take a right-angle turn at the limit: the
 * speed it can hold round a bend is set by how sharp the bend is. This file works out those
 * speeds from the road geometry; `PhysicsEngine` turns them into braking that starts a braking
 * distance before the bend.
 */

const DEG = Math.PI / 180;

/** Absolute heading change from `a` to `b` (radians anticlockwise from east), in degrees, 0 to 180. */
function headingChangeDegrees(a: number, b: number): number {
    let delta = b - a;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    return Math.abs(delta) / DEG;
}

/**
 * m/s. The speed a vehicle can take a turn through, from how far the heading changes. Straight on
 * (within `throughAngleDegrees`) has no limit (Infinity). Between the points of
 * `DEFAULT_PARAMS.turn.speeds` it is interpolated in a straight line.
 * @param degrees Heading change, 0 to 180.
 */
export function turnSpeedForAngle(degrees: number): number {
    if (degrees <= DEFAULT_PARAMS.routing.throughAngleDegrees) return Infinity;
    const table = DEFAULT_PARAMS.turn.speeds;
    if (degrees <= table[0][0]) return table[0][1] / 3.6;
    for (let i = 1; i < table.length; i++) {
        const [a1, v1] = table[i];
        const [a0, v0] = table[i - 1];
        if (degrees <= a1) return (v0 + ((v1 - v0) * (degrees - a0)) / (a1 - a0)) / 3.6;
    }
    return table[table.length - 1][1] / 3.6;
}

/**
 * m/s. The speed limit set by turning from road `e` onto road `f`, which starts where `e` ends.
 * Going straight back to the node `e` came from is a U-turn (180 degrees). Infinity for none.
 */
export function turnSpeed(e: Edge, f: Edge): number {
    if (f.endNode === e.startNode) return turnSpeedForAngle(180);
    return turnSpeedForAngle(headingChangeDegrees(edgeEndHeading(e), edgeStartHeading(f)));
}

/** A tight bend inside one road: how far along it (m) and the speed round it (m/s). */
export interface CurveLimit {
    s: number;
    speed: number;
}

/** Radius in metres of the circle through three ground points (Infinity when they are in line). */
function circumradius(
    a: { lat: number; lng: number },
    b: { lat: number; lng: number },
    c: { lat: number; lng: number }
): number {
    const ab = getDistanceInMetres(a.lat, a.lng, b.lat, b.lng);
    const bc = getDistanceInMetres(b.lat, b.lng, c.lat, c.lng);
    const ca = getDistanceInMetres(c.lat, c.lng, a.lat, a.lng);
    // Twice the triangle's area, from the chord lengths (Heron), so no coordinate frame is needed.
    const s = (ab + bc + ca) / 2;
    const area = Math.sqrt(Math.max(0, s * (s - ab) * (s - bc) * (s - ca)));
    return area === 0 ? Infinity : (ab * bc * ca) / (4 * area);
}

/**
 * The bends in a road's own bend points that need slowing for. The road is the smooth curve
 * through its bend points (UX-15), so the radius is read off that curve: the circle through the
 * road at the bend point and half the shorter neighbouring segment either side of it (where the
 * old fitted arc began and ended). The speed is `sqrt(maxLateralAccel * radius)`, never
 * below `minSpeed`. A bend point is left out when the two segments either side of it turn by less
 * than `minCurveAngleDegrees` (as drawn, a gentle bend), or when the vehicle can take it at the limit.
 */
export function curveLimits(edge: Edge): CurveLimit[] {
    const { maxLateralAccel, minCurveAngleDegrees, speeds } = DEFAULT_PARAMS.turn;
    const minSpeed = speeds[speeds.length - 1][1] / 3.6;
    const limit = edge.speedLimit / 3.6;
    const points = [edge.startNode, ...edge.controlPoints, edge.endNode];
    const found: CurveLimit[] = [];
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i - 1];
        const q = points[i];
        const r = points[i + 1];
        const degrees = headingChangeDegrees(
            bearingRadians(p.lat, p.lng, q.lat, q.lng),
            bearingRadians(q.lat, q.lng, r.lat, r.lng)
        );
        if (degrees < minCurveAngleDegrees) continue;
        const s = controlPointDistance(edge, i);
        const before = s - controlPointDistance(edge, i - 1);
        const after = controlPointDistance(edge, i + 1) - s;
        const reach = Math.min(before, after) / 2;
        const radius =
            reach > 0
                ? circumradius(
                      positionAlongEdge(edge, s - reach),
                      positionAlongEdge(edge, s),
                      positionAlongEdge(edge, s + reach)
                  )
                : 0;
        const speed = Math.max(minSpeed, Math.sqrt(maxLateralAccel * radius));
        if (speed < limit) found.push({ s, speed });
    }
    return found;
}

/**
 * Remembers turn and curve speeds by road, so a step does not redo the trigonometry for every
 * vehicle. The engine empties it whenever the map changes.
 */
export class TurnLimits {
    private readonly turns = new Map<string, Map<string, number>>();
    private readonly curves = new Map<string, CurveLimit[]>();
    /** Goes up every time the memory is emptied, so something that keeps an answer can tell it is out of date. */
    epoch = 0;

    clear(): void {
        this.turns.clear();
        this.curves.clear();
        this.epoch++;
    }

    /** `turnSpeed(e, f)`, remembered. */
    turn(e: Edge, f: Edge): number {
        let row = this.turns.get(e.id);
        if (!row) {
            row = new Map();
            this.turns.set(e.id, row);
        }
        let speed = row.get(f.id);
        if (speed === undefined) {
            speed = turnSpeed(e, f);
            row.set(f.id, speed);
        }
        return speed;
    }

    /** `curveLimits(edge)`, remembered. */
    curve(edge: Edge): CurveLimit[] {
        let list = this.curves.get(edge.id);
        if (!list) {
            list = curveLimits(edge);
            this.curves.set(edge.id, list);
        }
        return list;
    }
}

/**
 * The acceleration that keeps a vehicle at or under a speed limit `limitSpeed` at a point
 * `distance` ahead (CORE-14). The limit does not bite until the vehicle is a comfortable braking
 * distance away: its allowed speed at a distance `d` is `sqrt(limitSpeed^2 + 2 * b * d)`, taken at
 * the position it will have after this step. Past that point it brakes at about `b` and arrives at
 * `limitSpeed`. Before it, the vehicle may still accelerate, but not beyond the allowed speed.
 * @param speed Speed now, m/s.
 * @param distance Metres to the point.
 * @param limitSpeed m/s allowed at the point.
 * @param b Comfortable deceleration, m/s squared.
 * @param dt Step, seconds.
 * @returns The most acceleration the limit allows, in m/s squared (Infinity when it does not bind).
 */
export function accelerationUnderLimit(
    speed: number,
    distance: number,
    limitSpeed: number,
    b: number,
    dt: number
): number {
    if (!Number.isFinite(limitSpeed)) return Infinity;
    // Judge the speed against where the vehicle will be after this step, not where it is now:
    // otherwise it reaches the point a little over the limit and corrects in one hard step.
    const after = Math.max(distance - speed * dt, 0);
    const allowed = Math.sqrt(limitSpeed * limitSpeed + 2 * b * after);
    return (allowed - speed) / dt;
}

/**
 * A driver's desired-speed factor (CORE-14): normal with the mean and spread in
 * `DEFAULT_PARAMS.driver`, clamped. Draws exactly two numbers from the stream. `mean` is the
 * calibrated mean (ADV-07, behaviour.ts); the default is the table's.
 */
export function sampleSpeedFactor(
    rng: Rng,
    mean: number = DEFAULT_PARAMS.driver.speedFactorMean
): number {
    const { speedFactorSd, speedFactorMin, speedFactorMax } = DEFAULT_PARAMS.driver;
    const f = rng.normal(mean, speedFactorSd);
    return Math.min(speedFactorMax, Math.max(speedFactorMin, f));
}
