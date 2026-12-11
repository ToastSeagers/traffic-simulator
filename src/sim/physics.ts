import { computeEdgeLength, positionAlongEdge } from './geometry';
import type { VehiclePosition } from './geometry';
import type { Edge, Graph, Node } from './graph';
import { calculateIDM } from './idm';
import { DEFAULT_PARAMS } from './params';
import { RngStreams } from './rng';
import type { TrafficLightSystem } from './signals';
import { Vehicle } from './vehicle';

/**
 * Names of the random streams (rng.ts). The names are part of the contract: renaming one changes
 * every seeded result. Each is per junction, so adding a road elsewhere moves no other draw.
 */
export const STREAMS = {
    /** Which road a new vehicle enters on, at one entry junction. */
    entry: (nodeId: string): string => `entry:${nodeId}`,
    /** Which road a vehicle takes onward at one junction (until trips arrive in CORE-04). */
    turn: (nodeId: string): string => `turn:${nodeId}`,
} as const;

/** Options for `PhysicsEngine`. */
export interface PhysicsOptions {
    /** The run's random streams. Default: a fresh set with `DEFAULT_SEED`. */
    streams?: RngStreams;
}

export class PhysicsEngine {
    trafficLights: TrafficLightSystem;
    vehicles: Vehicle[] = [];

    /** Spawn timers map: node.id -> time since last spawn (ms) */
    spawnTimers: Map<string, number> = new Map();

    /** Entry backlogs: node.id -> vehicles waiting to enter the network */
    entryQueues: Map<string, number> = new Map();

    // Analytics
    totalJourneyTimesMs = 0;
    completedJourneys = 0;
    currentBottleneckName = 'None';

    /** Throughput over the last minute: when each vehicle entered and left. */
    spawnTimestamps: number[] = [];
    despawnTimestamps: number[] = [];

    /**
     * The sim clock's time at the current step in milliseconds, as given to `update`. The
     * one-minute counts and the journey times are measured on it, so they stand still while paused.
     */
    nowMs = 0;

    /** Length of the current step in seconds, as given to `update`. */
    stepSeconds = 0.1;

    /** The run's named random streams, for choosing entry and onward roads. */
    streams: RngStreams;

    constructor(
        trafficLights: TrafficLightSystem,
        { streams = new RngStreams() }: PhysicsOptions = {}
    ) {
        this.trafficLights = trafficLights;
        this.streams = streams;
    }

    /** Clears every vehicle, spawn timer, backlog and statistic, as at the start of a run. */
    reset(): void {
        this.vehicles = [];
        this.spawnTimers.clear();
        this.entryQueues.clear();
        this.totalJourneyTimesMs = 0;
        this.completedJourneys = 0;
        this.currentBottleneckName = 'None';
        this.spawnTimestamps = [];
        this.despawnTimestamps = [];
        this.nowMs = 0;
    }

    getEdgeLength(edge: Edge): number {
        // The length is cached on the edge itself, so it is dropped with the edge and
        // never shared with another map that happens to use the same id.
        return (edge.lengthMetres ??= computeEdgeLength(edge));
    }

    /** Finds the lat/lng position of a vehicle given its progress along an edge. */
    getVehiclePosition(vehicle: Vehicle): VehiclePosition {
        return positionAlongEdge(vehicle.edge, vehicle.progress);
    }

    /**
     * Advances the traffic by one step.
     * @param deltaTimeMs Length of the step, in milliseconds.
     * @param graph The road network.
     * @param nowMs Sim clock time of this step in milliseconds (`SimClock.nowMs`). Timestamps and
     *   journey times are measured on it.
     */
    update(deltaTimeMs: number, graph: Graph, nowMs: number): void {
        const dt = deltaTimeMs / 1000; // seconds
        this.stepSeconds = dt;
        this.nowMs = nowMs;

        this.handleSpawning(dt, graph);
        this.updateVehicles(dt, graph);
        this.filterThroughputWindows();
    }

    filterThroughputWindows(): void {
        const now = this.nowMs;
        const oneMinuteAgo = now - 60000;

        while (this.spawnTimestamps.length > 0 && this.spawnTimestamps[0] < oneMinuteAgo) {
            this.spawnTimestamps.shift();
        }
        while (this.despawnTimestamps.length > 0 && this.despawnTimestamps[0] < oneMinuteAgo) {
            this.despawnTimestamps.shift();
        }
    }

    getSystemInflow(): number {
        return this.spawnTimestamps.length;
    }

    getSystemOutflow(): number {
        return this.despawnTimestamps.length;
    }

    getVehiclesWaitingToEnter(): number {
        let total = 0;
        for (const n of this.entryQueues.values()) total += n;
        return total;
    }

    handleSpawning(dt: number, graph: Graph): void {
        for (const node of graph.nodes.values()) {
            if (node.type !== 'inflow_outflow' || node.inflowRate <= 0) continue;

            const outgoingEdges = node.edges;
            if (outgoingEdges.length === 0) continue;

            const spawnIntervalMs = (60 / node.inflowRate) * 1000;

            let timer = this.spawnTimers.get(node.id) || 0;
            timer += dt * 1000;

            // Every elapsed interval adds one vehicle to the node's backlog. The
            // remainder is kept, so waiting never lowers the long-run rate.
            let waiting = this.entryQueues.get(node.id) || 0;
            while (timer >= spawnIntervalMs) {
                timer -= spawnIntervalMs;
                waiting++;
            }

            // Release at most one vehicle per step, and only if the entry has room.
            if (waiting > 0) {
                const edge = this.streams.get(STREAMS.entry(node.id)).pick(outgoingEdges);

                // Nearest vehicle to the start of the entry edge
                let nearest: Vehicle | null = null;
                for (const v of this.vehicles) {
                    if (v.edge === edge && (nearest === null || v.progress < nearest.progress))
                        nearest = v;
                }

                if (nearest === null || nearest.progress > 8) {
                    // 8 metres clearance
                    const vehicle = new Vehicle(edge, this.nowMs);
                    // Enter at the speed limit, unless the car ahead is close: then enter no faster
                    // than a comfortable braking distance allows (so it can still stop behind it)
                    vehicle.speed = vehicle.v0;
                    if (nearest !== null) {
                        const gap = Math.max(0, nearest.progress - nearest.length);
                        const safeSpeed = Math.sqrt(nearest.speed ** 2 + 2 * vehicle.b * gap);
                        vehicle.speed = Math.min(vehicle.v0, safeSpeed);
                    }
                    this.vehicles.push(vehicle);
                    this.spawnTimestamps.push(this.nowMs);
                    waiting--;
                }
            }
            this.entryQueues.set(node.id, waiting);
            this.spawnTimers.set(node.id, timer);
        }
    }

    /**
     * The amber decision (CORE-09): stop if the vehicle can pull up before the line at the
     * deceleration drivers accept, otherwise go. Made once, when amber first comes into view.
     * @param v The vehicle: its speed (m/s).
     * @param distanceToLine Metres from its front bumper to the stop line.
     */
    decideOnAmber(v: Vehicle, distanceToLine: number): 'stop' | 'go' {
        const { amberDecel, restMargin } = DEFAULT_PARAMS.signal;
        const stoppingDistance = (v.speed * v.speed) / (2 * amberDecel);
        return stoppingDistance <= distanceToLine - restMargin ? 'stop' : 'go';
    }

    /**
     * Start-up reaction (CORE-09): a vehicle that is stopped and first wants to accelerate waits
     * `startReactionTime` before it does, so each driver in a queue reacts when the one ahead moves.
     * @param v The vehicle. Its reaction state is updated.
     * @param acceleration What the car-following model asks for, in m/s squared.
     * @returns The acceleration to use, in m/s squared.
     */
    applyStartReaction(v: Vehicle, acceleration: number): number {
        const { startReactionTime } = DEFAULT_PARAMS.signal;
        const { stoppedSpeed, moveOffAcceleration } = DEFAULT_PARAMS;
        if (v.reactionStepsLeft > 0) {
            v.reactionStepsLeft--;
            return Math.min(acceleration, 0);
        }
        if (v.speed >= stoppedSpeed) {
            v.holding = false;
            return acceleration;
        }
        if (acceleration <= moveOffAcceleration) {
            v.holding = true; // stopped and still held by the light or the car ahead
            return acceleration;
        }
        if (v.holding) {
            // Just now free to move: react first.
            v.holding = false;
            v.reactionStepsLeft = Math.round(startReactionTime / this.stepSeconds) - 1;
            return Math.min(acceleration, 0);
        }
        return acceleration;
    }

    updateVehicles(dt: number, graph: Graph): void {
        const { signal } = DEFAULT_PARAMS;
        // Group vehicles by edge and sort by progress (descending) to find leaders
        const edgeVehicles = new Map<string, Vehicle[]>();
        for (const v of this.vehicles) {
            let onEdge = edgeVehicles.get(v.edge.id);
            if (!onEdge) {
                onEdge = [];
                edgeVehicles.set(v.edge.id, onEdge);
            }
            onEdge.push(v);
        }

        for (const list of edgeVehicles.values()) {
            list.sort((a, b) => b.progress - a.progress);
        }

        // Calculate accelerations
        for (let i = 0; i < this.vehicles.length; i++) {
            const v = this.vehicles[i];
            const list = edgeVehicles.get(v.edge.id);
            if (!list) continue; // Cannot happen: every vehicle was grouped above.
            const vIndex = list.indexOf(v);

            let distanceToLeader = Infinity;
            let leaderSpeed = 0;

            if (vIndex > 0) {
                // There is a vehicle ahead on the same edge
                const leader = list[vIndex - 1];
                distanceToLeader = leader.progress - v.progress - leader.length;
                leaderSpeed = leader.speed;
            }

            // Check traffic light state
            const edgeLength = this.getEdgeLength(v.edge);
            const distanceToIntersection = edgeLength - v.progress;

            const lightState = this.trafficLights.getState(v.edge);
            if (lightState === 'green') v.amberDecision = null; // a new decision at the next amber

            // If we are close to the intersection and there's no vehicle closer than the light
            if (distanceToIntersection < Math.min(distanceToLeader, signal.lookAhead)) {
                if (lightState === 'amber' && v.amberDecision === null) {
                    v.amberDecision = this.decideOnAmber(v, distanceToIntersection);
                }
                // Red stops everyone who has not already committed to going through on amber.
                const mustStop =
                    lightState === 'red'
                        ? v.amberDecision !== 'go'
                        : lightState === 'amber' && v.amberDecision === 'stop';
                if (mustStop) {
                    // Treat the light as a stopped vehicle exactly at the intersection
                    distanceToLeader = distanceToIntersection;
                    leaderSpeed = 0;
                }
            }

            // Calculate IDM acceleration, then hold back a stopped vehicle that is only now moving off
            v.acceleration = this.applyStartReaction(
                v,
                calculateIDM(v, distanceToLeader, leaderSpeed)
            );
        }

        // Apply kinematics and routing
        for (let i = this.vehicles.length - 1; i >= 0; i--) {
            const v = this.vehicles[i];

            v.speed += v.acceleration * dt;
            if (v.speed < 0) v.speed = 0; // Prevent reversing

            v.progress += v.speed * dt;

            const edgeLength = this.getEdgeLength(v.edge);

            if (v.progress >= edgeLength) {
                // Route to next edge
                this.routeVehicle(v);
                if (v.markedForDespawn) {
                    const now = this.nowMs;
                    this.totalJourneyTimesMs += now - v.spawnTime;
                    this.completedJourneys++;
                    this.despawnTimestamps.push(now);
                    this.vehicles.splice(i, 1);
                }
            }
        }

        this.calculateBottleneck(graph);
    }

    routeVehicle(v: Vehicle): void {
        v.amberDecision = null; // a decision belongs to one line; the next junction decides afresh
        const currentNode = v.edge.endNode;

        if (currentNode.type === 'inflow_outflow' || currentNode.edges.length === 0) {
            // Reached destination or dead end
            v.markedForDespawn = true;
            return;
        }

        const availableEdges = currentNode.edges;

        // Prohibit U-turns (going back to the node we just came from) unless it's the only option
        const previousNode = v.edge.startNode;
        let validEdges = availableEdges.filter((e) => e.endNode !== previousNode);

        if (validEdges.length === 0) {
            validEdges = availableEdges;
        }

        // Pick random edge
        const nextEdge = this.streams.get(STREAMS.turn(currentNode.id)).pick(validEdges);

        const overshot = v.progress - this.getEdgeLength(v.edge);
        v.edge = nextEdge;
        v.progress = overshot; // Transfer momentum to next edge
        v.v0 = nextEdge.speedLimit / 3.6;
    }

    calculateBottleneck(graph: Graph): void {
        let maxStationary = -1;
        let bottleneckNode: Node | null = null;

        for (const node of graph.nodes.values()) {
            let stationaryCount = 0;
            for (const v of this.vehicles) {
                if (v.edge.endNode === node && v.speed < 1.0) {
                    stationaryCount++;
                }
            }
            if (stationaryCount > maxStationary) {
                maxStationary = stationaryCount;
                bottleneckNode = node;
            }
        }

        if (maxStationary > 2 && bottleneckNode) {
            this.currentBottleneckName = bottleneckNode.name;
        } else {
            this.currentBottleneckName = 'None';
        }
    }
}
