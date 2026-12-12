import { Graph } from './graph';
import type { Edge, Node } from './graph';
import { Simulation } from './simulation';
import type { Behaviour } from './behaviour';

/*
 * The discharge rate check (ADV-07): how fast a standing queue of cars leaves a green light, in
 * vehicles per hour per lane (the saturation flow), for the given driver behaviour.
 *
 * THE TEST. A straight one-lane road 500 m long into a traffic light, and on 200 m. The light runs
 * a 30 s green (by default) for the road (3 s amber, 2 s all red) and a 40 s green for an empty side road, so a
 * queue builds in every red. Cars arrive at 1,800 an hour, more than the light can pass, so the
 * queue is always longer than the green can clear. From the 3rd cycle on, the times the cars' fronts
 * cross the stop line are recorded. As in the Highway Capacity Manual's field method, the saturation
 * headway is the mean gap between crossings from the 4th car of the queue to the last car that
 * crosses in the green (the first cars are still speeding up); the saturation flow is 3,600 divided
 * by it. The start-up lost time is the time the first 4 cars take beyond 4 saturation headways.
 *
 * Reference: 1,800 to 1,900 vehicles an hour per lane for cars. The FHWA Signal Timing Manual
 * (2008, section 3.3.2) gives 1,900 passenger cars per hour per lane as the usual ideal value
 * (the Highway Capacity Manual's base saturation flow) and 1,800 as a value to assume for planning
 * (section 3.4.3); Webster's method in webster.ts uses 1,800. docs/calibration.md has the sources.
 */

export interface DischargeOptions {
    /** km/h on the approach. Default 60. */
    speedLimit?: number;
    /** s of green for the measured road. Default 30, about 13 cars. */
    greenSeconds?: number;
    /** Cycles measured after the first two. Default 8. */
    cycles?: number;
    /** Run number. Default 1. */
    seed?: number;
}

export interface DischargeResult {
    /**
     * False when the green was too short to measure (BUG-23): fewer than 5 cars crossed in every
     * green, so there was no gap past the 4th car. The figures below are then 0, never NaN, and
     * the screen should say so using `minimumGreenSeconds`.
     */
    measured: boolean;
    /** veh/h per lane. 0 when not measured. */
    saturationFlow: number;
    /** s between cars from the 4th of the queue on. */
    headway: number;
    /** s: the start-up lost time of the first 4 cars. */
    startUpLostTime: number;
    /** Cars measured (beyond the 4th of each queue). */
    vehicles: number;
    cycles: number;
    speedLimit: number;
    greenSeconds: number;
    /** s. What to use for `greenSeconds` instead when `measured` is false. */
    minimumGreenSeconds: number;
}

/** The reference range for cars, veh/h per lane, and where it comes from. */
export const SATURATION_REFERENCE = {
    low: 1800,
    high: 1900,
    source: 'FHWA Signal Timing Manual (2008), sections 3.3.2 and 3.4.3: the higher figure is the ideal rate for passenger cars (the Highway Capacity Manual base), the lower the planning value also used by Webster (1958).',
} as const;

/**
 * s. The shortest green that normally lets 5 default cars cross (15 s did in testing: 5 cars), so
 * there is one gap past the start-up cars to time. Slower drivers need a little longer. 30 s gives
 * 13 cars and a steadier figure.
 */
export const MINIMUM_DISCHARGE_GREEN_SECONDS = 15;

const AMBER = 3;
const ALL_RED = 2;
const SIDE_GREEN = 40;
const cycleOf = (green: number): number => green + AMBER + ALL_RED + SIDE_GREEN + AMBER + ALL_RED;
const METRES_PER_DEGREE = 111_320;

/** The test road: spawn, 500 m, the light, 200 m, exit, and an empty side road. */
export function dischargeGraph(
    behaviour: Behaviour | null,
    speedLimit = 60,
    greenSeconds = 30
): Graph {
    const graph = new Graph();
    const lat0 = -33.97;
    const lng0 = 18.47;
    const lngPerMetre = 1 / (METRES_PER_DEGREE * Math.cos((lat0 * Math.PI) / 180));
    const at = (east: number, north: number): Node =>
        graph.addNode(lat0 + north / METRES_PER_DEGREE, lng0 + east * lngPerMetre);
    const start = at(-500, 0);
    const light = at(0, 0);
    const end = at(200, 0);
    const sideIn = at(0, 200);
    const sideOut = at(0, -200);
    for (const n of [start, end, sideIn, sideOut]) n.type = 'inflow_outflow';
    light.type = 'traffic_light';
    light.name = 'Test light';
    const edge = (a: Node, b: Node): Edge => {
        const e = graph.addEdge(a, b, speedLimit);
        if (!e) throw new Error('Could not build the discharge test road.');
        return e;
    };
    const approach = edge(start, light);
    const onward = edge(light, end);
    const side = edge(sideIn, light);
    const sideOn = edge(light, sideOut);
    light.signalPlan = {
        offset: 0,
        phases: [
            {
                id: 'main',
                name: 'Main',
                movements: [{ inEdgeId: approach.id, outEdgeId: onward.id }],
                green: greenSeconds,
                amber: AMBER,
                allRed: ALL_RED,
            },
            {
                id: 'side',
                name: 'Side',
                movements: [{ inEdgeId: side.id, outEdgeId: sideOn.id }],
                green: SIDE_GREEN,
                amber: AMBER,
                allRed: ALL_RED,
            },
        ],
    };
    graph.behaviour = behaviour;
    graph.setDemand([{ from: start.id, to: end.id, vehPerHour: 1800 }]);
    return graph;
}

/** Measures the saturation flow of a queue of cars at a green light (see the header). */
export function measureDischarge(
    behaviour: Behaviour | null,
    options: DischargeOptions = {}
): DischargeResult {
    const { speedLimit = 60, cycles = 8, seed = 1, greenSeconds = 30 } = options;
    const cycle = cycleOf(greenSeconds);
    const graph = dischargeGraph(behaviour, speedLimit, greenSeconds);
    const approach = [...graph.edges.values()][0];
    const onwardId = [...graph.edges.values()][1].id;
    const sim = new Simulation(graph, { seed, warmupSeconds: 0 });
    sim.init();

    // Gaps are pooled over every green (summed, then divided), so greens with few cars still count.
    let gapSeconds = 0;
    let gaps = 0;
    const lost: number[] = [];
    let greensUsed = 0;
    let measured = 0;
    const totalSeconds = (cycles + 2) * cycle;
    const steps = Math.round(totalSeconds * sim.clock.stepsPerSecond);
    let wasGreen = false;
    let greenStart = 0;
    let crossings: number[] = [];
    const onApproach = new Set<unknown>();

    const closeGreen = (): void => {
        // The 4th car and at least one more: one gap is the least that can be timed.
        if (greenStart >= 2 * cycle - 1e-6 && crossings.length >= 5) {
            const fourth = crossings[3] as number;
            const last = crossings[crossings.length - 1] as number;
            const n = crossings.length - 4;
            gapSeconds += last - fourth;
            gaps += n;
            greensUsed++;
            lost.push(fourth - greenStart - (4 * (last - fourth)) / n);
            measured += n;
        }
        crossings = [];
    };

    for (let i = 0; i < steps; i++) {
        sim.step();
        const now = sim.clock.now;
        const green = sim.trafficLights.getState(approach, onwardId) === 'green';
        if (green && !wasGreen) {
            greenStart = now - 1 / sim.clock.stepsPerSecond;
            crossings = [];
        }
        if (!green && wasGreen) closeGreen();
        wasGreen = green;
        // A car's front crosses the line when it moves onto the next road.
        for (const v of sim.physics.vehicles) {
            if (v.edge === approach) onApproach.add(v);
            else if (onApproach.delete(v) && green) crossings.push(now);
        }
    }

    const base = { speedLimit, greenSeconds, minimumGreenSeconds: MINIMUM_DISCHARGE_GREEN_SECONDS };
    if (gaps === 0) {
        return {
            ...base,
            measured: false,
            saturationFlow: 0,
            headway: 0,
            startUpLostTime: 0,
            vehicles: 0,
            cycles: 0,
        };
    }
    const headway = gapSeconds / gaps;
    return {
        ...base,
        measured: true,
        saturationFlow: 3600 / headway,
        headway,
        startUpLostTime: lost.reduce((a, b) => a + b, 0) / lost.length,
        vehicles: measured,
        cycles: greensUsed,
    };
}
