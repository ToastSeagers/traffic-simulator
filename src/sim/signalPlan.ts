import { isTurnBanned } from './bannedTurns';
import { edgeEndHeading } from './geometry';
import type { Edge, Node } from './graph';
import { getCardinalDirection, getPhaseGreenSeconds, groupEdgesIntoPhases } from './phaseGroups';
import { classifyTurn } from './routing';
import type { TurnKind } from './routing';
import type {
    ActuatedPhase,
    DetectorSpec,
    PlanMovement,
    Recall,
    SignalPhase,
    SignalPlan,
} from './types';
import { MAX_LANES } from './lanes';
import { laneWords, lanesOffered, staleLanes } from './laneGroups';
import { LIMITS } from './validate';

/**
 * Signal plans (CORE-10). A plan is plain data stored on a traffic light node: the phases in the
 * order they run, each with the movements (road in, road out) that have green, and its own green,
 * amber and all-red times. This file builds the automatic plan, reads and checks a plan from a
 * file, edits a plan and lists what looks wrong with one. It never touches the simulation: the
 * controller in `signals.ts` runs whatever plan it is given.
 */

export const DEFAULT_AMBER_SECONDS = 3;
export const DEFAULT_ALL_RED_SECONDS = 2;
/** What an actuated phase does when nothing else is set (ADV-06). */
export const DEFAULT_ACTUATED: Readonly<ActuatedPhase> = {
    minGreen: 7,
    maxGreen: 40,
    extension: 3,
    recall: 'none',
};
/** Where an actuated plan's detectors sit when nothing else is set: at the line and 40 m back (ADV-06). */
export const DEFAULT_DETECTORS: Readonly<DetectorSpec> = { stopLine: 2, advance: 40 };
const RECALLS: readonly Recall[] = ['none', 'min', 'max'];

/** The actuated settings of a phase, with defaults filled in. Never longer a minimum than a maximum. */
export function actuatedOf(phase: SignalPhase): ActuatedPhase {
    const a = { ...DEFAULT_ACTUATED, ...phase.actuated };
    return { ...a, maxGreen: Math.max(a.maxGreen, a.minGreen) };
}

/** Where the plan's detectors sit, with defaults filled in. */
export function detectorsOf(plan: SignalPlan): DetectorSpec {
    return { ...DEFAULT_DETECTORS, ...plan.detectors };
}

export const isActuated = (plan: SignalPlan): boolean => plan.mode === 'actuated';

/** The most phases one plan may have. */
export const MAX_PHASES = 12;
const MAX_NAME_CHARS = 40;

/** A movement with its roads looked up, and how it turns. */
export interface MovementEdges {
    inEdge: Edge;
    outEdge: Edge;
    turn: TurnKind;
}

export const movementKey = (m: PlanMovement): string => `${m.inEdgeId}>${m.outEdgeId}`;

/** Roads that end at a node, in the order the map lists them. */
export function incomingEdgesOf(node: Node, edges: Iterable<Edge>): Edge[] {
    const incoming: Edge[] = [];
    for (const edge of edges) if (edge.endNode === node) incoming.push(edge);
    return incoming;
}

/**
 * Every movement a vehicle could make through a node: each road in with each road out. A U-turn
 * is only possible at a dead end (the same rule routing and the junction table use).
 */
export function possibleMovements(node: Node, incoming: readonly Edge[]): MovementEdges[] {
    const deadEnd = node.edges.length === 1;
    const out: MovementEdges[] = [];
    for (const inEdge of incoming) {
        for (const outEdge of node.edges) {
            const turn = classifyTurn(inEdge, outEdge);
            if (turn === 'uturn' && !deadEnd) continue;
            // A banned turn (OSM-09) is not a movement: the automatic plan leaves it out and the
            // plan editor does not offer it.
            if (isTurnBanned(node, inEdge.id, outEdge.id)) continue;
            out.push({ inEdge, outEdge, turn });
        }
    }
    return out;
}

/** The turns banned at a node whose roads are still there, in the order they were banned. */
export function bannedMovements(node: Node, incoming: readonly Edge[]): MovementEdges[] {
    const out: MovementEdges[] = [];
    for (const [fromId, toId] of node.bannedTurns ?? []) {
        const inEdge = incoming.find((e) => e.id === fromId);
        const outEdge = node.edges.find((e) => e.id === toId);
        if (inEdge && outEdge) out.push({ inEdge, outEdge, turn: classifyTurn(inEdge, outEdge) });
    }
    return out;
}

/** The plain-words heading of the traffic on a road as it reaches the node, for example "North". */
export function approachHeading(inEdge: Edge): string {
    let degrees = (edgeEndHeading(inEdge) * 180) / Math.PI;
    if (degrees < 0) degrees += 360;
    return getCardinalDirection(degrees);
}

const TURN_WORDS: Record<TurnKind, string> = {
    through: 'straight on',
    left: 'left',
    right: 'right',
    uturn: 'U-turn',
};

/** "Heading North: right". Plain words, so a user can tell the movements of a junction apart. */
export function describeMovement(m: { inEdge: Edge; turn: TurnKind }): string {
    return `Heading ${approachHeading(m.inEdge)}: ${TURN_WORDS[m.turn]}`;
}

/**
 * The plan a light runs when nobody has set one: the roads grouped into phases by where they
 * point (opposite roads together), each phase giving green to every movement of its roads, with
 * the green times the node already has and the standard amber and all-red. This reproduces what
 * lights did before plans existed.
 */
export function autoPlan(node: Node, incoming: readonly Edge[]): SignalPlan {
    const all = possibleMovements(node, incoming);
    const phases: SignalPhase[] = [];
    for (const group of groupEdgesIntoPhases([...incoming])) {
        const movements = all
            .filter((m) => group.edges.includes(m.inEdge))
            .map((m) => ({ inEdgeId: m.inEdge.id, outEdgeId: m.outEdge.id }));
        phases.push({
            id: `phase_${phases.length + 1}`,
            name: group.label,
            movements,
            green: getPhaseGreenSeconds(node, group.edges),
            amber: DEFAULT_AMBER_SECONDS,
            allRed: DEFAULT_ALL_RED_SECONDS,
        });
    }
    return { offset: 0, phases };
}

/**
 * Is this the node's own plan in use? False when the node has none, or none of the movements in
 * it match the roads (a plan that has lost all its roads must not leave the junction with no
 * green at all), so the automatic plan runs.
 */
export function ownPlan(node: Node, incoming: readonly Edge[]): SignalPlan | null {
    const own = node.signalPlan;
    return own && hasUsableMovement(own, incoming, node) ? own : null;
}

/** True when some phase of the plan names a movement between roads that are on this node. */
function hasUsableMovement(plan: SignalPlan, incoming: readonly Edge[], node: Node): boolean {
    const ins = new Set(incoming.map((e) => e.id));
    const outs = new Set(node.edges.map((e) => e.id));
    return plan.phases.some((p) =>
        p.movements.some((m) => ins.has(m.inEdgeId) && outs.has(m.outEdgeId))
    );
}

/** The plan a node runs now: its own, or the automatic one (see `ownPlan`). */
export function effectivePlan(node: Node, incoming: readonly Edge[]): SignalPlan {
    return ownPlan(node, incoming) ?? autoPlan(node, incoming);
}

/** Seconds from the start of one run through the plan to the same point again. */
export function cycleSeconds(plan: SignalPlan): number {
    return plan.phases.reduce((sum, p) => sum + p.green + p.amber + p.allRed, 0);
}

// ---------------------------------------------------------------------------------------------
// Reading a plan from a file or a scenario
// ---------------------------------------------------------------------------------------------

const isLaneNumber = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MAX_LANES;

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/** Which roads a plan may name: those that end at its node and those that start there. */
export interface PlanRoads {
    inEdgeIds: ReadonlySet<string>;
    outEdgeIds: ReadonlySet<string>;
}

const clampTo = (v: number, { min, max }: { min: number; max: number }): number =>
    Math.min(max, Math.max(min, v));

/**
 * Reads a plan from untrusted data. Anything unreadable is repaired or dropped and one line is
 * added to `notes` for each kind of repair. Returns null when nothing usable is left, in which
 * case the junction runs the automatic plan.
 */
export function readSignalPlan(raw: unknown, roads: PlanRoads, notes: string[]): SignalPlan | null {
    if (!isObject(raw) || !Array.isArray(raw.phases)) {
        notes.push('the signal plan could not be read');
        return null;
    }
    let offset = 0;
    if (raw.offset !== undefined) {
        if (typeof raw.offset === 'number' && Number.isFinite(raw.offset)) {
            offset = clampTo(raw.offset, LIMITS.signalOffset);
            if (offset !== raw.offset) notes.push('the signal offset was outside its range');
        } else notes.push('the signal offset could not be read');
    }
    const phases: SignalPhase[] = [];
    const ids = new Set<string>();
    let droppedMovements = 0;
    let repairedTimes = 0;
    let repairedLanes = 0;
    let droppedPhases = 0;
    const time = (v: unknown, limits: { min: number; max: number }, fallback: number): number => {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
            repairedTimes++;
            return fallback;
        }
        const clamped = clampTo(v, limits);
        if (clamped !== v) repairedTimes++;
        return clamped;
    };
    for (const item of raw.phases) {
        if (phases.length >= MAX_PHASES || !isObject(item)) {
            droppedPhases++;
            continue;
        }
        let id = typeof item.id === 'string' && item.id.trim() !== '' ? item.id : '';
        if (id === '' || ids.has(id)) {
            let n = phases.length + 1;
            while (ids.has(`phase_${n}`)) n++;
            id = `phase_${n}`;
        }
        ids.add(id);
        const name =
            typeof item.name === 'string' && item.name.trim() !== ''
                ? item.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS)
                : `Phase ${phases.length + 1}`;
        const movements: PlanMovement[] = [];
        const seen = new Set<string>();
        for (const m of Array.isArray(item.movements) ? item.movements : []) {
            if (
                !isObject(m) ||
                typeof m.inEdgeId !== 'string' ||
                typeof m.outEdgeId !== 'string' ||
                !roads.inEdgeIds.has(m.inEdgeId) ||
                !roads.outEdgeIds.has(m.outEdgeId)
            ) {
                droppedMovements++;
                continue;
            }
            const movement: PlanMovement = { inEdgeId: m.inEdgeId, outEdgeId: m.outEdgeId };
            if (m.lanes !== undefined) {
                // A lane group (version 12): whole lane numbers 0 to 3, each once, in order.
                const lanes = Array.isArray(m.lanes)
                    ? [...new Set(m.lanes.filter(isLaneNumber))].sort((a, b) => a - b)
                    : [];
                if (lanes.length > 0) movement.lanes = lanes;
                else repairedLanes++;
            }
            if (seen.has(movementKey(movement))) continue;
            seen.add(movementKey(movement));
            movements.push(movement);
        }
        const phase: SignalPhase = {
            id,
            name,
            movements,
            green: time(item.green, LIMITS.phaseTime, 15),
            amber: time(item.amber, LIMITS.amberTime, DEFAULT_AMBER_SECONDS),
            allRed: time(item.allRed, LIMITS.allRedTime, DEFAULT_ALL_RED_SECONDS),
        };
        if (item.actuated !== undefined) {
            const a = readActuated(item.actuated, time);
            if (a) phase.actuated = a;
        }
        phases.push(phase);
    }
    if (droppedPhases > 0) notes.push(`${droppedPhases} phases could not be used`);
    if (droppedMovements > 0)
        notes.push(`${droppedMovements} movements used roads that are not there`);
    if (repairedTimes > 0) notes.push(`${repairedTimes} times were missing or outside their range`);
    if (repairedLanes > 0)
        notes.push(
            `${repairedLanes} lane groups could not be read, so those movements use every lane`
        );
    if (phases.length === 0) return null;
    const plan: SignalPlan = { offset, phases };
    if (raw.mode !== undefined) {
        if (raw.mode === 'actuated') plan.mode = 'actuated';
        else if (raw.mode !== 'fixed')
            notes.push('the signal mode could not be read, so it runs fixed');
    }
    if (raw.detectors !== undefined) {
        if (isObject(raw.detectors)) {
            const d = raw.detectors;
            plan.detectors = {
                stopLine: time(d.stopLine, LIMITS.stopLineDetector, DEFAULT_DETECTORS.stopLine),
                advance: time(d.advance, LIMITS.advanceDetector, DEFAULT_DETECTORS.advance),
            };
        } else notes.push('the detector positions could not be read');
    }
    return plan;
}

/** Reads one phase's actuated settings: bad values are repaired to the defaults (counted by `time`). */
function readActuated(
    raw: unknown,
    time: (v: unknown, limits: { min: number; max: number }, fallback: number) => number
): ActuatedPhase | null {
    if (!isObject(raw)) return null;
    const minGreen = time(raw.minGreen, LIMITS.minGreen, DEFAULT_ACTUATED.minGreen);
    const maxGreen = Math.max(
        minGreen,
        time(raw.maxGreen, LIMITS.maxGreen, DEFAULT_ACTUATED.maxGreen)
    );
    const extension = time(raw.extension, LIMITS.extension, DEFAULT_ACTUATED.extension);
    const recall = RECALLS.find((r) => r === raw.recall) ?? 'none';
    return { minGreen, maxGreen, extension, recall };
}

/** A copy of a plan that shares nothing with it. */
export function clonePlan(plan: SignalPlan): SignalPlan {
    const out: SignalPlan = {
        offset: plan.offset,
        phases: plan.phases.map((p) => {
            const copy: SignalPhase = {
                id: p.id,
                name: p.name,
                movements: p.movements.map((m) => {
                    const copy: PlanMovement = { inEdgeId: m.inEdgeId, outEdgeId: m.outEdgeId };
                    if (m.lanes) copy.lanes = [...m.lanes];
                    return copy;
                }),
                green: p.green,
                amber: p.amber,
                allRed: p.allRed,
            };
            if (p.actuated) copy.actuated = { ...p.actuated };
            return copy;
        }),
    };
    if (plan.mode) out.mode = plan.mode;
    if (plan.detectors) out.detectors = { ...plan.detectors };
    return out;
}

/** A string that is the same for two plans that mean the same thing (field order does not matter). */
export function planKey(plan: SignalPlan | null | undefined): string {
    if (!plan) return 'none';
    // A fixed plan with no actuated settings keeps the key it had before ADV-06.
    const extra =
        plan.mode !== undefined ||
        plan.detectors !== undefined ||
        plan.phases.some((p) => p.actuated !== undefined);
    return JSON.stringify([
        plan.offset,
        plan.phases.map((p) => [
            p.id,
            p.name,
            p.green,
            p.amber,
            p.allRed,
            // A lane group is part of the key; a plan with none keeps the key it had before ADV-03.
            p.movements.map((m) =>
                m.lanes ? `${movementKey(m)}#${m.lanes.join('')}` : movementKey(m)
            ),
            ...(p.actuated
                ? [
                      p.actuated.minGreen,
                      p.actuated.maxGreen,
                      p.actuated.extension,
                      p.actuated.recall,
                  ]
                : []),
        ]),
        ...(extra ? [plan.mode ?? 'fixed', plan.detectors ?? null] : []),
    ]);
}

export const samePlan = (
    a: SignalPlan | null | undefined,
    b: SignalPlan | null | undefined
): boolean => planKey(a) === planKey(b);

/** The plan with every movement that uses a road in `gone` taken out. */
export function withoutRoads(plan: SignalPlan, gone: ReadonlySet<string>): SignalPlan {
    const out = clonePlan(plan);
    for (const p of out.phases) {
        p.movements = p.movements.filter((m) => !gone.has(m.inEdgeId) && !gone.has(m.outEdgeId));
    }
    return out;
}

/** The plan with every road id replaced as `rename` says (a road that was split keeps its place). */
export function renamedRoads(plan: SignalPlan, rename: ReadonlyMap<string, string>): SignalPlan {
    const out = clonePlan(plan);
    for (const p of out.phases) {
        for (const m of p.movements) {
            m.inEdgeId = rename.get(m.inEdgeId) ?? m.inEdgeId;
            m.outEdgeId = rename.get(m.outEdgeId) ?? m.outEdgeId;
        }
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// Editing a plan (all of these change the plan they are given)
// ---------------------------------------------------------------------------------------------

/** Adds an empty phase at the end, with standard times. Returns it. */
export function addPhase(plan: SignalPlan): SignalPhase | null {
    if (plan.phases.length >= MAX_PHASES) return null;
    let n = plan.phases.length + 1;
    while (plan.phases.some((p) => p.id === `phase_${n}`)) n++;
    const phase: SignalPhase = {
        id: `phase_${n}`,
        name: `Phase ${plan.phases.length + 1}`,
        movements: [],
        green: 15,
        amber: DEFAULT_AMBER_SECONDS,
        allRed: DEFAULT_ALL_RED_SECONDS,
    };
    plan.phases.push(phase);
    return phase;
}

/** Removes a phase. The last phase cannot be removed (a light needs at least one). */
export function removePhase(plan: SignalPlan, phaseId: string): boolean {
    const i = plan.phases.findIndex((p) => p.id === phaseId);
    if (i < 0 || plan.phases.length <= 1) return false;
    plan.phases.splice(i, 1);
    return true;
}

/** Moves a phase one place earlier (-1) or later (+1) in the order. */
export function movePhase(plan: SignalPlan, phaseId: string, step: -1 | 1): boolean {
    const i = plan.phases.findIndex((p) => p.id === phaseId);
    const j = i + step;
    if (i < 0 || j < 0 || j >= plan.phases.length) return false;
    const [phase] = plan.phases.splice(i, 1);
    plan.phases.splice(j, 0, phase as SignalPhase);
    return true;
}

/** Gives a movement green in a phase. False when it already had it there. */
export function addMovement(plan: SignalPlan, phaseId: string, m: PlanMovement): boolean {
    const phase = plan.phases.find((p) => p.id === phaseId);
    if (!phase || phase.movements.some((x) => movementKey(x) === movementKey(m))) return false;
    phase.movements.push({ inEdgeId: m.inEdgeId, outEdgeId: m.outEdgeId });
    return true;
}

/** Takes a movement out of a phase. */
export function removeMovement(plan: SignalPlan, phaseId: string, m: PlanMovement): boolean {
    const phase = plan.phases.find((p) => p.id === phaseId);
    if (!phase) return false;
    const before = phase.movements.length;
    phase.movements = phase.movements.filter((x) => movementKey(x) !== movementKey(m));
    return phase.movements.length !== before;
}

/** Moves a movement from one phase to another (it keeps no green in the first). */
export function moveMovement(
    plan: SignalPlan,
    fromPhaseId: string,
    toPhaseId: string,
    m: PlanMovement
): boolean {
    if (fromPhaseId === toPhaseId) return false;
    const lanes = plan.phases
        .find((p) => p.id === fromPhaseId)
        ?.movements.find((x) => movementKey(x) === movementKey(m))?.lanes;
    if (!removeMovement(plan, fromPhaseId, m)) return false;
    if (addMovement(plan, toPhaseId, m) && lanes) {
        const moved = plan.phases
            .find((p) => p.id === toPhaseId)
            ?.movements.find((x) => movementKey(x) === movementKey(m));
        if (moved) moved.lanes = [...lanes];
    }
    return true;
}

// ---------------------------------------------------------------------------------------------
// What looks wrong with a plan
// ---------------------------------------------------------------------------------------------

/** What `planProblems` needs from a junction table entry (a `Junction` fits). */
export interface ClashSource {
    byId: ReadonlyMap<string, { rank: number; conflictKinds: ReadonlyMap<string, unknown> }>;
}

export interface PlanProblem {
    kind: 'road-never-green' | 'movement-never-green' | 'empty-phase' | 'clash' | 'lane-group';
    text: string;
}

/**
 * Things a user should know about a plan, in plain words:
 * - a road with no movement in any phase (cars on it wait forever; this is what a road added to
 *   a junction with a plan looks like until it is placed);
 * - movements that never get green (a car whose route needs one waits forever);
 * - a phase with no movements;
 * - two movements in one phase that cross or merge when neither gives way. A right turn gives
 *   way to oncoming traffic by itself (CORE-08), so only pairs of through or left movements count.
 */
export function planProblems(
    node: Node,
    incoming: readonly Edge[],
    plan: SignalPlan,
    junction?: ClashSource | null
): PlanProblem[] {
    const problems: PlanProblem[] = [];
    const all = possibleMovements(node, incoming);
    const given = new Set(plan.phases.flatMap((p) => p.movements.map(movementKey)));

    const roadsWithGreen = new Set(plan.phases.flatMap((p) => p.movements.map((m) => m.inEdgeId)));
    for (const e of incoming) {
        if (!roadsWithGreen.has(e.id)) {
            problems.push({
                kind: 'road-never-green',
                text: `Traffic heading ${approachHeading(e)} never gets green. Add its movements to a phase.`,
            });
        }
    }
    const lost = all.filter(
        (m) => roadsWithGreen.has(m.inEdge.id) && !given.has(movementKey(toPlan(m)))
    );
    if (lost.length > 0) {
        const names = lost.map(describeMovement).join('; ');
        problems.push({
            kind: 'movement-never-green',
            text: `${lost.length === 1 ? 'This movement never gets' : 'These movements never get'} green, so a car that needs ${lost.length === 1 ? 'it' : 'one'} will wait forever: ${names}.`,
        });
    }
    for (const p of plan.phases) {
        if (p.movements.length === 0) {
            problems.push({
                kind: 'empty-phase',
                text: `${p.name} has no movements, so every road stays red for ${p.green} s.`,
            });
        }
    }
    const infos = new Map(all.map((m) => [movementKey(toPlan(m)), m]));
    for (const p of plan.phases) {
        for (const m of p.movements) {
            const info = infos.get(movementKey(m));
            if (!info || !m.lanes) continue;
            const offered = lanesOffered(info.inEdge, info.outEdge);
            const stale = staleLanes(m.lanes, offered);
            if (stale.length === 0) continue;
            const none = stale.length === new Set(m.lanes).size;
            problems.push({
                kind: 'lane-group',
                text: `${p.name}: "${describeMovement(info)}" has green for ${laneWords(stale)}, which cannot make that turn now. ${none ? 'No lane in its group can, so every lane that can make the turn gets green.' : 'That lane is left out.'} Pick the lanes again to clear this.`,
            });
        }
    }
    if (junction) {
        const turns = new Map(all.map((m) => [movementKey(toPlan(m)), m]));
        for (const p of plan.phases) {
            const keys = p.movements.map(movementKey);
            for (let i = 0; i < keys.length; i++) {
                for (let j = i + 1; j < keys.length; j++) {
                    const a = junction.byId.get(keys[i] as string);
                    const b = junction.byId.get(keys[j] as string);
                    if (!a || !b || a.rank !== 1 || b.rank !== 1) continue;
                    if (!a.conflictKinds.has(keys[j] as string)) continue;
                    const ma = turns.get(keys[i] as string);
                    const mb = turns.get(keys[j] as string);
                    if (!ma || !mb) continue;
                    problems.push({
                        kind: 'clash',
                        text: `${p.name}: "${describeMovement(ma)}" and "${describeMovement(mb)}" cross and neither gives way, so cars will drive through each other.`,
                    });
                }
            }
        }
    }
    return problems;
}

const toPlan = (m: MovementEdges): PlanMovement => ({
    inEdgeId: m.inEdge.id,
    outEdgeId: m.outEdge.id,
});
