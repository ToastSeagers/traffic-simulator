/**
 * Every number the OpenStreetMap import uses, with its reason (docs/design/osm-import.md section 4).
 */
import { HIGHWAY_CLASSES, OSM_ATTRIBUTION, OSM_LICENSE } from '../sim';
import type { HighwayClass } from '../sim';

export { HIGHWAY_CLASSES };
export type { HighwayClass };

/**
 * Where road requests go, in order. The first is tried, then the second once.
 * private.coffee says any project may use it with no rate limit (OSM wiki, read 11 December 2026);
 * the main instance discourages app use. https://wiki.openstreetmap.org/wiki/Overpass_API
 * Fair use on overpass-api.de: about 10 000 requests and 1 GB a day per user, HTTP 429 over the rate
 * limit, 504 when resources are short, queues up to 15 s.
 * https://dev.overpass-api.de/overpass-doc/en/preface/commons.html (re-read 11 December 2026, numbers
 * unchanged: requests wait up to 15 s for a slot, 429 over the rate limit, 504 over the resource limits,
 * "don't resend in a tight loop", no User-Agent rule). Other policies: https://operations.osmfoundation.org/policies/
 * A browser cannot set User-Agent, and a custom header would force a CORS preflight, so the app is
 * identified by the Referer the browser sends (fetch is told to keep it: referrerPolicy below).
 */
export const OVERPASS_ENDPOINTS = [
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass-api.de/api/interpreter',
] as const;
/** Bump when the query text changes: it is part of the cache key. */
export const QUERY_VERSION = 1;
export const SERVER_TIMEOUT_S = 25;
export const SERVER_MAXSIZE = 67108864;
/**
 * Longest one request may take before the app gives up on that server. The server stops its own work
 * at 25 s; the main instance has been seen hanging well past that. Was 45 s until OSM-05.
 */
export const CLIENT_TIMEOUT_MS = 30000;
/** Longest the whole import may take, both servers together. The fallback gets what is left. */
export const TOTAL_TIMEOUT_MS = 50000;
/** The fallback is not tried with less than this left, because it could not finish. */
export const MIN_ATTEMPT_MS = 5000;
/** Least time between two requests that reach the network (a cache hit sends nothing). */
export const MIN_REQUEST_GAP_MS = 5000;
/** After both servers fail, no new request for this long: no hammering a busy service. */
export const FAILURE_COOLDOWN_MS = 30000;
export const MAX_RESPONSE_CHARS = 32 * 1024 * 1024;
export const CACHE_DAYS = 7;
export const CACHE_MAX_ENTRIES = 20;
/** Above this a warning shows (about the Kenilworth fixture). */
export const BOX_WARN_KM2 = 2;
export const BOX_MAX_KM2 = 4;
export const BOX_MAX_SIDE_KM = 3;
/** CORE-12 has not profiled bigger networks, so the user is asked first. */
export const EDGE_CONFIRM = 3000;
/** The map file loader's limits (graph.ts): an import above them could not be loaded. */
export const MAX_IMPORT_NODES = 5000;
export const MAX_IMPORT_EDGES = 20000;
/** About 11 m. */
export const ROUND_DECIMALS = 4;

/** What is imported unless the user chooses otherwise. */
export const DEFAULT_CLASSES: HighwayClass[] = HIGHWAY_CLASSES.filter(
    (c) => c !== 'living_street' && c !== 'service'
);
/** Classes whose tagged speed below `SPEED.suspectBelow` is treated as a mapping mistake. */
export const MAJOR_CLASSES: HighwayClass[] = [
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
];
/** `service=*` values that are never public roads. */
export const DROPPED_SERVICE = ['parking_aisle', 'driveway', 'drive-through', 'emergency_access'];

/** https://wiki.openstreetmap.org/wiki/Key:maxspeed, clamped to the simulator's 10 to 120 km/h. */
export const SPEED = {
    motorway: 120,
    urban: 60,
    rural: 100,
    slow: 30,
    zones: { 'za:urban': 60, 'za:rural': 100, 'za:motorway': 120 } as Record<string, number>,
    suspectBelow: 30,
    mphToKmh: 1.609,
};
export const LANES = { min: 1, max: 6 };

/**
 * Simplifying the imported network (OSM-03, docs/design/osm-import.md section 8). Distances are in
 * metres, measured on the flat projection.
 */
export const SIMPLIFY = {
    /** Ramer-Douglas-Peucker tolerance for bend points: a bend that moves the line less than this goes. */
    rdpTolerance: 1.5,
    /** Two real junctions joined by a road this short (along the road) are one junction (dual carriageways, staggered crossings). */
    junctionMerge: 20,
    /** A cluster of merged junctions may not be wider than this, so a chain of short roads never swallows a block. */
    junctionSpan: 40,
    /** A dead end shorter than this, hanging off a junction, is a stub (a mapping leftover), not a road. */
    stub: 15,
    /** Safety cap on repeats of the merge, stub and join steps. */
    maxPasses: 8,
};
export type SimplifyConfig = typeof SIMPLIFY;

/**
 * Traffic signals, stop signs and give way signs (OSM-04, docs/handoff/07-openstreetmap-import.md
 * section 7). Distances are in metres, measured along the road (snap) or in a straight line (cluster).
 */
export const CONTROLS = {
    /** A signal or sign on a road snaps to a junction only when it is this close along the road. */
    snap: 40,
    /** Two junctions this close, both signalised, are one crossing (a dual carriageway) and get one controller. */
    cluster: 30,
    /** A cluster may not be wider than this, so a row of signals on one avenue never merges into one node. */
    clusterSpan: 60,
    /** A signal with no direction that is this close (along the road) to two junctions is reported as ambiguous. */
    ambiguousGap: 5,
};

export const ATTRIBUTION = OSM_ATTRIBUTION;
export const LICENSE = OSM_LICENSE;
export const COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const LICENSE_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';
