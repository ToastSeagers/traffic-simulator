import type { EdgeOccupancy } from './following';
import { cachedEdgeLength, edgeEndHeading, edgeStartHeading } from './geometry';
import type { Edge, Graph, Node } from './graph';
import type { EndControl } from './types';
import { mergeApplies } from './merges';
import { DEFAULT_PARAMS } from './params';
import { classifyTurn } from './routing';
import type { TurnKind } from './routing';
import type { Vehicle } from './vehicle';

/**
 * Giving way at junctions with no signal (CORE-06; design sim-core.md sections 13 and 14).
 *
 * A junction is a list of movements, one for each (road in, road out) pair. Each movement has a
 * rank and a list of the movements it conflicts with. A vehicle that wants to take a movement
 * asks `canEnter`, a pure function of the movement, the other vehicles heading for the junction
 * and the parameters. The physics treats a refusal as a stopped obstacle at the stop line.
 */

export type DrivingSide = 'left' | 'right';

export type MovementClass =
    | 'majorThrough'
    | 'majorLeft'
    | 'majorRight'
    | 'minorLeft'
    | 'minorThrough'
    | 'minorRight'
    | 'uturn';

/** How two movements at one node meet. */
export type ConflictKind = 'cross' | 'merge';

/** The values `canEnter` and the builders read. Defaults come from `DEFAULT_PARAMS`. */
export interface JunctionParams {
    drivingSide: DrivingSide;
    /** Degrees. A heading change up to this either way is through. */
    throughAngleDegrees: number;
    /** m, see `DEFAULT_PARAMS.junction`. */
    scanDistance: number;
    clearDistance: number;
    /** m/s, a vehicle slower than this is stopped in a queue. */
    queuedSpeed: number;
    /** s, by class. */
    gap: Record<'majorRight' | 'minorLeft' | 'minorThrough' | 'minorRight' | 'uturn', GapValues>;
}

export interface GapValues {
    criticalGap: number;
    followUp: number;
}

export const DEFAULT_JUNCTION_PARAMS: JunctionParams = {
    drivingSide: DEFAULT_PARAMS.drivingSide,
    throughAngleDegrees: DEFAULT_PARAMS.routing.throughAngleDegrees,
    scanDistance: DEFAULT_PARAMS.junction.scanDistance,
    clearDistance: DEFAULT_PARAMS.junction.clearDistance,
    queuedSpeed: DEFAULT_PARAMS.junction.queuedSpeed,
    gap: DEFAULT_PARAMS.gap,
};

/** The rank of each class: a movement gives way to every conflicting movement of a smaller rank. */
export const CLASS_RANK: Record<MovementClass, 1 | 2 | 3 | 4> = {
    majorThrough: 1,
    majorLeft: 1,
    majorRight: 2,
    minorLeft: 2,
    minorThrough: 3,
    minorRight: 4,
    uturn: 4,
};

/** One way through a junction: from one road in to one road out. */
export interface Movement {
    /** `${inEdgeId}>${outEdgeId}` */
    id: string;
    nodeId: string;
    inEdge: Edge;
    outEdge: Edge;
    turn: TurnKind;
    /** True when the road it arrives on is part of the junction's main road. */
    major: boolean;
    /**
     * The sign at the end of the road it arrives on (CORE-17), at a junction with no signal and no
     * all-way stop; null for no sign. A movement with a sign gives way to every conflicting
     * movement from a road without one, whatever the ranks say (`signRelation`).
     */
    sign: EndControl | null;
    cls: MovementClass;
    rank: 1 | 2 | 3 | 4;
    /** s. Zero for the classes that do not give way. */
    criticalGap: number;
    followUp: number;
    /** rad: direction from the node towards the road the movement arrives on (for the right-hand tie-break). */
    inAngle: number;
    /** Every movement it conflicts with, and how. Empty when it meets nothing. */
    conflicts: { movementId: string; kind: ConflictKind }[];
    /** The same list as a lookup. */
    conflictKinds: Map<string, ConflictKind>;
}

/** Where vehicles bound for one movement may be found: a road upstream of its stop line. */
export interface Feeder {
    edge: Edge;
    /** Metres from the end of `edge` to the stop line of the movement (0 for its own road). */
    offset: number;
    /** How many roads lie between `edge` and the movement's road in (0 for the road itself). */
    hops: number;
}

/**
 * How a junction is controlled. `priority`: no sign or light, a main road gives priority (CORE-06).
 * `allWayStop`: a `stop_sign` node, every road stops and takes turns (CORE-07). `signal`: a
 * `traffic_light` node: the light decides who goes, and a right turn on green still gives way to
 * the oncoming traffic that has green too (CORE-08).
 */
export type JunctionControl = 'priority' | 'allWayStop' | 'signal';

export interface Junction {
    nodeId: string;
    control: JunctionControl;
    movements: Movement[];
    byId: Map<string, Movement>;
    /** Where to look for vehicles heading for a movement, by movement id. */
    feeders: Map<string, Feeder[]>;
}

/** All the junctions of a map, built once per map change. */
export interface JunctionTable {
    /** `Graph.revision` this was built from. */
    revision: number;
    junctions: Map<string, Junction>;
    /** The movement from one road to the next, if that node has conflicts: inEdgeId then outEdgeId. */
    lookup: Map<string, Map<string, Movement>>;
}

export const EMPTY_TABLE: JunctionTable = { revision: -1, junctions: new Map(), lookup: new Map() };

// ---------------------------------------------------------------------------------------------
// Geometry: which movements conflict
// ---------------------------------------------------------------------------------------------

const TAU = 2 * Math.PI;
/** rad. Entry and exit points sit this far to either side of their road's direction. */
const SIDE_OFFSET = 1e-4;

/** A movement reduced to what decides conflicts: the angles of its two arms around the node. */
export interface MovementGeometry {
    inEdgeId: string;
    outEdgeId: string;
    /** rad (anticlockwise from east): direction from the node towards the road it arrives on. */
    inAngle: number;
    /** rad: direction from the node towards the road it leaves on. */
    outAngle: number;
}

function normalise(a: number): number {
    const r = a % TAU;
    return r < 0 ? r + TAU : r;
}

/**
 * How two movements at one node meet, from geometry alone (design section 13). Put two points
 * on a circle round the node for every road: where traffic arrives (the entry) and where it
 * leaves (the exit). With traffic on the left, the entry sits just clockwise of the road's
 * direction and the exit just anticlockwise; on the right it is the other way round. A movement
 * is a chord from its entry to its exit. Two chords cross when their ends interleave.
 *
 * - same road in: `diverge` (car following deals with it, not a conflict)
 * - same road out: `merge`
 * - chords interleave: `cross`
 * - otherwise `none`
 */
export function classifyPair(
    a: MovementGeometry,
    b: MovementGeometry,
    drivingSide: DrivingSide = 'left'
): 'none' | 'diverge' | 'merge' | 'cross' {
    if (a.inEdgeId === b.inEdgeId) return 'diverge';
    if (a.outEdgeId === b.outEdgeId) return 'merge';
    const s = drivingSide === 'left' ? 1 : -1;
    const entry = (g: MovementGeometry) => normalise(g.inAngle - s * SIDE_OFFSET);
    const exit = (g: MovementGeometry) => normalise(g.outAngle + s * SIDE_OFFSET);
    const a1 = entry(a);
    const a2 = exit(a);
    const lo = Math.min(a1, a2);
    const hi = Math.max(a1, a2);
    const inside = (x: number) => x > lo && x < hi;
    return inside(entry(b)) !== inside(exit(b)) ? 'cross' : 'none';
}

/**
 * Metres, covering `distance` from speed `v`, as fast as the vehicle can: it accelerates at
 * `accel` until it reaches `vMax`, then holds. Returns the time in seconds.
 * @param distance Metres to the line (0 or less gives 0).
 * @param v Speed now, m/s.
 * @param vMax Desired speed, m/s.
 * @param accel Acceleration, m/s squared.
 */
export function arrivalTime(distance: number, v: number, vMax: number, accel: number): number {
    if (distance <= 0) return 0;
    if (v >= vMax) return distance / v;
    const toTop = (vMax * vMax - v * v) / (2 * accel);
    if (distance <= toTop) return (Math.sqrt(v * v + 2 * accel * distance) - v) / accel;
    return (vMax - v) / accel + (distance - toTop) / vMax;
}

/**
 * Seconds to reach a line `distance` metres ahead, as fast as a driver can when a turn there caps
 * the speed at `lineSpeed` (CORE-14). A vehicle slower than `lineSpeed` accelerates up to the
 * lower of its desired speed `v0` and `lineSpeed`. A faster one holds its speed until the braking
 * distance, then slows at `b` to `lineSpeed`, as `accelerationUnderLimit` makes it. Without a cap
 * (`lineSpeed` Infinity) this is `arrivalTime`.
 */
export function arrivalTimeUnderLimit(
    distance: number,
    speed: number,
    v0: number,
    a: number,
    b: number,
    lineSpeed: number
): number {
    const top = Math.min(v0, lineSpeed);
    if (speed <= top || !Number.isFinite(lineSpeed)) return arrivalTime(distance, speed, top, a);
    if (distance <= 0) return 0;
    const brake = (speed * speed - top * top) / (2 * b);
    if (distance >= brake) return (distance - brake) / speed + (speed - top) / b;
    return (2 * distance) / (speed + top);
}

// ---------------------------------------------------------------------------------------------
// Building the table
// ---------------------------------------------------------------------------------------------

interface Arm {
    key: string;
    angle: number;
    /** km/h, the highest limit on any road of this arm. */
    speed: number;
    hasIn: boolean;
    hasOut: boolean;
}

function wrapPi(a: number): number {
    let d = a;
    while (d > Math.PI) d -= TAU;
    while (d <= -Math.PI) d += TAU;
    return d;
}

/** The arms of a node: one per neighbouring node, with the direction from the node towards it. */
function buildArms(node: Node, incoming: Edge[]): Map<string, Arm> {
    const arms = new Map<string, Arm>();
    for (const e of incoming) {
        const key = e.startNode.id;
        const arm = arms.get(key);
        if (arm) {
            arm.hasIn = true;
            arm.speed = Math.max(arm.speed, e.speedLimit);
        } else {
            arms.set(key, {
                key,
                angle: normalise(edgeEndHeading(e) + Math.PI),
                speed: e.speedLimit,
                hasIn: true,
                hasOut: false,
            });
        }
    }
    for (const f of node.edges) {
        const key = f.endNode.id;
        const arm = arms.get(key);
        if (arm) {
            arm.hasOut = true;
            arm.speed = Math.max(arm.speed, f.speedLimit);
        } else {
            arms.set(key, {
                key,
                angle: normalise(edgeStartHeading(f)),
                speed: f.speedLimit,
                hasIn: false,
                hasOut: true,
            });
        }
    }
    return arms;
}

/**
 * Chooses the main road of an unmarked junction (design section 14). Of every pair of arms that
 * carry traffic between them, the best is the one with the higher of the two lower speed limits,
 * then the straighter one; ties go to the arm keys in order. The arms of that pair are major.
 * @returns The keys of the major arms (all of them when there is nothing to choose between).
 */
export function chooseMajorArms(arms: readonly Arm[]): Set<string> {
    const sorted = [...arms].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    let best: { speed: number; straight: number; a: Arm; b: Arm } | null = null;
    for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
            const a = sorted[i];
            const b = sorted[j];
            if (!((a.hasIn && b.hasOut) || (b.hasIn && a.hasOut))) continue;
            const speed = Math.min(a.speed, b.speed);
            // Straightness: the angle between the two arms, PI for a straight road. Rounded so
            // that mirror-image roads tie exactly.
            const straight = Math.round(Math.abs(wrapPi(a.angle - b.angle)) * 1000) / 1000;
            if (
                best === null ||
                speed > best.speed ||
                (speed === best.speed && straight > best.straight)
            ) {
                best = { speed, straight, a, b };
            }
        }
    }
    if (best === null) return new Set(sorted.map((a) => a.key));
    return new Set([best.a.key, best.b.key]);
}

function preliminaryClass(major: boolean, turn: TurnKind): MovementClass {
    if (turn === 'uturn') return 'uturn';
    if (major) {
        return turn === 'through' ? 'majorThrough' : turn === 'left' ? 'majorLeft' : 'majorRight';
    }
    return turn === 'through' ? 'minorThrough' : turn === 'left' ? 'minorLeft' : 'minorRight';
}

function gapFor(cls: MovementClass, params: JunctionParams): GapValues {
    if (cls === 'majorThrough' || cls === 'majorLeft') return { criticalGap: 0, followUp: 0 };
    return params.gap[cls];
}

/** Roads that lead into each node, by node id, in map order. */
function incomingByNode(graph: Graph): Map<string, Edge[]> {
    const map = new Map<string, Edge[]>();
    for (const e of graph.edges.values()) {
        const list = map.get(e.endNode.id);
        if (list) list.push(e);
        else map.set(e.endNode.id, [e]);
    }
    return map;
}

function buildFeeders(
    movement: Movement,
    incoming: Map<string, Edge[]>,
    params: JunctionParams
): Feeder[] {
    const feeders: Feeder[] = [{ edge: movement.inEdge, offset: 0, hops: 0 }];
    for (let i = 0; i < feeders.length; i++) {
        const f = feeders[i];
        const offset = f.offset + cachedEdgeLength(f.edge);
        if (offset >= params.scanDistance || f.hops >= 8) continue;
        for (const e of incoming.get(f.edge.startNode.id) ?? []) {
            if (e.startNode === f.edge.endNode) continue; // would be a U-turn onto f.edge
            feeders.push({ edge: e, offset, hops: f.hops + 1 });
        }
    }
    return feeders;
}

function buildJunction(
    node: Node,
    incoming: Edge[],
    all: Map<string, Edge[]>,
    params: JunctionParams,
    control: JunctionControl
): Junction | null {
    const arms = buildArms(node, incoming);
    // With a light or a stop sign no road is the main road: every road is ranked alike, so a right
    // turn (rank 2) gives way to oncoming through and left-turning traffic (rank 1) and nothing else.
    const majorArms =
        control === 'priority'
            ? chooseMajorArms([...arms.values()])
            : new Set([...arms.values()].map((a) => a.key));
    const deadEnd = node.edges.length === 1;
    // Signs on one road (CORE-17) count at a junction with no light and no all-way stop. When only
    // some of the roads have one, those roads are not the main road, and the others ignore them.
    const signs = control === 'priority';
    const signedCount = signs ? incoming.filter((e) => e.endControl !== undefined).length : 0;
    const mixedSigns = signedCount > 0 && signedCount < incoming.length;

    const movements: Movement[] = [];
    const geometry = new Map<string, MovementGeometry>();
    for (const e of incoming) {
        for (const f of node.edges) {
            const turn = classifyTurn(e, f, params.throughAngleDegrees);
            if (turn === 'uturn' && !deadEnd) continue; // only at a dead end
            const sign = signs ? (e.endControl ?? null) : null;
            const major = majorArms.has(e.startNode.id) && !(mixedSigns && sign !== null);
            const cls = preliminaryClass(major, turn);
            const id = `${e.id}>${f.id}`;
            const inArm = arms.get(e.startNode.id);
            const outArm = arms.get(f.endNode.id);
            if (!inArm || !outArm) continue;
            geometry.set(id, {
                inEdgeId: e.id,
                outEdgeId: f.id,
                inAngle: inArm.angle,
                outAngle: outArm.angle,
            });
            movements.push({
                id,
                nodeId: node.id,
                inEdge: e,
                outEdge: f,
                turn,
                major,
                sign,
                cls,
                rank: CLASS_RANK[cls],
                inAngle: inArm.angle,
                criticalGap: 0,
                followUp: 0,
                conflicts: [],
                conflictKinds: new Map(),
            });
        }
    }

    // Conflicts, from geometry.
    for (const a of movements) {
        const ga = geometry.get(a.id);
        if (!ga) continue;
        for (const b of movements) {
            if (a === b) continue;
            const gb = geometry.get(b.id);
            if (!gb) continue;
            const kind = classifyPair(ga, gb, params.drivingSide);
            if (kind === 'cross' || kind === 'merge') {
                a.conflicts.push({ movementId: b.id, kind });
                a.conflictKinds.set(b.id, kind);
            }
        }
    }
    // An all-way stop makes everyone stop even where nothing conflicts.
    if (control !== 'allWayStop' && movements.every((m) => m.conflicts.length === 0)) return null;

    // A minor movement that only merges (it crosses nothing of higher priority) is a merge.
    const preliminary = new Map(movements.map((m) => [m.id, m.rank]));
    for (const m of movements) {
        if (m.cls !== 'minorThrough' && m.cls !== 'minorRight') continue;
        const crosses = m.conflicts.some(
            (c) => c.kind === 'cross' && (preliminary.get(c.movementId) ?? 9) < m.rank
        );
        if (!crosses) {
            m.cls = 'minorLeft';
            m.rank = CLASS_RANK.minorLeft;
        }
    }
    for (const m of movements) {
        const gap = gapFor(m.cls, params);
        m.criticalGap = gap.criticalGap;
        m.followUp = gap.followUp;
    }

    const byId = new Map(movements.map((m) => [m.id, m]));
    const feeders = new Map<string, Feeder[]>();
    for (const m of movements) {
        if (m.conflicts.length > 0) feeders.set(m.id, buildFeeders(m, all, params));
    }
    return { nodeId: node.id, control, movements, byId, feeders };
}

/**
 * Builds the junction table for a map: every node where two or more roads come in and some
 * movements conflict (CORE-06) and that is not a marked merge (ADV-09), every `stop_sign` node (CORE-07, even with one road in) and every
 * `traffic_light` node (CORE-08, where only right turns ask). Cheap enough to rebuild whenever
 * `graph.revision` changes.
 */
export function buildJunctions(
    graph: Graph,
    params: JunctionParams = DEFAULT_JUNCTION_PARAMS
): JunctionTable {
    const all = incomingByNode(graph);
    const junctions = new Map<string, Junction>();
    const lookup = new Map<string, Map<string, Movement>>();
    for (const node of graph.nodes.values()) {
        const incoming = all.get(node.id) ?? [];
        const control: JunctionControl =
            node.type === 'stop_sign'
                ? 'allWayStop'
                : node.type === 'traffic_light'
                  ? 'signal'
                  : 'priority';
        if (incoming.length < (control === 'allWayStop' ? 1 : 2)) continue;
        // A marked freeway merge (ADV-09): the roads join side by side and nobody gives way, so it
        // is not a junction here. The lanes zip where they share a lane (following.ts).
        if (mergeApplies(node, incoming.length)) continue;
        const junction = buildJunction(node, incoming, all, params, control);
        if (!junction) continue;
        junctions.set(node.id, junction);
        for (const m of junction.movements) {
            let row = lookup.get(m.inEdge.id);
            if (!row) {
                row = new Map();
                lookup.set(m.inEdge.id, row);
            }
            row.set(m.outEdge.id, m);
        }
    }
    return { revision: graph.revision, junctions, lookup };
}

// ---------------------------------------------------------------------------------------------
// The entry check
// ---------------------------------------------------------------------------------------------

/** A vehicle on, or heading for, a movement that conflicts with the one being asked about. */
export interface ConflictingVehicle {
    id: number;
    /** The movement it is on or will take. */
    movementId: string;
    /** s until its front reaches the stop line, at best. 0 when it is past the line. */
    timeToLine: number;
    /** True when it has crossed the line and its rear has not yet cleared the junction. */
    inZone: boolean;
}

export interface EntryRequest {
    vehicleId: number;
    /** s until this vehicle's front reaches the line (include its start-up if it is stopped). */
    timeToLine: number;
    /**
     * How many vehicles of this movement have already gone through the gap this one would use
     * (0 when it starts a new gap). A vehicle counts as following when it reaches the line less
     * than `followUp + 1` s after the last one went through.
     */
    platoon: number;
    /** s from the first vehicle of that platoon going through to this one reaching the line. */
    sinceFirst: number;
}

/**
 * The shortest lag, in seconds, that a vehicle needs between its own arrival at the line and the
 * arrival of a vehicle it gives way to. A vehicle starting a gap needs the critical gap `tc`. One
 * that follows `n` others through the same gap needs the gap to last until `tc + n * tf` after the
 * first one went (the HCM's capacity rule), but never less than `tc - tf` after itself.
 */
export function requiredLag(movement: Movement, req: EntryRequest): number {
    const { criticalGap: tc, followUp: tf } = movement;
    if (req.platoon <= 0) return tc;
    return Math.max(tc - tf, tc + req.platoon * tf - req.sinceFirst);
}

/**
 * How a movement stands to one that conflicts with it: `yield` (it gives way, so it needs a gap),
 * `equal` (first come, first served) or `ignore` (the other one gives way to it). A road with a
 * `stop` or `give_way` sign gives way to every road without one; between two signed roads, or
 * two unsigned ones, the ranks decide as before (CORE-17).
 */
export function signRelation(movement: Movement, other: Movement): 'yield' | 'equal' | 'ignore' {
    if ((movement.sign !== null) !== (other.sign !== null)) {
        return movement.sign !== null ? 'yield' : 'ignore';
    }
    if (other.rank < movement.rank) return 'yield';
    return other.rank === movement.rank ? 'equal' : 'ignore';
}

export type EntryVerdict =
    | { allowed: true }
    /** `by` is the id of the vehicle that holds this one back. */
    | { allowed: false; reason: 'occupied' | 'gap' | 'order'; by: number };

/**
 * May a vehicle take a movement now? Pure: it reads its arguments and changes nothing.
 *
 * - A vehicle of a conflicting crossing movement still inside the junction refuses entry
 *   (`occupied`), whatever the ranks.
 * - A conflicting vehicle of a smaller rank (the main road) must reach the line at least
 *   `requiredLag` seconds after this vehicle does (`gap`): the critical gap, less what a vehicle
 *   following others through the same gap is allowed to share.
 * - A conflicting vehicle of the same rank goes first if it is earlier by arrival time, then by
 *   vehicle id (`order`).
 * - Vehicles of a larger rank are ignored: they give way to this one.
 * - A road with a sign (CORE-17) gives way to a road without one, whatever the ranks (`signRelation`).
 *
 * @param movement The movement being asked for.
 * @param req The asking vehicle.
 * @param others Vehicles on conflicting movements (see `gatherConflicting`).
 * @param byId The junction's movements by id.
 */
export function canEnter(
    movement: Movement,
    req: EntryRequest,
    others: readonly ConflictingVehicle[],
    byId: ReadonlyMap<string, Movement>
): EntryVerdict {
    const required = requiredLag(movement, req);
    for (const o of others) {
        const kind = movement.conflictKinds.get(o.movementId);
        const other = byId.get(o.movementId);
        if (kind === undefined || other === undefined) continue;
        if (o.inZone) {
            // Merging traffic is the leader search's business; only crossing traffic blocks the box.
            if (kind === 'cross') return { allowed: false, reason: 'occupied', by: o.id };
            continue;
        }
        const relation = signRelation(movement, other);
        if (relation === 'yield') {
            if (o.timeToLine - req.timeToLine < required)
                return { allowed: false, reason: 'gap', by: o.id };
        } else if (relation === 'equal') {
            const earlier =
                o.timeToLine < req.timeToLine ||
                (o.timeToLine === req.timeToLine && o.id < req.vehicleId);
            if (earlier) return { allowed: false, reason: 'order', by: o.id };
        }
    }
    return { allowed: true };
}

/** No lists, for a road nobody is on. */
const NO_LANES: readonly EdgeOccupancy[] = [];

/** What the scan needs to know about the roads. */
export interface ScanContext {
    /** The vehicles on a road, one list per lane (index = lane, ADV-01), or undefined for none. */
    occupancy(edge: Edge): readonly EdgeOccupancy[] | undefined;
    edgeLength(edge: Edge): number;
    /**
     * At a signalised junction: will this vehicle go through `edge`'s light, now or soon? False
     * for one that will stop at red (or decided to stop on amber), so it is not counted as
     * oncoming traffic. Not needed elsewhere.
     */
    proceeds?(vehicle: Vehicle, edge: Edge): boolean;
    /**
     * The speed (m/s) this vehicle will cross the end of its own road at, when the turn it makes
     * there slows it (CORE-14). Infinity or absent for no limit. Used for its time to the line.
     */
    lineSpeed?(vehicle: Vehicle): number;
}

/** Does `w` drive this movement, given it is `hops` roads or fewer before the movement's road in? */
function takesMovement(w: Vehicle, m: Movement, hops: number): boolean {
    const last = Math.min(w.routeIndex + hops, w.route.length - 2);
    for (let i = w.routeIndex; i <= last; i++) {
        if (w.route[i] === m.inEdge.id) return w.route[i + 1] === m.outEdge.id;
    }
    return false;
}

/**
 * Finds the vehicles that may conflict with `movement`: those heading for a conflicting
 * movement within `scanDistance` of its line, and those that have crossed a line and not yet
 * cleared the junction.
 * @param self The asking vehicle (never returned).
 */
export function gatherConflicting(
    self: Vehicle,
    movement: Movement,
    junction: Junction,
    ctx: ScanContext,
    params: JunctionParams = DEFAULT_JUNCTION_PARAMS
): ConflictingVehicle[] {
    const found: ConflictingVehicle[] = [];
    for (const c of movement.conflicts) {
        const other = junction.byId.get(c.movementId);
        if (!other) continue;

        // Vehicles still in the junction: just onto the exit road, by this movement, in any lane.
        for (const occ of ctx.occupancy(other.outEdge) ?? NO_LANES) {
            for (
                let w: Vehicle | null = occ.last;
                w !== null && w.progress - w.length < params.clearDistance;
                w = w.ahead
            ) {
                if (
                    w !== self &&
                    w.routeIndex >= 1 &&
                    w.route[w.routeIndex - 1] === other.inEdge.id
                ) {
                    found.push({ id: w.id, movementId: other.id, timeToLine: 0, inZone: true });
                }
            }
        }

        // Vehicles on their way. In each lane of each road, the first stopped vehicle (the head of
        // a queue) is counted, and the ones behind it are not: they cannot reach the line before it
        // moves. Without this, two queues each waiting for the other's followers would wait for ever.
        for (const f of junction.feeders.get(other.id) ?? []) {
            const length = ctx.edgeLength(f.edge);
            for (const occ of ctx.occupancy(f.edge) ?? NO_LANES) {
                gatherApproaching(self, other, f, length, occ, junction, ctx, params, found);
            }
        }
    }
    return found;
}

/** `gatherConflicting` for one lane of one road that leads to the conflicting movement. */
function gatherApproaching(
    self: Vehicle,
    other: Movement,
    f: Feeder,
    length: number,
    occ: EdgeOccupancy,
    junction: Junction,
    ctx: ScanContext,
    params: JunctionParams,
    found: ConflictingVehicle[]
): void {
    for (let w = occ.first; w !== null; w = w.behind) {
        const distance = f.offset + length - w.progress;
        if (distance > params.scanDistance) break;
        const stopped = w.speed < params.queuedSpeed;
        const goes = junction.control !== 'signal' || (ctx.proceeds?.(w, other.inEdge) ?? true);
        if (w !== self && goes && takesMovement(w, other, f.hops)) {
            found.push({
                id: w.id,
                movementId: other.id,
                timeToLine: arrivalTimeUnderLimit(
                    distance,
                    w.speed,
                    w.v0,
                    w.a,
                    w.b,
                    f.hops === 0 ? (ctx.lineSpeed?.(w) ?? Infinity) : Infinity
                ),
                inZone: false,
            });
        }
        if (stopped) break;
    }
}

// ---------------------------------------------------------------------------------------------
// All-way stop (CORE-07)
// ---------------------------------------------------------------------------------------------

/**
 * Who goes first at an all-way stop (design section 14, item 6).
 *
 * Every vehicle stops at the line (speed under `stopSpeed`, within `stopWithin` metres) and holds
 * for `holdTime` seconds. Its stop is complete at `holdStart + holdTime`. Among vehicles on
 * conflicting movements, the one whose stop completed first goes first. Two completions less
 * than `tieWindow` apart are a tie, and the tie goes to the vehicle on the right of the other
 * (the arm anticlockwise of yours by less than 180 degrees), then, for opposite arms, to the lower
 * vehicle id.
 *
 * Sources and what could not be checked: Ekurhuleni and Polokwane traffic departments say the
 * first vehicle to stop goes first, and vehicles leave in the order they arrived. For a true tie,
 * Regulation 301 of the National Road Traffic Regulations, 2000 (right of way at certain road
 * junctions) is reported to make a driver give way to traffic approaching from the right. The
 * regulation text itself could not be read, and informal sources disagree, so "give way to the
 * right" is a convention here, kept in this one function. Because the rule can go round in a circle
 * (four vehicles each with a vehicle on their right), a circle is broken by letting the lowest
 * vehicle id go.
 */

/** A vehicle at the line of an all-way stop, or just past it. */
export interface StopVehicle {
    id: number;
    movementId: string;
    /** Sim seconds when it began holding at the line, or null when it has not stopped there. */
    holdStart: number | null;
    /** True when it is committed to go or has crossed the line and its rear has not yet cleared. */
    inZone: boolean;
}

export interface StopRules {
    /** s, how long a stopped vehicle holds. */
    holdTime: number;
    /** s, completions this close together are a tie. */
    tieWindow: number;
    /** m, how far into an exit road the rear must be to have cleared the junction. */
    clearDistance: number;
}

export const DEFAULT_STOP_RULES: StopRules = {
    holdTime: DEFAULT_PARAMS.stopSign.holdTime,
    tieWindow: DEFAULT_PARAMS.stopSign.tieWindow,
    clearDistance: DEFAULT_PARAMS.junction.clearDistance,
};

export type StopVerdict =
    { allowed: true } | { allowed: false; reason: 'occupied' | 'order'; by: number };

/** The shortest signed turn from angle `a` to angle `b`, in (-PI, PI]. */
function angleBetween(a: number, b: number): number {
    return wrapPi(b - a);
}

/**
 * May a vehicle that has finished its stop go now? Pure.
 * @param movement The movement it wants.
 * @param self The asking vehicle: its id and when it began holding (sim seconds).
 * @param others Vehicles at the junction (see `gatherAllWayStop`).
 * @param byId The junction's movements.
 */
export function canGoAllWayStop(
    movement: Movement,
    self: { id: number; holdStart: number },
    others: readonly StopVehicle[],
    byId: ReadonlyMap<string, Movement>,
    rules: StopRules = DEFAULT_STOP_RULES
): StopVerdict {
    // 1. Nobody on a conflicting movement may be in the junction (a merge counts too here).
    for (const o of others) {
        if (o.inZone && movement.conflictKinds.has(o.movementId)) {
            return { allowed: false, reason: 'occupied', by: o.id };
        }
    }

    // 2. Order among the vehicles holding at their lines.
    interface Candidate {
        id: number;
        movement: Movement;
        t: number;
    }
    const me: Candidate = { id: self.id, movement, t: self.holdStart + rules.holdTime };
    const list: Candidate[] = [me];
    for (const o of others) {
        const m = byId.get(o.movementId);
        if (o.inZone || o.holdStart === null || m === undefined) continue;
        list.push({ id: o.id, movement: m, t: o.holdStart + rules.holdTime });
    }
    const EPS = 1e-6;
    const yieldsTo = (p: Candidate, q: Candidate): boolean => {
        if (p === q || !p.movement.conflictKinds.has(q.movement.id)) return false;
        const dt = q.t - p.t;
        if (dt < -rules.tieWindow - EPS) return true; // q stopped clearly earlier
        if (dt > rules.tieWindow + EPS) return false;
        const d = angleBetween(p.movement.inAngle, q.movement.inAngle);
        if (d > 1e-3 && d < Math.PI - 1e-3) return true; // q is on p's right
        if (d < -1e-3 && d > -Math.PI + 1e-3) return false; // p is on q's right
        return q.id < p.id; // opposite arms: the lower id
    };
    const waitsFor = list.map((p) => list.map((q) => yieldsTo(p, q)));
    const reach = (from: number): Set<number> => {
        const seen = new Set<number>();
        const todo = [from];
        while (todo.length > 0) {
            const i = todo.pop() as number;
            for (let j = 0; j < list.length; j++) {
                if (waitsFor[i][j] && !seen.has(j)) {
                    seen.add(j);
                    todo.push(j);
                }
            }
        }
        return seen;
    };
    const mine = reach(0);
    if (mine.size === 0) return { allowed: true };
    const first = [...mine].find((j) => waitsFor[0][j]) ?? 0;
    // Waiting in a circle: only the lowest id of the circle goes, and only if everyone it waits
    // for is in the circle (nobody outside it has a better claim).
    const inCircle = mine.has(0) && [...mine].every((j) => j === 0 || reach(j).has(0));
    if (inCircle && [...mine].every((j) => list[j].id >= me.id)) return { allowed: true };
    return { allowed: false, reason: 'order', by: list[first].id };
}

/**
 * The vehicles at an all-way stop that matter to `self`: the front vehicle of each road in (when
 * it is holding at the line or committed to go) and every vehicle still in the junction.
 * @param self The asking vehicle (never returned).
 */
export function gatherAllWayStop(
    self: Vehicle,
    junction: Junction,
    ctx: ScanContext,
    clearDistance: number = DEFAULT_STOP_RULES.clearDistance
): StopVehicle[] {
    const found: StopVehicle[] = [];
    const seen = new Set<string>();
    for (const m of junction.movements) {
        for (const occ of ctx.occupancy(m.outEdge) ?? NO_LANES) {
            for (
                let w: Vehicle | null = occ.last;
                w !== null && w.progress - w.length < clearDistance;
                w = w.ahead
            ) {
                if (w !== self && w.routeIndex >= 1 && w.route[w.routeIndex - 1] === m.inEdge.id) {
                    found.push({ id: w.id, movementId: m.id, holdStart: null, inZone: true });
                }
            }
        }
        if (seen.has(m.inEdge.id)) continue;
        seen.add(m.inEdge.id);
        // The front vehicle of each lane (ADV-01) holds and takes its turn.
        for (const occ of ctx.occupancy(m.inEdge) ?? NO_LANES) {
            const front = occ.first;
            if (front === null || front === self) continue;
            const next = front.route[front.routeIndex + 1];
            const taken =
                next === undefined ? undefined : junction.byId.get(`${m.inEdge.id}>${next}`);
            if (taken === undefined) continue;
            if (front.committed) {
                found.push({ id: front.id, movementId: taken.id, holdStart: null, inZone: true });
            } else if (front.stopHoldStart !== null) {
                found.push({
                    id: front.id,
                    movementId: taken.id,
                    holdStart: front.stopHoldStart,
                    inZone: false,
                });
            }
        }
    }
    return found;
}
