import type { Graph } from '../sim';
import type { Bounds } from '../sim';
import type { HighwayClass } from './config';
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
    /** Nodes that are neither boundary points nor dead ends. */
    junctions: number;
    boundaryNodes: number;
    deadEnds: number;
    oneWayEdges: number;
    twoWayRoads: number;
    roundabouts: number;
    duplicatesSplit: number;
    duplicatesDropped: number;
    loopsSplit: number;
    speeds: { fromTag: number; defaulted: number; suspect: number; clamped: number };
    lanes: { tagged: number; oddSplit: number };
    needsConfirmation: boolean;
    warnings: ImportWarning[];
}

export interface ImportResult {
    graph: Graph;
    summary: ImportSummary;
}
