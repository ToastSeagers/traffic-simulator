import { guideLinkElement } from './guideLinks';
import {
    LIMITS,
    MAX_PHASES,
    actuatedOf,
    addMovement,
    addPhase,
    buildJunctions,
    clonePlan,
    cycleSeconds,
    describeLaneGroup,
    describeMovement,
    detectorsOf,
    effectivePlan,
    hasLaneChoice,
    incomingEdgesOf,
    isActuated,
    lanesOffered,
    moveMovement,
    movePhase,
    planProblems,
    possibleMovements,
    removeMovement,
    removePhase,
    samePlan,
    effectiveLanes,
    laneWords,
    toggledGroup,
    setMovementLanes,
} from '../../sim';
import type { Graph, MovementEdges, Node, PlanMovement, SignalPlan } from '../../sim';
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

/** The choice between fixed time and actuated (ADV-06). */
function modeField(actuated: boolean): HTMLElement {
    const wrap = el('div', 'plan-field plan-mode');
    const l = el('label', undefined, 'How this light runs');
    l.htmlFor = 'plan-mode';
    const select = el('select', 'plan-select');
    select.id = 'plan-mode';
    select.dataset.action = 'set-mode';
    select.append(
        new Option('Fixed time', 'fixed'),
        new Option('Actuated (detectors)', 'actuated')
    );
    select.value = actuated ? 'actuated' : 'fixed';
    wrap.append(l, select);
    return wrap;
}

function recallField(id: string, value: string, phaseId: string): HTMLElement {
    const wrap = el('div', 'plan-field');
    const l = el('label', undefined, 'Recall');
    l.htmlFor = id;
    const select = el('select', 'plan-select');
    select.id = id;
    select.dataset.action = 'set-recall';
    select.title =
        'None: skipped when nobody is waiting. Minimum: always comes round, for at least its minimum. Maximum: always comes round and runs to its maximum.';
    select.dataset.phase = phaseId;
    select.append(
        new Option('None', 'none'),
        new Option('Minimum', 'min'),
        new Option('Maximum', 'max')
    );
    select.value = value;
    wrap.append(l, select);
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

/** The lanes that get green for the movement in some phase, or null when any lane does. */
function greenLanesOf(plan: SignalPlan, m: PlanMovement, offered: number[]): number[] | null {
    const lanes = new Set<number>();
    for (const phase of plan.phases) {
        for (const x of phase.movements) {
            if (key(x) !== key(m)) continue;
            const group = effectiveLanes(x.lanes, offered);
            if (group === null) return null;
            for (const l of group) lanes.add(l);
        }
    }
    return lanes.size === 0 ? null : [...lanes].sort((a, b) => a - b);
}

/**
 * The lane picker of one movement (ADV-09): a toggle for each lane the turn arrows let make the
 * movement, lit when that lane has green. Lanes are counted from the kerb, as in the arrow picker.
 */
function laneChoice(
    phaseId: string,
    movement: string,
    info: MovementEdges,
    m: PlanMovement,
    offered: number[],
    plan: SignalPlan
): HTMLElement {
    const on = new Set(effectiveLanes(m.lanes, offered) ?? offered);
    const row = el('div', 'plan-lanes');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', `Lanes with green for ${describeMovement(info)}`);
    row.append(el('span', 'plan-lanes-label', 'Green for'));
    for (const lane of offered) {
        const b = el('button', 'arrow-btn plan-lane-btn', `Lane ${lane + 1}`);
        b.type = 'button';
        b.dataset.action = 'toggle-lane';
        b.dataset.phase = phaseId;
        b.dataset.movement = movement;
        b.dataset.lane = String(lane);
        b.setAttribute('aria-pressed', String(on.has(lane)));
        if (lane === 0) b.title = 'Lane 1 is the kerb lane, on the left.';
        row.append(b);
    }
    // Cars choose a lane that gets green for their turn in some phase (ADV-09): say which.
    const green = greenLanesOf(plan, m, offered);
    if (green) {
        row.append(
            el('span', 'plan-lanes-note', `Cars making this turn use ${laneWords(green)} only.`)
        );
    }
    return row;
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

    const actuated = isActuated(plan);
    const planTitle = el('h4', 'plan-title', 'Light phases ');
    planTitle.append(guideLinkElement('phases'));
    container.append(planTitle);
    const group = graph.coordination.find((g) => g.members.some((m) => m.nodeId === node.id));
    if (group) {
        container.append(
            el(
                'p',
                'plan-intro',
                `This light is in the group "${group.name}", which sets its cycle and when it starts. Change that under Green waves.`
            )
        );
    }
    container.append(modeField(actuated));
    container.append(
        el(
            'p',
            'plan-intro',
            actuated
                ? 'Detectors in the road set the green. A phase runs at least its minimum, then ends when no car has crossed a detector for the extension, or at its maximum if cars are waiting on another road. A road nobody is waiting on is skipped.'
                : stored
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
        if (actuated) {
            const a = actuatedOf(phase);
            times.append(
                numberField(
                    `plan-min-${i}`,
                    'Minimum green (s)',
                    a.minGreen,
                    LIMITS.minGreen,
                    'minGreen',
                    phase.id
                ),
                numberField(
                    `plan-max-${i}`,
                    'Maximum green (s)',
                    a.maxGreen,
                    LIMITS.maxGreen,
                    'maxGreen',
                    phase.id
                ),
                numberField(
                    `plan-ext-${i}`,
                    'Extension (s)',
                    a.extension,
                    LIMITS.extension,
                    'extension',
                    phase.id
                ),
                recallField(`plan-recall-${i}`, a.recall, phase.id)
            );
        } else {
            times.append(
                numberField(
                    `plan-green-${i}`,
                    'Green (s)',
                    phase.green,
                    LIMITS.phaseTime,
                    'green',
                    phase.id
                )
            );
        }
        times.append(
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
            const offered = lanesOffered(info.inEdge, info.outEdge);
            const summary = describeLaneGroup(m.lanes, offered);
            li.append(
                el(
                    'span',
                    'plan-move-name',
                    summary ? `${describeMovement(info)}, ${summary}` : describeMovement(info)
                )
            );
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
            if (hasLaneChoice(offered)) {
                li.append(laneChoice(phase.id, key(m), info, m, offered, plan));
            }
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

    if (actuated) {
        const d = detectorsOf(plan);
        container.append(el('h4', 'plan-title', 'Detectors'));
        const row = el('div', 'plan-times');
        row.append(
            numberField(
                'plan-det-stop',
                'At the stop line (m back)',
                d.stopLine,
                LIMITS.stopLineDetector,
                'detStop',
                null
            ),
            numberField(
                'plan-det-advance',
                'In advance (m back)',
                d.advance,
                LIMITS.advanceDetector,
                'detAdvance',
                null
            )
        );
        container.append(row);
    } else {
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
    }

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

    if (action === 'set-mode' && target instanceof HTMLSelectElement) {
        const wanted = target.value === 'actuated' ? 'actuated' : undefined;
        if (plan.mode === wanted) return null;
        if (wanted) plan.mode = wanted;
        else delete plan.mode;
        return { plan, what: wanted ? 'actuated light' : 'fixed-time light', notes };
    }
    if (action === 'set-recall' && target instanceof HTMLSelectElement) {
        const phase = plan.phases.find((p) => p.id === phaseId);
        const recall = target.value === 'min' || target.value === 'max' ? target.value : 'none';
        if (!phase || actuatedOf(phase).recall === recall) return null;
        phase.actuated = { ...actuatedOf(phase), recall };
        return { plan, what: 'recall', notes };
    }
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
    if (action === 'toggle-lane' && target.dataset.movement) {
        const [inEdgeId = '', outEdgeId = ''] = target.dataset.movement.split('>');
        const lane = Number(target.dataset.lane);
        const incoming = incomingEdgesOf(node, graph.edges.values());
        const info = possibleMovements(node, incoming).find(
            (m) => m.inEdge.id === inEdgeId && m.outEdge.id === outEdgeId
        );
        const phase = plan.phases.find((p) => p.id === phaseId);
        const move = phase?.movements.find(
            (m) => m.inEdgeId === inEdgeId && m.outEdgeId === outEdgeId
        );
        if (!info || !phase || !move) return null;
        const next = toggledGroup(move.lanes, lanesOffered(info.inEdge, info.outEdge), lane);
        if (!next) return null;
        setMovementLanes(phase.movements, inEdgeId, outEdgeId, next.lanes);
        return { plan, what: 'lanes with green', notes };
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
    if (
        target instanceof HTMLInputElement &&
        (field === 'minGreen' ||
            field === 'maxGreen' ||
            field === 'extension' ||
            field === 'detStop' ||
            field === 'detAdvance')
    ) {
        const limits = {
            minGreen: LIMITS.minGreen,
            maxGreen: LIMITS.maxGreen,
            extension: LIMITS.extension,
            detStop: LIMITS.stopLineDetector,
            detAdvance: LIMITS.advanceDetector,
        }[field];
        const label = {
            minGreen: 'Minimum green',
            maxGreen: 'Maximum green',
            extension: 'Extension',
            detStop: 'Stop line detector',
            detAdvance: 'Advance detector',
        }[field];
        const read = readSnapped(target, {
            label,
            ...limits,
            unit: field.startsWith('det') ? 'metres' : 'seconds',
        });
        if (read === null) return null;
        if (read.note) notes.push(read.note);
        if (field === 'detStop' || field === 'detAdvance') {
            const d = detectorsOf(plan);
            const key = field === 'detStop' ? 'stopLine' : 'advance';
            if (d[key] === read.value) return null;
            plan.detectors = { ...d, [key]: read.value };
            return { plan, what: 'detector position', notes };
        }
        const phase = plan.phases.find((p) => p.id === phaseId);
        if (!phase) return null;
        const a = actuatedOf(phase);
        if (a[field] === read.value) return null;
        a[field] = read.value;
        if (a.maxGreen < a.minGreen) {
            if (field === 'minGreen') a.maxGreen = a.minGreen;
            else a.minGreen = a.maxGreen;
            notes.push(
                'The maximum green cannot be shorter than the minimum, so the other was moved.'
            );
        }
        phase.actuated = a;
        return { plan, what: 'actuated times', notes };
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
