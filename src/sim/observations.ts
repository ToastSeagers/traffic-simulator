import type { Edge, Graph, Node } from './graph';
import { classifyTurn } from './routing';
import { isVehicleTypeId, VEHICLE_TYPES } from './vehicleTypes';
import type { VehicleTypeId } from './vehicleTypes';

/*
 * Observations (ADV-07): real counts, queues and travel times, read from a CSV file, checked row by
 * row, and tied to junctions and roads of the map. docs/calibration.md describes the format; this
 * header is the short version.
 *
 * ONE FILE, ONE ROW PER OBSERVATION. A header row names the columns (any order, any case):
 *   kind   count | queue | travel
 *   site   the junction (count, queue), or a free label for a travel route
 *   from   count: the road the traffic comes in on (blank: any); queue: the approach (needed);
 *          travel: the junction the route starts at
 *   to     count: the road it leaves on, or left | through | right | u-turn (blank: any);
 *          travel: the junction the route ends at
 *   class  count only: car, taxi, bus, articulatedBus, lightTruck, heavyTruck or their names
 *          ("Minibus taxi"), or all / blank
 *   date   YYYY-MM-DD (may be blank)
 *   start  HH:MM: the start of the count, or the time of a queue or a run
 *   end    HH:MM: the end of the count (needed); queue and travel may leave it blank
 *   value  count: vehicles; queue: vehicles standing when the light turned green; travel: seconds
 *   set    fit | check. "check" rows are held out of fitting, to validate on. When the column is
 *          blank on every row, every third count is held out (resolveObservations).
 * Blank lines and lines starting with # are skipped. Other columns (a note) are ignored.
 *
 * NAMES. A junction is its id (node_3) or the name the editor shows ("Light 1", or "Junction 3"
 * for one with no name). A road at a site is its id (edge_12), the junction at its other end
 * ("from Light 2" is the road coming from Light 2) or its road name when only one road at the site
 * has it.
 *
 * Bad rows are rejected with their line number and the rest are kept. Pure, no DOM.
 */

export type ObservationKind = 'count' | 'queue' | 'travel';
export type ObservationSet = 'fit' | 'check';

/** One row of the file, checked but not yet tied to the map. Times are minutes after midnight. */
export interface ObservationRow {
    line: number;
    kind: ObservationKind;
    site: string;
    from: string;
    to: string;
    vehicleClass: VehicleTypeId | 'all';
    date: string;
    start: number;
    /** Equal to `start` when the row has no end. */
    end: number;
    value: number;
    /** Null when the row did not say. */
    set: ObservationSet | null;
}

export interface LineError {
    line: number;
    message: string;
}

export interface ParsedObservations {
    rows: ObservationRow[];
    errors: LineError[];
    /** Notes that do not reject anything (an ignored column). */
    notes: string[];
}

export const OBSERVATION_COLUMNS = [
    'kind',
    'site',
    'from',
    'to',
    'class',
    'date',
    'start',
    'end',
    'value',
    'set',
] as const;

const REQUIRED_COLUMNS = ['kind', 'site', 'start', 'value'] as const;
const MAX_ROWS = 20_000;
const MAX_CHARS = 2 * 1024 * 1024;

// --- CSV ---------------------------------------------------------------------------------------

/** Splits CSV text into records (RFC 4180 quoting), each with the line it starts on. */
export function splitCsv(text: string): { line: number; cells: string[] }[] {
    const out: { line: number; cells: string[] }[] = [];
    let cells: string[] = [];
    let cell = '';
    let quoted = false;
    let line = 1;
    let recordLine = 1;
    let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    const endRecord = (): void => {
        cells.push(cell);
        out.push({ line: recordLine, cells });
        cells = [];
        cell = '';
    };
    for (; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else quoted = false;
            } else {
                if (ch === '\n') line++;
                cell += ch;
            }
            continue;
        }
        if (ch === '"' && cell.trim() === '') {
            quoted = true;
            cell = '';
        } else if (ch === ',') {
            cells.push(cell);
            cell = '';
        } else if (ch === '\r') {
            // CRLF: the \n ends the record.
        } else if (ch === '\n') {
            endRecord();
            line++;
            recordLine = line;
        } else {
            cell += ch;
        }
    }
    if (cell !== '' || cells.length > 0) endRecord();
    return out;
}

// --- Cells -------------------------------------------------------------------------------------

/** "07:15" or "7:15:30" to minutes after midnight; null when it is not a time of day. */
export function parseTime(text: string): number | null {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    const s = m[3] === undefined ? 0 : Number(m[3]);
    if (h > 24 || min > 59 || s > 59 || (h === 24 && (min > 0 || s > 0))) return null;
    return h * 60 + min + s / 60;
}

/** "07:15" from minutes after midnight. */
export function formatTime(minutes: number): string {
    const total = Math.round(minutes * 60);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return s === 0 ? base : `${base}:${String(s).padStart(2, '0')}`;
}

function isDate(text: string): boolean {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return false;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1) return false;
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return day <= days;
}

const norm = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A vehicle class from a cell: a type id or its label, any case; "all" or blank for every class. */
export function parseVehicleClass(text: string): VehicleTypeId | 'all' | null {
    const t = norm(text);
    if (t === '' || t === 'all' || t === 'all vehicles') return 'all';
    for (const type of VEHICLE_TYPES) {
        if (t === type.id.toLowerCase() || t === type.label.toLowerCase()) return type.id;
    }
    const aliases: Record<string, VehicleTypeId> = {
        cars: 'car',
        'minibus taxis': 'taxi',
        taxis: 'taxi',
        minibus: 'taxi',
        buses: 'bus',
        'articulated buses': 'articulatedBus',
    };
    const alias = aliases[t];
    return alias !== undefined && isVehicleTypeId(alias) ? alias : null;
}

function parseKind(text: string): ObservationKind | null {
    const t = norm(text);
    if (t === 'count' || t === 'counts') return 'count';
    if (t === 'queue' || t === 'queues') return 'queue';
    if (t === 'travel' || t === 'travel time' || t === 'travel_time' || t === 'travel-time') {
        return 'travel';
    }
    return null;
}

function parseSet(text: string): ObservationSet | null | undefined {
    const t = norm(text);
    if (t === '') return null;
    if (t === 'fit') return 'fit';
    if (t === 'check') return 'check';
    return undefined;
}

// --- Rows --------------------------------------------------------------------------------------

/**
 * Reads an observations file. Every row is checked on its own; a bad row is left out with its line
 * number and the reason, and the rest are kept. A file that cannot be read at all (no header, a
 * required column missing) gives one error on line 1 and no rows.
 */
export function parseObservations(text: string): ParsedObservations {
    const errors: LineError[] = [];
    const notes: string[] = [];
    const rows: ObservationRow[] = [];
    if (text.length > MAX_CHARS) {
        return {
            rows,
            errors: [{ line: 1, message: 'The file is too big (the limit is 2 MB).' }],
            notes,
        };
    }
    const records = splitCsv(text).filter(
        (r) => r.cells.some((c) => c.trim() !== '') && !r.cells[0].trim().startsWith('#')
    );
    const header = records.shift();
    if (!header) {
        return { rows, errors: [{ line: 1, message: 'The file has no header row.' }], notes };
    }
    const columns = header.cells.map(norm);
    const index = new Map<string, number>();
    columns.forEach((c, i) => {
        if ((OBSERVATION_COLUMNS as readonly string[]).includes(c) && !index.has(c))
            index.set(c, i);
        else if (c !== '') notes.push(`The column "${header.cells[i].trim()}" is not used.`);
    });
    const missing = REQUIRED_COLUMNS.filter((c) => !index.has(c));
    if (missing.length > 0) {
        return {
            rows,
            errors: [
                {
                    line: header.line,
                    message: `The header must name the columns ${REQUIRED_COLUMNS.join(', ')}. Missing: ${missing.join(', ')}.`,
                },
            ],
            notes,
        };
    }
    if (records.length > MAX_ROWS) {
        return {
            rows,
            errors: [{ line: 1, message: `The file has more than ${MAX_ROWS} rows.` }],
            notes,
        };
    }

    for (const record of records) {
        const cell = (name: string): string => {
            const i = index.get(name);
            return i === undefined ? '' : (record.cells[i] ?? '').trim();
        };
        const problems: string[] = [];
        const kind = parseKind(cell('kind'));
        if (!kind) problems.push(`the kind "${cell('kind')}" is not count, queue or travel`);
        const site = cell('site');
        const from = cell('from');
        const to = cell('to');
        const vehicleClass = parseVehicleClass(cell('class'));
        if (vehicleClass === null)
            problems.push(`the class "${cell('class')}" is not a vehicle type`);
        const date = cell('date');
        if (date !== '' && !isDate(date)) problems.push(`the date "${date}" is not YYYY-MM-DD`);
        const start = parseTime(cell('start'));
        if (start === null) problems.push(`the start "${cell('start')}" is not a time like 07:15`);
        const endText = cell('end');
        const endTime = endText === '' ? null : parseTime(endText);
        if (endText !== '' && endTime === null) {
            problems.push(`the end "${endText}" is not a time like 07:30`);
        }
        const valueText = cell('value');
        const value = valueText === '' ? NaN : Number(valueText);
        const set = parseSet(cell('set'));
        if (set === undefined) problems.push(`the set "${cell('set')}" is not fit or check`);

        if (kind === 'count') {
            if (site === '') problems.push('a count needs a site (the junction)');
            if (endText === '') problems.push('a count needs an end time');
            if (start !== null && endTime !== null && endTime <= start) {
                problems.push('the end must be after the start (on the same day)');
            }
            if (!(Number.isInteger(value) && value >= 0)) {
                problems.push('a count must be a whole number of vehicles, 0 or more');
            }
        } else if (kind === 'queue') {
            if (site === '') problems.push('a queue needs a site (the junction)');
            if (from === '') problems.push('a queue needs the approach in the from column');
            if (to !== '') problems.push('a queue has no to column (leave it blank)');
            if (vehicleClass !== 'all')
                problems.push('a queue counts every class (leave class blank)');
            if (!(Number.isFinite(value) && value >= 0 && value <= 500)) {
                problems.push('a queue must be a number of vehicles from 0 to 500');
            }
        } else if (kind === 'travel') {
            if (from === '' || to === '') {
                problems.push(
                    'a travel time needs the junctions it starts and ends at in from and to'
                );
            } else if (norm(from) === norm(to)) {
                problems.push('a travel time must start and end at different junctions');
            }
            if (vehicleClass !== 'all')
                problems.push('a travel time has no class (leave it blank)');
            if (!(Number.isFinite(value) && value > 0 && value <= 86_400)) {
                problems.push('a travel time must be a number of seconds above 0');
            }
        }
        if (kind !== 'count' && start !== null && endTime !== null && endTime < start) {
            problems.push('the end must not be before the start');
        }

        if (problems.length > 0 || !kind || start === null || vehicleClass === null) {
            errors.push({ line: record.line, message: capitalise(problems.join('; ')) + '.' });
            continue;
        }
        rows.push({
            line: record.line,
            kind,
            site,
            from,
            to,
            vehicleClass,
            date,
            start,
            end: endTime ?? start,
            value,
            set: set ?? null,
        });
    }
    if (rows.length === 0 && errors.length === 0) {
        errors.push({ line: header.line, message: 'The file has a header but no observations.' });
    }
    return { rows, errors, notes };
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// --- Tying rows to the map ---------------------------------------------------------------------

/** A junction as the editor shows it: its name, or "Junction 3" for one with no name. */
export function junctionLabel(node: Node): string {
    const name = node.name.trim();
    return name === '' ? `Junction ${node.id.split('_')[1] ?? node.id}` : name;
}

interface BaseMeasure {
    /** c1, q1, t1: stable within one set of measures. */
    id: string;
    /** In words, for the table: "Light 1: from Main road west to Light 2". */
    label: string;
    set: ObservationSet;
    /** The file lines it was made from. */
    lines: number[];
}

/** Vehicles an hour making one movement (or several) at one junction. */
export interface CountMeasure extends BaseMeasure {
    kind: 'count';
    nodeId: string;
    inEdgeIds: string[] | null;
    outEdgeIds: string[] | null;
    /** veh/h: the vehicles counted over the hours counted. */
    observed: number;
    vehicles: number;
    hours: number;
    /** Vehicles by class, from the rows that gave a class. */
    byClass: Partial<Record<VehicleTypeId, number>>;
}

export interface QueueMeasure extends BaseMeasure {
    kind: 'queue';
    nodeId: string;
    edgeId: string;
    /** Vehicles: the mean of the rows. */
    observed: number;
    n: number;
}

export interface TravelMeasure extends BaseMeasure {
    kind: 'travel';
    fromNodeId: string;
    toNodeId: string;
    /** s: the mean of the rows. */
    observed: number;
    n: number;
}

export type Measure = CountMeasure | QueueMeasure | TravelMeasure;

export type HoldOut = 'given' | 'automatic' | 'none';

export interface ResolvedObservations {
    measures: Measure[];
    errors: LineError[];
    /** How the check set was chosen: from the file, every third count, or not at all. */
    holdOut: HoldOut;
}

/** Finds junctions by id or by the name the editor shows. */
class Names {
    private readonly byName = new Map<string, Node[]>();
    constructor(private readonly graph: Graph) {
        for (const node of graph.nodes.values()) {
            const key = norm(junctionLabel(node));
            const list = this.byName.get(key) ?? [];
            list.push(node);
            this.byName.set(key, list);
        }
    }

    junction(ref: string): Node | string {
        const byId = this.graph.nodes.get(ref.trim());
        if (byId) return byId;
        const list = this.byName.get(norm(ref)) ?? [];
        if (list.length === 1) return list[0];
        if (list.length > 1) {
            return `${list.length} junctions are called "${ref}": use one of the ids ${list.map((n) => n.id).join(', ')}`;
        }
        return `there is no junction "${ref}" on this map`;
    }

    /** A road at `site`: incoming (`side` 'in') or outgoing. */
    road(site: Node, ref: string, side: 'in' | 'out'): Edge | string {
        const roads = [...this.graph.edges.values()].filter((e) =>
            side === 'in' ? e.endNode === site : e.startNode === site
        );
        const name = junctionLabel(site);
        const byId = roads.find((e) => e.id === ref.trim());
        if (byId) return byId;
        if (this.graph.edges.has(ref.trim())) {
            return `the road ${ref.trim()} does not ${side === 'in' ? 'end' : 'start'} at ${name}`;
        }
        const other = (e: Edge): Node => (side === 'in' ? e.startNode : e.endNode);
        const viaJunction = roads.filter(
            (e) => other(e).id === ref.trim() || norm(junctionLabel(other(e))) === norm(ref)
        );
        if (viaJunction.length === 1) return viaJunction[0];
        if (viaJunction.length > 1) {
            return `${viaJunction.length} roads join ${name} and "${ref}": use a road id (${viaJunction.map((e) => e.id).join(', ')})`;
        }
        const named = roads.filter((e) => e.name !== undefined && norm(e.name) === norm(ref));
        if (named.length === 1) return named[0];
        if (named.length > 1) {
            return `${named.length} roads called "${ref}" ${side === 'in' ? 'come into' : 'leave'} ${name}: name the junction at the other end instead`;
        }
        const choices = roads.map((e) => junctionLabel(other(e)));
        return `no road ${side === 'in' ? 'comes into' : 'leaves'} ${name} from "${ref}"${
            choices.length > 0
                ? ` (${side === 'in' ? 'roads come from' : 'roads go to'} ${choices.join(', ')})`
                : ''
        }`;
    }
}

const TURN_WORDS: Record<string, 'left' | 'through' | 'right' | 'uturn'> = {
    left: 'left',
    l: 'left',
    through: 'through',
    straight: 'through',
    ahead: 'through',
    t: 'through',
    right: 'right',
    r: 'right',
    'u-turn': 'uturn',
    uturn: 'uturn',
    u: 'uturn',
};

interface Resolved {
    row: ObservationRow;
    key: string;
    label: string;
    nodeId?: string;
    inEdgeIds?: string[] | null;
    outEdgeIds?: string[] | null;
    edgeId?: string;
    fromNodeId?: string;
    toNodeId?: string;
}

/**
 * Ties checked rows to the map and adds them up into measures: one per kind, place, movement and
 * set. A row that names something not on the map is rejected with its line number. Count rows of
 * the same movement are added up over the time they cover (classes of one interval added
 * together), queues and travel times are averaged.
 *
 * Check set: rows marked `check` are held out. When the set column is blank on every row, every
 * third count measure (in file order) is held out, if there are at least three; otherwise nothing
 * is. To fit on every row, write `fit` in the set column.
 */
export function resolveObservations(
    rows: readonly ObservationRow[],
    graph: Graph
): ResolvedObservations {
    const names = new Names(graph);
    const errors: LineError[] = [];
    const resolved: Resolved[] = [];
    const explicitSet = rows.some((r) => r.set !== null);

    for (const row of rows) {
        const fail = (message: string): void => {
            errors.push({ line: row.line, message: capitalise(message) + '.' });
        };
        if (row.kind === 'travel') {
            const a = names.junction(row.from);
            const b = names.junction(row.to);
            if (typeof a === 'string') {
                fail(`travel time start: ${a}`);
                continue;
            }
            if (typeof b === 'string') {
                fail(`travel time end: ${b}`);
                continue;
            }
            if (a === b) {
                fail('a travel time must start and end at different junctions');
                continue;
            }
            const label = `${row.site !== '' ? `${row.site}: ` : ''}${junctionLabel(a)} to ${junctionLabel(b)}`;
            resolved.push({
                row,
                key: `travel|${a.id}|${b.id}`,
                label,
                fromNodeId: a.id,
                toNodeId: b.id,
            });
            continue;
        }
        const site = names.junction(row.site);
        if (typeof site === 'string') {
            fail(`site: ${site}`);
            continue;
        }
        const siteName = junctionLabel(site);
        let inEdge: Edge | null = null;
        if (row.from !== '') {
            const r = names.road(site, row.from, 'in');
            if (typeof r === 'string') {
                fail(`from: ${r}`);
                continue;
            }
            inEdge = r;
        }
        if (row.kind === 'queue') {
            if (!inEdge) continue; // checked by the parser
            resolved.push({
                row,
                key: `queue|${inEdge.id}`,
                label: `${siteName}: queue from ${junctionLabel(inEdge.startNode)}`,
                nodeId: site.id,
                edgeId: inEdge.id,
            });
            continue;
        }
        let outEdges: Edge[] | null = null;
        let toWords = 'any road';
        if (row.to !== '' && norm(row.to) !== 'all' && norm(row.to) !== 'any') {
            const turn = TURN_WORDS[norm(row.to)];
            if (turn) {
                if (!inEdge) {
                    fail(`"${row.to}" needs the road it turns from in the from column`);
                    continue;
                }
                const from = inEdge;
                const outs = [...graph.edges.values()].filter(
                    (e) => e.startNode === site && classifyTurn(from, e) === turn
                );
                if (outs.length === 0) {
                    fail(
                        `no road leaves ${siteName} to the ${turn === 'through' ? 'front' : turn} of the road from ${junctionLabel(from.startNode)}`
                    );
                    continue;
                }
                if (outs.length > 1) {
                    fail(
                        `${outs.length} roads leave ${siteName} ${turn === 'through' ? 'straight on' : `to the ${turn}`}: name the junction they go to instead`
                    );
                    continue;
                }
                outEdges = outs;
            } else {
                const r = names.road(site, row.to, 'out');
                if (typeof r === 'string') {
                    fail(`to: ${r}`);
                    continue;
                }
                outEdges = [r];
            }
            toWords = junctionLabel(outEdges[0].endNode);
        }
        const fromWords = inEdge ? junctionLabel(inEdge.startNode) : 'any road';
        resolved.push({
            row,
            key: `count|${site.id}|${inEdge?.id ?? '*'}|${outEdges?.map((e) => e.id).join('+') ?? '*'}`,
            label: `${siteName}: from ${fromWords} to ${toWords}`,
            nodeId: site.id,
            inEdgeIds: inEdge ? [inEdge.id] : null,
            outEdgeIds: outEdges ? outEdges.map((e) => e.id) : null,
        });
    }

    // Add rows up into measures, per key and set, in file order.
    const groups = new Map<string, Resolved[]>();
    for (const r of resolved) {
        const set: ObservationSet = r.row.set ?? 'fit';
        const key = `${r.key}|${set}`;
        const list = groups.get(key) ?? [];
        list.push(r);
        groups.set(key, list);
    }
    const measures: Measure[] = [];
    let counts = 0;
    let queues = 0;
    let travels = 0;
    for (const [key, list] of groups) {
        const first = list[0];
        const set: ObservationSet = key.endsWith('|check') ? 'check' : 'fit';
        const lines = list.map((r) => r.row.line);
        if (first.row.kind === 'count') {
            // One interval may be given once for all classes, or once per class, not both.
            const intervals = new Map<string, Resolved[]>();
            for (const r of list) {
                const k = `${r.row.date}|${r.row.start}|${r.row.end}`;
                const rowsOf = intervals.get(k) ?? [];
                rowsOf.push(r);
                intervals.set(k, rowsOf);
            }
            let vehicles = 0;
            let hours = 0;
            const byClass: Partial<Record<VehicleTypeId, number>> = {};
            let bad = false;
            for (const rowsOf of intervals.values()) {
                const classes = rowsOf.map((r) => r.row.vehicleClass);
                const unique = new Set(classes);
                if (unique.size !== classes.length || (unique.has('all') && classes.length > 1)) {
                    for (const r of rowsOf) {
                        errors.push({
                            line: r.row.line,
                            message: `This count repeats the same interval and class as line ${rowsOf[0].row.line} (or mixes "all" with single classes).`,
                        });
                    }
                    bad = true;
                    continue;
                }
                const r0 = rowsOf[0].row;
                hours += (r0.end - r0.start) / 60;
                for (const r of rowsOf) {
                    vehicles += r.row.value;
                    if (r.row.vehicleClass !== 'all') {
                        byClass[r.row.vehicleClass] =
                            (byClass[r.row.vehicleClass] ?? 0) + r.row.value;
                    }
                }
            }
            if (bad && hours === 0) continue;
            counts++;
            measures.push({
                kind: 'count',
                id: `c${counts}`,
                label: first.label,
                set,
                lines,
                nodeId: first.nodeId as string,
                inEdgeIds: first.inEdgeIds ?? null,
                outEdgeIds: first.outEdgeIds ?? null,
                observed: hours > 0 ? vehicles / hours : 0,
                vehicles,
                hours,
                byClass,
            });
        } else if (first.row.kind === 'queue') {
            queues++;
            measures.push({
                kind: 'queue',
                id: `q${queues}`,
                label: first.label,
                set,
                lines,
                nodeId: first.nodeId as string,
                edgeId: first.edgeId as string,
                observed: list.reduce((s, r) => s + r.row.value, 0) / list.length,
                n: list.length,
            });
        } else {
            travels++;
            measures.push({
                kind: 'travel',
                id: `t${travels}`,
                label: first.label,
                set,
                lines,
                fromNodeId: first.fromNodeId as string,
                toNodeId: first.toNodeId as string,
                observed: list.reduce((s, r) => s + r.row.value, 0) / list.length,
                n: list.length,
            });
        }
    }

    let holdOut: HoldOut = measures.some((m) => m.set === 'check') ? 'given' : 'none';
    if (!explicitSet) {
        const countMeasures = measures.filter((m) => m.kind === 'count');
        if (countMeasures.length >= 3) {
            countMeasures.forEach((m, i) => {
                if (i % 3 === 2) m.set = 'check';
            });
            holdOut = 'automatic';
        }
    }
    errors.sort((a, b) => a.line - b.line);
    return { measures, errors, holdOut };
}

/**
 * The busiest hour of the counts: the 60 minutes, starting at the start of a count row, with the
 * most vehicles in rows that lie wholly inside it (all dates added together). Null when the counts
 * cover an hour or less, or there are none.
 */
export function peakHour(
    rows: readonly ObservationRow[]
): { start: number; end: number; vehicles: number } | null {
    const counts = rows.filter((r) => r.kind === 'count');
    if (counts.length === 0) return null;
    const first = Math.min(...counts.map((r) => r.start));
    const last = Math.max(...counts.map((r) => r.end));
    if (last - first <= 60 + 1e-9) return null;
    let best: { start: number; end: number; vehicles: number } | null = null;
    const starts = [...new Set(counts.map((r) => r.start))].sort((a, b) => a - b);
    for (const start of starts) {
        const end = start + 60;
        if (end > last + 1e-9) break;
        let vehicles = 0;
        for (const r of counts)
            if (r.start >= start - 1e-9 && r.end <= end + 1e-9) vehicles += r.value;
        if (!best || vehicles > best.vehicles) best = { start, end, vehicles };
    }
    return best;
}

/** The rows that lie within [start, end] (counts wholly, queues and travel times by their start). */
export function rowsWithin(
    rows: readonly ObservationRow[],
    start: number,
    end: number
): ObservationRow[] {
    return rows.filter((r) =>
        r.kind === 'count'
            ? r.start >= start - 1e-9 && r.end <= end + 1e-9
            : r.start >= start - 1e-9 && r.start <= end + 1e-9
    );
}
