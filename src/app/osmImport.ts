/**
 * Import roads from OpenStreetMap (OSM-02), app side, no DOM: size check, fetch, convert and the
 * words for the summary. The network is injected so tests never reach it. The conversion itself is
 * in src/osm/ and the panel is in ui/importRoads.ts.
 */
import { Graph } from '../sim';
import type { Bounds } from '../sim';
import {
    NO_KINDS_MESSAGE,
    OsmImportError,
    checkBox,
    classesForKinds,
    defaultKinds,
    importOverpass,
    roundBox,
} from '../osm';
import type { AreaChoice, BoxCheck, ImportSummary } from '../osm';
import { fetchOverpass } from '../osm/overpass';
import type { FetchOptions, FetchResult } from '../osm/overpass';

export const TRIPS_HINT =
    'Add trips under "Where do cars from here go?" on a boundary point to start traffic.';

/** Fetches the roads for a box. The default is the real service; tests pass a fake. */
export type FetchRoads = (
    bounds: Bounds,
    classes: ReturnType<typeof classesForKinds>,
    opts: FetchOptions
) => Promise<FetchResult>;

/** What the user chose in the panel (OSM-07). */
export interface ImportChoices {
    /** Ids of the road kinds that are ticked (see ROAD_KINDS). Default: main roads, local roads and residential streets. */
    kinds?: readonly string[];
    /** How to guess a speed limit where the map has none. Default: built-up area. */
    area?: AreaChoice;
}

export interface PreparedImport {
    /** The new project as map file text (a base map, no scenarios). */
    text: string;
    /** The same roads as a graph, for the preview and for adding to a map. */
    graph: Graph;
    summary: ImportSummary;
    fromCache: boolean;
    fetchedAt: string;
    /** Anything the map loader repaired when the text was checked. Should be empty. */
    loadWarnings: string[];
}

/** The size check for what is on screen now (the box is rounded outwards first, as the query will be). */
export function checkView(view: Bounds): BoxCheck {
    return checkBox(roundBox(view));
}

/**
 * Fetches and converts the roads in a box. Throws OsmImportError for a box that is too big,
 * OverpassError for a network problem (its message is safe to show), or OsmImportError for a
 * reply that cannot be used. The live map is not touched: the caller applies `text`.
 */
export async function prepareImport(
    view: Bounds,
    options: {
        signal?: AbortSignal;
        fetchRoads?: FetchRoads;
        fetchOptions?: FetchOptions;
    } & ImportChoices = {}
): Promise<PreparedImport> {
    const box = roundBox(view);
    const check = checkBox(box);
    if (!check.ok) throw new OsmImportError(check.message);
    const classes = classesForKinds(options.kinds ?? defaultKinds());
    if (classes.length === 0) throw new OsmImportError(NO_KINDS_MESSAGE);
    const fetchRoads: FetchRoads = options.fetchRoads ?? fetchOverpass;
    const fetched = await fetchRoads(box, classes, {
        ...options.fetchOptions,
        signal: options.signal,
    });
    if (options.signal?.aborted) throw new OsmImportError('Import cancelled.');
    const { graph, summary } = importOverpass(fetched.json, {
        box,
        classes: [...classes],
        area: options.area ?? 'urban',
        source: {
            endpoint: fetched.endpoint,
            osmTimestamp: fetched.osmTimestamp,
            fetchedAt: fetched.fetchedAt,
        },
    });
    const text = graph.toJSON();
    // The same checks a map file gets: an import must always make a loadable file.
    const loaded = new Graph();
    const { warnings } = loaded.fromJSON(text);
    return {
        text,
        graph: loaded,
        summary,
        fromCache: fetched.fromCache,
        fetchedAt: fetched.fetchedAt,
        loadWarnings: warnings,
    };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The summary in plain words, one line each: what came in, what was left out, and what to do next. */
export function describeImport(
    summary: ImportSummary,
    mode: 'preview' | 'done' = 'done'
): string[] {
    const lines: string[] = [];
    const roads = summary.twoWayRoads + summary.oneWayEdges;
    lines.push(
        `${plural(roads, 'road', 'roads')}, ${plural(summary.junctions, 'junction', 'junctions')} (counting bends and dead ends) and ${plural(summary.boundaryNodes, 'boundary point', 'boundary points')} ${mode === 'preview' ? 'found' : 'imported'}.`
    );
    const skipped = summary.ways.skipped;
    const left: string[] = [];
    if (skipped.private > 0) left.push(plural(skipped.private, 'private road', 'private roads'));
    if (skipped.noAccess > 0) left.push(`${skipped.noAccess} closed to cars`);
    if (skipped.busOnly > 0) left.push(`${skipped.busOnly} for buses only`);
    if (left.length > 0) lines.push(`Left out: ${left.join(', ')}.`);
    const { speeds } = summary;
    if (speeds.defaulted > 0) {
        lines.push(
            `Speed limits: ${speeds.fromTag} came from the map and ${speeds.defaulted} ${speeds.defaulted === 1 ? 'was' : 'were'} guessed from the kind of road.`
        );
    }
    if (summary.lanes.multiLane > 0) {
        lines.push(
            `Lanes: ${plural(summary.lanes.multiLane, 'road has', 'roads have')} more than one lane in a direction, as tagged on the map. Roads with no lane count have one lane.`
        );
    }
    if (summary.lanes.turnArrows > 0) {
        lines.push(
            `Turn lanes: ${plural(summary.lanes.turnArrows, 'road has', 'roads have')} arrows painted on ${summary.lanes.turnArrows === 1 ? 'its lanes' : 'their lanes'} that differ from the usual ones, as tagged on the map.`
        );
    }
    if (summary.lanes.merges > 0) {
        lines.push(
            `Merges: ${plural(summary.lanes.merges, 'junction joins', 'junctions join')} motorway or trunk roads side by side, so cars merge in turn there instead of giving way.`
        );
    }
    const tidy = summary.simplify;
    if (tidy && (tidy.nodesAfter < tidy.nodesBefore || tidy.controlPointsDropped > 0)) {
        lines.push(
            `Tidied up: ${tidy.nodesBefore} points where roads meet or change became ${tidy.nodesAfter}, and ${plural(tidy.controlPointsDropped, 'bend point', 'bend points')} that barely bent a road ${tidy.controlPointsDropped === 1 ? 'was' : 'were'} removed.`
        );
    }
    if (tidy && tidy.componentsDropped > 0) {
        lines.push(
            `Left out: ${plural(tidy.componentsDropped, 'piece', 'pieces')} of road not connected to the rest.`
        );
    }
    const { signals, stops } = summary.controls;
    const marked: string[] = [];
    if (signals.lights > 0) marked.push(plural(signals.lights, 'traffic light', 'traffic lights'));
    if (stops.allWayStops > 0) {
        marked.push(plural(stops.allWayStops, 'all-way stop', 'all-way stops'));
    }
    if (stops.stopApproaches > 0) {
        marked.push(plural(stops.stopApproaches, 'stop sign', 'stop signs'));
    }
    if (marked.length > 0) lines.push(`Controls: ${marked.join(', ')}.`);
    if (signals.ignored > 0) {
        lines.push(
            `Not used: ${plural(signals.ignored, 'traffic signal', 'traffic signals')} in the middle of a block (usually a pedestrian crossing).`
        );
    }
    if (signals.ambiguous > 0) {
        lines.push(
            `Check: ${plural(signals.ambiguous, 'traffic signal', 'traffic signals')} sat between two junctions and ${signals.ambiguous === 1 ? 'was' : 'were'} given to the nearer one.`
        );
    }
    const { restrictions } = summary;
    if (restrictions.bans > 0) {
        lines.push(
            `Turn restrictions: ${plural(restrictions.bans, 'turn', 'turns')} banned, so cars will not make ${restrictions.bans === 1 ? 'it' : 'them'}.`
        );
    }
    if (restrictions.notImported.total > 0) {
        lines.push(
            `Not imported: ${plural(restrictions.notImported.total, 'turn restriction', 'turn restrictions')} (see the things to check).`
        );
    }
    const found = summary.stops.found.bus + summary.stops.found.taxi;
    if (found > 0 || mode === 'preview') {
        const { imported, skipped, merged } = summary.stops;
        const got: string[] = [];
        if (imported.bus > 0) got.push(plural(imported.bus, 'bus stop', 'bus stops'));
        if (imported.taxi > 0) got.push(plural(imported.taxi, 'taxi rank', 'taxi ranks'));
        const bits: string[] = [];
        if (got.length > 0)
            bits.push(`${got.join(' and ')} ${mode === 'preview' ? 'found' : 'imported'}`);
        if (skipped.total > 0) {
            const why: string[] = [];
            if (skipped.tooFar > 0)
                why.push(`${skipped.tooFar} not within 25 m of an imported road`);
            const noRoom = skipped.tooShort + skipped.tooMany;
            if (noRoom > 0) why.push(`${noRoom} on a road with no room for it`);
            bits.push(`${skipped.total} skipped (${why.join(', ')})`);
        }
        if (merged > 0)
            bits.push(`${plural(merged, 'was', 'were')} next to another stop and merged`);
        if (bits.length > 0) lines.push(`Stops: ${bits.join('; ')}.`);
        lines.push(
            'Only the formal taxi ranks are on OpenStreetMap. Most informal minibus stops are not, so add those yourself with the Add stop tool.'
        );
    }
    if (mode === 'done') lines.push(TRIPS_HINT);
    return lines;
}

/** The preview's size warning for an import that may be slow, or null. */
export function slowNote(summary: ImportSummary): string | null {
    return summary.needsConfirmation
        ? `This import has ${summary.edges.toLocaleString('en-ZA')} road sections, which may make the simulator slow.`
        : null;
}

/** The line under the size check: how big the view is, and whether it can be imported. */
export function sizeLine(view: Bounds): { text: string; kind: 'ok' | 'warning' | 'error' } {
    const check = checkView(view);
    if (!check.ok) return { text: check.message, kind: 'error' };
    const size = `This view covers ${check.areaKm2.toFixed(1)} km\u00b2.`;
    return check.warn
        ? { text: `${size} ${check.message}`, kind: 'warning' }
        : { text: size, kind: 'ok' };
}
