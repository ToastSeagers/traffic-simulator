import type { Vehicle } from './vehicle';

/**
 * Intelligent Driver Model (IDM) acceleration.
 * @param vehicle The follower: its speed (m/s) and its IDM parameters v0, s0, T, a and b.
 * @param distanceToLeader Bumper-to-bumper gap to the leader, in metres (`Infinity` for none).
 * @param leaderSpeed Speed of the leader, in m/s.
 * @returns Acceleration in m/s^2, never harder than emergency braking at twice `vehicle.b`.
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
    let accel = a * (1 - Math.pow(v / v0, 4) - Math.pow(s_star / distanceToLeader, 2));

    // Cap acceleration/deceleration
    if (accel < -b * 2) accel = -b * 2; // Emergency braking

    return accel;
}
