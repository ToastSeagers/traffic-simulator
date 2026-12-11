import { findRoute, LIMITS } from '../../sim';
import type { DemandEntry, Edge, Graph, Node } from '../../sim';
import type { Renderer } from '../renderer';
import { readSnapped } from './fields';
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
    title.textContent = 'Where do cars from here go?';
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
        if (read.value > 0) result.trips.push({ from: node.id, to, vehPerHour: read.value });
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
