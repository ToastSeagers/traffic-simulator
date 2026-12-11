import { getPhaseGreenSeconds, groupEdgesIntoPhases, LIMITS } from '../../sim';
import type { Edge, Graph, Node } from '../../sim';
import type { Renderer } from '../renderer';
import { readField } from './fields';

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

        const labelText = `Phase ${i + 1} (${phase.label}):`;

        div.innerHTML = `<label class="phase-label" title="${phase.label}">${labelText}</label>
                             <input type="number" class="phase-input" data-edge-ids="${phase.edges.map((e) => e.id).join(',')}" data-phase="${i + 1}" value="${getPhaseGreenSeconds(node, phase.edges)}" min="${LIMITS.phaseTime.min}" max="${LIMITS.phaseTime.max}">`;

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
}

/** Checks every phase row. Bad values get a message under them and make `valid` false. */
export function readPhaseInputs(container: HTMLElement, graph: Graph): PhaseChanges {
    const result: PhaseChanges = { valid: true, changes: [] };
    for (const input of container.querySelectorAll<HTMLInputElement>('.phase-input')) {
        const phaseEdges = (input.getAttribute('data-edge-ids') ?? '')
            .split(',')
            .map((id) => graph.edges.get(id))
            .filter((e): e is Edge => e !== undefined);
        const v = readField(input, {
            label: `Phase ${input.getAttribute('data-phase')} green time`,
            ...LIMITS.phaseTime,
            unit: 'seconds',
        });
        if (v === null) result.valid = false;
        else result.changes.push([phaseEdges, v]);
    }
    return result;
}
