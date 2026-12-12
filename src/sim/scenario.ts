import { Graph } from './graph';
import { cloneTrip, isValidRate, pairKey } from './demand';
import { normaliseMix, sameMix } from './vehicleTypes';
import { isValidSeed } from './rng';
import { LIMITS } from './validate';
import { isLaneArrow, isLaneCount, MAX_LANES, sortedArrows, trimArrows } from './lanes';
import type { LaneArrow } from './lanes';
import { cloneStops, readStopList, stopsKey } from './stops';
import type { RoadStop } from './stops';
import { behaviourText, cloneBehaviour, isValidBehaviour, sameBehaviour } from './behaviour';
import { bansKey, cloneBans, readBannedTurns, withoutBansOn } from './bannedTurns';
import { clonePlan, cycleSeconds, planKey, readSignalPlan, withoutRoads } from './signalPlan';
import type {
    BannedTurn,
    DemandEntry,
    EndControl,
    GraphJSON,
    PhaseTimings,
    ScenarioJSON,
    ScenarioOverrides,
    ScenarioRun,
    SignalPlan,
} from './types';

/**
 * Scenarios (EXP-01): variants of one base map. A scenario stores only what it changes, as
 * overrides on the base: green times, signal plans, banned turns, speed limits, lane counts,
 * closed roads and trips. Everything here is plain data in, plain data out, so it runs in Node and
 * is tested without a browser. This module is the only place that knows how an override is
 * applied to a map.
 *
 * A scenario cannot add, move or remove junctions, and cannot add roads or change a junction's
 * type: those are edits to the base map. It can take a road out of the network (close it).
 */

/** The most scenarios one file may hold. */
export const MAX_SCENARIOS = 50;
const MAX_NAME_CHARS = 60;
const MAX_NOTES_CHARS = 2000;

/** The run settings a new scenario starts with. The experiment tasks (EXP-02, EXP-03) read them. */
export const DEFAULT_SCENARIO_RUN: ScenarioRun = {
    seed: 1,
    warmupSeconds: 300,
    durationSeconds: 1800,
    runs: 10,
};

/** Shown when the user tries to change the layout while a scenario is open. */
export const LAYOUT_LOCKED_MESSAGE =
    'Roads and junctions can only be changed in the Base map. In a scenario you can change lights, speed limits, lanes and turn arrows, stop and give way signs, banned turns, stops, trips and driver settings, and close roads.';

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function emptyOverrides(): ScenarioOverrides {
    return { lights: {}, speeds: {}, closed: [], demand: [] };
}

/** How many separate changes a scenario holds (one per light road, speed, lane count, closed road and trip). */
export function countChanges(overrides: ScenarioOverrides): number {
    let count = overrides.closed.length + overrides.demand.length;
    count += Object.keys(overrides.speeds).length;
    count += Object.keys(overrides.lanes ?? {}).length;
    count += Object.keys(overrides.arrows ?? {}).length;
    count += Object.keys(overrides.stops ?? {}).length;
    count += Object.keys(overrides.signs ?? {}).length;
    for (const timings of Object.values(overrides.lights)) count += Object.keys(timings).length;
    count += Object.keys(overrides.plans ?? {}).length;
    count += Object.keys(overrides.bans ?? {}).length;
    if (overrides.behaviour !== undefined) count++;
    return count;
}

/** Applies a scenario's overrides to a base map file and returns the new map. The base is not touched. */
export function applyScenarioJSON(
    base: GraphJSON,
    scenario: { overrides: ScenarioOverrides }
): GraphJSON {
    const out = clone(base);
    delete out.scenarios;
    delete out.activeScenario;
    const { lights, speeds, demand } = scenario.overrides;
    const closed = new Set(scenario.overrides.closed);

    out.edges = out.edges.filter((edge) => !closed.has(edge.id));
    const lanes = scenario.overrides.lanes ?? {};
    for (const edge of out.edges) {
        const speed = speeds[edge.id];
        if (speed !== undefined) edge.speedLimit = speed;
        // A lane count (ADV-01); one lane is written as no field, as the map file does.
        const laneCount = lanes[edge.id];
        if (laneCount !== undefined) {
            if (laneCount > 1) edge.laneCount = laneCount;
            else delete edge.laneCount;
        }
        // The lane arrows (ADV-03): the scenario's list replaces the road's whole list.
        const arrows = scenario.overrides.arrows?.[edge.id];
        if (arrows !== undefined) {
            const kept = trimArrows(arrows);
            if (kept) edge.laneArrows = kept.map((a) => (a === null ? null : [...a]));
            else delete edge.laneArrows;
        }
        // The taxi and bus stops (ADV-05): the scenario's list replaces the road's whole list.
        const stops = scenario.overrides.stops?.[edge.id];
        if (stops !== undefined) {
            if (stops.length > 0) edge.stops = cloneStops(stops);
            else delete edge.stops;
        }
        // The sign at the end (CORE-17): null takes the base's sign away.
        const sign = scenario.overrides.signs?.[edge.id];
        if (sign === null) delete edge.endControl;
        else if (sign !== undefined) edge.endControl = sign;
        // The other half of a two-way road is no longer part of one.
        if (edge.pairedEdgeId !== null && closed.has(edge.pairedEdgeId)) edge.pairedEdgeId = null;
    }
    const plans = scenario.overrides.plans ?? {};
    for (const node of out.nodes) {
        const timings = lights[node.id];
        if (timings) node.phaseTimings = { ...node.phaseTimings, ...timings };
        for (const id of closed) delete node.phaseTimings[id];
        // A scenario's signal plan replaces the whole plan of the junction (null: the automatic one).
        const plan = plans[node.id];
        if (plan === null) delete node.signalPlan;
        else if (plan !== undefined) node.signalPlan = clonePlan(plan);
        if (node.signalPlan && closed.size > 0)
            node.signalPlan = withoutRoads(node.signalPlan, closed);
        // Banned turns (OSM-09): a scenario's list replaces the junction's whole list.
        const bans = scenario.overrides.bans?.[node.id];
        if (bans !== undefined) {
            if (bans.length > 0) node.bannedTurns = cloneBans(bans);
            else delete node.bannedTurns;
        }
        if (node.bannedTurns && closed.size > 0) {
            const rest = withoutBansOn(node.bannedTurns, closed);
            if (rest) node.bannedTurns = rest;
            else delete node.bannedTurns;
        }
    }

    const trips = new Map<string, DemandEntry>();
    for (const d of out.demand ?? []) trips.set(pairKey(d.from, d.to), cloneTrip(d));
    for (const d of demand) {
        const key = pairKey(d.from, d.to);
        if (d.vehPerHour === 0) trips.delete(key);
        else trips.set(key, cloneTrip(d));
    }
    out.demand = [...trips.values()];
    // Driver behaviour (ADV-07): the scenario's values replace the base's; null means the defaults.
    const behaviour = scenario.overrides.behaviour;
    if (behaviour === null) delete out.behaviour;
    else if (behaviour !== undefined) out.behaviour = cloneBehaviour(behaviour);
    return out;
}

/** Applies a scenario to a base graph and returns a new plain Graph. The base is never changed. */
export function applyScenario(base: Graph, scenario: { overrides: ScenarioOverrides }): Graph {
    const file = applyScenarioJSON(JSON.parse(base.toJSON()) as GraphJSON, scenario);
    const graph = new Graph();
    graph.fromJSON(JSON.stringify(file));
    return graph;
}

export type DiffResult = { ok: true; overrides: ScenarioOverrides } | { ok: false; reason: string };

/**
 * Works out what a map differs from its base by. Fails (with a reason for the user) when the
 * difference is more than a scenario may hold: a junction or road added, removed (a road may be
 * closed) or moved, or a junction or road changed in a way other than the allowed ones.
 */
export function diffAgainstBase(base: GraphJSON, live: GraphJSON): DiffResult {
    const blocked: DiffResult = { ok: false, reason: LAYOUT_LOCKED_MESSAGE };

    // Junctions: same ids, same place, name, type and merge setting (ADV-09: a merge is part of the
    // layout, like the type).
    if (base.nodes.length !== live.nodes.length) return blocked;
    const baseNodes = new Map(base.nodes.map((n) => [n.id, n]));
    const lights: Record<string, PhaseTimings> = {};
    const liveNodes = new Map<string, SignalPlan | undefined>();
    const liveBans = new Map<string, BannedTurn[]>();
    for (const node of live.nodes) {
        const was = baseNodes.get(node.id);
        if (!was) return blocked;
        if (
            was.lat !== node.lat ||
            was.lng !== node.lng ||
            was.name !== node.name ||
            was.type !== node.type ||
            (was.merge === true) !== (node.merge === true)
        ) {
            return blocked;
        }
        for (const [edgeId, seconds] of Object.entries(node.phaseTimings)) {
            if (was.phaseTimings[edgeId] !== seconds) (lights[node.id] ??= {})[edgeId] = seconds;
        }
        liveNodes.set(node.id, node.signalPlan);
        liveBans.set(node.id, node.bannedTurns ?? []);
    }

    // Roads: every live road is a base road with the same shape and lane drop side; base roads that
    // are gone are closed.
    const liveEdges = new Map(live.edges.map((e) => [e.id, e]));
    const closed: string[] = [];
    const speeds: Record<string, number> = {};
    const lanes: Record<string, number> = {};
    const arrows: Record<string, (LaneArrow[] | null)[]> = {};
    const stopLists: Record<string, RoadStop[]> = {};
    const signs: Record<string, EndControl | null> = {};
    for (const edge of base.edges) {
        const now = liveEdges.get(edge.id);
        if (!now) {
            closed.push(edge.id);
            continue;
        }
        if (
            now.startNodeId !== edge.startNodeId ||
            now.endNodeId !== edge.endNodeId ||
            JSON.stringify(now.controlPoints) !== JSON.stringify(edge.controlPoints) ||
            now.laneDrop !== edge.laneDrop
        ) {
            return blocked;
        }
        if (now.speedLimit !== edge.speedLimit) speeds[edge.id] = now.speedLimit;
        if ((now.laneCount ?? 1) !== (edge.laneCount ?? 1)) lanes[edge.id] = now.laneCount ?? 1;
        if (arrowsKey(now.laneArrows) !== arrowsKey(edge.laneArrows)) {
            arrows[edge.id] = (trimArrows(now.laneArrows ?? []) ?? []).map((a) =>
                a === null ? null : [...a]
            );
        }
        if (stopsKey(now.stops) !== stopsKey(edge.stops)) {
            stopLists[edge.id] = cloneStops(now.stops ?? []);
        }
        if (now.endControl !== edge.endControl) signs[edge.id] = now.endControl ?? null;
    }
    if (live.edges.length !== base.edges.length - closed.length) return blocked;
    const closedSet = new Set(closed);
    for (const edge of base.edges) {
        const now = liveEdges.get(edge.id);
        if (!now) continue;
        const expected =
            edge.pairedEdgeId !== null && closedSet.has(edge.pairedEdgeId)
                ? null
                : edge.pairedEdgeId;
        if (now.pairedEdgeId !== expected) return blocked;
    }

    // Signal plans. A road closed in the scenario is also taken out of the base's plan, as applying
    // the scenario does, so a closed road alone does not count as a plan change.
    const plans: Record<string, SignalPlan | null> = {};
    for (const [nodeId, plan] of liveNodes) {
        const wasPlan = baseNodes.get(nodeId)?.signalPlan;
        const expected = wasPlan ? withoutRoads(wasPlan, closedSet) : undefined;
        if (planKey(plan) !== planKey(expected)) plans[nodeId] = plan ? clonePlan(plan) : null;
    }

    // Banned turns. As with plans, a closed road is also taken out of the base's list.
    const bans: Record<string, BannedTurn[]> = {};
    for (const [nodeId, list] of liveBans) {
        const wasList = withoutBansOn(baseNodes.get(nodeId)?.bannedTurns, closedSet) ?? [];
        if (bansKey(list) !== bansKey(wasList)) bans[nodeId] = cloneBans(list);
    }

    // Trips.
    const baseTrips = new Map((base.demand ?? []).map((d) => [pairKey(d.from, d.to), d]));
    const liveTrips = new Map((live.demand ?? []).map((d) => [pairKey(d.from, d.to), d]));
    const demand: DemandEntry[] = [];
    for (const [key, d] of liveTrips) {
        const was = baseTrips.get(key);
        if (was?.vehPerHour !== d.vehPerHour || !sameMix(was.mix, d.mix)) {
            demand.push(cloneTrip(d));
        }
    }
    for (const [key, d] of baseTrips) {
        if (!liveTrips.has(key)) demand.push({ from: d.from, to: d.to, vehPerHour: 0 });
    }

    const overrides: ScenarioOverrides = { lights, speeds, closed, demand };
    if (Object.keys(plans).length > 0) overrides.plans = plans;
    if (Object.keys(bans).length > 0) overrides.bans = bans;
    if (Object.keys(lanes).length > 0) overrides.lanes = lanes;
    if (Object.keys(arrows).length > 0) overrides.arrows = arrows;
    if (Object.keys(stopLists).length > 0) overrides.stops = stopLists;
    if (Object.keys(signs).length > 0) overrides.signs = signs;
    if (!sameBehaviour(base.behaviour ?? null, live.behaviour ?? null)) {
        overrides.behaviour = live.behaviour ? cloneBehaviour(live.behaviour) : null;
    }
    return { ok: true, overrides };
}

/** One line of the "what this scenario changes" list. */
export interface ChangeLine {
    text: string;
    /** Set on a closed road: the id to open again. */
    reopenEdgeId?: string;
}

/** The changes in plain words, using the base map's names. */
export function listChanges(base: GraphJSON, overrides: ScenarioOverrides): ChangeLine[] {
    const names = new Map(
        base.nodes.map((n) => [
            n.id,
            n.name.trim() !== '' ? n.name.trim() : `Junction ${n.id.split('_')[1] ?? n.id}`,
        ])
    );
    const name = (id: string): string => names.get(id) ?? id;
    const edges = new Map(base.edges.map((e) => [e.id, e]));
    const road = (id: string): string => {
        const e = edges.get(id);
        return e ? `Road from ${name(e.startNodeId)} to ${name(e.endNodeId)}` : id;
    };

    const lines: ChangeLine[] = [];
    for (const [nodeId, timings] of Object.entries(overrides.lights)) {
        const values = [...new Set(Object.values(timings))];
        const text =
            values.length === 1
                ? `Lights at ${name(nodeId)}: green ${values[0]} s`
                : `Lights at ${name(nodeId)}: green times changed`;
        lines.push({ text });
    }
    for (const [nodeId, plan] of Object.entries(overrides.plans ?? {})) {
        lines.push({
            text: plan
                ? `Signal plan at ${name(nodeId)}: ${plan.phases.length} ${plan.phases.length === 1 ? 'phase' : 'phases'}, ${cycleSeconds(plan)} s cycle`
                : `Signal plan at ${name(nodeId)}: automatic`,
        });
    }
    for (const [nodeId, list] of Object.entries(overrides.bans ?? {})) {
        lines.push({
            text:
                list.length === 0
                    ? `Banned turns at ${name(nodeId)}: none`
                    : `Banned turns at ${name(nodeId)}: ${list.length}`,
        });
    }
    for (const [edgeId, speed] of Object.entries(overrides.speeds)) {
        lines.push({ text: `${road(edgeId)}: speed limit ${speed} km/h` });
    }
    for (const [edgeId, count] of Object.entries(overrides.lanes ?? {})) {
        lines.push({ text: `${road(edgeId)}: ${count} ${count === 1 ? 'lane' : 'lanes'}` });
    }
    for (const edgeId of Object.keys(overrides.arrows ?? {})) {
        lines.push({ text: `${road(edgeId)}: lane arrows changed` });
    }
    for (const [edgeId, list] of Object.entries(overrides.stops ?? {})) {
        lines.push({
            text:
                list.length === 0
                    ? `${road(edgeId)}: stops taken out`
                    : `${road(edgeId)}: ${list.length} taxi and bus ${list.length === 1 ? 'stop' : 'stops'}`,
        });
    }
    for (const [edgeId, sign] of Object.entries(overrides.signs ?? {})) {
        const what =
            sign === 'stop' ? 'stop sign' : sign === 'give_way' ? 'give way sign' : 'no sign';
        lines.push({ text: `${road(edgeId)}: ${what} at the end` });
    }
    for (const edgeId of overrides.closed) {
        lines.push({ text: `${road(edgeId)}: closed`, reopenEdgeId: edgeId });
    }
    if (overrides.behaviour !== undefined) {
        lines.push({
            text: overrides.behaviour
                ? `Driver behaviour: ${behaviourText(overrides.behaviour)}`
                : 'Driver behaviour: the defaults',
        });
    }
    const baseTrips = new Map((base.demand ?? []).map((d) => [pairKey(d.from, d.to), d]));
    for (const d of overrides.demand) {
        const trip = `Trips from ${name(d.from)} to ${name(d.to)}`;
        const was = baseTrips.get(pairKey(d.from, d.to));
        const mix = sameMix(was?.mix, d.mix)
            ? ''
            : d.mix
              ? ', different vehicle mix'
              : ', all cars';
        lines.push({
            text:
                d.vehPerHour === 0
                    ? `${trip}: none`
                    : `${trip}: ${d.vehPerHour} vehicles an hour${mix}`,
        });
    }
    return lines;
}

/**
 * Keeps only the overrides that make sense on a map with these junctions and roads, and counts the
 * ones dropped. It reads untrusted data (a loaded file) as well as typed overrides.
 */
export function sanitiseOverrides(
    raw: unknown,
    nodeIds: ReadonlySet<string>,
    edgeIds: ReadonlySet<string>
): { overrides: ScenarioOverrides; dropped: number } {
    const overrides = emptyOverrides();
    let dropped = 0;
    if (!isObject(raw)) return { overrides, dropped: raw === undefined ? 0 : 1 };

    const inRange = (v: unknown, lo: number, hi: number): v is number =>
        typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

    if (isObject(raw.lights)) {
        for (const [nodeId, timings] of Object.entries(raw.lights)) {
            if (!isObject(timings)) {
                dropped++;
                continue;
            }
            for (const [edgeId, seconds] of Object.entries(timings)) {
                if (
                    nodeIds.has(nodeId) &&
                    edgeIds.has(edgeId) &&
                    inRange(seconds, LIMITS.phaseTime.min, LIMITS.phaseTime.max)
                ) {
                    (overrides.lights[nodeId] ??= {})[edgeId] = seconds;
                } else dropped++;
            }
        }
    }
    if (isObject(raw.plans)) {
        for (const [nodeId, plan] of Object.entries(raw.plans)) {
            if (!nodeIds.has(nodeId)) {
                dropped++;
            } else if (plan === null) {
                (overrides.plans ??= {})[nodeId] = null;
            } else {
                // Which roads belong to which junction is checked when the map is built from it.
                const read = readSignalPlan(plan, { inEdgeIds: edgeIds, outEdgeIds: edgeIds }, []);
                if (read) (overrides.plans ??= {})[nodeId] = read;
                else dropped++;
            }
        }
    }
    if (isObject(raw.bans)) {
        for (const [nodeId, list] of Object.entries(raw.bans)) {
            if (!nodeIds.has(nodeId)) {
                dropped++;
                continue;
            }
            // Which roads belong to which junction is checked when the map is built from it.
            const read = readBannedTurns(list, { inEdgeIds: edgeIds, outEdgeIds: edgeIds });
            dropped += read.dropped;
            (overrides.bans ??= {})[nodeId] = read.bans;
        }
    }
    if (isObject(raw.speeds)) {
        for (const [edgeId, speed] of Object.entries(raw.speeds)) {
            if (
                edgeIds.has(edgeId) &&
                inRange(speed, LIMITS.speedLimit.min, LIMITS.speedLimit.max)
            ) {
                overrides.speeds[edgeId] = speed;
            } else dropped++;
        }
    }
    if (isObject(raw.lanes)) {
        for (const [edgeId, count] of Object.entries(raw.lanes)) {
            if (edgeIds.has(edgeId) && isLaneCount(count)) {
                (overrides.lanes ??= {})[edgeId] = count;
            } else dropped++;
        }
    }
    if (isObject(raw.arrows)) {
        for (const [edgeId, list] of Object.entries(raw.arrows)) {
            const read = edgeIds.has(edgeId) ? readArrowList(list) : null;
            if (read) (overrides.arrows ??= {})[edgeId] = read;
            else dropped++;
        }
    }
    if (isObject(raw.stops)) {
        for (const [edgeId, list] of Object.entries(raw.stops)) {
            if (!edgeIds.has(edgeId) || !Array.isArray(list)) {
                dropped++;
                continue;
            }
            const read = readStopList(list);
            dropped += read.dropped;
            (overrides.stops ??= {})[edgeId] = read.stops;
        }
    }
    if (isObject(raw.signs)) {
        for (const [edgeId, sign] of Object.entries(raw.signs)) {
            if (edgeIds.has(edgeId) && (sign === null || sign === 'stop' || sign === 'give_way')) {
                (overrides.signs ??= {})[edgeId] = sign;
            } else dropped++;
        }
    }
    if (Array.isArray(raw.closed)) {
        for (const id of raw.closed) {
            if (typeof id === 'string' && edgeIds.has(id) && !overrides.closed.includes(id)) {
                overrides.closed.push(id);
            } else dropped++;
        }
    }
    if (Array.isArray(raw.demand)) {
        const seen = new Set<string>();
        for (const d of raw.demand) {
            if (
                isObject(d) &&
                typeof d.from === 'string' &&
                typeof d.to === 'string' &&
                d.from !== d.to &&
                nodeIds.has(d.from) &&
                nodeIds.has(d.to) &&
                isValidRate(d.vehPerHour) &&
                !seen.has(pairKey(d.from, d.to))
            ) {
                seen.add(pairKey(d.from, d.to));
                const trip: DemandEntry = { from: d.from, to: d.to, vehPerHour: d.vehPerHour };
                const mix = normaliseMix(d.mix);
                if (mix) trip.mix = mix;
                overrides.demand.push(trip);
            } else dropped++;
        }
    }
    if (raw.behaviour === null) overrides.behaviour = null;
    else if (raw.behaviour !== undefined) {
        if (isValidBehaviour(raw.behaviour)) overrides.behaviour = cloneBehaviour(raw.behaviour);
        else dropped++;
    }
    // A closed road cannot also have its own speed, lane count or green time.
    for (const id of overrides.closed) {
        delete overrides.speeds[id];
        if (overrides.lanes) delete overrides.lanes[id];
        if (overrides.arrows) delete overrides.arrows[id];
        if (overrides.stops) delete overrides.stops[id];
        if (overrides.signs) delete overrides.signs[id];
    }
    if (overrides.arrows && Object.keys(overrides.arrows).length === 0) delete overrides.arrows;
    if (overrides.stops && Object.keys(overrides.stops).length === 0) delete overrides.stops;
    if (overrides.lanes && Object.keys(overrides.lanes).length === 0) delete overrides.lanes;
    if (overrides.signs && Object.keys(overrides.signs).length === 0) delete overrides.signs;
    return { overrides, dropped };
}

/** The lane arrows of a road as text, so two lists with the same arrows compare equal. */
function arrowsKey(list: readonly (readonly LaneArrow[] | null)[] | undefined): string {
    const trimmed = trimArrows((list ?? []).map((a) => (a === null ? null : [...a])));
    return trimmed === null
        ? ''
        : JSON.stringify(trimmed.map((a) => (a === null ? null : sortedArrows(a))));
}

/** Reads a list of lane arrows from a scenario file: null when any lane's entry cannot be read. */
function readArrowList(raw: unknown): (LaneArrow[] | null)[] | null {
    if (!Array.isArray(raw) || raw.length > MAX_LANES) return null;
    const out: (LaneArrow[] | null)[] = [];
    for (const item of raw as unknown[]) {
        if (item === null) out.push(null);
        else if (Array.isArray(item) && item.length > 0 && item.every(isLaneArrow)) {
            out.push(sortedArrows(item as LaneArrow[]));
        } else return null;
    }
    return out;
}

/** The scenario's run defaults, with anything missing or out of range replaced by the default. */
function readRun(raw: unknown): ScenarioRun {
    const run = { ...DEFAULT_SCENARIO_RUN };
    if (!isObject(raw)) return run;
    if (isValidSeed(raw.seed)) run.seed = raw.seed;
    const within = (v: unknown, lo: number, hi: number): v is number =>
        typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    if (within(raw.warmupSeconds, 0, 86_400)) run.warmupSeconds = raw.warmupSeconds;
    if (within(raw.durationSeconds, 1, 86_400)) run.durationSeconds = raw.durationSeconds;
    if (within(raw.runs, 1, 1000) && Number.isInteger(raw.runs)) run.runs = raw.runs;
    return run;
}

/** A scenario name tidied for display: trimmed, no line breaks, not too long. Null when empty. */
export function cleanName(raw: string): string | null {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS);
    return name === '' ? null : name;
}

/**
 * Reads the scenarios of a map file against its (already checked) base map. A scenario that is
 * not an object or has no usable id is skipped with a warning; bad overrides inside one are dropped
 * with one warning for that scenario. Never throws.
 */
export function parseScenarios(
    raw: unknown,
    activeRaw: unknown,
    base: GraphJSON
): { scenarios: ScenarioJSON[]; activeId: string | null; warnings: string[] } {
    const warnings: string[] = [];
    const scenarios: ScenarioJSON[] = [];
    if (raw === undefined || raw === null) return { scenarios, activeId: null, warnings };
    if (!Array.isArray(raw)) {
        warnings.push('The saved scenarios were not a list, so they were ignored.');
        return { scenarios, activeId: null, warnings };
    }
    const nodeIds = new Set(base.nodes.map((n) => n.id));
    const edgeIds = new Set(base.edges.map((e) => e.id));
    const ids = new Set<string>();
    raw.forEach((item, i) => {
        const label = `Scenario ${i + 1}`;
        if (scenarios.length >= MAX_SCENARIOS) {
            if (scenarios.length === MAX_SCENARIOS && i === MAX_SCENARIOS) {
                warnings.push(`Only the first ${MAX_SCENARIOS} scenarios were loaded.`);
            }
            return;
        }
        if (!isObject(item) || typeof item.id !== 'string' || item.id.trim() === '') {
            warnings.push(`${label} was skipped because it has no id.`);
            return;
        }
        if (ids.has(item.id)) {
            warnings.push(`${label} was skipped because its id is used twice.`);
            return;
        }
        ids.add(item.id);
        const name = typeof item.name === 'string' ? cleanName(item.name) : null;
        const notes = typeof item.notes === 'string' ? item.notes.slice(0, MAX_NOTES_CHARS) : '';
        const { overrides, dropped } = sanitiseOverrides(item.overrides, nodeIds, edgeIds);
        if (dropped > 0) {
            warnings.push(
                `${name ?? label}: ${dropped} ${dropped === 1 ? 'change was' : 'changes were'} dropped because the road or junction is not on the map or the value is not allowed.`
            );
        }
        scenarios.push({
            id: item.id,
            name: name ?? label,
            notes,
            overrides,
            run: readRun(item.run),
        });
    });
    const activeId =
        typeof activeRaw === 'string' && scenarios.some((s) => s.id === activeRaw)
            ? activeRaw
            : null;
    return { scenarios, activeId, warnings };
}

/** The next free id for a new scenario: "scenario_1", "scenario_2" and so on. */
export function newScenarioId(scenarios: readonly { id: string }[]): string {
    let n = scenarios.length + 1;
    const taken = new Set(scenarios.map((s) => s.id));
    while (taken.has(`scenario_${n}`)) n++;
    return `scenario_${n}`;
}

/** A name that no other scenario uses: "Scenario 2" becomes "Scenario 2 (2)" if taken. */
export function uniqueName(wanted: string, scenarios: readonly { name: string }[]): string {
    const taken = new Set(scenarios.map((s) => s.name.toLowerCase()));
    if (!taken.has(wanted.toLowerCase())) return wanted;
    let n = 2;
    while (taken.has(`${wanted} (${n})`.toLowerCase())) n++;
    return `${wanted} (${n})`;
}
