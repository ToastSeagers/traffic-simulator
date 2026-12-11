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

/** A sign on the approach to a junction: this road must stop, or give way (OSM-04). */
export type EndControl = 'stop' | 'give_way';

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

/** The OpenStreetMap road classes an import can bring in, most important first (OSM-02). */
export const HIGHWAY_CLASSES = [
    'motorway',
    'trunk',
    'primary',
    'secondary',
    'tertiary',
    'motorway_link',
    'trunk_link',
    'primary_link',
    'secondary_link',
    'tertiary_link',
    'unclassified',
    'residential',
    'living_street',
    'service',
] as const;
export type HighwayClass = (typeof HIGHWAY_CLASSES)[number];

/** Where imported roads came from, one entry per import (OSM-02). */
export interface OsmSource {
    kind: 'overpass';
    endpoint: string;
    osmTimestamp: string | null;
    fetchedAt: string;
    box: Bounds;
    classes: HighwayClass[];
}

/** Green seconds per incoming road: `{ [incomingEdgeId]: seconds }`. */
export type PhaseTimings = Record<string, number>;

/** One node in a saved map file. (Version 3 and older also had `inflowRate`, vehicles per minute; it became trips in version 4.) */
export interface NodeJSON {
    id: string;
    lat: number;
    lng: number;
    name: string;
    type: NodeType;
    phaseTimings: PhaseTimings;
    /** OpenStreetMap node ids this junction came from (imports only). */
    osmIds?: number[];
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
    /** The next six are set by an OpenStreetMap import and carried unchanged (OSM-02). */
    name?: string;
    highway?: HighwayClass;
    /** Lanes in this direction only, 1 to 6. Absent means unknown. */
    lanes?: number;
    turnLanes?: string;
    speedSource?: 'tag' | 'default';
    osmWayIds?: number[];
    /** Added with OSM-04: a stop or give way sign at the end of this road. */
    endControl?: EndControl;
}

/**
 * One kind of trip: cars that start at one spawn/exit point and drive to another, at a rate
 * (vehicles per hour, fractions allowed). `from` and `to` are node ids.
 */
export interface DemandEntry {
    from: string;
    to: string;
    vehPerHour: number;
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
    /** Added in version 4. Older files have none (their node inflow rates are converted on load). */
    demand?: DemandEntry[];
    /** Added in version 5. Variants of this base map (EXP-01). Older files have none. */
    scenarios?: ScenarioJSON[];
    /** Added in version 5. The id of the scenario that was being edited, or null for the base map. */
    activeScenario?: string | null;
    /** Added in version 6, with imported roads: the credit and licence that must travel with them. */
    attribution?: string;
    license?: string;
    sources?: OsmSource[];
}

/**
 * What a scenario changes on the base map (EXP-01). Only changes are stored: anything not listed
 * is taken from the base, so a later edit to the base shows through in every scenario.
 */
export interface ScenarioOverrides {
    /** Per junction id: the green time (seconds) of the roads whose time differs from the base, keyed by road id. */
    lights: Record<string, PhaseTimings>;
    /** Per road id: a speed limit (km/h) that differs from the base. */
    speeds: Record<string, number>;
    /** Road ids that are closed (the road is taken out of the network). */
    closed: string[];
    /** Trips that differ from the base: a new rate, a new trip, or 0 to take the base's trip out. */
    demand: DemandEntry[];
}

/** Default settings for running a scenario. Used by the experiment tasks (EXP-02, EXP-03). */
export interface ScenarioRun {
    seed: number;
    warmupSeconds: number;
    durationSeconds: number;
    runs: number;
}

/** One scenario in a saved file. */
export interface ScenarioJSON {
    id: string;
    name: string;
    notes: string;
    overrides: ScenarioOverrides;
    run: ScenarioRun;
}
