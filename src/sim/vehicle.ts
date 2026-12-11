import type { Edge } from './graph';
import type { CurveLimit } from './turns';
import { CAR, desiredSpeed } from './vehicleTypes';
import type { VehicleType } from './vehicleTypes';

export class Vehicle {
    /**
     * Whole number, unique in a run: the engine gives it when the vehicle joins a road (counting
     * from 1, in order). Used to break ties the same way every time (CORE-06). 0 until then.
     */
    id = 0;
    edge: Edge;
    /** Metres along the current edge. */
    progress: number;
    /** m/s */
    speed: number;
    /** m/s^2 */
    acceleration: number;
    /** What kind of vehicle it is (ADV-04). Sets its size and the driving figures below at creation. */
    readonly type: VehicleType;
    /** Length in metres, bumper to bumper. Every gap is measured with the leader's own length. */
    length: number;
    /** Width in metres. Drawn, not used by the physics. */
    width: number;

    // IDM parameters
    /**
     * Desired speed, m/s: the limit of the current road times the type's factor and `speedFactor`,
     * never above the type's own cap (`desiredSpeed`).
     */
    v0: number;
    /** This driver's desired speed as a fraction of the limit (CORE-14). 1 unless set. */
    speedFactor = 1;
    /** Minimum gap, m. */
    s0: number;
    /** Safe time headway, s. */
    T: number;
    /** Max acceleration, m/s^2. */
    a: number;
    /** Comfortable deceleration, m/s^2. */
    b: number;

    /**
     * The lane it drives in on its current road (ADV-01), 0 = the kerb lane. Chosen when it enters
     * the network and carried on at each junction (lanes.ts); nothing changes it along a road yet.
     */
    lane = 0;
    /** The vehicle just ahead in the same lane, or null when it is the front-most (CORE-05). */
    ahead: Vehicle | null = null;
    /** The vehicle just behind in the same lane, or null when it is the last (CORE-05). */
    behind: Vehicle | null = null;

    /** The roads it will drive, by id, from where it entered to its destination (CORE-04). */
    route: string[] = [];
    /** Where on `route` the vehicle is now: `route[routeIndex]` is its current road. */
    routeIndex = 0;

    /** When the vehicle entered the network, in the same milliseconds as `PhysicsEngine.update`'s `nowMs`. */
    spawnTime: number;
    markedForDespawn: boolean;
    /** True when it was removed without arriving (its route no longer exists). */
    abandoned = false;

    /**
     * What the driver decided on seeing amber (CORE-09): 'stop' or 'go', made once and kept until
     * the vehicle crosses the line or the light turns green. Null when there is nothing to decide.
     */
    amberDecision: 'stop' | 'go' | null = null;
    /**
     * True once the vehicle has been allowed into the junction ahead and can no longer stop before
     * its line (CORE-06): from then on it is never refused. Cleared when it takes the next road.
     */
    committed = false;
    /**
     * At an all-way stop (CORE-07): sim seconds when the vehicle began to hold at the line (speed
     * under 0.3 m/s, within 1 m of it), or null when it is not holding.
     */
    stopHoldStart: number | null = null;
    /**
     * At a signal (CORE-08): sim seconds until which this vehicle may clear the junction on amber
     * and all-red, a right turner that was waiting at the line when the green ended. 0 for none.
     */
    clearingUntil = 0;
    /** True while stopped and holding; the next time it wants to move off it waits for its reaction. */
    holding = false;
    /** Steps left before a stopped vehicle that has begun to move off may actually accelerate. */
    reactionStepsLeft = 0;

    /**
     * What lies at the end of the current road, worked out once per road instead of once per step
     * (CORE-12; filled and checked by `PhysicsEngine.hop`). The next road of the route, the speed
     * the turn onto it allows, and the tight bends in the current road. Read only through `hop`:
     * it is valid only while `hopEdge`, `hopRoute`, `hopIndex` and `hopEpoch` still match.
     */
    hopEdge: Edge | null = null;
    hopRoute: string[] | null = null;
    hopIndex = -1;
    hopEpoch = -1;
    hopNext: Edge | undefined = undefined;
    hopTurn = Infinity;
    hopCurves: readonly CurveLimit[] = [];

    // Bookkeeping for the metrics (metrics.ts). It is only ever read there: it never changes how a car drives.
    /** Sim seconds when the trip was made (joined its entry queue). */
    generatedAt: number;
    /** Sim seconds when it came onto the roads. */
    enteredAt: number;
    /** Sim seconds when its front came onto its current road. */
    edgeEnteredAt: number;
    /** Stops so far (see the definition in metrics.ts). */
    stops = 0;
    /** True once it has reached 1.4 m/s since its last stop. */
    hasMoved = false;

    /** Sets the driver's desired-speed factor and the desired speed on the current road. */
    setSpeedFactor(factor: number): void {
        this.speedFactor = factor;
        this.v0 = desiredSpeed(this.type, this.edge.speedLimit, factor);
    }

    /** Works out the desired speed on `edge` (called when the vehicle takes a new road). */
    desiredSpeedOn(edge: Edge): number {
        return desiredSpeed(this.type, edge.speedLimit, this.speedFactor);
    }

    constructor(edge: Edge, spawnTimeMs: number, type: VehicleType = CAR) {
        this.generatedAt = spawnTimeMs / 1000;
        this.enteredAt = spawnTimeMs / 1000;
        this.edgeEnteredAt = spawnTimeMs / 1000;
        this.edge = edge;
        this.progress = 0; // Metres
        this.speed = 0; // m/s
        this.acceleration = 0; // m/s^2
        this.type = type;
        this.length = type.length;
        this.width = type.width;

        // IDM Parameters, from the type (the car is the old fixed set: 2 m, 1.2 s, 1.5 and 2.0)
        this.v0 = desiredSpeed(type, edge.speedLimit, 1); // km/h to m/s
        this.s0 = type.s0; // Minimum gap (m)
        this.T = type.T; // Safe time headway (s)
        this.a = type.a; // Max acceleration (m/s^2)
        this.b = type.b; // Comfortable deceleration (m/s^2)

        this.spawnTime = spawnTimeMs;
        this.markedForDespawn = false;
    }
}
