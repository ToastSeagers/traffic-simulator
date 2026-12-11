/**
 * Shared types: positions, the junction and signal vocabulary, and the shapes of the saved map file.
 * Names follow docs/design/sim-core.md section 5.
 */

/** A position on the ground, in degrees. */
export interface LatLng {
    lat: number;
    lng: number;
}

/** What a node is. `inflow_outflow` spawns and removes vehicles; `stop_sign` is stored and drawn only. */
export type NodeType = 'none' | 'traffic_light' | 'stop_sign' | 'inflow_outflow';

/** The colour one road sees at a signal. (The controller's internal all-red phase shows as `red`.) */
export type LightState = 'green' | 'amber' | 'red';

/** The saved map view. Graph only carries it; the UI reads and writes it. */
export interface MapView extends LatLng {
    zoom: number;
}

/** Smallest box around a set of positions, in degrees. */
export interface Bounds {
    south: number;
    west: number;
    north: number;
    east: number;
}

/** Green seconds per incoming road: `{ [incomingEdgeId]: seconds }`. */
export type PhaseTimings = Record<string, number>;

/** One node in a saved map file (version 2). */
export interface NodeJSON {
    id: string;
    lat: number;
    lng: number;
    name: string;
    type: NodeType;
    /** Vehicles per minute, 0 to 100. */
    inflowRate: number;
    phaseTimings: PhaseTimings;
}

/** One road in a saved map file. */
export interface EdgeJSON {
    id: string;
    startNodeId: string;
    endNodeId: string;
    /** km/h. */
    speedLimit: number;
    controlPoints: LatLng[];
    pairedEdgeId: string | null;
}

/** Settings of a run, saved with the map. */
export interface RunSettings {
    /** The run's seed (an unsigned 32-bit whole number): same seed, same traffic. */
    seed: number;
}

/** A saved map file as `Graph.toJSON()` writes it. */
export interface GraphJSON {
    version: number;
    nodes: NodeJSON[];
    edges: EdgeJSON[];
    nodeCounter: number;
    edgeCounter: number;
    view?: MapView;
    /** Added in version 3. Older files have none and get the default seed. */
    run?: RunSettings;
}
