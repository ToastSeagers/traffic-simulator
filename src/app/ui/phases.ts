import {
    LIMITS,
    MAX_PHASES,
    addMovement,
    addPhase,
    buildJunctions,
    clonePlan,
    cycleSeconds,
    describeMovement,
    effectivePlan,
    incomingEdgesOf,
    moveMovement,
    movePhase,
    planProblems,
    possibleMovements,
    removeMovement,
    removePhase,
    samePlan,
} from '../../sim';
import type { Graph, Node, PlanMovement, SignalPlan } from '../../sim';
import type { Renderer } from '../renderer';
import { readSnapped } from './fields';

/*
 * The signal plan editor in the node panel (CORE-10). It shows the plan a light runs as one block
 * per phase: a name, green, amber and all-red times, and the movements that have green. A node
 * with no plan of its own shows the automatic one; the first edit stores it on the node.
 */

const key = (m: PlanMovement): string => `${m.inEdgeId}>${m.outEdgeId}`;

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function numberField(
    id: string,
    label: string,
    value: number,
    limits: { min: number; max: number },
    field: string,
    phaseId: string | null
): HTMLElement {
    const wrap = el('div', 'plan-field');
    const l = el('label', undefined, label);
    l.htmlFor = id;
    const input = el('input', 'plan-number');
    input.type = 'number';
    input.id = id;
    input.min = String(limits.min);
    input.max = String(limits.max);
    input.value = String(value);
    input.dataset.field = field;
    if (phaseId) input.dataset.phase = phaseId;
    wrap.append(l, input);
    return wrap;
}

function button(text: string, action: string, phaseId: string, label: string): HTMLButtonElement {
    const b = el('button', 'plan-btn', text);
    b.type = 'button';
    b.dataset.action = action;
    b.dataset.phase = phaseId;
    b.setAttribute('aria-label', label);
    return b;
}

/**
 * Fills the container with the plan editor for a traffic light node. Hovering a phase highlights
 * the roads that have green in it.
 */
export function renderPhaseInputs(
    container: HTMLElement,
    node: Node | null,
    graph: Graph,
    renderer: Renderer
): void {
    // The blocks below are about to be replaced, so a hovered one can no longer fire mouseleave.
    renderer.hoveredEdges = null;
    container.innerHTML = '';
    if (!node) return;

    const incoming = incomingEdgesOf(node, graph.edges.values());
    if (incoming.length === 0) {
        container.append(el('p', 'phase-empty', 'Connect incoming roads to set up the lights.'));
        return;
    }
    const possible = possibleMovements(node, incoming);
    if (possible.length === 0) {
        container.append(
            el('p', 'phase-empty', 'Draw a road leaving this junction to set up the lights.')
        );
        return;
    }
    const byKey = new Map(
        possible.map((m) => [key({ inEdgeId: m.inEdge.id, outEdgeId: m.outEdge.id }), m])
    );
    const plan = effectivePlan(node, incoming);
    const stored = node.signalPlan !== undefined && samePlan(plan, node.signalPlan);

    container.append(el('h4', 'plan-title', 'Light phases'));
    container.append(
        el(
            'p',
            'plan-intro',
            stored
                ? `A cycle takes ${cycleSeconds(plan)} s. Phases run in the order shown.`
                : `Set automatically from the roads. A cycle takes ${cycleSeconds(plan)} s. Change anything to make it your own plan.`
        )
    );

    plan.phases.forEach((phase, i) => {
        const block = el('fieldset', 'plan-phase');
        block.dataset.phase = phase.id;
        const head = el('div', 'plan-head');
        const nameId = `plan-name-${i}`;
        const nameLabel = el('label', 'visually-hidden', `Name of phase ${i + 1}`);
        nameLabel.htmlFor = nameId;
        const name = el('input', 'plan-name');
        name.type = 'text';
        name.id = nameId;
        name.value = phase.name;
        name.maxLength = 40;
        name.dataset.field = 'name';
        name.dataset.phase = phase.id;
        const earlier = button('Earlier', 'earlier', phase.id, `Run ${phase.name} earlier`);
        const later = button('Later', 'later', phase.id, `Run ${phase.name} later`);
        earlier.disabled = i === 0;
        later.disabled = i === plan.phases.length - 1;
        const remove = button('Remove', 'remove-phase', phase.id, `Remove ${phase.name}`);
        remove.disabled = plan.phases.length <= 1;
        head.append(name, earlier, later, remove);

        const times = el('div', 'plan-times');
        times.append(
            numberField(
                `plan-green-${i}`,
                'Green (s)',
                phase.green,
                LIMITS.phaseTime,
                'green',
                phase.id
            ),
            numberField(
                `plan-amber-${i}`,
                'Amber (s)',
                phase.amber,
                LIMITS.amberTime,
                'amber',
                phase.id
            ),
            numberField(
                `plan-allred-${i}`,
                'All red (s)',
                phase.allRed,
                LIMITS.allRedTime,
                'allRed',
                phase.id
            )
        );

        const list = el('ul', 'plan-moves');
        list.setAttribute('aria-label', `Movements that have green in ${phase.name}`);
        const inPhase = new Set(phase.movements.map(key));
        if (phase.movements.length === 0) {
            list.append(el('li', 'plan-none', 'No movements yet. Every road stays red.'));
        }
        for (const m of phase.movements) {
            const info = byKey.get(key(m));
            if (!info) continue;
            const li = el('li', 'plan-move');
            li.append(el('span', 'plan-move-name', describeMovement(info)));
            const others = plan.phases.filter((p) => p.id !== phase.id);
            if (others.length > 0) {
                const move = el('select', 'plan-select');
                move.dataset.action = 'move-movement';
                move.dataset.phase = phase.id;
                move.dataset.movement = key(m);
                move.setAttribute('aria-label', `Move ${describeMovement(info)} to another phase`);
                move.append(new Option('Move to', ''));
                for (const p of others) move.append(new Option(p.name, p.id));
                li.append(move);
            }
            const out = button(
                'Take out',
                'remove-movement',
                phase.id,
                `Take ${describeMovement(info)} out of ${phase.name}`
            );
            out.dataset.movement = key(m);
            li.append(out);
            list.append(li);
        }
        const addable = possible.filter(
            (m) => !inPhase.has(key({ inEdgeId: m.inEdge.id, outEdgeId: m.outEdge.id }))
        );
        block.append(head, times, list);
        if (addable.length > 0) {
            const add = el('select', 'plan-select plan-add');
            add.dataset.action = 'add-movement';
            add.dataset.phase = phase.id;
            add.setAttribute('aria-label', `Add a movement to ${phase.name}`);
            add.append(new Option('Add a movement', ''));
            for (const m of addable) {
                add.append(
                    new Option(
                        describeMovement(m),
                        key({ inEdgeId: m.inEdge.id, outEdgeId: m.outEdge.id })
                    )
                );
            }
            block.append(add);
        }
        block.addEventListener('mouseenter', () => {
            const edges = new Set(phase.movements.map((m) => m.inEdgeId));
            renderer.hoveredEdges = incoming.filter((e) => edges.has(e.id));
            renderer.draw();
        });
        block.addEventListener('mouseleave', () => {
            renderer.hoveredEdges = null;
            renderer.draw();
        });
        container.append(block);
    });

    const actions = el('div', 'plan-actions');
    const addBtn = button('Add phase', 'add-phase', '', 'Add a phase to the plan');
    addBtn.disabled = plan.phases.length >= MAX_PHASES;
    actions.append(addBtn);
    const reset = button(
        'Use automatic plan',
        'reset',
        '',
        'Throw away this plan and use the automatic one'
    );
    reset.disabled = node.signalPlan === undefined;
    actions.append(reset);
    container.append(actions);

    // The signal timing optimiser (EXP-07) lives in the panel above; this picks this light there.
    const optimise = el('button', 'plan-btn plan-optimise', 'Find better timings for this light');
    optimise.type = 'button';
    optimise.dataset.action = 'optimise-light';
    optimise.dataset.node = node.id;
    container.append(optimise);

    const offset = numberField(
        'plan-offset',
        'Starts this far into the cycle (s)',
        plan.offset,
        LIMITS.signalOffset,
        'offset',
        null
    );
    offset.classList.add('plan-offset');
    container.append(offset);

    // What looks wrong with the plan, in plain words.
    const junction = buildJunctions(graph).junctions.get(node.id) ?? null;
    const problems = planProblems(node, incoming, plan, junction);
    if (problems.length > 0) {
        const warn = el('ul', 'plan-problems');
        warn.setAttribute('role', 'status');
        for (const p of problems) warn.append(el('li', undefined, p.text));
        container.append(warn);
    }
}

/** What an edit did: the plan to store (null: go back to the automatic plan) and what to say. */
export interface PlanEdit {
    plan: SignalPlan | null;
    what: string;
    notes: string[];
}

/** The plan to edit: a copy of what the node runs now. */
function working(node: Node, graph: Graph): SignalPlan {
    const incoming = incomingEdgesOf(node, graph.edges.values());
    return clonePlan(effectivePlan(node, incoming));
}

/**
 * Applies one control in the editor (a click on a button or a change to a field or menu) to a
 * copy of the node's plan. Returns null when nothing changed or the value was refused (a message
 * is then under the field).
 */
export function editPlan(node: Node, graph: Graph, target: HTMLElement): PlanEdit | null {
    const action = target.dataset.action;
    const field = target.dataset.field;
    const phaseId = target.dataset.phase ?? '';
    const plan = working(node, graph);
    const notes: string[] = [];

    if (action === 'reset') return { plan: null, what: 'automatic light plan', notes };
    if (action === 'add-phase') {
        const phase = addPhase(plan);
        return phase ? { plan, what: 'new phase', notes } : null;
    }
    if (action === 'remove-phase') {
        return removePhase(plan, phaseId) ? { plan, what: 'phase removed', notes } : null;
    }
    if (action === 'earlier' || action === 'later') {
        return movePhase(plan, phaseId, action === 'earlier' ? -1 : 1)
            ? { plan, what: 'phase order', notes }
            : null;
    }
    if (action === 'remove-movement' && target.dataset.movement) {
        const [inEdgeId = '', outEdgeId = ''] = target.dataset.movement.split('>');
        return removeMovement(plan, phaseId, { inEdgeId, outEdgeId })
            ? { plan, what: 'phase movements', notes }
            : null;
    }
    if (
        (action === 'add-movement' || action === 'move-movement') &&
        target instanceof HTMLSelectElement
    ) {
        if (target.value === '') return null;
        if (action === 'add-movement') {
            const [inEdgeId = '', outEdgeId = ''] = target.value.split('>');
            return addMovement(plan, phaseId, { inEdgeId, outEdgeId })
                ? { plan, what: 'phase movements', notes }
                : null;
        }
        const [inEdgeId = '', outEdgeId = ''] = (target.dataset.movement ?? '').split('>');
        return moveMovement(plan, phaseId, target.value, { inEdgeId, outEdgeId })
            ? { plan, what: 'phase movements', notes }
            : null;
    }
    if (target instanceof HTMLInputElement && field === 'name') {
        const phase = plan.phases.find((p) => p.id === phaseId);
        const name = target.value.replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!phase || name === '' || name === phase.name) {
            if (phase) target.value = phase.name;
            return null;
        }
        phase.name = name;
        return { plan, what: 'phase name', notes };
    }
    if (target instanceof HTMLInputElement && field) {
        const limits =
            field === 'green'
                ? LIMITS.phaseTime
                : field === 'amber'
                  ? LIMITS.amberTime
                  : field === 'allRed'
                    ? LIMITS.allRedTime
                    : LIMITS.signalOffset;
        const labels: Record<string, string> = {
            green: 'Green time',
            amber: 'Amber time',
            allRed: 'All-red time',
            offset: 'Start offset',
        };
        const read = readSnapped(target, {
            label: labels[field] ?? 'Time',
            ...limits,
            unit: 'seconds',
        });
        if (read === null) return null;
        if (read.note) notes.push(read.note);
        if (field === 'offset') {
            if (plan.offset === read.value) return null;
            plan.offset = read.value;
        } else {
            const phase = plan.phases.find((p) => p.id === phaseId);
            if (!phase) return null;
            const was = phase[field as 'green' | 'amber' | 'allRed'];
            if (was === read.value) return null;
            phase[field as 'green' | 'amber' | 'allRed'] = read.value;
        }
        return { plan, what: 'light times', notes };
    }
    return null;
}
