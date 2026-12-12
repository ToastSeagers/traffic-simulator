/**
 * Adding imported roads to the project that is on screen (OSM-07), app side, no DOM. The merge
 * itself is src/osm/merge.ts; this file carries the scenarios across it and words the result.
 */
import { Graph } from '../sim';
import { mergeGraphs } from '../osm';
import type { MergeSummary } from '../osm';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export interface MergedProject {
    /** The project as map file text: your map plus the new roads, with scenarios and trips as they were. */
    text: string;
    summary: MergeSummary;
}

/**
 * Adds imported roads to the project that is on screen. `projectText` is the whole project (what
 * ScenarioController.toProjectText writes). Everything already there keeps its id, so trips,
 * scenarios and green times still point at the right junctions and roads. Throws OsmImportError for
 * a result that would be too big, and the loader's MapFileError for a project file that is bad.
 */
export function mergeIntoProject(projectText: string, incoming: Graph): MergedProject {
    const base = new Graph();
    base.fromJSON(projectText);
    const { graph, summary, replaced } = mergeGraphs(base, incoming);
    const merged = JSON.parse(graph.toJSON()) as Record<string, unknown>;
    // The graph does not know about scenarios: carry them over from the project file as they were.
    const original = JSON.parse(projectText) as Record<string, unknown>;
    if (original.scenarios !== undefined) {
        merged.scenarios = carryScenarios(original.scenarios, replaced, graph);
    }
    if (original.activeScenario !== undefined) merged.activeScenario = original.activeScenario;
    return { text: JSON.stringify(merged, null, 2), summary };
}

/** What adding the roads to the map would do, in plain words. */
export function describeMerge(m: MergeSummary): string[] {
    const lines: string[] = [];
    const junctions = m.nodesAdded - m.boundaryAdded;
    lines.push(
        `Adding ${plural(m.roadsAdded, 'new road', 'new roads')}, ${plural(junctions, 'new junction', 'new junctions')} (counting bends and dead ends) and ${plural(m.boundaryAdded, 'new boundary point', 'new boundary points')}.`
    );
    if (m.nodesJoined > 0) {
        const cut =
            m.roadsSplit > 0
                ? ` ${plural(m.roadsSplit, 'of your roads is', 'of your roads are')} cut in two where one meets it.`
                : '';
        lines.push(
            `${plural(m.nodesJoined, 'junction', 'junctions')} joined up with your map (within 10 m).${cut}`
        );
    }
    const same = m.edgesAlreadyThere + m.edgesOverlapping;
    if (same > 0) {
        lines.push(
            `${plural(same, 'road', 'roads')} already on your map ${same === 1 ? 'was' : 'were'} left out.`
        );
    }
    if (m.boundaryJoined > 0) {
        lines.push(
            `${plural(m.boundaryJoined, 'edge point', 'edge points')} of the area landed on your map and ${m.boundaryJoined === 1 ? 'is' : 'are'} no longer spawn/exit points.`
        );
    }
    if (m.controlsTaken > 0) {
        lines.push(
            `${plural(m.controlsTaken, 'junction', 'junctions')} of yours gained an imported traffic light or stop sign.`
        );
    }
    if (m.stopsAdded > 0) {
        lines.push(
            `${plural(m.stopsAdded, 'bus stop or taxi rank', 'bus stops and taxi ranks')} added. The stops you already have stay.`
        );
    }
    return lines;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Rewrites the scenarios of a project after some roads were cut in two: a road that was closed, or
 * given a speed, a lane count or a green time, is now several roads, and each takes over what the old one had. A
 * green time belongs to the road that arrives at its junction, so only the piece that ends there
 * takes it. Anything that is not shaped like a scenario is left as it was.
 */
export function carryScenarios(
    scenarios: unknown,
    replaced: Record<string, string[]>,
    graph: Graph
): unknown {
    if (!Array.isArray(scenarios) || Object.keys(replaced).length === 0) return scenarios;
    return scenarios.map((scenario: unknown) => {
        if (!isObject(scenario) || !isObject(scenario.overrides)) return scenario;
        const o = scenario.overrides;
        const overrides: Record<string, unknown> = { ...o };
        if (Array.isArray(o.closed)) {
            overrides.closed = o.closed.flatMap((id: unknown) =>
                typeof id === 'string' ? (replaced[id] ?? [id]) : [id]
            );
        }
        if (isObject(o.speeds)) {
            const speeds: Record<string, unknown> = {};
            for (const [id, value] of Object.entries(o.speeds)) {
                for (const piece of replaced[id] ?? [id]) speeds[piece] = value;
            }
            overrides.speeds = speeds;
        }
        // Lane counts (ADV-01) belong to the whole road, so every piece takes them, like speeds.
        if (isObject(o.lanes)) {
            const lanes: Record<string, unknown> = {};
            for (const [id, value] of Object.entries(o.lanes)) {
                for (const piece of replaced[id] ?? [id]) lanes[piece] = value;
            }
            overrides.lanes = lanes;
        }
        // Lane arrows (ADV-03) belong to the junction at the end of the road, so the last piece takes them.
        if (isObject(o.arrows)) {
            const arrows: Record<string, unknown> = {};
            for (const [id, value] of Object.entries(o.arrows)) {
                const pieces = replaced[id] ?? [id];
                arrows[pieces[pieces.length - 1]] = value;
            }
            overrides.arrows = arrows;
        }
        // A sign (CORE-17) is at the end of the road, so the last piece takes it, like lane arrows.
        if (isObject(o.signs)) {
            const signs: Record<string, unknown> = {};
            for (const [id, value] of Object.entries(o.signs)) {
                const pieces = replaced[id] ?? [id];
                signs[pieces[pieces.length - 1]] = value;
            }
            overrides.signs = signs;
        }
        if (isObject(o.lights)) {
            const lights: Record<string, unknown> = {};
            for (const [nodeId, timings] of Object.entries(o.lights)) {
                if (!isObject(timings)) {
                    lights[nodeId] = timings;
                    continue;
                }
                const moved: Record<string, unknown> = {};
                for (const [edgeId, seconds] of Object.entries(timings)) {
                    const pieces = replaced[edgeId];
                    if (!pieces) {
                        moved[edgeId] = seconds;
                        continue;
                    }
                    for (const piece of pieces) {
                        if (graph.edges.get(piece)?.endNode.id === nodeId) moved[piece] = seconds;
                    }
                }
                lights[nodeId] = moved;
            }
            overrides.lights = lights;
        }
        return { ...scenario, overrides };
    });
}
