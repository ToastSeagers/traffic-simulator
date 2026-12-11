import { memberPositions, roadLength, routeEdges } from './coordination';
import { Graph } from './graph';
import type { Edge } from './graph';
import { Simulation } from './simulation';
import type { CoordinationGroup, LightState } from './types';

/**
 * The data for a time-space diagram of a coordination group (ADV-06): distance down the corridor
 * against time, a bar of green, amber and red for each light, and the paths of the vehicles that
 * drove along it. It runs a short simulation on a copy of the map, so what is drawn is what the
 * simulator does with the group's plans now (actuated lights show the greens they really gave).
 */

export interface TraceBar {
    /** Seconds on the simulation clock. */
    start: number;
    end: number;
    state: LightState;
}

export interface TraceLight {
    nodeId: string;
    name: string;
    /** Metres from the start of the route to the stop line. */
    position: number;
    bars: TraceBar[];
}

export interface TraceVehicle {
    id: number;
    /** `[seconds, metres along the route]`, every half second while it is on the route. */
    points: [number, number][];
}

export interface CorridorTrace {
    /** Metres, the whole route. */
    length: number;
    /** The span drawn, in seconds on the simulation clock. */
    from: number;
    to: number;
    lights: TraceLight[];
    vehicles: TraceVehicle[];
    /** Mean stops per vehicle over the span, for every vehicle that finished its trip (any route), or null when none did. */
    stopsPerVehicle: number | null;
    /**
     * Mean stops for the vehicles that drove the whole route in the group's direction, from its
     * first road to its last, and got to the end of it during the span. These are the vehicles a
     * green wave is for. Null when none did.
     */
    endToEndStops: number | null;
    /** How many vehicles that is. */
    endToEndCount: number;
}

export interface TraceOptions {
    seed?: number;
    /** Seconds left out at the start while traffic builds up. Default 60. */
    warmupSeconds?: number;
    /** Seconds drawn after the warm-up. Default: four cycles, at least 180. */
    windowSeconds?: number;
}

/** Runs the map and records the corridor. Null when the group's roads no longer join up. */
export function traceCorridor(
    graph: Graph,
    group: CoordinationGroup,
    options: TraceOptions = {}
): CorridorTrace | null {
    const edges = routeEdges(graph, group);
    const positions = memberPositions(graph, group);
    if (!edges || !positions) return null;

    const copy = new Graph();
    copy.fromJSON(graph.toJSON());
    const warm = options.warmupSeconds ?? 60;
    const span = options.windowSeconds ?? Math.max(180, group.cycle * 4);
    const sim = new Simulation(copy, {
        seed: options.seed ?? graph.run.seed,
        warmupSeconds: warm,
        durationSeconds: warm + span,
    });
    sim.init();

    // Where each route road starts, measured along the route, using the copy's own roads.
    const copyEdges: Edge[] = group.route.map((id) => copy.edges.get(id) as Edge);
    const starts = new Map<string, number>();
    let at = 0;
    for (const e of copyEdges) {
        starts.set(e.id, at);
        at += roadLength(e);
    }

    const lights: TraceLight[] = group.members.map((m, i) => ({
        nodeId: m.nodeId,
        name: copy.nodes.get(m.nodeId)?.name || m.nodeId,
        position: positions[i] as number,
        bars: [],
    }));
    // The road in and the road out of each member, so the bar shows the light for the corridor's own movement.
    const approach = group.members.map((m) => {
        const k = copyEdges.findIndex((e) => e.endNode.id === m.nodeId);
        return { inEdge: copyEdges[k] as Edge, outId: copyEdges[k + 1]?.id };
    });

    // Vehicles whose route runs the whole corridor, and what they have stopped so far.
    const firstRoad = group.route[0] as string;
    const lastRoad = group.route[group.route.length - 1] as string;
    const through = new Map<number, boolean>();
    const stopsSoFar = new Map<number, number>();
    const finished = new Set<number>();
    const open = new Map<number, TraceVehicle>();
    const lastSeen = new Map<number, number>();
    const vehicles: TraceVehicle[] = [];
    const steps = Math.round((warm + span) * sim.clock.stepsPerSecond);
    const sampleEvery = Math.max(1, Math.round(sim.clock.stepsPerSecond / 2));
    for (let s = 0; s < steps; s++) {
        sim.step();
        const t = sim.clock.now;
        for (const v of sim.physics.vehicles) {
            let whole = through.get(v.id);
            if (whole === undefined) {
                whole = v.route.includes(firstRoad) && v.route.includes(lastRoad);
                through.set(v.id, whole);
            }
            if (!whole) continue;
            stopsSoFar.set(v.id, v.stops);
            if (t >= warm && v.edge.id === lastRoad) finished.add(v.id);
        }
        if (t < warm) continue;
        lights.forEach((light, i) => {
            const a = approach[i] as (typeof approach)[number];
            const state = sim.trafficLights.getState(a.inEdge, a.outId);
            const last = light.bars[light.bars.length - 1];
            if (
                last &&
                last.state === state &&
                Math.abs(last.end - t + sim.clock.dtMs / 1000) < 1e-6
            ) {
                last.end = t;
            } else {
                light.bars.push({ start: t - sim.clock.dtMs / 1000, end: t, state });
            }
        });
        if (s % sampleEvery !== 0) continue;
        for (const v of sim.physics.vehicles) {
            const start = starts.get(v.edge.id);
            if (start === undefined) continue;
            let trace = open.get(v.id);
            // A vehicle that left the route and came back starts a new line.
            if (
                !trace ||
                (lastSeen.get(v.id) ?? 0) < t - (sampleEvery / sim.clock.stepsPerSecond) * 1.5
            ) {
                trace = { id: v.id, points: [] };
                open.set(v.id, trace);
                vehicles.push(trace);
            }
            trace.points.push([
                Math.round(t * 10) / 10,
                Math.round((start + v.progress) * 10) / 10,
            ]);
            lastSeen.set(v.id, t);
        }
    }
    const { window: measured } = sim.getMetrics();
    let endStops = 0;
    for (const id of finished) endStops += stopsSoFar.get(id) ?? 0;
    return {
        length: at,
        from: warm,
        to: warm + span,
        lights,
        vehicles: vehicles.filter((v) => v.points.length > 1),
        stopsPerVehicle: measured.stopsPerVehicle,
        endToEndStops: finished.size > 0 ? endStops / finished.size : null,
        endToEndCount: finished.size,
    };
}
