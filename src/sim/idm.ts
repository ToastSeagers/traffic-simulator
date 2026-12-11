import { DEFAULT_PARAMS } from './params';
import type { Vehicle } from './vehicle';

/**
 * Intelligent Driver Model (IDM) acceleration.
 * @param vehicle The follower: its speed (m/s) and its IDM parameters v0, s0, T, a and b.
 * @param distanceToLeader Bumper-to-bumper gap to the leader, in metres (`Infinity` for none).
 * @param leaderSpeed Speed of the leader, in m/s.
 * @returns Acceleration in m/s^2, never harder than `DEFAULT_PARAMS.vehicle.maxDecel` (emergency braking).
 */
export function calculateIDM(
    vehicle: Vehicle,
    distanceToLeader: number,
    leaderSpeed: number
): number {
    // Intelligent Driver Model (IDM) equation
    const v = vehicle.speed;
    const v0 = vehicle.v0; // Desired speed
    const s0 = vehicle.s0; // Minimum gap
    const T = vehicle.T; // Safe time headway
    const a = vehicle.a; // Max acceleration
    const b = vehicle.b; // Comfortable deceleration
    const deltaV = v - leaderSpeed;

    // Desired dynamic gap
    const s_star = s0 + Math.max(0, v * T + (v * deltaV) / (2 * Math.sqrt(a * b)));

    // Acceleration
    // `r * r` is exactly `Math.pow(r, 2)` (V8 returns the product), and much faster. The fourth
    // power stays `Math.pow`: `(x * x) * (x * x)` differs from it in the last bit about half the
    // time, and any change in the last bit changes seeded results.
    const ratio = s_star / distanceToLeader;
    let accel = a * (1 - Math.pow(v / v0, 4) - ratio * ratio);

    // Cap deceleration at emergency braking
    const maxDecel = DEFAULT_PARAMS.vehicle.maxDecel;
    if (accel < -maxDecel) accel = -maxDecel;

    return accel;
}

/** What `equilibriumGap` needs of a driver. */
export interface FollowingParams {
    s0: number;
    T: number;
    v0: number;
}

/**
 * The gap an IDM driver settles at when following at a steady speed `v` (m/s):
 * (s0 + v * T) / sqrt(1 - (v / v0)^4). Infinity at or above the desired speed.
 */
export function equilibriumGap(v: number, { s0, T, v0 }: FollowingParams): number {
    if (v >= v0) return Infinity;
    return (s0 + v * T) / Math.sqrt(1 - Math.pow(v / v0, 4));
}

/**
 * The steady speed (m/s) at which an IDM driver would keep a gap of `gap` metres: the inverse of
 * `equilibriumGap`, found by bisection. 0 when the gap is no more than s0, `v0` when it is huge.
 */
export function equilibriumSpeedForGap(gap: number, p: FollowingParams): number {
    if (gap <= p.s0) return 0;
    if (!Number.isFinite(gap)) return p.v0;
    let lo = 0;
    let hi = p.v0;
    for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (equilibriumGap(mid, p) < gap) lo = mid;
        else hi = mid;
    }
    return lo;
}
