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

/**
 * The simulation as one object: the road network, its signals and the traffic. It needs no DOM,
 * Leaflet or clock of its own, so it runs in a browser, a Web Worker or Node. The caller owns the
 * loop and decides how much time passes in each `step`.
 */
export class Simulation {
    readonly graph: Graph;
    readonly trafficLights: TrafficLightSystem;
    readonly physics: PhysicsEngine;

    constructor(graph: Graph, options: PhysicsOptions = {}) {
        this.graph = graph;
        this.trafficLights = new TrafficLightSystem();
        this.physics = new PhysicsEngine(this.trafficLights, options);
    }

    /** Builds the signal controllers for the current map. Call after the map changes. */
    init(): void {
        this.trafficLights.init(this.graph);
    }

    /**
     * Advances the signals, then the traffic.
     * @param deltaMs Length of the step, in milliseconds.
     * @param nowMs Time of this step in milliseconds (see `PhysicsEngine.update`).
     */
    step(deltaMs: number, nowMs: number): void {
        this.trafficLights.update(deltaMs);
        this.physics.update(deltaMs, this.graph, nowMs);
    }

    /** Clears all vehicles and statistics and restarts every signal. */
    reset(): void {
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
