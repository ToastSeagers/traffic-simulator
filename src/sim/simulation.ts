import { SimClock } from './clock';
import type { DemandProblem } from './demand';
import type { Graph } from './graph';
import type { MetricSeries, RunConfig, SimMetrics } from './metrics';
import { PhysicsEngine } from './physics';
import { DEFAULT_SEED, RngStreams } from './rng';
import { TrafficLightSystem } from './signals';

/** Options for `Simulation`. */
export interface SimulationOptions {
    /** The run's seed, an unsigned 32-bit whole number. Default `DEFAULT_SEED`. Same seed, same run. */
    seed?: number;
    /** Fixed steps per simulated second. Default 10 (a step of 0.1 s). */
    stepsPerSecond?: number;
    /**
     * Seconds at the start of the run left out of every average (CORE-11). Default: 10% of
     * `durationSeconds` up to 300 s, or 300 s when that is not given either.
     */
    warmupSeconds?: number;
    /** How long the run will be, in seconds, if known. Only sets the default warm-up. */
    durationSeconds?: number;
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
    /** The seed of the current run (set by the constructor and `reset`). */
    seed: number;

    constructor(
        graph: Graph,
        {
            stepsPerSecond,
            seed = DEFAULT_SEED,
            warmupSeconds,
            durationSeconds,
        }: SimulationOptions = {}
    ) {
        this.graph = graph;
        this.seed = seed;
        this.clock = new SimClock(stepsPerSecond);
        this.trafficLights = new TrafficLightSystem();
        this.physics = new PhysicsEngine(this.trafficLights, { streams: new RngStreams(seed) });
        this.setRun({ warmupSeconds, durationSeconds });
    }

    /** Sets the run's warm-up and length (see `SimulationOptions`). Takes effect from now on, so set it before stepping. */
    setRun(run: RunConfig): void {
        this.physics.metrics.setRun(run);
    }

    /** Builds the signal controllers for the current map. Call after the map changes. */
    init(): void {
        this.trafficLights.init(this.graph);
    }

    /** Advances the clock, the signals and then the traffic by exactly one fixed step. */
    step(): void {
        const { clock } = this;
        clock.advance();
        // Actuated lights (ADV-06) read their detectors from where the traffic is now. Fixed-time
        // lights skip this, so a map without actuated lights runs exactly as before.
        if (this.trafficLights.hasActuated) {
            this.trafficLights.sense(this.physics.occupancy, (edge) =>
                this.physics.getEdgeLength(edge)
            );
        }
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

    /**
     * Clears all vehicles and statistics, restarts every signal, sets the clock to zero and
     * reseeds every random stream, so the run starts again exactly as the first one did.
     * @param seed The seed of the new run. Default: the current one, which repeats the last run.
     */
    reset(seed: number = this.seed): void {
        this.seed = seed;
        this.physics.streams.reseed(seed);
        this.clock.reset();
        this.physics.reset();
        this.trafficLights.reset(this.graph);
    }

    /** Trips that cannot run, and why (for example no road leads to the destination). */
    getDemandProblems(): readonly DemandProblem[] {
        return this.physics.getDemandProblems();
    }

    /**
     * The figures now (see metrics.ts for every definition). A plain object, safe to post to or
     * from a worker. Reading it changes nothing.
     */
    getMetrics(): SimMetrics {
        const { physics, clock } = this;
        return physics.metrics.getMetrics({
            t: clock.now,
            graph: this.graph,
            inNetwork: physics.vehicles.length,
            entryQueues: physics.entryQueues,
        });
    }

    /** The one-second series of the latest hour at most (queues, vehicles, speed). */
    getSeries(): MetricSeries {
        return this.physics.metrics.getSeries();
    }
}
