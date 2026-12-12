import { guideLinkElement } from './guideLinks';
import {
    CAPE_TOWN_TYPICAL_MIX,
    findRoute,
    isAllCars,
    LIMITS,
    normaliseMix,
    VEHICLE_TYPES,
} from '../../sim';
import type { DemandEntry, Edge, Graph, Node, VehicleMix, VehicleTypeId } from '../../sim';
import type { Renderer } from '../renderer';
import { clearFieldError, readSnapped, showFieldError } from './fields';
import { nodeName } from './names';

/**
 * "Where do cars from here go?": the trips that start at the selected spawn/exit point. One row
 * per other spawn/exit point, with the cars per hour that drive there. A row whose destination
 * cannot be reached by road is marked and says so. Hovering a row shows the route on the map.
 */

/** The other spawn/exit points, in map order: where cars from `node` could go. */
export function destinationsFor(graph: Graph, node: Node): Node[] {
    return [...graph.nodes.values()].filter((n) => n !== node && n.type === 'inflow_outflow');
}

/** Roads of the quickest route between two junctions, or null when no road leads there. */
function routeEdges(graph: Graph, from: Node, to: Node): Edge[] | null {
    const route = findRoute(graph, from.id, to.id);
    if (!route) return null;
    return route.edgeIds.map((id) => graph.edges.get(id)).filter((e): e is Edge => e !== undefined);
}

/** Fills the box with the rows for `node`. Call it again when the selection or the map changes. */
export function renderDemandRows(
    box: HTMLElement,
    node: Node | null,
    graph: Graph,
    renderer: Renderer
): void {
    // The rows below are about to be replaced, so a hovered row can no longer fire mouseleave.
    renderer.hoveredEdges = null;
    box.innerHTML = '';
    if (!node) return;

    const title = document.createElement('h3');
    title.textContent = 'Where do cars from here go? ';
    title.append(guideLinkElement('trips'));
    box.appendChild(title);

    const targets = destinationsFor(graph, node);
    if (targets.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'demand-empty';
        empty.textContent =
            'Set at least one other junction to Spawn/Exit Point, then say here how many cars go to it.';
        box.appendChild(empty);
        return;
    }

    const hint = document.createElement('p');
    hint.className = 'demand-hint';
    hint.textContent =
        'Cars an hour to each place. Leave a box empty for none. Cars take the quickest road.';
    box.appendChild(hint);

    targets.forEach((target, i) => {
        const current = graph.demand.find((d) => d.from === node.id && d.to === target.id);
        const edges = routeEdges(graph, node, target);

        const row = document.createElement('div');
        row.className = edges ? 'demand-row' : 'demand-row demand-blocked';

        const inputId = `demand-input-${i + 1}`;
        const label = document.createElement('label');
        label.htmlFor = inputId;
        label.textContent = `To ${nodeName(target)}`;

        const input = document.createElement('input');
        input.type = 'number';
        input.id = inputId;
        input.className = 'demand-input';
        input.dataset.to = target.id;
        input.min = String(LIMITS.demandRate.min);
        input.max = String(LIMITS.demandRate.max);
        input.step = 'any';
        input.placeholder = '0';
        input.value = current ? String(current.vehPerHour) : '';
        input.setAttribute('aria-label', `Cars an hour to ${nodeName(target)}`);

        row.append(label, input);
        row.appendChild(buildMixEditor(`${inputId}-mix`, current?.mix, input));
        if (!edges) {
            const note = document.createElement('p');
            note.className = 'demand-note';
            note.textContent = 'No road leads there, so these cars will not start.';
            input.setAttribute('aria-describedby', `${inputId}-note`);
            note.id = `${inputId}-note`;
            row.appendChild(note);
        } else {
            row.addEventListener('mouseenter', () => {
                renderer.hoveredEdges = edges;
                renderer.draw();
            });
            row.addEventListener('mouseleave', () => {
                renderer.hoveredEdges = null;
                renderer.draw();
            });
        }
        box.appendChild(row);
    });
}

const OTHER_TYPES = VEHICLE_TYPES.filter((t) => t.id !== 'car');

/** A share as a percentage for a box: whole numbers when they are, else one decimal. */
const percent = (share: number | undefined): string =>
    share === undefined || share <= 0 ? '' : String(Math.round(share * 1000) / 10);

/**
 * The vehicle mix of one trip (ADV-04), folded away under the rate. The user types the share of
 * each kind of vehicle other than cars, and cars are whatever is left, so the shares always add up
 * to 100% and there is nothing to normalise. Boxes are greyed out while the trip has no rate,
 * because a trip with no cars an hour is not a trip.
 */
function buildMixEditor(
    id: string,
    mix: VehicleMix | undefined,
    rateInput: HTMLInputElement
): HTMLElement {
    const details = document.createElement('details');
    details.className = 'mix-editor';
    const summary = document.createElement('summary');
    details.appendChild(summary);

    const grid = document.createElement('div');
    grid.className = 'mix-grid';
    const inputs: HTMLInputElement[] = [];
    for (const type of OTHER_TYPES) {
        const box = document.createElement('input');
        box.type = 'number';
        box.id = `${id}-${type.id}`;
        box.className = 'mix-input';
        box.dataset.type = type.id;
        box.min = '0';
        box.max = '100';
        box.step = 'any';
        box.placeholder = '0';
        box.value = percent(mix?.[type.id]);
        box.setAttribute('aria-label', `Percent ${type.label.toLowerCase()}s`);
        const label = document.createElement('label');
        label.htmlFor = box.id;
        label.textContent = type.label;
        grid.append(label, box);
        inputs.push(box);
    }
    const carsLabel = document.createElement('span');
    carsLabel.textContent = 'Cars (the rest)';
    const carsValue = document.createElement('output');
    carsValue.className = 'mix-cars';
    grid.append(carsLabel, carsValue);
    details.appendChild(grid);

    const presets = document.createElement('div');
    presets.className = 'mix-presets';
    for (const [action, text] of [
        ['typical', 'Cape Town typical (a guess)'],
        ['cars', 'All cars'],
    ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mix-preset';
        button.dataset.preset = action;
        button.textContent = text;
        presets.appendChild(button);
    }
    details.appendChild(presets);

    const refresh = (): void => {
        const read = readMixBoxes(inputs, false);
        const others = read.ok ? read.others : 0;
        carsValue.textContent = read.ok ? `${Math.round((100 - others) * 10) / 10}%` : '';
        summary.textContent =
            read.ok && others > 0
                ? `Vehicle mix: ${carsValue.textContent} cars`
                : 'Vehicle mix: all cars';
        for (const box of inputs) box.disabled = rateInput.value.trim() === '';
    };
    details.addEventListener('input', refresh);
    rateInput.addEventListener('input', refresh);
    refresh();
    return details;
}

type MixRead = { ok: true; mix: VehicleMix | undefined; others: number } | { ok: false };

/** Reads one trip's mix boxes. `show` puts the messages under the boxes. */
function readMixBoxes(inputs: readonly HTMLInputElement[], show: boolean): MixRead {
    let others = 0;
    const shares: Partial<Record<VehicleTypeId, number>> = {};
    let ok = true;
    for (const box of inputs) {
        const text = box.value.trim();
        if (text === '') {
            if (show) clearFieldError(box);
            continue;
        }
        const n = Number(text);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
            ok = false;
            if (show) showFieldError(box, 'Use a percentage from 0 to 100.');
            continue;
        }
        if (show) clearFieldError(box);
        others += n;
        shares[box.dataset.type as VehicleTypeId] = n / 100;
    }
    if (!ok) return { ok: false };
    if (others > 100 + 1e-9) {
        if (show) {
            const last = [...inputs].reverse().find((b) => b.value.trim() !== '');
            if (last) {
                showFieldError(
                    last,
                    `These add up to ${Math.round(others * 10) / 10}%. Keep them to 100% or less: cars are the rest.`
                );
            }
        }
        return { ok: false };
    }
    shares.car = Math.max(0, 1 - others / 100);
    return { ok: true, mix: normaliseMix(shares), others };
}

/**
 * A click on one of a mix editor's buttons: fills that trip's boxes. Returns true when it was
 * one of them, so the caller saves the change.
 */
export function handleMixButton(button: HTMLElement): boolean {
    const preset = button.dataset.preset;
    const editor = button.closest('.mix-editor');
    if (!preset || !editor) return false;
    const mix: VehicleMix = preset === 'typical' ? CAPE_TOWN_TYPICAL_MIX : {};
    for (const box of editor.querySelectorAll<HTMLInputElement>('.mix-input')) {
        const type = box.dataset.type as VehicleTypeId | undefined;
        box.value = type && !isAllCars(mix) ? percent(mix[type]) : '';
        clearFieldError(box);
    }
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

/** What was typed: the origin's trips (rates above 0 only), or `valid` false after a bad box. */
export interface DemandInputs {
    valid: boolean;
    trips: DemandEntry[];
    /** What was moved into range ("... snapped to 10000 cars an hour ..."), one line per box. */
    notes: string[];
}

/** Checks every box. A value that is not a number gets a message under it and make `valid` false. */
export function readDemandInputs(box: HTMLElement, node: Node): DemandInputs {
    const result: DemandInputs = { valid: true, trips: [], notes: [] };
    for (const input of box.querySelectorAll<HTMLInputElement>('.demand-input')) {
        const to = input.dataset.to;
        if (!to) continue;
        if (input.value.trim() === '') continue; // empty means none
        const read = readSnapped(input, {
            label: 'Cars an hour',
            ...LIMITS.demandRate,
            unit: 'cars an hour',
            integer: false,
        });
        if (read === null) {
            result.valid = false;
            continue;
        }
        if (read.note) result.notes.push(read.note);
        const boxes = [
            ...(input.closest('.demand-row')?.querySelectorAll<HTMLInputElement>('.mix-input') ??
                []),
        ];
        const mix = readMixBoxes(boxes, true);
        if (!mix.ok) {
            result.valid = false;
            continue;
        }
        if (read.value > 0) {
            const trip: DemandEntry = { from: node.id, to, vehPerHour: read.value };
            if (mix.mix) trip.mix = mix.mix;
            result.trips.push(trip);
        }
    }
    return result;
}

/**
 * The map's trips with this node's own replaced by `trips`. Pass `trips` as empty and
 * `keepNode` false to take the node out of every trip (when it stops being a spawn/exit point).
 * The caller sets the result on the graph and notifies.
 */
export function withNodeTrips(
    demand: readonly DemandEntry[],
    node: Node,
    trips: readonly DemandEntry[],
    keepNode: boolean
): DemandEntry[] {
    const others = demand.filter((d) =>
        keepNode ? d.from !== node.id : d.from !== node.id && d.to !== node.id
    );
    return [...others, ...trips];
}
