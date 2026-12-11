import './coordination.css';
import {
    LIMITS,
    applyGroup,
    createGroupAlong,
    cycleHint,
    effectivePlan,
    groupProblems,
    incomingEdgesOf,
    routeEdges,
    suggestOffsets,
    traceCorridor,
    withOffsets,
} from '../../sim';
import type { CoordinationGroup, Graph, Node } from '../../sim';
import type { Renderer } from '../renderer';
import type { ScenarioController } from '../scenarios';
import { byId } from '../dom';
import { readSnapped } from './fields';
import { showMessage } from './status';
import { describeTrace, drawTimeSpace } from './timeSpaceView';

/*
 * The Green waves box (ADV-06): make a group from the lights along a route, set its cycle and
 * when each light starts, suggest offsets for a green wave and draw the time-space diagram.
 * Every change is written straight into the lights' plans (so the run and the scenarios see
 * it) and goes through `graph.notifyChanged`, which makes it one undo step. A group is kept in
 * the map file; in a scenario only the lights' plans are stored, so a group's own numbers are
 * working values there. Text only goes in through textContent.
 */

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

const nodeName = (n: Node): string => n.name.trim() || `Junction ${n.id.split('_')[1] ?? n.id}`;

function labelled(text: string, control: HTMLElement): HTMLElement {
    const wrap = el('div');
    const label = el('label', undefined, text);
    label.htmlFor = control.id;
    wrap.append(label, control);
    return wrap;
}

function numberInput(id: string, value: number, min: number, max: number): HTMLInputElement {
    const input = el('input');
    input.type = 'number';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.step = 'any';
    input.value = String(value);
    return input;
}

export class CoordinationPanel {
    private readonly body = byId('coordination-body');
    private readonly hint = byId('coordination-hint');
    private readonly message = byId('coordination-message');
    private readonly modal = byId<HTMLDialogElement>('timespace-modal');
    private selectedId: string | null = null;
    /** What the last "Suggest offsets" said, per group. */
    private readonly results = new Map<string, string>();
    private direction: 'along' | 'against' = 'along';
    private speedPercent = 100;
    /** True while this panel is changing the map, so it does not redraw itself under the user's cursor. */
    private editing = false;

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph,
        private readonly renderer: Renderer
    ) {
        this.body.addEventListener('change', (e) => this.onChange(e.target));
        this.body.addEventListener('click', (e) => {
            if (e.target instanceof HTMLButtonElement) this.onClick(e.target);
        });
        graph.onChange(() => {
            if (!this.editing) this.render();
        });
        controller.subscribe(() => this.render());
        byId('btn-timespace-close').addEventListener('click', () => this.modal.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.close();
        });
        this.render();
    }

    private get group(): CoordinationGroup | null {
        const groups = this.graph.coordination;
        return groups.find((g) => g.id === this.selectedId) ?? groups[0] ?? null;
    }

    private say(text: string, error = false): void {
        this.message.textContent = text;
        this.message.classList.toggle('is-error', error);
    }

    /** Writes a finished change to the map, so it is one undo step, without redrawing the box. */
    private commit(what: string, notes: readonly string[] = []): void {
        this.editing = true;
        try {
            this.graph.notifyChanged();
        } finally {
            this.editing = false;
        }
        this.renderer.draw();
        showMessage([...notes, `Saved: ${what}.`].join(' '));
        this.renderStatus();
    }

    // ----------------------------------------------------------------------------------------
    // Drawing the box
    // ----------------------------------------------------------------------------------------

    private render(): void {
        const kept = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
        this.body.replaceChildren();
        const inScenario = this.controller.active !== null;
        const lights = [...this.graph.nodes.values()].filter((n) => n.type === 'traffic_light');
        if (lights.length < 2) {
            this.hint.textContent =
                'A green wave needs a road with at least two traffic lights on it. Add them in Edit Mode.';
            this.say('');
            return;
        }
        this.hint.textContent = inScenario
            ? 'Lights that share a cycle, so a platoon meets green at each one. In a scenario, each light keeps its own plan; make or delete groups on the Base map.'
            : 'Lights that share a cycle, so a platoon that leaves one light meets green at the next. Make a group, press Suggest offsets, then compare it with a scenario.';

        const group = this.group;
        if (group) this.selectedId = group.id;
        if (this.graph.coordination.length > 1) this.body.append(this.groupPicker());
        if (group) this.body.append(...this.editor(group));
        if (!inScenario) this.body.append(this.creator());
        this.renderStatus();
        if (kept) document.getElementById(kept)?.focus();
    }

    private groupPicker(): HTMLElement {
        const select = el('select', 'dropdown-input');
        select.id = 'cw-group';
        for (const g of this.graph.coordination) select.append(new Option(g.name, g.id));
        select.value = this.selectedId ?? '';
        return labelled('Group', select);
    }

    /** The form that makes a group: two points and the route between them. */
    private creator(): HTMLElement {
        const box = el('div', 'coordination-create');
        box.append(
            el(
                'p',
                'coordination-note',
                this.graph.coordination.length === 0
                    ? 'Pick where the road starts and ends. The lights on the shortest route between them become the group.'
                    : 'Make another group:'
            )
        );
        const pair = el('div', 'coordination-pair');
        const from = el('select', 'dropdown-input');
        from.id = 'cw-from';
        const to = el('select', 'dropdown-input');
        to.id = 'cw-to';
        const nodes = [...this.graph.nodes.values()].sort(
            (a, b) =>
                Number(b.type === 'inflow_outflow') - Number(a.type === 'inflow_outflow') ||
                nodeName(a).localeCompare(nodeName(b))
        );
        for (const n of nodes) {
            from.append(new Option(nodeName(n), n.id));
            to.append(new Option(nodeName(n), n.id));
        }
        if (nodes.length > 1) to.selectedIndex = 1;
        pair.append(labelled('From', from), labelled('To', to));
        const make = el('button', undefined, 'Make a group along this route');
        make.type = 'button';
        make.dataset.action = 'create';
        box.append(pair, make);
        return box;
    }

    private editor(group: CoordinationGroup): HTMLElement[] {
        const out: HTMLElement[] = [];
        const name = el('input');
        name.type = 'text';
        name.id = 'cw-name';
        name.value = group.name;
        name.maxLength = 40;
        out.push(labelled('Name', name));

        const cycle = numberInput(
            'cw-cycle',
            group.cycle,
            LIMITS.groupCycle.min,
            LIMITS.groupCycle.max
        );
        cycle.step = '1';
        out.push(labelled('Cycle shared by every light (s)', cycle));
        const hint = cycleHint(this.graph, group);
        if (hint) {
            const lightName = this.graph.nodes.get(hint.nodeId);
            const useHint = el('button', undefined, `Use ${hint.cycle} s`);
            useHint.type = 'button';
            useHint.dataset.action = 'use-hint';
            useHint.dataset.cycle = String(hint.cycle);
            const note = el(
                'p',
                'coordination-note',
                `Webster's formula suggests about ${hint.cycle} s for the busiest light${lightName ? ` (${nodeName(lightName)})` : ''}${hint.oversaturated ? ', which is already over capacity' : ''}. It is a hint: it ignores the other lights and the wave. `
            );
            note.append(useHint);
            out.push(note);
        }

        const pair = el('div', 'coordination-pair');
        const direction = el('select', 'dropdown-input');
        direction.id = 'cw-direction';
        direction.append(
            new Option('Along the route', 'along'),
            new Option('Against the route', 'against')
        );
        direction.value = this.direction;
        const speed = numberInput('cw-speed', this.speedPercent, 30, 120);
        speed.step = '1';
        pair.append(
            labelled('Wave for traffic going', direction),
            labelled('Speed (% of limit)', speed)
        );
        out.push(pair);

        out.push(this.memberTable(group));

        const actions = el('div', 'coordination-actions');
        for (const [action, text] of [
            ['suggest', 'Suggest offsets'],
            ['apply', 'Apply to lights'],
            ['diagram', 'Time-space diagram'],
        ] as const) {
            const b = el('button', undefined, text);
            b.type = 'button';
            b.dataset.action = action;
            actions.append(b);
        }
        if (this.controller.active === null) {
            const del = el('button', 'btn-danger', 'Delete group');
            del.type = 'button';
            del.dataset.action = 'delete';
            actions.append(del);
        }
        out.push(actions);
        const result = el('p', 'coordination-result', this.results.get(group.id) ?? '');
        result.id = 'cw-result';
        result.hidden = !this.results.get(group.id);
        const problems = el('ul', 'coordination-problems');
        problems.id = 'cw-problems';
        problems.setAttribute('role', 'status');
        out.push(result, problems);
        return out;
    }

    private memberTable(group: CoordinationGroup): HTMLElement {
        const table = el('table', 'coordination-members');
        const head = el('thead');
        const tr = el('tr');
        for (const h of ['Light', 'Green starts at (s)', 'Runs along the road']) {
            const th = el('th', undefined, h);
            th.scope = 'col';
            tr.append(th);
        }
        head.append(tr);
        const body = el('tbody');
        group.members.forEach((m, i) => {
            const node = this.graph.nodes.get(m.nodeId);
            const row = el('tr');
            row.append(el('td', undefined, node ? nodeName(node) : m.nodeId));
            const offset = numberInput(`cw-offset-${i}`, m.offset, 0, group.cycle);
            offset.dataset.member = String(i);
            offset.setAttribute(
                'aria-label',
                `Green starts at, ${node ? nodeName(node) : m.nodeId}`
            );
            const o = el('td');
            o.append(offset);
            const select = el('select', 'plan-select');
            select.id = `cw-phase-${i}`;
            select.dataset.member = String(i);
            select.setAttribute(
                'aria-label',
                `Phase along the road, ${node ? nodeName(node) : m.nodeId}`
            );
            if (node) {
                const plan = effectivePlan(node, incomingEdgesOf(node, this.graph.edges.values()));
                for (const p of plan.phases) select.append(new Option(p.name, p.id));
                select.value = m.referencePhaseId;
            }
            const p = el('td');
            p.append(select);
            row.append(o, p);
            body.append(row);
        });
        table.append(head, body);
        return table;
    }

    /** The part that changes after every edit: what is out of step. */
    private renderStatus(): void {
        const list = document.getElementById('cw-problems');
        const group = this.group;
        if (!list || !group) return;
        list.replaceChildren();
        const problems = groupProblems(this.graph, group);
        for (const p of problems) list.append(el('li', undefined, p));
        list.hidden = problems.length === 0;
    }

    // ----------------------------------------------------------------------------------------
    // Reacting to the user
    // ----------------------------------------------------------------------------------------

    private onChange(target: EventTarget | null): void {
        if (!(target instanceof HTMLElement)) return;
        const group = this.group;
        if (target.id === 'cw-group' && target instanceof HTMLSelectElement) {
            this.selectedId = target.value;
            this.render();
            return;
        }
        if (target.id === 'cw-direction' && target instanceof HTMLSelectElement) {
            this.direction = target.value === 'against' ? 'against' : 'along';
            return;
        }
        if (target.id === 'cw-speed' && target instanceof HTMLInputElement) {
            const read = readSnapped(target, { label: 'Speed', min: 30, max: 120, unit: '%' });
            if (read) this.speedPercent = read.value;
            return;
        }
        if (!group) return;
        if (target.id === 'cw-name' && target instanceof HTMLInputElement) {
            const name = target.value.replace(/\s+/g, ' ').trim().slice(0, 40);
            if (name === '' || name === group.name) {
                target.value = group.name;
                return;
            }
            group.name = name;
            this.commit('group name');
            this.render();
        } else if (target.id === 'cw-cycle' && target instanceof HTMLInputElement) {
            const read = readSnapped(target, {
                label: 'Cycle',
                ...LIMITS.groupCycle,
                unit: 'seconds',
            });
            if (!read || read.value === group.cycle) return;
            this.setCycle(group, read.value, read.note ? [read.note] : []);
        } else if (target instanceof HTMLInputElement && target.dataset.member !== undefined) {
            const member = group.members[Number(target.dataset.member)];
            if (!member) return;
            const read = readSnapped(target, {
                label: 'Start',
                min: 0,
                max: group.cycle,
                unit: 'seconds',
                integer: false,
            });
            if (!read || read.value % group.cycle === member.offset) return;
            member.offset = read.value % group.cycle;
            this.results.delete(group.id);
            this.applyAndCommit(group, 'light start times', read.note ? [read.note] : []);
        } else if (target instanceof HTMLSelectElement && target.dataset.member !== undefined) {
            const member = group.members[Number(target.dataset.member)];
            if (!member || member.referencePhaseId === target.value) return;
            member.referencePhaseId = target.value;
            this.results.delete(group.id);
            this.applyAndCommit(group, 'phase along the road');
        }
    }

    private setCycle(group: CoordinationGroup, cycle: number, notes: string[]): void {
        group.cycle = cycle;
        for (const m of group.members) m.offset = m.offset % cycle;
        this.results.delete(group.id);
        this.applyAndCommit(group, 'group cycle', notes);
        this.render();
    }

    /** Writes the group into its lights' plans and saves the change as one step. */
    private applyAndCommit(group: CoordinationGroup, what: string, notes: string[] = []): void {
        const problems = applyGroup(this.graph, group);
        this.commit(what, [...notes, ...problems]);
    }

    private onClick(button: HTMLButtonElement): void {
        const action = button.dataset.action;
        const group = this.group;
        if (action === 'create') return this.create();
        if (!group) return;
        if (action === 'use-hint') {
            this.setCycle(group, Number(button.dataset.cycle), []);
        } else if (action === 'apply') {
            this.applyAndCommit(group, 'lights set to the group');
            this.render();
        } else if (action === 'suggest') {
            this.suggest(group);
        } else if (action === 'diagram') {
            this.openDiagram(group);
        } else if (action === 'delete') {
            this.graph.coordination = this.graph.coordination.filter((g) => g.id !== group.id);
            this.results.delete(group.id);
            this.selectedId = null;
            this.say('Group deleted. The lights keep the plans they have.');
            this.commit('group deleted');
            this.render();
        }
    }

    private create(): void {
        const from = document.getElementById('cw-from');
        const to = document.getElementById('cw-to');
        if (!(from instanceof HTMLSelectElement) || !(to instanceof HTMLSelectElement)) return;
        if (from.value === to.value) {
            this.say('Pick two different points.', true);
            return;
        }
        const group = createGroupAlong(this.graph, from.value, to.value);
        if (!group) {
            this.say(
                'No route with at least two traffic lights between those points. Check that roads join up in that direction.',
                true
            );
            return;
        }
        this.graph.coordination = [...this.graph.coordination, group];
        this.selectedId = group.id;
        const notes = applyGroup(this.graph, group);
        this.say(
            `Made "${group.name}" with ${group.members.length} lights. They now share a ${group.cycle} s cycle, all starting together. Press Suggest offsets for a green wave.`
        );
        this.commit('group made', notes);
        this.render();
    }

    private suggest(group: CoordinationGroup): void {
        const result = suggestOffsets(this.graph, group, this.direction, this.speedPercent / 100);
        if (!result) {
            this.say(
                "This group's roads no longer join up, so offsets cannot be worked out.",
                true
            );
            return;
        }
        const moved = withOffsets(group, result.offsets);
        group.members = moved.members;
        const start = result.bandStart;
        const text =
            result.bandSeconds > 0
                ? `Green band: ${result.bandSeconds} s wide. A platoon that leaves the first light between ${start.toFixed(0)} s and ${((start + result.bandSeconds) % group.cycle).toFixed(0)} s of the cycle meets green at every light, at ${this.speedPercent}% of the speed limit. Travel time to the last light: ${Math.round(Math.max(...result.travelSeconds))} s.`
                : `No green band: the greens do not overlap once shifted by the travel times. Lengthen the cycle or the main road's green.`;
        this.results.set(group.id, text);
        this.say('');
        this.applyAndCommit(group, 'suggested offsets');
        this.render();
    }

    private openDiagram(group: CoordinationGroup): void {
        const problems = groupProblems(this.graph, group);
        if (!routeEdges(this.graph, group)) {
            this.say("This group's roads no longer join up, so the diagram cannot be drawn.", true);
            return;
        }
        this.say('Drawing the diagram from a short run...');
        // Let the message paint before the run, which takes a moment.
        setTimeout(() => {
            const trace = traceCorridor(this.graph, group, { seed: this.graph.run.seed });
            if (!trace) {
                this.say('The diagram could not be drawn.', true);
                return;
            }
            this.say('');
            this.modal.showModal();
            const canvas = byId<HTMLCanvasElement>('timespace-canvas');
            const first = routeEdges(this.graph, group)?.[0];
            const limit = first ? first.speedLimit / 3.6 : 13.9;
            const waveSpeed = limit * (this.speedPercent / 100);
            drawTimeSpace(canvas, trace, {
                waveSpeed: this.direction === 'along' ? waveSpeed : null,
            });
            const text = describeTrace(trace, group.name);
            byId('timespace-summary').textContent = text;
            canvas.setAttribute('aria-label', text);
            byId('timespace-note').textContent =
                `Drawn from a short simulated run of the map as it is now (run number ${this.graph.run.seed}), after a minute of warm-up. ${problems.length > 0 ? 'Some lights are out of step with the group, so the picture shows what they really do. ' : ''}Route length ${Math.round(trace.length)} m.`;
        }, 30);
    }
}
