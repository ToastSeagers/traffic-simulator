import type { Graph } from '../sim';
import type { Bounds } from '../sim';
import type { HighwayClass, SimplifyConfig } from './config';
import type { Projection } from './context';

export type { Bounds };

/** Which blocks the query asks for besides the roads. */
export interface QueryBlocks {
    restrictions: boolean;
    stops: boolean;
}

export interface OverpassNode {
    type: 'node';
    id: number;
    lat: number;
    lon: number;
    tags?: Record<string, string>;
}
export interface OverpassWay {
    type: 'way';
    id: number;
    nodes: number[];
    tags?: Record<string, string>;
    center?: { lat: number; lon: number };
}
export interface OverpassRelation {
    type: 'relation';
    id: number;
    members: { type: 'node' | 'way' | 'relation'; ref: number; role: string }[];
    tags?: Record<string, string>;
    center?: { lat: number; lon: number };
}
export interface OverpassResponse {
    version?: number;
    generator?: string;
    osm3s?: { timestamp_osm_base?: string; copyright?: string };
    remark?: string;
    elements: (OverpassNode | OverpassWay | OverpassRelation)[];
}

export interface ImportOptions {
    /** The rounded box the query used (roundBox). */
    box: Bounds;
    classes: HighwayClass[];
    area: 'urban' | 'rural';
    /** From the fetch, so the converter stays pure. */
    source: { endpoint: string; osmTimestamp: string | null; fetchedAt: string };
    /** Simplifying (OSM-03): leave out for the defaults, pass numbers to change them, `false` to skip it. */
    simplify?: Partial<SimplifyConfig> | false;
}

/** Thrown for anything the user should be told in words. The message is safe to show. */
export class OsmImportError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'OsmImportError';
    }
}

export interface OsmPoint {
    lat: number;
    lon: number;
    tags: Record<string, string>;
}

export interface ImportContext {
    projection: Projection;
    /** Every OSM node by id, plus the cut points at the box edge (negative ids). */
    osmNodes: Map<number, OsmPoint>;
    /** The ways that were used, with their original node order. */
    ways: Map<number, OverpassWay>;
    relations: OverpassRelation[];
    extraNodes: OverpassNode[];
    /** Point id to graph node id (only points that became graph nodes). */
    graphNodeOf: Map<number, string>;
    /** Edge id to its point ids in travel order, both ends included. */
    edgePoints: Map<string, number[]>;
}

export interface ImportWarning {
    code: string;
    message: string;
}

export interface ImportSummary {
    box: Bounds;
    areaKm2: number;
    osmTimestamp: string | null;
    ways: {
        received: number;
        used: number;
        skipped: {
            wrongClass: number;
            area: number;
            serviceKind: number;
            busOnly: number;
            private: number;
            noAccess: number;
            badGeometry: number;
            outsideBox: number;
        };
    };
    nodes: number;
    edges: number;
    /** Nodes that are not boundary points: where roads meet, bends and dead ends (so dead ends are counted here too). */
    junctions: number;
    boundaryNodes: number;
    /** How many of `junctions` are dead ends. */
    deadEnds: number;
    oneWayEdges: number;
    twoWayRoads: number;
    roundabouts: number;
    duplicatesSplit: number;
    duplicatesDropped: number;
    loopsSplit: number;
    speeds: { fromTag: number; defaulted: number; suspect: number; clamped: number };
    /**
     * `tagged`: directions with a `lanes` count; `oddSplit`: two-way ways with an odd total;
     * `multiLane`: roads (a two-way road once) the simulation drives with more than one lane in at
     * least one direction (ADV-01); `turnArrows`: roads (a two-way road once) where `turn:lanes`
     * sets the arrows of a lane to something other than the default (ADV-03); `merges`: junctions
     * marked as freeway merges, where motorway or trunk roads join side by side (ADV-09).
     */
    lanes: {
        tagged: number;
        oddSplit: number;
        multiLane: number;
        turnArrows: number;
        merges: number;
    };
    needsConfirmation: boolean;
    /** What OSM-03 did. Absent when simplifying was switched off. */
    simplify?: {
        nodesBefore: number;
        edgesBefore: number;
        nodesAfter: number;
        edgesAfter: number;
        /** Degree-2 nodes turned into bend points. */
        joined: number;
        /** Junctions folded into a neighbour (a cluster of 3 counts 2). */
        junctionsMerged: number;
        stubsRemoved: number;
        componentsDropped: number;
        /** Roads removed with a disconnected piece or as a collapsed link between merged junctions. */
        edgesDropped: number;
        /** Bend points removed by Ramer-Douglas-Peucker. */
        controlPointsDropped: number;
    };
    /** What OSM-04 did with traffic signals, stop signs and give way signs. */
    controls: {
        signals: {
            /** Nodes tagged highway=traffic_signals anywhere in the response. */
            osm: number;
            /** Of those, the ones on a road that was imported. */
            onRoads: number;
            /** On a junction already. */
            atJunction: number;
            /** On the road a short way before a junction, moved to that junction. */
            snapped: number;
            /** More than 40 m from any junction (mid-block pedestrian signals) or on a boundary point: not used. */
            ignored: number;
            /** No direction tag and two junctions about equally close; the nearer was used. */
            ambiguous: number;
            /** Signalised junctions folded into a neighbour within 30 m (a cluster of 3 counts 2). */
            merged: number;
            /** Junctions that are now traffic_light nodes. */
            lights: number;
        };
        stops: {
            /** Nodes tagged highway=stop or highway=give_way anywhere in the response. */
            osm: number;
            onRoads: number;
            /** Roads that now carry a stop sign at their end. */
            stopApproaches: number;
            giveWayApproaches: number;
            /** Not used: too far from a junction, no way to tell which road, or at a traffic light. */
            ignored: number;
            /** Junctions where every road stops, now stop_sign nodes. */
            allWayStops: number;
        };
    };
    /** What OSM-09 did with turn restriction relations. */
    restrictions: {
        /** `type=restriction` relations in the response. */
        found: number;
        /** Relations that became banned turns. */
        imported: number;
        /** Banned turns now on the map. */
        bans: number;
        /** Not for cars: for another vehicle only, or `except` includes motorcars. */
        notForCars: number;
        /** Not imported, with the reason. */
        notImported: { total: number; viaWay: number; unmatched: number; unsupported: number };
    };
    /** What OSM-08 did with bus stops and taxi ranks. */
    stops: {
        /** In the response, after platforms that duplicate a bus stop are folded in. */
        found: { bus: number; taxi: number };
        /** Now on a road (`bay` of them in a bay). */
        imported: { bus: number; taxi: number; bay: number };
        /** Within 8 m of another stop on the same road, so the two became one. */
        merged: number;
        /** Not imported, with the reason. */
        skipped: { total: number; tooFar: number; tooShort: number; tooMany: number };
    };
    warnings: ImportWarning[];
}

export interface ImportResult {
    graph: Graph;
    summary: ImportSummary;
}
