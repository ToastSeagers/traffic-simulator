/**
 * Current version of the saved map file format. Version 5 added scenarios (EXP-01), which Graph itself
 * ignores: see scenario.ts and src/app/scenarios.ts. Version 6 added the optional OpenStreetMap fields
 * (road names, classes, lanes, way ids, and the attribution, licence and sources of an import, OSM-02).
 * Version 7 added the optional signal plan of a traffic light node (CORE-10): phases of movements with
 * their own green, amber and all-red times. A version 6 file has none and its lights run the automatic
 * plan, which behaves as they always did. Version 8 added the optional banned turns of a junction
 * (OSM-09): `[fromRoad, toRoad]` pairs that routing never uses. A file without them has none. Version 9
 * added the optional vehicle mix of a trip (ADV-04): shares of cars, taxis, buses and trucks. A trip
 * without one is all cars, so older files behave as they did. Version 10 added the optional lane count of a
 * road (ADV-01, `laneCount`, 1 to 4, and 1 to 6 from version 15). A road without one has one lane, so older files (even imported ones
 * that carry OpenStreetMap's `lanes`) run as one lane everywhere, as they did. Version 11 added actuated
 * signals and coordination groups (ADV-06): a plan may carry `mode: 'actuated'`, detector positions
 * and per-phase `actuated` settings, and the map may carry `coordination` groups. A file without them
 * runs fixed-time and uncoordinated, as it did. Version 12 added the optional turn arrows of a lane
 * (ADV-03, `laneArrows`) and the optional `lanes` of a signal plan movement. A file without them
 * uses the default arrows (lane 0 left or through, the top lane through or right) and every
 * movement acts on every lane.
 * Version 13 added the optional calibrated driver behaviour (ADV-07, behaviour.ts). A file
 * without it uses the default behaviour, as it did.
 * Version 14 added the optional taxi and bus stops of a road (ADV-05, `stops`); an older file has
 * none.
 * Version 15 (ADV-09) added freeway merges: the optional `merge` of a junction and `laneDrop` of a
 * road, and allows up to 6 lanes a direction (4 before). An older file has neither and runs as it did.
 */
export const MAP_FILE_VERSION = 15;
/** The credit every map with imported roads carries (ODbL needs it). */
export const OSM_ATTRIBUTION = '\u00a9 OpenStreetMap contributors';
export const OSM_LICENSE = 'ODbL 1.0';
const MAX_FILE_CHARS = 5 * 1024 * 1024;
const MAX_NODES = 5000;
const MAX_EDGES = 20000;
/** The old per-node inflow rate (version 3 and older) was limited to this many vehicles per minute. */
const LEGACY_MAX_INFLOW_PER_MIN = 100;
const NODE_TYPES: readonly NodeType[] = ['none', 'traffic_light', 'stop_sign', 'inflow_outflow'];

/** Thrown by Graph.fromJSON when a map file cannot be loaded. The message is safe to show to the user. */
export class MapFileError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'MapFileError';
    }
}

import { LIMITS } from './validate';
import { cachedEdgeLength, controlSegmentOfPath, edgePath, nearestPointOnPath } from './geometry';
import { groupEdgesIntoPhases, DEFAULT_GREEN_SECONDS } from './phaseGroups';
import { clonePlan, readSignalPlan, renamedRoads, withoutRoads } from './signalPlan';
import { cloneGroup, readCoordination } from './coordinationFile';
import { cloneBehaviour, readBehaviour } from './behaviour';
import type { Behaviour } from './behaviour';
import { cloneBans, readBannedTurns, renamedBans, withoutBansOn } from './bannedTurns';
import { DEFAULT_SEED, isValidSeed } from './rng';
import { normaliseMix } from './vehicleTypes';
import { cloneStops, readStopList } from './stops';
import type { RoadStop } from './stops';
import { clampLaneCount, isLaneArrow, MAX_LANES, sortedArrows, trimArrows } from './lanes';
import type { LaneArrow } from './lanes';
import { cloneTrip, isValidRate, migrateInflowRates, pairKey } from './demand';
import { HIGHWAY_CLASSES } from './types';
import type {
    BannedTurn,
    Bounds,
    CoordinationGroup,
    DemandEntry,
    EdgeJSON,
    EndControl,
    GraphJSON,
    HighwayClass,
    LatLng,
    MapView,
    NodeType,
    NodeJSON,
    OsmSource,
    PhaseTimings,
    RunSettings,
    SignalPlan,
} from './types';

/** Why the map changed: 'edit' for an ordinary edit, 'import' after a saved file replaced the whole map. */
export type ChangeReason = 'edit' | 'import';

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);
const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
export const isNodeType = (v: unknown): v is NodeType => NODE_TYPES.some((t) => t === v);
const isLatLng = (p: unknown): p is LatLng =>
    isObject(p) &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number';
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const isHighwayClass = (v: unknown): v is HighwayClass => HIGHWAY_CLASSES.some((c) => c === v);
const isPositiveInt = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v > 0;
const isIdList = (v: unknown): v is number[] =>
    isArray(v) && v.length > 0 && v.every(isPositiveInt);
const isBounds = (v: unknown): v is Bounds =>
    isObject(v) &&
    [v.south, v.west, v.north, v.east].every((x) => typeof x === 'number' && Number.isFinite(x));

/** Reads one entry of the file's `sources`, or null when it is not usable. */
function readSource(v: unknown): OsmSource | null {
    if (!isObject(v) || v.kind !== 'overpass' || typeof v.endpoint !== 'string') return null;
    if (typeof v.fetchedAt !== 'string' || !isBounds(v.box) || !isArray(v.classes)) return null;
    if (v.osmTimestamp !== null && typeof v.osmTimestamp !== 'string') return null;
    if (!v.classes.every(isHighwayClass)) return null;
    const { south, west, north, east } = v.box;
    return {
        kind: 'overpass',
        endpoint: v.endpoint,
        osmTimestamp: v.osmTimestamp,
        fetchedAt: v.fetchedAt,
        box: { south, west, north, east },
        classes: [...v.classes],
    };
}

/**
 * Represents an intersection in the road network.
 */
export class Node {
    id: string;
    lat: number;
    lng: number;
    name: string;
    type: NodeType;
    phaseTimings: PhaseTimings;
    /**
     * The junction's own signal plan (CORE-10), set the first time someone edits it. Absent means
     * the automatic plan, built from where the roads point and `phaseTimings`. Once set it names
     * movements by road id, so roads added later get no green until they are placed in a phase.
     */
    signalPlan?: SignalPlan;
    /**
     * Turns nobody may make here (OSM-09): `[fromEdgeId, toEdgeId]`, the road that enters this
     * junction and the one that leaves it. Absent means none. Routing never uses one.
     */
    bannedTurns?: BannedTurn[];
    /** OpenStreetMap node ids this junction came from (imports only), sorted. */
    osmIds?: number[];
    /**
     * The roads in join side by side and take turns, with no giving way (ADV-09, merges.ts).
     * Counts only at a junction of type `none` with two or more roads in and one road out.
     */
    merge?: boolean;
    /** Outgoing edges. */
    edges: Edge[];

    /**
     * @param id Unique identifier for the node.
     * @param lat Latitude.
     * @param lng Longitude.
     */
    constructor(id: string, lat: number, lng: number) {
        this.id = id;
        this.lat = lat;
        this.lng = lng;
        this.name = `Intersection ${id.split('_')[1] ?? id}`;
        this.type = 'none';
        // Green time in seconds for each road that enters this node: { [incomingEdgeId]: seconds }.
        // A phase uses the value of its first road (lowest angle) and 15 s when there is none. Kept
        // per road, not per list position, so timings survive roads being added or removed.
        this.phaseTimings = {};
        this.edges = [];
    }
}

/**
 * Represents a directed road segment between two nodes.
 */
export class Edge {
    id: string;
    startNode: Node;
    endNode: Node;
    /** Speed limit in km/h. */
    speedLimit: number;
    /** Bend points between the two nodes. */
    controlPoints: LatLng[];
    /** ID of the reverse edge if this is a two-way road. */
    pairedEdgeId: string | null;
    /** Cached road length in metres; PhysicsEngine fills it in. null means recompute. */
    lengthMetres: number | null;
    /**
     * Lanes the simulation drives in this direction, 1 to 6 (ADV-01, ADV-09; lanes.ts). Lane 0 is the kerb
     * lane. Every lane is as long as the road's line.
     */
    laneCount = 1;
    /** Set by an OpenStreetMap import (OSM-02). The simulation ignores them; the file keeps them. */
    name?: string;
    highway?: HighwayClass;
    /**
     * OpenStreetMap's lanes in this direction only, 1 to 6. Absent means unknown. A record: the
     * simulation reads `laneCount`, which the import fills from this.
     */
    lanes?: number;
    turnLanes?: string;
    /**
     * What each lane may do at the junction this road ends at (ADV-03), index = lane. Only the
     * lanes that differ from the default are set; a null or missing entry means the default for
     * that lane (lanes.ts `defaultArrows`). Absent means every lane is the default. Ignored on a
     * one-lane road. See laneConnections.ts.
     */
    laneArrows?: (LaneArrow[] | null)[];
    /**
     * Taxi and bus stops on this road (ADV-05), in order along it. Absent means none. Each
     * direction of a two-way road has its own. See stops.ts.
     */
    stops?: RoadStop[];
    /** 'tag' when the speed came from OpenStreetMap, 'default' when it was guessed. */
    speedSource?: 'tag' | 'default';
    osmWayIds?: number[];
    /** A stop or give way sign where this road meets its end junction (OSM-04). Stored and drawn only. */
    endControl?: EndControl;
    /**
     * Where this road leads into a road with fewer lanes, the lanes that end (ADV-09): `kerb` for
     * the kerb side, as at the end of an acceleration lane. Absent means the centre side.
     */
    laneDrop?: 'kerb';

    /**
     * @param id Unique identifier for the edge.
     * @param startNode Starting intersection.
     * @param endNode Ending intersection.
     * @param speedLimit Speed limit in km/h. Default 60.
     */
    constructor(id: string, startNode: Node, endNode: Node, speedLimit: number = 60) {
        this.id = id;
        this.startNode = startNode;
        this.endNode = endNode;
        this.speedLimit = speedLimit;
        this.controlPoints = [];
        this.pairedEdgeId = null;
        this.lengthMetres = null;
    }
}

/**
 * Gives `to` the OpenStreetMap details and the lane count of `from` (a split road keeps them on both
 * parts, and so does a road a merge brings in).
 */
export function copyOsmFields(from: Edge, to: Edge): void {
    to.laneCount = from.laneCount;
    if (from.name !== undefined) to.name = from.name;
    if (from.highway !== undefined) to.highway = from.highway;
    if (from.lanes !== undefined) to.lanes = from.lanes;
    if (from.turnLanes !== undefined) to.turnLanes = from.turnLanes;
    // The arrows belong to the junction at the end of the road, so only the part that keeps it has them.
    if (from.laneArrows !== undefined && to.endNode === from.endNode) {
        to.laneArrows = from.laneArrows.map((a) => (a === null ? null : [...a]));
    }
    // So does where a lane ends (ADV-09): it is the junction at the end that has fewer lanes out.
    if (from.laneDrop !== undefined && to.endNode === from.endNode) to.laneDrop = from.laneDrop;
    if (from.speedSource !== undefined) to.speedSource = from.speedSource;
    if (from.osmWayIds !== undefined) to.osmWayIds = [...from.osmWayIds];
}

/**
 * Directed Graph representing the entire road network.
 */
export class Graph {
    nodes: Map<string, Node> = new Map();
    edges: Map<string, Edge> = new Map();
    nodeCounter = 0;
    edgeCounter = 0;
    /** Optional saved map view {lat, lng, zoom}; the UI reads and writes it, Graph only carries it. */
    view: MapView | null = null;
    /** Run settings saved with the map. `Graph` only carries them; the app and `Simulation` use them. */
    run: RunSettings = { seed: DEFAULT_SEED };
    /** Trips: where cars start and where they go (CORE-04). `Graph` carries them; the sim reads them. */
    demand: DemandEntry[] = [];
    /** Groups of lights that run on one cycle (ADV-06). The editor writes the plans; `Graph` carries the groups. */
    coordination: CoordinationGroup[] = [];
    /** Calibrated driver behaviour (ADV-07), or null for the defaults. The sim reads it with the trips. */
    behaviour: Behaviour | null = null;
    /** Where imported roads came from, oldest first (OSM-02). Empty for a hand-drawn map. */
    sources: OsmSource[] = [];
    /** Goes up by one at every change to the map, so caches (routes) know when to start again. */
    revision = 0;
    changeCallbacks: Array<(reason: ChangeReason) => void> = [];
    batchDepth = 0;
    batchPending: ChangeReason | null = null;

    /**
     * Registers a function to call after the map changes. It gets 'edit' for an ordinary edit
     * and 'import' after a saved file replaced the whole map.
     * @param callback
     */
    onChange(callback: (reason: ChangeReason) => void): void {
        this.changeCallbacks.push(callback);
    }

    /**
     * Tells every onChange listener that the map changed. Call it after an edit that does not
     * go through addNode, addEdge, removeNode, removeEdge or fromJSON (for example a drag).
     * @param reason
     */
    notifyChanged(reason: ChangeReason = 'edit'): void {
        this.revision++;
        if (this.batchDepth > 0) {
            this.batchPending = reason;
            return;
        }
        for (const callback of this.changeCallbacks) callback(reason);
    }

    /**
     * Runs several edits that make up one user action and tells the listeners once, after
     * the last of them (and only if something changed).
     * @param fn
     */
    batch(fn: () => void): void {
        this.batchDepth++;
        try {
            fn();
        } finally {
            this.batchDepth--;
        }
        if (this.batchDepth === 0 && this.batchPending !== null) {
            const reason = this.batchPending;
            this.batchPending = null;
            this.notifyChanged(reason);
        }
    }

    /**
     * Adds a new intersection to the network.
     * @param lat
     * @param lng
     * @returns The created node.
     */
    addNode(lat: number, lng: number): Node {
        const id = `node_${this.nodeCounter++}`;
        const node = new Node(id, lat, lng);
        this.nodes.set(id, node);
        this.notifyChanged();
        return node;
    }

    /**
     * Connects two nodes with a directed edge.
     * @param startNode
     * @param endNode
     * @param speedLimit
     * @returns The created edge, or null if it already exists.
     */
    addEdge(startNode: Node, endNode: Node, speedLimit: number = 60): Edge | null {
        // Prevent duplicate edges in the same direction
        if (startNode.edges.some((e) => e.endNode === endNode)) {
            return null;
        }

        const id = `edge_${this.edgeCounter++}`;
        const edge = new Edge(id, startNode, endNode, speedLimit);
        startNode.edges.push(edge);
        this.edges.set(id, edge);
        this.notifyChanged();
        return edge;
    }

    /** Replaces the trips (copies them) and tells the listeners. */
    setDemand(entries: readonly DemandEntry[]): void {
        this.demand = entries.map(cloneTrip);
        this.notifyChanged();
    }

    /**
     * Removes a node and all edges connected to it.
     * @param node
     */
    removeNode(node: Node): void {
        const edgesToRemove: Edge[] = [];
        for (const edge of this.edges.values()) {
            if (edge.startNode === node || edge.endNode === node) {
                edgesToRemove.push(edge);
            }
        }
        for (const edge of edgesToRemove) {
            this._detachEdge(edge);
        }
        this.nodes.delete(node.id);
        this.coordination = this.coordination
            .map((g) => ({ ...g, members: g.members.filter((m) => m.nodeId !== node.id) }))
            .filter((g) => g.members.length >= 2);
        this.demand = this.demand.filter((d) => d.from !== node.id && d.to !== node.id);
        this.notifyChanged();
    }

    /**
     * Removes an edge.
     * @param edge
     */
    removeEdge(edge: Edge): void {
        this._detachEdge(edge);
        this.notifyChanged();
    }

    /**
     * Links two opposite roads into one two-way road. The first road wins: the second takes its
     * bend points (reversed, as copies) and its speed limit.
     * @param a
     * @param b
     * @returns false, with nothing changed, when they are not opposite or either is already paired.
     */
    pairEdges(a: Edge, b: Edge): boolean {
        if (!a || !b || a === b) return false;
        if (a.startNode !== b.endNode || a.endNode !== b.startNode) return false;
        if (a.pairedEdgeId || b.pairedEdgeId) return false;
        a.pairedEdgeId = b.id;
        b.pairedEdgeId = a.id;
        b.controlPoints = a.controlPoints.map((p) => ({ lat: p.lat, lng: p.lng })).reverse();
        b.speedLimit = a.speedLimit;
        this.invalidateEdge(b);
        this.notifyChanged();
        return true;
    }

    /**
     * Splits a road in two at the point on it nearest to (lat, lng), by putting a new plain
     * junction there. Used to join a side road onto an existing road.
     *
     * - The road becomes two new roads, start to new node and new node to end, with the same
     *   speed limit. Bend points before the split go to the first half, the rest to the second.
     * - A two-way road is split the same way in both directions at the same node, and the new
     *   halves are paired up again (start side with start side, end side with end side).
     * - The green time the old road had at its end junction passes to the road that now arrives
     *   there. The old roads' own entries go with them. The new node is type `none`.
     * - Trips refer to nodes only, so they are untouched. The map counts as changed once.
     * @returns The new node.
     */
    splitEdge(edge: Edge, lat: number, lng: number): Node {
        const mate = this.reverseOf(edge);
        // On the drawn curve, not the straight lines between the bend points.
        const at = nearestPointOnPath(edgePath(edge), lat, lng);
        const node = new Node(`node_${this.nodeCounter++}`, at.lat, at.lng);
        this.nodes.set(node.id, node);
        const [first, second] = this._splitAt(edge, node);
        if (mate) {
            // The road coming back runs end to start: its first half arrives at the new node.
            const [backFirst, backSecond] = this._splitAt(mate, node);
            first.pairedEdgeId = backSecond.id;
            backSecond.pairedEdgeId = first.id;
            second.pairedEdgeId = backFirst.id;
            backFirst.pairedEdgeId = second.id;
        }
        this.notifyChanged();
        return node;
    }

    /** The road back along the same line, when `edge` is half of a proper two-way road. */
    private reverseOf(edge: Edge): Edge | null {
        const other = edge.pairedEdgeId ? this.edges.get(edge.pairedEdgeId) : undefined;
        if (!other || other.pairedEdgeId !== edge.id) return null;
        if (other.startNode !== edge.endNode || other.endNode !== edge.startNode) return null;
        return other;
    }

    /** Replaces one road by two that meet at `node` (already added). Does not notify or pair. */
    private _splitAt(edge: Edge, node: Node): [Edge, Edge] {
        const along = nearestPointOnPath(edgePath(edge), node.lat, node.lng).index;
        const index = controlSegmentOfPath(edge, along);
        const copy = (points: LatLng[]): LatLng[] =>
            points.map((p) => ({ lat: p.lat, lng: p.lng }));
        const first = new Edge(`edge_${this.edgeCounter++}`, edge.startNode, node, edge.speedLimit);
        first.controlPoints = copy(edge.controlPoints.slice(0, index));
        const second = new Edge(`edge_${this.edgeCounter++}`, node, edge.endNode, edge.speedLimit);
        second.controlPoints = copy(edge.controlPoints.slice(index));
        copyOsmFields(edge, first);
        copyOsmFields(edge, second);
        // The sign is at the far end of the old road, so only the second half keeps it.
        if (edge.endControl !== undefined) second.endControl = edge.endControl;
        // Taxi and bus stops stay where they were on the ground: the ones before the new junction
        // go with the first half, the rest with the second, measured from its start (ADV-05).
        if (edge.stops !== undefined && edge.stops.length > 0) {
            const cut = cachedEdgeLength(first);
            const before = edge.stops.filter((x) => x.s < cut);
            const after = edge.stops.filter((x) => x.s >= cut).map((x) => ({ ...x, s: x.s - cut }));
            if (before.length > 0) first.stops = before.map((x) => ({ ...x }));
            if (after.length > 0) second.stops = after;
        }

        const green = edge.endNode.phaseTimings?.[edge.id];
        // A signal plan names roads, so the halves take the old road's place in it.
        if (edge.endNode.signalPlan) {
            edge.endNode.signalPlan = renamedRoads(
                edge.endNode.signalPlan,
                new Map([[edge.id, second.id]])
            );
        }
        if (edge.startNode.signalPlan) {
            edge.startNode.signalPlan = renamedRoads(
                edge.startNode.signalPlan,
                new Map([[edge.id, first.id]])
            );
        }
        // Banned turns name roads too: the turn into the old road at its start now goes into the first
        // half, and the turn out of the old road at its end now comes out of the second half.
        if (edge.startNode.bannedTurns) {
            edge.startNode.bannedTurns = renamedBans(
                edge.startNode.bannedTurns,
                'to',
                new Map([[edge.id, first.id]])
            );
        }
        if (edge.endNode.bannedTurns) {
            edge.endNode.bannedTurns = renamedBans(
                edge.endNode.bannedTurns,
                'from',
                new Map([[edge.id, second.id]])
            );
        }
        // A coordination group follows both halves where it followed the old road.
        this.coordination = this.coordination.map((g) =>
            g.route.includes(edge.id)
                ? {
                      ...g,
                      route: g.route.flatMap((r) => (r === edge.id ? [first.id, second.id] : [r])),
                  }
                : g
        );
        const place = edge.startNode.edges.indexOf(edge);
        this._detachEdge(edge);
        // The first half takes the old road's place in the start node's list, so phases keep their order.
        edge.startNode.edges.splice(Math.max(place, 0), 0, first);
        node.edges.push(second);
        this.edges.set(first.id, first);
        this.edges.set(second.id, second);
        // The road that now arrives at the old end junction keeps the old road's green time.
        if (green !== undefined && second.endNode.phaseTimings) {
            second.endNode.phaseTimings[second.id] = green;
        }
        return [first, second];
    }

    /** Removes an edge without telling the listeners (the caller does that once). */
    _detachEdge(edge: Edge): void {
        // Its partner is no longer half of a two-way road.
        if (edge.pairedEdgeId) {
            const partner = this.edges.get(edge.pairedEdgeId);
            if (partner && partner.pairedEdgeId === edge.id) partner.pairedEdgeId = null;
            edge.pairedEdgeId = null;
        }
        // Its green time goes with it (timings are keyed by incoming road).
        delete edge.endNode.phaseTimings?.[edge.id];
        delete edge.startNode.phaseTimings?.[edge.id];
        // ...and so do its movements in a signal plan.
        for (const n of [edge.endNode, edge.startNode]) {
            if (n.signalPlan) n.signalPlan = withoutRoads(n.signalPlan, new Set([edge.id]));
            // ...and the turns banned into or out of it (OSM-09).
            if (n.bannedTurns) {
                const rest = withoutBansOn(n.bannedTurns, new Set([edge.id]));
                if (rest) n.bannedTurns = rest;
                else delete n.bannedTurns;
            }
        }
        // A coordination group cannot follow a road that is gone.
        this.coordination = this.coordination.filter((g) => !g.route.includes(edge.id));
        const index = edge.startNode.edges.indexOf(edge);
        if (index > -1) {
            edge.startNode.edges.splice(index, 1);
        }
        this.edges.delete(edge.id);
    }

    /**
     * Forgets the cached length of one road after its shape changed.
     * @param edge
     */
    invalidateEdge(edge: Edge): void {
        edge.lengthMetres = null;
    }

    /**
     * Forgets the cached length of every road that starts or ends at a node, after the node moved.
     * @param node
     */
    invalidateNode(node: Node): void {
        for (const edge of this.edges.values()) {
            if (edge.startNode === node || edge.endNode === node) {
                edge.lengthMetres = null;
            }
        }
    }

    /**
     * Smallest box around every node, or null when there are no nodes.
     */
    getBounds(): Bounds | null {
        if (this.nodes.size === 0) return null;
        let south = Infinity,
            west = Infinity,
            north = -Infinity,
            east = -Infinity;
        for (const n of this.nodes.values()) {
            south = Math.min(south, n.lat);
            north = Math.max(north, n.lat);
            west = Math.min(west, n.lng);
            east = Math.max(east, n.lng);
        }
        return { south, west, north, east };
    }

    // --- Save and Load logic ---

    toJSON(): string {
        const data: GraphJSON = {
            version: MAP_FILE_VERSION,
            nodes: [],
            edges: [],
            nodeCounter: this.nodeCounter,
            edgeCounter: this.edgeCounter,
            run: { seed: this.run.seed },
            demand: this.demand.map(cloneTrip),
        };

        for (const node of this.nodes.values()) {
            const out: NodeJSON = {
                id: node.id,
                lat: node.lat,
                lng: node.lng,
                name: node.name,
                type: node.type,
                phaseTimings: { ...node.phaseTimings },
            };
            if (node.signalPlan) out.signalPlan = clonePlan(node.signalPlan);
            if (node.bannedTurns && node.bannedTurns.length > 0) {
                out.bannedTurns = cloneBans(node.bannedTurns);
            }
            if (node.osmIds && node.osmIds.length > 0) out.osmIds = [...node.osmIds];
            if (node.merge === true) out.merge = true;
            data.nodes.push(out);
        }

        for (const edge of this.edges.values()) {
            const out: EdgeJSON = {
                id: edge.id,
                startNodeId: edge.startNode.id,
                endNodeId: edge.endNode.id,
                speedLimit: edge.speedLimit,
                controlPoints: [...edge.controlPoints],
                pairedEdgeId: edge.pairedEdgeId,
            };
            if (edge.laneCount > 1) out.laneCount = edge.laneCount;
            const arrows = edge.laneCount > 1 ? trimArrows(edge.laneArrows ?? []) : null;
            if (arrows) out.laneArrows = arrows.map((a) => (a === null ? null : [...a]));
            if (edge.stops !== undefined && edge.stops.length > 0)
                out.stops = cloneStops(edge.stops);
            if (edge.name !== undefined) out.name = edge.name;
            if (edge.highway !== undefined) out.highway = edge.highway;
            if (edge.lanes !== undefined) out.lanes = edge.lanes;
            if (edge.turnLanes !== undefined) out.turnLanes = edge.turnLanes;
            if (edge.speedSource !== undefined) out.speedSource = edge.speedSource;
            if (edge.osmWayIds && edge.osmWayIds.length > 0) out.osmWayIds = [...edge.osmWayIds];
            if (edge.endControl !== undefined) out.endControl = edge.endControl;
            if (edge.laneDrop !== undefined) out.laneDrop = edge.laneDrop;
            data.edges.push(out);
        }

        if (this.coordination.length > 0) data.coordination = this.coordination.map(cloneGroup);
        if (this.behaviour) data.behaviour = cloneBehaviour(this.behaviour);

        if (this.view) {
            data.view = { lat: this.view.lat, lng: this.view.lng, zoom: this.view.zoom };
        }

        // Imported roads always travel with their credit and licence (ODbL).
        if (this.sources.length > 0) {
            data.attribution = OSM_ATTRIBUTION;
            data.license = OSM_LICENSE;
            data.sources = this.sources.map((s) => ({
                kind: s.kind,
                endpoint: s.endpoint,
                osmTimestamp: s.osmTimestamp,
                fetchedAt: s.fetchedAt,
                box: { ...s.box },
                classes: [...s.classes],
            }));
        }

        return JSON.stringify(data, null, 2);
    }

    /**
     * Replaces the map with the contents of a saved file. Everything is checked and built
     * on the side first, so a bad file leaves the current map untouched.
     * @param jsonStr
     * @returns `warnings`: one line per entry that was skipped or repaired.
     * @throws {MapFileError} When the file cannot be used at all.
     */
    fromJSON(jsonStr: string): { warnings: string[] } {
        if (typeof jsonStr !== 'string' || jsonStr.length > MAX_FILE_CHARS) {
            throw new MapFileError('This file is too big to be a map (the limit is 5 MB).');
        }
        let data: unknown;
        try {
            data = JSON.parse(jsonStr);
        } catch {
            throw new MapFileError('This file is not valid JSON, so it cannot be a saved map.');
        }
        if (!isObject(data)) {
            throw new MapFileError(
                'This file is not a saved map: the top level should be an object.'
            );
        }
        const rawNodes = data.nodes;
        const rawEdges = data.edges;
        if (!isArray(rawNodes) || !isArray(rawEdges)) {
            throw new MapFileError(
                'This file is not a saved map: it needs a list of nodes and a list of edges.'
            );
        }
        if (rawNodes.length > MAX_NODES || rawEdges.length > MAX_EDGES) {
            throw new MapFileError(
                `This map is too big (the limit is ${MAX_NODES} nodes and ${MAX_EDGES} roads).`
            );
        }
        const version = data.version;
        if (version !== undefined) {
            if (typeof version !== 'number' || !Number.isFinite(version)) {
                throw new MapFileError('This file has an unreadable version number.');
            }
            if (version > MAP_FILE_VERSION) {
                throw new MapFileError(
                    'This map was saved by a newer version of the simulator and cannot be opened here.'
                );
            }
        }

        const warnings: string[] = [];
        const oldInflowFile = version === undefined || (typeof version === 'number' && version < 4);
        const legacyRates = new Map<string, number>(); // node id -> old inflow rate, vehicles per minute
        const nodes = new Map<string, Node>();
        const edges = new Map<string, Edge>();
        const legacyTimings = new Map<string, number[]>(); // node id -> positional array (version 1)
        const rawTimings = new Map<string, Record<string, unknown>>(); // node id -> { edgeId: seconds } as read from the file
        const rawBans = new Map<string, unknown>(); // node id -> banned turns as read from the file (version 8)
        const rawPlans = new Map<string, unknown>(); // node id -> signal plan as read from the file (version 7)

        rawNodes.forEach((n, i) => {
            const label = `Node ${i + 1}`;
            if (!isObject(n) || typeof n.id !== 'string' || n.id === '') {
                warnings.push(`${label} was skipped because it has no valid id.`);
                return;
            }
            const id = n.id;
            if (nodes.has(id)) {
                warnings.push(`Node "${id}" was skipped because its id is used twice.`);
                return;
            }
            const { lat, lng } = n;
            if (
                typeof lat !== 'number' ||
                typeof lng !== 'number' ||
                !(Number.isFinite(lat) && lat >= -90 && lat <= 90) ||
                !(Number.isFinite(lng) && lng >= -180 && lng <= 180)
            ) {
                warnings.push(`Node "${id}" was skipped because its position is not valid.`);
                return;
            }
            const node = new Node(id, lat, lng);
            if (typeof n.name === 'string') node.name = n.name;
            const type = n.type;
            if (isNodeType(type)) {
                node.type = type;
            } else {
                node.type = 'none';
                if (type !== undefined)
                    warnings.push(`Node "${id}" had an unknown type, so it was set to none.`);
            }
            if (n.osmIds !== undefined) {
                if (isIdList(n.osmIds)) node.osmIds = [...n.osmIds].sort((a, b) => a - b);
                else
                    warnings.push(
                        `Node "${id}" had unreadable OpenStreetMap ids, so they were dropped.`
                    );
            }
            if (oldInflowFile && n.inflowRate !== undefined) {
                // Version 3 and older: a rate per node. Kept aside and turned into trips below.
                const rate =
                    typeof n.inflowRate === 'number' && Number.isFinite(n.inflowRate)
                        ? n.inflowRate
                        : 0;
                const clamped = clamp(rate, 0, LEGACY_MAX_INFLOW_PER_MIN);
                if (rate !== clamped)
                    warnings.push(
                        `Node "${id}" had an inflow rate outside 0 to ${LEGACY_MAX_INFLOW_PER_MIN}, so it was adjusted.`
                    );
                if (clamped > 0 && node.type === 'inflow_outflow') legacyRates.set(id, clamped);
            }
            if (n.phaseTimings !== undefined && n.phaseTimings !== null) {
                const t = n.phaseTimings;
                if (
                    isArray(t) &&
                    t.every((x): x is number => typeof x === 'number' && Number.isFinite(x))
                ) {
                    // Version 1 (positional). Converted below, once the roads exist.
                    legacyTimings.set(
                        node.id,
                        t.map((x) => clamp(x, LIMITS.phaseTime.min, LIMITS.phaseTime.max))
                    );
                } else if (isObject(t)) {
                    rawTimings.set(node.id, t);
                } else {
                    warnings.push(
                        `Node "${id}" had unreadable light timings, so the defaults were used.`
                    );
                }
            }
            if (n.merge === true) node.merge = true;
            else if (n.merge !== undefined && n.merge !== false)
                warnings.push(`Node "${id}" had an unreadable merge setting, so it was dropped.`);
            if (n.signalPlan !== undefined && n.signalPlan !== null)
                rawPlans.set(node.id, n.signalPlan);
            if (n.bannedTurns !== undefined && n.bannedTurns !== null)
                rawBans.set(node.id, n.bannedTurns);
            nodes.set(node.id, node);
        });

        const pairClaims = new Map<string, unknown>();
        const seenPairs = new Set<string>();
        rawEdges.forEach((e, i) => {
            const label = `Road ${i + 1}`;
            if (!isObject(e) || typeof e.id !== 'string' || e.id === '') {
                warnings.push(`${label} was skipped because it has no valid id.`);
                return;
            }
            const id = e.id;
            if (edges.has(id)) {
                warnings.push(`Road "${id}" was skipped because its id is used twice.`);
                return;
            }
            const startNode =
                typeof e.startNodeId === 'string' ? nodes.get(e.startNodeId) : undefined;
            const endNode = typeof e.endNodeId === 'string' ? nodes.get(e.endNodeId) : undefined;
            if (!startNode || !endNode) {
                warnings.push(`Road "${id}" was skipped because one of its ends is missing.`);
                return;
            }
            if (startNode === endNode) {
                warnings.push(
                    `Road "${id}" was skipped because it starts and ends at the same node.`
                );
                return;
            }
            const pairKey = `${startNode.id}\n${endNode.id}`;
            if (seenPairs.has(pairKey)) {
                warnings.push(
                    `Road "${id}" was skipped because another road already joins those two nodes.`
                );
                return;
            }
            seenPairs.add(pairKey);
            const speed =
                typeof e.speedLimit === 'number' && Number.isFinite(e.speedLimit)
                    ? e.speedLimit
                    : 60;
            const edge = new Edge(
                id,
                startNode,
                endNode,
                clamp(speed, LIMITS.speedLimit.min, LIMITS.speedLimit.max)
            );
            if (speed !== edge.speedLimit)
                warnings.push(
                    `Road "${id}" had a speed limit outside 10 to 120 km/h, so it was adjusted.`
                );
            if (e.controlPoints !== undefined) {
                const cp = e.controlPoints;
                if (isArray(cp) && cp.every(isLatLng)) {
                    edge.controlPoints = cp.map((p) => ({ lat: p.lat, lng: p.lng }));
                } else {
                    warnings.push(`Road "${id}" had unreadable bend points, so they were dropped.`);
                }
            }
            readLaneCount(e, edge, warnings);
            readLaneArrows(e, edge, warnings);
            if (e.laneDrop === 'kerb') edge.laneDrop = 'kerb';
            else if (e.laneDrop !== undefined && e.laneDrop !== 'centre')
                warnings.push(`Road "${id}" had an unreadable lane drop side, so it was dropped.`);
            readStops(e, edge, warnings);
            readOsmEdgeFields(e, edge, warnings);
            pairClaims.set(edge.id, e.pairedEdgeId);
            startNode.edges.push(edge);
            edges.set(edge.id, edge);
        });

        for (const edge of edges.values()) {
            const claim = pairClaims.get(edge.id);
            if (claim === undefined || claim === null) continue;
            const partner = typeof claim === 'string' ? edges.get(claim) : undefined;
            if (
                partner &&
                pairClaims.get(partner.id) === edge.id &&
                partner.startNode === edge.endNode &&
                partner.endNode === edge.startNode
            ) {
                edge.pairedEdgeId = partner.id;
            } else {
                warnings.push(
                    `Road "${edge.id}" claimed to be one half of a two-way road, but its partner does not match, so it is now one-way.`
                );
            }
        }

        // Light timings: keep each one with its road.
        for (const node of nodes.values()) {
            const incoming = [...edges.values()].filter((e) => e.endNode === node);
            const legacy = legacyTimings.get(node.id);
            const raw = rawTimings.get(node.id);
            if (legacy) {
                // Old files list one time per phase, in the old phase order (the order of the roads in the file).
                const phases = groupEdgesIntoPhases(incoming, { keepInputOrder: true });
                phases.forEach((phase, i) => {
                    const seconds = legacy[i] ?? DEFAULT_GREEN_SECONDS;
                    for (const edge of phase.edges) node.phaseTimings[edge.id] = seconds;
                });
                // Extra entries have no phase. The old default [15,15,15,15] is not worth a warning.
                const lost = legacy.slice(phases.length).filter((x) => x !== DEFAULT_GREEN_SECONDS);
                if (lost.length > 0) {
                    warnings.push(
                        `Node "${node.id}" had ${lost.length} light timing${lost.length === 1 ? '' : 's'} that match no phase, so ${lost.length === 1 ? 'it was' : 'they were'} dropped.`
                    );
                }
            } else if (raw) {
                for (const [edgeId, value] of Object.entries(raw)) {
                    const edge = edges.get(edgeId);
                    if (!edge || edge.endNode !== node) {
                        warnings.push(
                            `Node "${node.id}" had a light timing for road "${edgeId}", which does not enter it, so it was dropped.`
                        );
                    } else if (typeof value !== 'number' || !Number.isFinite(value)) {
                        warnings.push(
                            `Node "${node.id}" had an unreadable light timing for road "${edgeId}", so the default was used.`
                        );
                    } else {
                        node.phaseTimings[edgeId] = clamp(
                            value,
                            LIMITS.phaseTime.min,
                            LIMITS.phaseTime.max
                        );
                    }
                }
            }
        }

        // Signal plans (version 7): keep what names real roads, repair the rest, say what was changed.
        for (const [nodeId, rawPlan] of rawPlans) {
            const node = nodes.get(nodeId);
            if (!node) continue;
            const notes: string[] = [];
            const plan = readSignalPlan(
                rawPlan,
                {
                    inEdgeIds: new Set(
                        [...edges.values()].filter((e) => e.endNode === node).map((e) => e.id)
                    ),
                    outEdgeIds: new Set(node.edges.map((e) => e.id)),
                },
                notes
            );
            if (plan) node.signalPlan = plan;
            if (notes.length > 0) {
                warnings.push(
                    `Node "${nodeId}": ${notes.join(', ')}.${plan ? ' The rest of its signal plan was kept.' : ' Its lights use the automatic plan instead.'}`
                );
            }
        }

        // Banned turns (version 8): keep the pairs that name a road into and a road out of the junction.
        for (const [nodeId, rawList] of rawBans) {
            const node = nodes.get(nodeId);
            if (!node) continue;
            const { bans, dropped } = readBannedTurns(rawList, {
                inEdgeIds: new Set(
                    [...edges.values()].filter((e) => e.endNode === node).map((e) => e.id)
                ),
                outEdgeIds: new Set(node.edges.map((e) => e.id)),
            });
            if (bans.length > 0) node.bannedTurns = bans;
            if (dropped > 0) {
                warnings.push(
                    `Node "${nodeId}": ${dropped} banned ${dropped === 1 ? 'turn' : 'turns'} used roads that are not there, so ${dropped === 1 ? 'it was' : 'they were'} dropped.`
                );
            }
        }

        const nextCounter = (
            fileValue: unknown,
            items: Map<string, unknown>,
            pattern: RegExp
        ): number => {
            let next =
                typeof fileValue === 'number' && Number.isInteger(fileValue) && fileValue > 0
                    ? fileValue
                    : 0;
            for (const id of items.keys()) {
                const m = pattern.exec(id);
                if (m) next = Math.max(next, Number(m[1]) + 1);
            }
            return next;
        };

        let view: MapView | null = null;
        if (data.view !== undefined && data.view !== null) {
            const v = data.view;
            if (
                isObject(v) &&
                typeof v.lat === 'number' &&
                typeof v.lng === 'number' &&
                typeof v.zoom === 'number' &&
                Number.isFinite(v.lat) &&
                Number.isFinite(v.lng) &&
                Number.isFinite(v.zoom) &&
                v.lat >= -90 &&
                v.lat <= 90 &&
                v.lng >= -180 &&
                v.lng <= 180
            ) {
                view = { lat: v.lat, lng: v.lng, zoom: clamp(v.zoom, 1, 19) };
            } else {
                warnings.push('The saved map view was not valid, so it was ignored.');
            }
        }

        // The run settings arrived in version 3. A file without them (or with a bad seed) gets the
        // default seed, so older maps keep loading and still run repeatably.
        let run: RunSettings = { seed: DEFAULT_SEED };
        if (data.run !== undefined && data.run !== null) {
            if (isObject(data.run) && isValidSeed(data.run.seed)) {
                run = { seed: data.run.seed };
            } else {
                warnings.push('The saved run number was not valid, so the default was used.');
            }
        }

        // Trips arrived in version 4. Older files get theirs from the old node inflow rates.
        let demand: DemandEntry[] = [];
        if (oldInflowFile) {
            if (legacyRates.size > 0) {
                demand = migrateInflowRates(legacyRates, nodes, warnings);
                warnings.push(
                    'Demand was converted from the old per-node inflow rates. Check the trips under "Where do cars from here go?".'
                );
            }
        } else if (data.demand !== undefined && data.demand !== null) {
            if (isArray(data.demand)) {
                const seen = new Set<string>();
                data.demand.forEach((d, i) => {
                    const label = `Trip ${i + 1}`;
                    if (!isObject(d) || typeof d.from !== 'string' || typeof d.to !== 'string') {
                        warnings.push(
                            `${label} was skipped because it has no valid start and end.`
                        );
                    } else if (!nodes.has(d.from) || !nodes.has(d.to)) {
                        warnings.push(`${label} was skipped because one of its ends is missing.`);
                    } else if (d.from === d.to) {
                        warnings.push(
                            `${label} was skipped because it starts and ends at the same node.`
                        );
                    } else if (!isValidRate(d.vehPerHour)) {
                        warnings.push(
                            `${label} was skipped because its rate is not a number from 0 to 10000 vehicles an hour.`
                        );
                    } else if (seen.has(pairKey(d.from, d.to))) {
                        warnings.push(`${label} was skipped because that trip is listed twice.`);
                    } else {
                        seen.add(pairKey(d.from, d.to));
                        const trip: DemandEntry = {
                            from: d.from,
                            to: d.to,
                            vehPerHour: d.vehPerHour,
                        };
                        if (d.mix !== undefined && d.mix !== null) {
                            const mix = normaliseMix(d.mix);
                            if (mix) trip.mix = mix;
                            else if (
                                !isObject(d.mix) ||
                                Object.keys(d.mix).some((k) => k !== 'car')
                            ) {
                                warnings.push(
                                    `${label} had a vehicle mix that could not be read, so it was set to all cars.`
                                );
                            }
                        }
                        demand.push(trip);
                    }
                });
            } else {
                warnings.push('The saved trips were not a list, so they were ignored.');
            }
        }

        // Where imported roads came from. With a valid list, the credit and licence are always the
        // standard ones, whatever the file says, so editing the file cannot strip them.
        const sources: OsmSource[] = [];
        if (data.sources !== undefined && data.sources !== null) {
            if (isArray(data.sources)) {
                data.sources.forEach((raw, i) => {
                    const source = readSource(raw);
                    if (source) sources.push(source);
                    else warnings.push(`Road source ${i + 1} was not valid, so it was dropped.`);
                });
            } else {
                warnings.push('The saved road sources were not a list, so they were ignored.');
            }
        }

        // Coordination groups (version 11): keep the ones whose roads and lights are still there.
        const coordination =
            data.coordination === undefined || data.coordination === null
                ? []
                : readCoordination(data.coordination, nodes, edges, warnings);

        // Calibrated driver behaviour (version 13): clamped with a warning where out of range.
        const behaviour = readBehaviour(data.behaviour, warnings);

        // Every check has passed: swap everything in at once.
        this.behaviour = behaviour;
        this.coordination = coordination;
        this.sources = sources;
        this.nodes = nodes;
        this.edges = edges;
        this.nodeCounter = nextCounter(data.nodeCounter, nodes, /^node_(\d+)$/);
        this.edgeCounter = nextCounter(data.edgeCounter, edges, /^edge_(\d+)$/);
        this.view = view;
        this.run = run;
        this.demand = demand;
        this.notifyChanged('import');
        return { warnings };
    }
}

/**
 * Reads a road's lane count (ADV-01, version 10). Absent: one lane. A number outside 1 to 6 is
 * clamped and anything else is dropped, each with a warning.
 */
function readLaneCount(raw: Record<string, unknown>, edge: Edge, warnings: string[]): void {
    const n = raw.laneCount;
    if (n === undefined || n === null) return;
    if (typeof n !== 'number' || !Number.isFinite(n)) {
        warnings.push(`Road "${edge.id}" had an unreadable lane count, so it has one lane.`);
        return;
    }
    edge.laneCount = clampLaneCount(n);
    if (edge.laneCount !== n) {
        warnings.push(
            `Road "${edge.id}" had a lane count outside 1 to ${MAX_LANES}, so it was set to ${edge.laneCount}.`
        );
    }
}

/**
 * Reads a road's lane arrows (ADV-03, version 12). Absent: the default for every lane. A lane's
 * entry that is not a list of `left`, `through` and `right` is taken as the default for that lane,
 * with one warning for the road. Lanes past the road's lane count are dropped.
 */
function readLaneArrows(raw: Record<string, unknown>, edge: Edge, warnings: string[]): void {
    const list = raw.laneArrows;
    if (list === undefined || list === null) return;
    if (!Array.isArray(list)) {
        warnings.push(`Road "${edge.id}" had unreadable lane arrows, so it uses the default ones.`);
        return;
    }
    let bad = false;
    const read: (LaneArrow[] | null)[] = [];
    for (let lane = 0; lane < Math.min(list.length, edge.laneCount); lane++) {
        const item: unknown = list[lane];
        if (item === null) {
            read.push(null);
        } else if (Array.isArray(item) && item.length > 0 && item.every(isLaneArrow)) {
            read.push(sortedArrows(item as LaneArrow[]));
        } else {
            read.push(null);
            bad = true;
        }
    }
    if (bad) {
        warnings.push(
            `Road "${edge.id}" had lane arrows that could not be read, so those lanes use the default ones.`
        );
    }
    const trimmed = trimArrows(read);
    if (trimmed && edge.laneCount > 1) edge.laneArrows = trimmed;
}

/**
 * Reads a road's taxi and bus stops (ADV-05, version 14). Absent: none. A stop that cannot be read
 * is dropped, with one warning for the road.
 */
function readStops(raw: Record<string, unknown>, edge: Edge, warnings: string[]): void {
    if (raw.stops === undefined || raw.stops === null) return;
    const { stops, dropped } = readStopList(raw.stops);
    if (dropped > 0) {
        warnings.push(
            `Road "${edge.id}" had ${dropped === 1 ? 'a stop' : `${dropped} stops`} that could not be read, so ${dropped === 1 ? 'it was' : 'they were'} dropped.`
        );
    }
    if (stops.length > 0) edge.stops = stops;
}

/** Reads the optional OpenStreetMap fields of one road in a file. A bad field is dropped with a warning. */
function readOsmEdgeFields(raw: Record<string, unknown>, edge: Edge, warnings: string[]): void {
    const drop = (what: string): void => {
        warnings.push(`Road "${edge.id}" had an unreadable ${what}, so it was dropped.`);
    };
    if (raw.name !== undefined) {
        if (typeof raw.name === 'string') edge.name = raw.name;
        else drop('name');
    }
    if (raw.highway !== undefined) {
        if (isHighwayClass(raw.highway)) edge.highway = raw.highway;
        else drop('road class');
    }
    if (raw.lanes !== undefined) {
        if (typeof raw.lanes === 'number' && Number.isInteger(raw.lanes) && raw.lanes > 0) {
            edge.lanes = clamp(raw.lanes, 1, 6);
        } else drop('lane count');
    }
    if (raw.turnLanes !== undefined) {
        if (typeof raw.turnLanes === 'string') edge.turnLanes = raw.turnLanes;
        else drop('turn lanes');
    }
    if (raw.speedSource !== undefined) {
        if (raw.speedSource === 'tag' || raw.speedSource === 'default') {
            edge.speedSource = raw.speedSource;
        } else drop('speed source');
    }
    if (raw.osmWayIds !== undefined) {
        if (isIdList(raw.osmWayIds)) edge.osmWayIds = [...raw.osmWayIds];
        else drop('list of OpenStreetMap way ids');
    }
    if (raw.endControl !== undefined) {
        if (raw.endControl === 'stop' || raw.endControl === 'give_way') {
            edge.endControl = raw.endControl;
        } else drop('stop or give way sign');
    }
}
