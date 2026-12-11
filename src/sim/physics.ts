import { getDistanceInMetres, bearingRadians } from './geo';
import type { Edge, Graph, Node } from './graph';
import type { TrafficLightSystem } from './trafficLights';

/** Where a vehicle is on the ground, and which way it faces (radians anticlockwise from east, see geo.ts). */
export interface VehiclePosition {
    lat: number;
    lng: number;
    heading: number;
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

    /** Throughput sliding windows (1 minute): when each vehicle entered and left. */
    spawnTimestamps: number[] = [];
    despawnTimestamps: number[] = [];

    constructor(trafficLights: TrafficLightSystem) {
        this.trafficLights = trafficLights;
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
    }

    getEdgeLength(edge: Edge): number {
        // The length is cached on the edge itself, so it is dropped with the edge and
        // never shared with another map that happens to use the same id.
        const length = (edge.lengthMetres ??= (() => {
            const points = [edge.startNode, ...edge.controlPoints, edge.endNode];
            let length = 0;
            for (let i = 0; i < points.length - 1; i++) {
                length += getDistanceInMetres(
                    points[i].lat,
                    points[i].lng,
                    points[i + 1].lat,
                    points[i + 1].lng
                );
            }
            return length;
        })());
        return length;
    }

    /**
     * Finds the lat/lng position of a vehicle given its progress along an edge.
     */
    getVehiclePosition(vehicle: Vehicle): VehiclePosition {
        const edge = vehicle.edge;
        const points = [edge.startNode, ...edge.controlPoints, edge.endNode];

        let remainingProgress = vehicle.progress;

        for (let i = 0; i < points.length - 1; i++) {
            const p1 = points[i];
            const p2 = points[i + 1];
            const segDist = getDistanceInMetres(p1.lat, p1.lng, p2.lat, p2.lng);

            if (remainingProgress <= segDist) {
                // Interpolate
                const ratio = segDist === 0 ? 0 : remainingProgress / segDist;
                return {
                    lat: p1.lat + (p2.lat - p1.lat) * ratio,
                    lng: p1.lng + (p2.lng - p1.lng) * ratio,
                    // calculate heading
                    heading: bearingRadians(p1.lat, p1.lng, p2.lat, p2.lng),
                };
            }
            remainingProgress -= segDist;
        }

        // Off the end (shouldn't happen often if we handle routing correctly)
        const lastP = points[points.length - 1];
        const prevP = points[points.length - 2];
        return {
            lat: lastP.lat,
            lng: lastP.lng,
            heading: bearingRadians(prevP.lat, prevP.lng, lastP.lat, lastP.lng),
        };
    }

    update(deltaTimeMs: number, graph: Graph): void {
        const dt = deltaTimeMs / 1000; // seconds

        this.handleSpawning(dt, graph);
        this.updateVehicles(dt, graph);
        this.filterThroughputWindows();
    }

    filterThroughputWindows(): void {
        const now = performance.now();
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
                const edge = outgoingEdges[Math.floor(Math.random() * outgoingEdges.length)];

                // Nearest vehicle to the start of the entry edge
                let nearest: Vehicle | null = null;
                for (const v of this.vehicles) {
                    if (v.edge === edge && (nearest === null || v.progress < nearest.progress))
                        nearest = v;
                }

                if (nearest === null || nearest.progress > 8) {
                    // 8 metres clearance
                    const vehicle = new Vehicle(edge);
                    // Enter at the speed limit, unless the car ahead is close: then enter no faster
                    // than a comfortable braking distance allows (so it can still stop behind it)
                    vehicle.speed = vehicle.v0;
                    if (nearest !== null) {
                        const gap = Math.max(0, nearest.progress - nearest.length);
                        const safeSpeed = Math.sqrt(nearest.speed ** 2 + 2 * vehicle.b * gap);
                        vehicle.speed = Math.min(vehicle.v0, safeSpeed);
                    }
                    this.vehicles.push(vehicle);
                    this.spawnTimestamps.push(performance.now());
                    waiting--;
                }
            }
            this.entryQueues.set(node.id, waiting);
            this.spawnTimers.set(node.id, timer);
        }
    }

    updateVehicles(dt: number, graph: Graph): void {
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

            // If we are close to the intersection and there's no vehicle closer than the light
            if (distanceToIntersection < Math.min(distanceToLeader, 100)) {
                const lightState = this.trafficLights.getState(v.edge);

                if (lightState === 'red' || lightState === 'amber') {
                    // Treat the red light as a stopped vehicle exactly at the intersection
                    distanceToLeader = distanceToIntersection;
                    leaderSpeed = 0;
                }
            }

            // Calculate IDM acceleration
            v.acceleration = this.calculateIDM(v, distanceToLeader, leaderSpeed);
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
                    const now = performance.now();
                    this.totalJourneyTimesMs += now - v.spawnTime;
                    this.completedJourneys++;
                    this.despawnTimestamps.push(now);
                    this.vehicles.splice(i, 1);
                }
            }
        }

        this.calculateBottleneck(graph);
    }

    calculateIDM(vehicle: Vehicle, distanceToLeader: number, leaderSpeed: number): number {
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

    routeVehicle(v: Vehicle): void {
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
        const nextEdge = validEdges[Math.floor(Math.random() * validEdges.length)];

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

export class Vehicle {
    edge: Edge;
    /** Metres along the current edge. */
    progress: number;
    /** m/s */
    speed: number;
    /** m/s^2 */
    acceleration: number;
    /** Average car length, in metres. */
    length: number;

    // IDM parameters
    /** Desired speed, m/s. */
    v0: number;
    /** Minimum gap, m. */
    s0: number;
    /** Safe time headway, s. */
    T: number;
    /** Max acceleration, m/s^2. */
    a: number;
    /** Comfortable deceleration, m/s^2. */
    b: number;

    spawnTime: number;
    markedForDespawn: boolean;

    constructor(edge: Edge) {
        this.edge = edge;
        this.progress = 0; // Metres
        this.speed = 0; // m/s
        this.acceleration = 0; // m/s^2
        this.length = 4.5; // Average car length

        // IDM Parameters
        this.v0 = edge.speedLimit / 3.6; // Convert km/h to m/s
        this.s0 = 2.0; // Minimum gap (m)
        this.T = 1.2; // Safe time headway (s)
        this.a = 1.5; // Max acceleration (m/s^2)
        this.b = 2.0; // Comfortable deceleration (m/s^2)

        this.spawnTime = performance.now();
        this.markedForDespawn = false;
    }
}
