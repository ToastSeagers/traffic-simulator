import { SimClock } from './clock';
import type { Graph } from './graph';
import { PhysicsEngine } from './physics';
import type { PhysicsOptions } from './physics';
import { TrafficLightSystem } from './signals';

/** The numbers the dashboard shows. Plain values: the app formats them (units, decimals). */
export interface SimMetrics {
    /** Vehicles on the network now. */
    vehicles: number;
    /** Vehicles that entered in the last minute. */
    inflowPerMin: number;
    /** Vehicles that left in the last minute. */
    outflowPerMin: number;
    /** Mean time of completed journeys, in seconds (0 when none has finished). */
    avgJourneySeconds: number;
    /** Vehicles held back because their entry road is full. */
    waitingToEnter: number;
    /** Name of the junction with the longest standing queue, or 'None'. */
    bottleneck: string;
}

/** Options for `Simulation`: those of `PhysicsEngine`, plus the step rate. */
export interface SimulationOptions extends PhysicsOptions {
    /** Fixed steps per simulated second. Default 10 (a step of 0.1 s). */
    stepsPerSecond?: number;
}

/**
 * The simulation as one object: the road network, its signals and the traffic. It needs no DOM,
 * Leaflet or wall clock, so it runs in a browser, a Web Worker or Node. Time is its own `clock`: a
 * fixed step, advanced only by `step()`. The caller owns the loop and decides how many steps to run.
 */
export class Simulation {
    readonly graph: Graph;
    readonly trafficLights: TrafficLightSystem;
    readonly physics: PhysicsEngine;
    readonly clock: SimClock;

    constructor(graph: Graph, { stepsPerSecond, ...physicsOptions }: SimulationOptions = {}) {
        this.graph = graph;
        this.clock = new SimClock(stepsPerSecond);
        this.trafficLights = new TrafficLightSystem();
        this.physics = new PhysicsEngine(this.trafficLights, physicsOptions);
    }

    /** Builds the signal controllers for the current map. Call after the map changes. */
    init(): void {
        this.trafficLights.init(this.graph);
    }

    /** Advances the clock, the signals and then the traffic by exactly one fixed step. */
    step(): void {
        const { clock } = this;
        clock.advance();
        this.trafficLights.update(clock.dtMs);
        this.physics.update(clock.dtMs, this.graph, clock.nowMs);
    }

    /** Runs `seconds` of simulated time (rounded to whole steps). */
    runFor(seconds: number): void {
        const steps = Math.round(seconds * this.clock.stepsPerSecond);
        for (let i = 0; i < steps; i++) this.step();
    }

    /**
     * Steps until `predicate` is true, checking after each step, for at most `maxSeconds`.
     * @returns Whether the predicate was met.
     */
    runUntil(predicate: (sim: Simulation) => boolean, maxSeconds: number): boolean {
        const maxSteps = Math.round(maxSeconds * this.clock.stepsPerSecond);
        for (let i = 0; i < maxSteps; i++) {
            this.step();
            if (predicate(this)) return true;
        }
        return false;
    }

    /** Clears all vehicles and statistics, restarts every signal and sets the clock to zero. */
    reset(): void {
        this.clock.reset();
        this.physics.reset();
        this.trafficLights.reset(this.graph);
    }

    getMetrics(): SimMetrics {
        const { physics } = this;
        const avgJourneySeconds =
            physics.completedJourneys > 0
                ? physics.totalJourneyTimesMs / physics.completedJourneys / 1000
                : 0;
        return {
            vehicles: physics.vehicles.length,
            inflowPerMin: physics.getSystemInflow(),
            outflowPerMin: physics.getSystemOutflow(),
            avgJourneySeconds,
            waitingToEnter: physics.getVehiclesWaitingToEnter(),
            bottleneck: physics.currentBottleneckName,
        };
    }
}
