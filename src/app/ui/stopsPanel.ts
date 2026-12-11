import {
    DEFAULT_STOP_CHANCE,
    DWELL_LIMITS,
    MIN_STOP_GAP,
    cachedEdgeLength,
    defaultDwellMean,
    isStopKind,
    sortedStops,
    stopRange,
} from '../../sim';
import type { Edge, RoadStop } from '../../sim';
import { readField } from './fields';

/**
 * The stops of the selected road (ADV-05): one row for each taxi or bus stop with its kind, how
 * far along the road it is, the mean dwell, whether it is a bay and the chance a vehicle stops.
 * Plain DOM, built from the road; edits write straight to `edge.stops` and the caller saves.
 */

/** The result of one edit: what to say was saved, why it was refused, or null for no change. */
export type StopEdit = { what: string } | { refused: string } | null;

/** The smallest gap between two stops on a road, in metres (defined in sim/stops.ts, shared with the import). */
export { MIN_STOP_GAP };

const KIND_WORDS = { taxi: 'Taxi stop', bus: 'Bus stop' } as const;

/** What a stop is called in a list: "Taxi stop, 120 m along". */
export function stopName(stop: RoadStop): string {
    return `${KIND_WORDS[stop.kind]}, ${Math.round(stop.s)} m along`;
}

/** Adds a stop `s` metres along `edge` (moved clear of the ends and of other stops, or refused). */
export function addStop(edge: Edge, s: number): StopEdit {
    const range = stopRange(cachedEdgeLength(edge));
    if (range === null) {
        return { refused: 'This road is too short for a stop. It needs about 30 m.' };
    }
    const at = Math.round(Math.min(range.max, Math.max(range.min, s)));
    if ((edge.stops ?? []).some((x) => Math.abs(x.s - at) < MIN_STOP_GAP)) {
        return {
            refused: `There is a stop here already. Stops need ${MIN_STOP_GAP} m between them.`,
        };
    }
    const stop: RoadStop = { s: at, kind: 'taxi', dwellMean: defaultDwellMean('taxi'), bay: false };
    edge.stops = sortedStops([...(edge.stops ?? []), stop]);
    return { what: `${stopName(stop).toLowerCase()} added` };
}

function labelled(text: string, input: HTMLElement, id: string): HTMLElement {
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = text;
    const row = document.createElement('div');
    row.className = 'stop-field';
    row.append(label, input);
    return row;
}

function numberInput(id: string, value: number, min: number, max: number): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'number';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);
    return input;
}

/** Fills `box` with the stops of `edge`. */
export function renderStops(box: HTMLElement, edge: Edge | null): void {
    box.innerHTML = '';
    if (!edge) return;
    const intro = document.createElement('p');
    intro.className = 'plan-intro';
    const stops = edge.stops ?? [];
    intro.textContent =
        stops.length === 0
            ? 'No taxi or bus stops on this road. Use the Add stop tool and click the road to put one here.'
            : 'Taxi and bus stops on this road, in this direction. A stop in the lane blocks the kerb lane while a vehicle is there. A bay lets traffic carry on.';
    box.append(intro);
    const length = cachedEdgeLength(edge);
    const range = stopRange(length);
    stops.forEach((stop, i) => {
        const group = document.createElement('fieldset');
        group.className = 'stop-row';
        group.dataset.index = String(i);
        const legend = document.createElement('legend');
        legend.textContent = stopName(stop);
        group.append(legend);

        const kind = document.createElement('select');
        kind.id = `stop-kind-${i}`;
        kind.className = 'dropdown-input';
        kind.dataset.field = 'kind';
        for (const k of ['taxi', 'bus'] as const) {
            const o = document.createElement('option');
            o.value = k;
            o.textContent = KIND_WORDS[k];
            kind.append(o);
        }
        kind.value = stop.kind;
        group.append(labelled('Kind', kind, kind.id));

        const pos = numberInput(
            `stop-pos-${i}`,
            Math.round(stop.s),
            Math.ceil(range?.min ?? 0),
            Math.floor(range?.max ?? length)
        );
        pos.dataset.field = 'pos';
        group.append(labelled('Metres from the start of the road', pos, pos.id));

        const dwell = numberInput(
            `stop-dwell-${i}`,
            Math.round(stop.dwellMean),
            DWELL_LIMITS.min,
            DWELL_LIMITS.max
        );
        dwell.dataset.field = 'dwell';
        group.append(labelled('Average time stopped (s)', dwell, dwell.id));

        const chance = numberInput(
            `stop-chance-${i}`,
            Math.round((stop.pStop ?? DEFAULT_STOP_CHANCE[stop.kind]) * 100),
            0,
            100
        );
        chance.dataset.field = 'chance';
        group.append(labelled('Chance a vehicle stops (%)', chance, chance.id));

        const bay = document.createElement('input');
        bay.type = 'checkbox';
        bay.id = `stop-bay-${i}`;
        bay.checked = stop.bay;
        bay.dataset.field = 'bay';
        const bayRow = labelled('Bay beside the road', bay, bay.id);
        bayRow.classList.add('stop-check');
        group.append(bayRow);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-danger';
        remove.dataset.action = 'delete-stop';
        remove.textContent = 'Delete stop';
        group.append(remove);
        box.append(group);
    });
}

/**
 * A field of a stop row changed, or its Delete button was pressed. Reads it, checks it, writes it
 * to the road and says what happened. A bad value leaves everything as it was.
 */
export function editStops(edge: Edge, target: HTMLElement): StopEdit {
    const row = target.closest<HTMLElement>('.stop-row');
    const stops = edge.stops;
    if (!row || !stops) return null;
    const index = Number(row.dataset.index);
    const stop = stops[index];
    if (!stop) return null;
    if (target instanceof HTMLButtonElement && target.dataset.action === 'delete-stop') {
        const rest = stops.filter((_, i) => i !== index);
        if (rest.length > 0) edge.stops = rest;
        else delete edge.stops;
        return { what: `${stopName(stop).toLowerCase()} deleted` };
    }
    const field = target.dataset.field;
    if (field === 'kind' && target instanceof HTMLSelectElement) {
        if (!isStopKind(target.value) || target.value === stop.kind) return null;
        // The default dwell of the old kind moves to the new one: a changed dwell stays.
        if (stop.dwellMean === defaultDwellMean(stop.kind)) {
            stop.dwellMean = defaultDwellMean(target.value);
        }
        stop.kind = target.value;
        return { what: 'stop kind' };
    }
    if (field === 'bay' && target instanceof HTMLInputElement) {
        if (target.checked === stop.bay) return null;
        stop.bay = target.checked;
        return { what: stop.bay ? 'stop moved to a bay' : 'stop moved into the lane' };
    }
    if (!(target instanceof HTMLInputElement)) return null;
    if (field === 'dwell') {
        const value = readField(target, { label: 'Time stopped', ...DWELL_LIMITS, unit: 's' });
        if (value === null) return { refused: 'Not saved. Fix the highlighted field.' };
        if (value === stop.dwellMean) return null;
        stop.dwellMean = value;
        return { what: 'time stopped' };
    }
    if (field === 'chance') {
        const value = readField(target, { label: 'Chance', min: 0, max: 100, unit: '%' });
        if (value === null) return { refused: 'Not saved. Fix the highlighted field.' };
        const p = value / 100;
        if (p === (stop.pStop ?? DEFAULT_STOP_CHANCE[stop.kind])) return null;
        stop.pStop = p;
        return { what: 'chance of stopping' };
    }
    if (field === 'pos') {
        const range = stopRange(cachedEdgeLength(edge));
        const value = readField(target, {
            label: 'Position',
            min: Math.ceil(range?.min ?? 0),
            max: Math.floor(range?.max ?? 0),
            unit: 'm',
        });
        if (value === null) return { refused: 'Not saved. Fix the highlighted field.' };
        if (value === Math.round(stop.s)) return null;
        if (stops.some((x, i) => i !== index && Math.abs(x.s - value) < MIN_STOP_GAP)) {
            return {
                refused: `Not saved. Stops need ${MIN_STOP_GAP} m between them.`,
            };
        }
        stop.s = value;
        edge.stops = sortedStops(stops);
        return { what: 'stop position' };
    }
    return null;
}
