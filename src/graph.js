/** Current version of the saved map file format. */
export const MAP_FILE_VERSION = 2;
const MAX_FILE_CHARS = 5 * 1024 * 1024;
const MAX_NODES = 5000;
const MAX_EDGES = 20000;
const NODE_TYPES = ['none', 'traffic_light', 'stop_sign', 'inflow_outflow'];

/** Thrown by Graph.fromJSON when a map file cannot be loaded. The message is safe to show to the user. */
export class MapFileError extends Error {
    constructor(message) {
        super(message);
        this.name = 'MapFileError';
    }
}

import { LIMITS } from './validate.js';
import { groupEdgesIntoPhases, DEFAULT_GREEN_SECONDS } from './trafficLights.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Represents an intersection in the road network.
 */
export class Node {
    /**
     * @param {string} id - Unique identifier for the node.
     * @param {number} lat - Latitude.
     * @param {number} lng - Longitude.
     */
    constructor(id, lat, lng) {
        this.id = id;
        this.lat = lat;
        this.lng = lng;
        this.name = `Intersection ${id.split('_')[1] ?? id}`;
        this.type = 'none'; // 'none', 'traffic_light', 'stop_sign', 'inflow_outflow'
        this.inflowRate = 0; // Vehicles per minute
        // Green time in seconds for each road that enters this node: { [incomingEdgeId]: seconds }.
        // A phase uses the value of its first road (lowest angle) and 15 s when there is none. Kept
        // per road, not per list position, so timings survive roads being added or removed.
        this.phaseTimings = {};
        this.edges = []; // Outgoing edges
    }
}

/**
 * Represents a directed road segment between two nodes.
 */
export class Edge {
    /**
     * @param {string} id - Unique identifier for the edge.
     * @param {Node} startNode - Starting intersection.
     * @param {Node} endNode - Ending intersection.
     * @param {number} speedLimit - Speed limit in km/h. Default 60.
     */
    constructor(id, startNode, endNode, speedLimit = 60) {
        this.id = id;
        this.startNode = startNode;
        this.endNode = endNode;
        this.speedLimit = speedLimit;
        this.controlPoints = []; // Array of {lat, lng}
        this.pairedEdgeId = null; // ID of the reverse edge if this is a two-way road
        this.lengthMetres = null; // Cached road length; PhysicsEngine fills it in. null means recompute.
    }
}

/**
 * Directed Graph representing the entire road network.
 */
export class Graph {
    constructor() {
        /** @type {Map<string, Node>} */
        this.nodes = new Map();
        /** @type {Map<string, Edge>} */
        this.edges = new Map();
        this.nodeCounter = 0;
        this.edgeCounter = 0;
        /** Optional saved map view {lat, lng, zoom}; the UI reads and writes it, Graph only carries it. */
        this.view = null;
        /** @type {Array<(reason: string) => void>} */
        this.changeCallbacks = [];
        this.batchDepth = 0;
        this.batchPending = null;
    }

    /**
     * Registers a function to call after the map changes. It gets 'edit' for an ordinary edit
     * and 'import' after a saved file replaced the whole map.
     * @param {(reason: string) => void} callback
     */
    onChange(callback) {
        this.changeCallbacks.push(callback);
    }

    /**
     * Tells every onChange listener that the map changed. Call it after an edit that does not
     * go through addNode, addEdge, removeNode, removeEdge or fromJSON (for example a drag).
     * @param {string} [reason]
     */
    notifyChanged(reason = 'edit') {
        if (this.batchDepth > 0) {
            this.batchPending = reason;
            return;
        }
        for (const callback of this.changeCallbacks) callback(reason);
    }

    /**
     * Runs several edits that make up one user action and tells the listeners once, after
     * the last of them (and only if something changed).
     * @param {() => void} fn
     */
    batch(fn) {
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
     * @param {number} lat 
     * @param {number} lng 
     * @returns {Node} The created node.
     */
    addNode(lat, lng) {
        const id = `node_${this.nodeCounter++}`;
        const node = new Node(id, lat, lng);
        this.nodes.set(id, node);
        this.notifyChanged();
        return node;
    }

    /**
     * Connects two nodes with a directed edge.
     * @param {Node} startNode 
     * @param {Node} endNode 
     * @param {number} speedLimit 
     * @returns {Edge|null} The created edge, or null if it already exists.
     */
    addEdge(startNode, endNode, speedLimit = 60) {
        // Prevent duplicate edges in the same direction
        if (startNode.edges.some(e => e.endNode === endNode)) {
            return null;
        }

        const id = `edge_${this.edgeCounter++}`;
        const edge = new Edge(id, startNode, endNode, speedLimit);
        startNode.edges.push(edge);
        this.edges.set(id, edge);
        this.notifyChanged();
        return edge;
    }

    /**
     * Removes a node and all edges connected to it.
     * @param {Node} node 
     */
    removeNode(node) {
        const edgesToRemove = [];
        for (const edge of this.edges.values()) {
            if (edge.startNode === node || edge.endNode === node) {
                edgesToRemove.push(edge);
            }
        }
        for (const edge of edgesToRemove) {
            this._detachEdge(edge);
        }
        this.nodes.delete(node.id);
        this.notifyChanged();
    }

    /**
     * Removes an edge.
     * @param {Edge} edge 
     */
    removeEdge(edge) {
        this._detachEdge(edge);
        this.notifyChanged();
    }

    /**
     * Links two opposite roads into one two-way road. The first road wins: the second takes its
     * bend points (reversed, as copies) and its speed limit.
     * @param {Edge} a
     * @param {Edge} b
     * @returns {boolean} false, with nothing changed, when they are not opposite or either is already paired.
     */
    pairEdges(a, b) {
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

    /** Removes an edge without telling the listeners (the caller does that once). */
    _detachEdge(edge) {
        // Its partner is no longer half of a two-way road.
        if (edge.pairedEdgeId) {
            const partner = this.edges.get(edge.pairedEdgeId);
            if (partner && partner.pairedEdgeId === edge.id) partner.pairedEdgeId = null;
            edge.pairedEdgeId = null;
        }
        // Its green time goes with it (timings are keyed by incoming road).
        delete edge.endNode.phaseTimings?.[edge.id];
        delete edge.startNode.phaseTimings?.[edge.id];
        const index = edge.startNode.edges.indexOf(edge);
        if (index > -1) {
            edge.startNode.edges.splice(index, 1);
        }
        this.edges.delete(edge.id);
    }

    /**
     * Forgets the cached length of one road after its shape changed.
     * @param {Edge} edge
     */
    invalidateEdge(edge) {
        edge.lengthMetres = null;
    }

    /**
     * Forgets the cached length of every road that starts or ends at a node, after the node moved.
     * @param {Node} node
     */
    invalidateNode(node) {
        for (const edge of this.edges.values()) {
            if (edge.startNode === node || edge.endNode === node) {
                edge.lengthMetres = null;
            }
        }
    }

    /**
     * Smallest box around every node, or null when there are no nodes.
     * @returns {{south: number, west: number, north: number, east: number}|null}
     */
    getBounds() {
        if (this.nodes.size === 0) return null;
        let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
        for (const n of this.nodes.values()) {
            south = Math.min(south, n.lat);
            north = Math.max(north, n.lat);
            west = Math.min(west, n.lng);
            east = Math.max(east, n.lng);
        }
        return { south, west, north, east };
    }

    // --- Save and Load logic ---

    toJSON() {
        const data = {
            version: MAP_FILE_VERSION,
            nodes: [],
            edges: [],
            nodeCounter: this.nodeCounter,
            edgeCounter: this.edgeCounter
        };

        for (const node of this.nodes.values()) {
            data.nodes.push({
                id: node.id,
                lat: node.lat,
                lng: node.lng,
                name: node.name,
                type: node.type,
                inflowRate: node.inflowRate,
                phaseTimings: { ...node.phaseTimings }
            });
        }

        for (const edge of this.edges.values()) {
            data.edges.push({
                id: edge.id,
                startNodeId: edge.startNode.id,
                endNodeId: edge.endNode.id,
                speedLimit: edge.speedLimit,
                controlPoints: [...edge.controlPoints],
                pairedEdgeId: edge.pairedEdgeId
            });
        }

        if (this.view) {
            data.view = { lat: this.view.lat, lng: this.view.lng, zoom: this.view.zoom };
        }

        return JSON.stringify(data, null, 2);
    }

    /**
     * Replaces the map with the contents of a saved file. Everything is checked and built
     * on the side first, so a bad file leaves the current map untouched.
     * @param {string} jsonStr
     * @returns {{ warnings: string[] }} One line per entry that was skipped or repaired.
     * @throws {MapFileError} When the file cannot be used at all.
     */
    fromJSON(jsonStr) {
        if (typeof jsonStr !== 'string' || jsonStr.length > MAX_FILE_CHARS) {
            throw new MapFileError('This file is too big to be a map (the limit is 5 MB).');
        }
        let data;
        try {
            data = JSON.parse(jsonStr);
        } catch {
            throw new MapFileError('This file is not valid JSON, so it cannot be a saved map.');
        }
        if (!isObject(data)) {
            throw new MapFileError('This file is not a saved map: the top level should be an object.');
        }
        if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
            throw new MapFileError('This file is not a saved map: it needs a list of nodes and a list of edges.');
        }
        if (data.nodes.length > MAX_NODES || data.edges.length > MAX_EDGES) {
            throw new MapFileError(`This map is too big (the limit is ${MAX_NODES} nodes and ${MAX_EDGES} roads).`);
        }
        if (data.version !== undefined) {
            if (typeof data.version !== 'number' || !Number.isFinite(data.version)) {
                throw new MapFileError('This file has an unreadable version number.');
            }
            if (data.version > MAP_FILE_VERSION) {
                throw new MapFileError('This map was saved by a newer version of the simulator and cannot be opened here.');
            }
        }

        const warnings = [];
        const nodes = new Map();
        const edges = new Map();
        const legacyTimings = new Map(); // node id -> positional array (version 1)
        const rawTimings = new Map(); // node id -> { edgeId: seconds } as read from the file

        data.nodes.forEach((n, i) => {
            const label = `Node ${i + 1}`;
            if (!isObject(n) || typeof n.id !== 'string' || n.id === '') {
                warnings.push(`${label} was skipped because it has no valid id.`);
                return;
            }
            if (nodes.has(n.id)) {
                warnings.push(`Node "${n.id}" was skipped because its id is used twice.`);
                return;
            }
            const okLat = typeof n.lat === 'number' && Number.isFinite(n.lat) && n.lat >= -90 && n.lat <= 90;
            const okLng = typeof n.lng === 'number' && Number.isFinite(n.lng) && n.lng >= -180 && n.lng <= 180;
            if (!okLat || !okLng) {
                warnings.push(`Node "${n.id}" was skipped because its position is not valid.`);
                return;
            }
            const node = new Node(n.id, n.lat, n.lng);
            if (typeof n.name === 'string') node.name = n.name;
            if (NODE_TYPES.includes(n.type)) {
                node.type = n.type;
            } else {
                node.type = 'none';
                if (n.type !== undefined) warnings.push(`Node "${n.id}" had an unknown type, so it was set to none.`);
            }
            const rate = typeof n.inflowRate === 'number' && Number.isFinite(n.inflowRate) ? n.inflowRate : 0;
            node.inflowRate = clamp(rate, LIMITS.inflowRate.min, LIMITS.inflowRate.max);
            if (rate !== node.inflowRate) warnings.push(`Node "${n.id}" had an inflow rate outside 0 to 100, so it was adjusted.`);
            if (n.phaseTimings !== undefined && n.phaseTimings !== null) {
                const t = n.phaseTimings;
                if (Array.isArray(t) && t.every((x) => typeof x === 'number' && Number.isFinite(x))) {
                    // Version 1 (positional). Converted below, once the roads exist.
                    legacyTimings.set(node.id, t.map((x) => clamp(x, LIMITS.phaseTime.min, LIMITS.phaseTime.max)));
                } else if (isObject(t)) {
                    rawTimings.set(node.id, t);
                } else {
                    warnings.push(`Node "${n.id}" had unreadable light timings, so the defaults were used.`);
                }
            }
            nodes.set(node.id, node);
        });

        const pairClaims = new Map();
        const seenPairs = new Set();
        data.edges.forEach((e, i) => {
            const label = `Road ${i + 1}`;
            if (!isObject(e) || typeof e.id !== 'string' || e.id === '') {
                warnings.push(`${label} was skipped because it has no valid id.`);
                return;
            }
            if (edges.has(e.id)) {
                warnings.push(`Road "${e.id}" was skipped because its id is used twice.`);
                return;
            }
            const startNode = nodes.get(e.startNodeId);
            const endNode = nodes.get(e.endNodeId);
            if (!startNode || !endNode) {
                warnings.push(`Road "${e.id}" was skipped because one of its ends is missing.`);
                return;
            }
            if (startNode === endNode) {
                warnings.push(`Road "${e.id}" was skipped because it starts and ends at the same node.`);
                return;
            }
            const pairKey = `${startNode.id}\n${endNode.id}`;
            if (seenPairs.has(pairKey)) {
                warnings.push(`Road "${e.id}" was skipped because another road already joins those two nodes.`);
                return;
            }
            seenPairs.add(pairKey);
            const speed = typeof e.speedLimit === 'number' && Number.isFinite(e.speedLimit) ? e.speedLimit : 60;
            const edge = new Edge(e.id, startNode, endNode, clamp(speed, LIMITS.speedLimit.min, LIMITS.speedLimit.max));
            if (speed !== edge.speedLimit) warnings.push(`Road "${e.id}" had a speed limit outside 10 to 120 km/h, so it was adjusted.`);
            if (e.controlPoints !== undefined) {
                const cp = e.controlPoints;
                if (Array.isArray(cp) && cp.every((p) => isObject(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && typeof p.lat === 'number' && typeof p.lng === 'number')) {
                    edge.controlPoints = cp.map((p) => ({ lat: p.lat, lng: p.lng }));
                } else {
                    warnings.push(`Road "${e.id}" had unreadable bend points, so they were dropped.`);
                }
            }
            pairClaims.set(edge.id, e.pairedEdgeId);
            startNode.edges.push(edge);
            edges.set(edge.id, edge);
        });

        for (const edge of edges.values()) {
            const claim = pairClaims.get(edge.id);
            if (claim === undefined || claim === null) continue;
            const partner = typeof claim === 'string' ? edges.get(claim) : undefined;
            if (partner && pairClaims.get(partner.id) === edge.id && partner.startNode === edge.endNode && partner.endNode === edge.startNode) {
                edge.pairedEdgeId = partner.id;
            } else {
                warnings.push(`Road "${edge.id}" claimed to be one half of a two-way road, but its partner does not match, so it is now one-way.`);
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
                    warnings.push(`Node "${node.id}" had ${lost.length} light timing${lost.length === 1 ? '' : 's'} that match no phase, so ${lost.length === 1 ? 'it was' : 'they were'} dropped.`);
                }
            } else if (raw) {
                for (const [edgeId, value] of Object.entries(raw)) {
                    const edge = edges.get(edgeId);
                    if (!edge || edge.endNode !== node) {
                        warnings.push(`Node "${node.id}" had a light timing for road "${edgeId}", which does not enter it, so it was dropped.`);
                    } else if (typeof value !== 'number' || !Number.isFinite(value)) {
                        warnings.push(`Node "${node.id}" had an unreadable light timing for road "${edgeId}", so the default was used.`);
                    } else {
                        node.phaseTimings[edgeId] = clamp(value, LIMITS.phaseTime.min, LIMITS.phaseTime.max);
                    }
                }
            }
        }

        const nextCounter = (fileValue, items, pattern) => {
            let next = Number.isInteger(fileValue) && fileValue > 0 ? fileValue : 0;
            for (const id of items.keys()) {
                const m = pattern.exec(id);
                if (m) next = Math.max(next, Number(m[1]) + 1);
            }
            return next;
        };

        let view = null;
        if (data.view !== undefined && data.view !== null) {
            const v = data.view;
            if (isObject(v) && typeof v.lat === 'number' && typeof v.lng === 'number' && typeof v.zoom === 'number'
                && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom)
                && v.lat >= -90 && v.lat <= 90 && v.lng >= -180 && v.lng <= 180) {
                view = { lat: v.lat, lng: v.lng, zoom: clamp(v.zoom, 1, 19) };
            } else {
                warnings.push('The saved map view was not valid, so it was ignored.');
            }
        }

        // Every check has passed: swap everything in at once.
        this.nodes = nodes;
        this.edges = edges;
        this.nodeCounter = nextCounter(data.nodeCounter, nodes, /^node_(\d+)$/);
        this.edgeCounter = nextCounter(data.edgeCounter, edges, /^edge_(\d+)$/);
        this.view = view;
        this.notifyChanged('import');
        return { warnings };
    }
}
