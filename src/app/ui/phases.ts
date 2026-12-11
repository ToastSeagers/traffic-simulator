import { getPhaseGreenSeconds, groupEdgesIntoPhases, LIMITS } from '../../sim';
import type { Edge, Graph, Node } from '../../sim';
import type { Renderer } from '../renderer';
import { readSnapped } from './fields';

/**
 * Fills the container with one green-time row per signal phase of the node. Hovering a row
 * highlights that phase's roads on the canvas.
 */
export function renderPhaseInputs(
    container: HTMLElement,
    node: Node | null,
    graph: Graph,
    renderer: Renderer
): void {
    // The rows below are about to be replaced, so a hovered row can no longer fire mouseleave.
    renderer.hoveredEdges = null;
    container.innerHTML = '';
    if (!node) return;

    const incomingEdges: Edge[] = [];
    for (const edge of graph.edges.values()) {
        if (edge.endNode === node) incomingEdges.push(edge);
    }
    const phases = groupEdgesIntoPhases(incomingEdges);

    for (let i = 0; i < phases.length; i++) {
        const phase = phases[i];
        const div = document.createElement('div');
        div.className = 'phase-row';

        const inputId = `phase-input-${i + 1}`;

        const label = document.createElement('label');
        label.className = 'phase-label';
        label.htmlFor = inputId;
        label.title = phase.label;
        label.textContent = `Phase ${i + 1} (${phase.label}):`;

        const input = document.createElement('input');
        input.type = 'number';
        input.id = inputId;
        input.className = 'phase-input';
        input.dataset.edgeIds = phase.edges.map((e) => e.id).join(',');
        input.dataset.phase = String(i + 1);
        input.value = String(getPhaseGreenSeconds(node, phase.edges));
        input.min = String(LIMITS.phaseTime.min);
        input.max = String(LIMITS.phaseTime.max);

        div.append(label, input);

        div.addEventListener('mouseenter', () => {
            renderer.hoveredEdges = phase.edges;
            renderer.draw();
        });
        div.addEventListener('mouseleave', () => {
            renderer.hoveredEdges = null;
            renderer.draw();
        });

        container.appendChild(div);
    }
    if (phases.length === 0) {
        container.innerHTML =
            '<p class="phase-empty">Connect incoming roads to configure phases.</p>';
    }
}

/** The new green times typed into the phase rows: each is the phase's roads and the seconds. */
export interface PhaseChanges {
    valid: boolean;
    changes: Array<[Edge[], number]>;
    /** What was moved into range, one line per row. */
    notes: string[];
}

/** Checks every phase row. Bad values get a message under them and make `valid` false. */
export function readPhaseInputs(container: HTMLElement, graph: Graph): PhaseChanges {
    const result: PhaseChanges = { valid: true, changes: [], notes: [] };
    for (const input of container.querySelectorAll<HTMLInputElement>('.phase-input')) {
        const phaseEdges = (input.getAttribute('data-edge-ids') ?? '')
            .split(',')
            .map((id) => graph.edges.get(id))
            .filter((e): e is Edge => e !== undefined);
        const read = readSnapped(input, {
            label: `Phase ${input.getAttribute('data-phase')} green time`,
            ...LIMITS.phaseTime,
            unit: 'seconds',
        });
        if (read === null) {
            result.valid = false;
            continue;
        }
        if (read.note) result.notes.push(read.note);
        result.changes.push([phaseEdges, read.value]);
    }
    return result;
}
