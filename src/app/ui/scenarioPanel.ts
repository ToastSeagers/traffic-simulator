import './scenarios.css';
import type { ScenarioController } from '../scenarios';
import { byId } from '../dom';
import { showMessage } from './status';

/** The line under the picker: where an edit goes right now. */
export function scenarioHint(openName: string | null, scenarioCount: number): string {
    if (openName === null) {
        return scenarioCount === 0
            ? 'Base map. New makes a variant of it, for example with different light timings, to compare.'
            : 'Base map. Edits here change the map itself and show in every scenario.';
    }
    return `Editing "${openName}". Light timings and plans, speed limits, lanes and turn arrows, banned turns, stops, trips, driver settings and closed roads are saved in this scenario only. Roads and junctions change in the Base map.`;
}

/** The summary of the change list. */
export function changesSummary(count: number): string {
    if (count === 0) return 'No changes yet';
    return count === 1 ? '1 change from the Base map' : `${count} changes from the Base map`;
}

/** What the name box is for. */
type NameMode = 'new' | 'rename';

/**
 * The Scenarios block in the panel (EXP-01): a picker with the Base map first, New, Duplicate,
 * Rename and Delete, a line saying where edits go, and the list of what the open scenario changes
 * (a closed road has a Reopen button). It only talks to the ScenarioController; `onSwitched` is
 * called after the open map was replaced, so the app can reset the run and the selection.
 */
export class ScenarioPanel {
    private readonly select = byId<HTMLSelectElement>('scenario-select');
    private readonly btnNew = byId<HTMLButtonElement>('btn-scenario-new');
    private readonly btnDuplicate = byId<HTMLButtonElement>('btn-scenario-duplicate');
    private readonly btnRename = byId<HTMLButtonElement>('btn-scenario-rename');
    private readonly btnDelete = byId<HTMLButtonElement>('btn-scenario-delete');
    private readonly form = byId<HTMLFormElement>('scenario-name-form');
    private readonly nameInput = byId<HTMLInputElement>('scenario-name');
    private readonly nameError = byId('scenario-name-error');
    private readonly hint = byId('scenario-hint');
    private readonly changes = byId<HTMLDetailsElement>('scenario-changes');
    private readonly changesSummaryEl = byId('scenario-changes-summary');
    private readonly changesList = byId('scenario-changes-list');
    private readonly deleteRoad = byId<HTMLButtonElement>('btn-delete-edge');
    private nameMode: NameMode | null = null;

    constructor(
        private readonly controller: ScenarioController,
        private readonly onSwitched: (message: string) => void
    ) {
        this.select.addEventListener('change', () => {
            const id = this.select.value === '' ? null : this.select.value;
            if (this.controller.select(id)) {
                this.closeForm();
                this.onSwitched(
                    id === null
                        ? 'Base map open.'
                        : `"${this.controller.active?.name ?? 'Scenario'}" open.`
                );
            }
        });
        this.btnNew.addEventListener('click', () => this.openForm('new'));
        this.btnRename.addEventListener('click', () => this.openForm('rename'));
        this.btnDuplicate.addEventListener('click', () => {
            const id = this.controller.activeId;
            const copy = id === null ? null : this.controller.duplicate(id);
            if (copy) this.onSwitched(`Copied to "${copy.name}". The copy is open.`);
        });
        this.btnDelete.addEventListener('click', () => {
            const active = this.controller.active;
            if (!active) return;
            const name = active.name;
            if (this.controller.remove(active.id)) {
                this.closeForm();
                this.onSwitched(`Deleted "${name}". Undo brings it back. The Base map is open.`);
            }
        });
        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitName();
        });
        byId('btn-scenario-cancel').addEventListener('click', () => this.closeForm(true));
        this.nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                this.closeForm(true);
            }
        });
        this.changesList.addEventListener('click', (e) => {
            const target = e.target;
            if (!(target instanceof HTMLButtonElement) || !target.dataset.reopen) return;
            if (this.controller.reopenRoad(target.dataset.reopen)) {
                this.onSwitched('Road reopened.');
            }
        });
        controller.subscribe(() => this.render());
        this.render();
    }

    private openForm(mode: NameMode): void {
        this.nameMode = mode;
        this.nameInput.value =
            mode === 'rename'
                ? (this.controller.active?.name ?? '')
                : `Scenario ${this.controller.scenarios.length + 1}`;
        this.nameError.textContent = '';
        this.form.hidden = false;
        this.nameInput.focus();
        this.nameInput.select();
    }

    private closeForm(refocus = false): void {
        if (this.nameMode === null) return;
        const mode = this.nameMode;
        this.nameMode = null;
        this.form.hidden = true;
        if (refocus) (mode === 'new' ? this.btnNew : this.btnRename).focus();
    }

    private submitName(): void {
        if (this.nameMode === 'rename') {
            const id = this.controller.activeId;
            if (id === null) return;
            const result = this.controller.rename(id, this.nameInput.value);
            if (!result.ok) {
                this.nameError.textContent = result.reason;
                return;
            }
            this.closeForm(true);
            showMessage('Scenario renamed.');
        } else if (this.nameMode === 'new') {
            const name = this.nameInput.value.trim();
            if (
                this.controller.scenarios.some((s) => s.name.toLowerCase() === name.toLowerCase())
            ) {
                this.nameError.textContent = `Another scenario is already called "${name}".`;
                return;
            }
            const created = this.controller.create(name === '' ? undefined : name);
            if (!created) {
                this.nameError.textContent = 'This map already has the most scenarios it can hold.';
                return;
            }
            this.closeForm(true);
            this.onSwitched(
                `"${created.name}" created and open. Changes to lights, speed limits, lanes, turns, stops, trips and driver settings now go into it.`
            );
        }
    }

    private render(): void {
        const { scenarios, active } = this.controller;
        const options = [new Option('Base map', '')];
        for (const s of scenarios) options.push(new Option(s.name, s.id));
        this.select.replaceChildren(...options);
        this.select.value = active?.id ?? '';

        const open = active !== null;
        this.btnDuplicate.disabled = !open;
        this.btnRename.disabled = !open;
        this.btnDelete.disabled = !open;
        this.hint.textContent = scenarioHint(active?.name ?? null, scenarios.length);
        this.deleteRoad.textContent = open ? 'Close Road' : 'Delete Road';
        this.deleteRoad.title = open ? 'Closes this road in the open scenario only.' : '';

        this.changes.hidden = !open;
        if (!open) return;
        const lines = this.controller.changeLines();
        this.changesSummaryEl.textContent = changesSummary(lines.length);
        this.changesList.replaceChildren(
            ...lines.map((line) => {
                const item = document.createElement('li');
                item.append(document.createTextNode(line.text));
                if (line.reopenEdgeId) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'scenario-reopen';
                    button.textContent = 'Reopen';
                    button.dataset.reopen = line.reopenEdgeId;
                    item.append(' ', button);
                }
                return item;
            })
        );
    }
}
