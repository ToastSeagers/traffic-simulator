import './calibration.css';
import {
    BEHAVIOUR_KEYS,
    BEHAVIOUR_LABELS,
    CalibrationError,
    DEFAULT_BEHAVIOUR,
    Graph,
    RunError,
    SATURATION_REFERENCE,
    behaviourValueText,
    calibrateBehaviour,
    calibrationProblem,
    evaluateObservations,
    fitDemand,
    flatMap,
    isDefaultBehaviour,
    junctionLabel,
    measureDischarge,
    parseObservations,
    peakHour,
    resolveObservations,
    scenarioOverridesWith,
    tripsFromCounts,
    worsenedByFit,
} from '../../sim';
import type {
    Behaviour,
    BehaviourKey,
    CalibrateResult,
    CalibrationHooks,
    DemandEntry,
    Evaluation,
    FitDemandResult,
    MeasureRow,
    ParsedObservations,
    ResolvedObservations,
    SetSummary,
} from '../../sim';
import type { ScenarioController } from '../scenarios';
import type { RunHandle } from '../headless';
import { runCalibrationJob } from '../calibrateRun';
import type { CalibrationRunProgress } from '../calibrateRun';
import { byId } from '../dom';
import {
    CALIBRATION_CAVEATS,
    calibrationVerdict,
    differenceText,
    dischargeText,
    dischargeVerdict,
    figureText,
    freeValuesText,
    gaugeFraction,
    lineErrorText,
    matchText,
    measuresSummary,
    meetsGuideline,
    observationsSummary,
    rejectedRowCount,
    FIT_WORSE_WARNING,
    peakHourText,
    progressText,
    rangeText,
    setSummaryLines,
    targetText,
    unitOf,
} from './calibrationText';

/*
 * The Calibration box and dialog (ADV-07). Load an observations CSV, compare the open map with
 * it, make trips from counts or fit the trips to them, search the driver behaviour, and check the
 * discharge rate. Results are applied to the open map (one undo step) or added as a scenario.
 * Every simulation runs in the Web Worker pool. Text only goes in through textContent.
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

/** Runs used by Compare now (the defaults of the search's final check). */
const COMPARE_RUNS = { runs: 5, warmupSeconds: 300, durationSeconds: 3600 };

/** A table of observed against simulated, the fitting set first, then the held-out rows. */
function measureTable(rows: readonly MeasureRow[], caption: string): HTMLElement {
    const table = el('table', 'compare-table calibration-table');
    table.append(el('caption', 'visually-hidden', caption));
    const head = el('thead');
    const hr = el('tr');
    for (const h of ['Measure', 'Observed', 'Simulated', 'Difference', 'Match']) {
        const th = el('th', undefined, h);
        th.scope = 'col';
        hr.append(th);
    }
    head.append(hr);
    table.append(head);
    for (const set of ['fit', 'check'] as const) {
        const mine = rows.filter((r) => r.set === set);
        if (mine.length === 0) continue;
        const body = el('tbody');
        const groupRow = el('tr', 'calibration-group');
        const gth = el(
            'th',
            undefined,
            set === 'fit' ? 'Fitting set' : 'Held out to check (never used to fit)'
        );
        gth.colSpan = 5;
        gth.scope = 'colgroup';
        groupRow.append(gth);
        body.append(groupRow);
        for (const r of mine) {
            const tr = el('tr');
            const th = el('th', 'compare-measure');
            th.scope = 'row';
            th.append(
                el('span', 'compare-main', r.label),
                el('span', 'compare-small', `${unitOf(r.kind)}, target ${targetText(r.kind)}`)
            );
            const match = el('td', 'calibration-match');
            const gauge = el('span', 'calibration-gauge');
            gauge.setAttribute('aria-hidden', 'true');
            const fill = el('span', r.meets ? 'calibration-fill is-good' : 'calibration-fill');
            fill.style.width = `${(100 * gaugeFraction(r)).toFixed(1)}%`;
            gauge.append(fill);
            match.append(
                gauge,
                el(
                    'span',
                    r.meets ? 'calibration-match-text is-good' : 'calibration-match-text',
                    `${matchText(r)}${r.meets === null ? '' : r.meets ? ', meets target' : ', misses target'}`
                )
            );
            const sim = el('td');
            sim.append(el('span', 'compare-main', figureText(r.kind, r.simulated)));
            if (r.spread !== null) {
                sim.append(
                    el('span', 'compare-small', `run to run ±${figureText(r.kind, r.spread)}`)
                );
            }
            tr.append(
                th,
                el('td', undefined, figureText(r.kind, r.observed)),
                sim,
                el('td', undefined, differenceText(r)),
                match
            );
            body.append(tr);
        }
        table.append(body);
    }
    const wrap = el('div', 'calibration-scroll');
    wrap.append(table);
    return wrap;
}

/** The per-measure errors of the fitting and check sets, side by side. */
function summaryBlock(fit: SetSummary, check: SetSummary, title = ''): HTMLElement {
    const block = el('div', 'calibration-summary');
    if (title) block.append(el('p', 'calibration-summary-title', title));
    const grid = el('div', 'calibration-summary-grid');
    for (const [name, s] of [
        ['Fitting set', fit],
        ['Held out', check],
    ] as const) {
        const col = el('div', 'calibration-summary-col');
        const guideline = meetsGuideline(s);
        col.append(el('h4', undefined, name));
        for (const line of setSummaryLines(s)) col.append(el('p', undefined, line));
        if (guideline !== null) {
            col.append(
                el(
                    'p',
                    guideline ? 'calibration-verdict is-good' : 'calibration-verdict',
                    guideline
                        ? 'Meets the TAG guideline (more than 85% within target).'
                        : 'Does not meet the TAG guideline (more than 85% within target).'
                )
            );
        }
        grid.append(col);
    }
    block.append(grid);
    return block;
}

export class CalibrationPanel {
    private readonly modal = byId<HTMLDialogElement>('calibration-modal');
    private readonly file = byId<HTMLInputElement>('calibration-file');
    private readonly panelStatus = byId('calibration-panel-status');
    private readonly source = byId('calibration-source');
    private readonly busy = byId('calibration-busy');
    private readonly progress = byId<HTMLProgressElement>('calibration-progress');
    private readonly message = byId('calibration-message');
    private readonly obsSummary = byId('calibration-obs-summary');
    private readonly obsErrors = byId<HTMLDetailsElement>('calibration-obs-errors');
    private readonly obsErrorsSummary = byId('calibration-obs-errors-summary');
    private readonly obsErrorList = byId('calibration-obs-error-list');
    private readonly table = byId('calibration-table');
    private readonly demandResult = byId('calibration-demand-result');
    private readonly keysBox = byId('calibration-keys');
    private readonly free = byId('calibration-free');
    private readonly behaviourResult = byId('calibration-behaviour-result');
    private readonly dischargeResult = byId('calibration-discharge-result');
    private readonly actions: HTMLButtonElement[];
    private readonly keyInputs = new Map<BehaviourKey, HTMLInputElement>();

    private fileName = '';
    private parsed: ParsedObservations | null = null;
    private resolved: ResolvedObservations | null = null;
    private handle: RunHandle<unknown> | null = null;
    /** The project text (for history, so view and run number do not count) a result was made on. */
    private stamp = '';

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph
    ) {
        this.actions = [
            'btn-calibration-compare',
            'btn-calibration-trips',
            'btn-calibration-fit',
            'btn-calibration-run',
            'btn-calibration-discharge',
            'btn-calibration-load-2',
        ].map((id) => byId<HTMLButtonElement>(id));
        byId('btn-calibration-load').addEventListener('click', () => this.file.click());
        byId('btn-calibration-load-2').addEventListener('click', () => this.file.click());
        byId('btn-calibration-open').addEventListener('click', () => this.open());
        byId('btn-calibration-close').addEventListener('click', () => this.modal.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.close();
        });
        byId('calibration-help-link').addEventListener('click', (e) => {
            e.preventDefault();
            this.modal.close();
            byId<HTMLButtonElement>('btn-readme').click();
        });
        this.file.addEventListener('change', () => void this.loadFile());
        byId('btn-calibration-stop').addEventListener('click', () => this.handle?.cancel());
        byId('btn-calibration-compare').addEventListener('click', () => this.compare());
        byId('btn-calibration-trips').addEventListener('click', () => this.tripsFromCounts());
        byId('btn-calibration-fit').addEventListener('click', () => this.fitDemand());
        byId('btn-calibration-run').addEventListener('click', () => this.calibrate());
        byId('btn-calibration-discharge').addEventListener('click', () => this.discharge());

        for (const key of BEHAVIOUR_KEYS) {
            const id = `calibration-key-${key}`;
            const row = el('div', 'compare-choice calibration-key');
            const input = el('input');
            input.type = 'checkbox';
            input.id = id;
            input.checked = key === 'carT';
            input.addEventListener('change', () => this.refreshFree());
            const label = el('label');
            label.htmlFor = id;
            row.append(input, label);
            this.keysBox.append(row);
            this.keyInputs.set(key, input);
        }
        const caveats = byId('calibration-caveats');
        for (const line of CALIBRATION_CAVEATS) caveats.append(el('p', undefined, line));

        controller.subscribe(() => this.refresh());
        graph.onChange(() => this.refresh());
        this.refresh();
    }

    private open(): void {
        this.refresh();
        if (!this.modal.open) this.modal.showModal();
    }

    /** The open map as one plain map (the scenario applied), and its graph. */
    private openMap(): Graph {
        const g = new Graph();
        g.fromJSON(
            JSON.stringify(flatMap(this.controller.toProjectText(), this.controller.activeId))
        );
        return g;
    }

    /** The open map, or null when it cannot be read (it always can, but never throw from a refresh). */
    private tryOpenMap(): Graph | null {
        try {
            return this.openMap();
        } catch {
            return null;
        }
    }

    /** Ties the loaded rows to the map again (names may have changed) and updates the words. */
    private refresh(): void {
        const open = this.controller.active;
        this.source.textContent = open ? `the scenario "${open.name}"` : 'the Base map';
        const open_ = this.tryOpenMap();
        if (this.parsed && open_) {
            this.resolved = resolveObservations(this.parsed.rows, open_);
        }
        const behaviour = open_?.behaviour ?? DEFAULT_BEHAVIOUR;
        for (const key of BEHAVIOUR_KEYS) {
            const input = this.keyInputs.get(key);
            const label = input?.nextElementSibling;
            if (label) {
                label.textContent = `${BEHAVIOUR_LABELS[key].label}: now ${behaviourValueText(key, behaviour[key])}, searched ${rangeText(key)}`;
            }
        }
        this.panelStatus.textContent = this.parsed
            ? `${this.fileName}: ${this.resolved ? `${this.resolved.measures.length} measures` : 'not tied to the map'}${isDefaultBehaviour(open_?.behaviour ?? null) ? '' : '. The open map has calibrated drivers.'}`
            : isDefaultBehaviour(open_?.behaviour ?? null)
              ? 'No observations loaded.'
              : 'No observations loaded. The open map has calibrated drivers.';
        this.showObservations();
        this.refreshFree();
        this.setBusy(this.handle !== null);
    }

    private chosenKeys(): BehaviourKey[] {
        return BEHAVIOUR_KEYS.filter((k) => this.keyInputs.get(k)?.checked);
    }

    private fitCount(): number {
        return this.resolved?.measures.filter((m) => m.set === 'fit').length ?? 0;
    }

    private refreshFree(): void {
        const chosen = this.chosenKeys().length;
        const fit = this.fitCount();
        this.free.textContent = freeValuesText(chosen, fit);
        this.free.classList.toggle('is-error', chosen === 0 || chosen > fit);
        this.setBusy(this.handle !== null);
    }

    private setMessage(text: string, isError = false): void {
        this.message.textContent = text;
        this.message.classList.toggle('is-error', isError);
    }

    private setBusy(busy: boolean): void {
        this.busy.hidden = !busy;
        const has = (this.resolved?.measures.length ?? 0) > 0;
        const hasCounts =
            this.resolved?.measures.some((m) => m.kind === 'count' && m.set === 'fit') ?? false;
        for (const b of this.actions) b.disabled = busy;
        if (!busy) {
            byId<HTMLButtonElement>('btn-calibration-compare').disabled = !has;
            byId<HTMLButtonElement>('btn-calibration-trips').disabled = !hasCounts;
            byId<HTMLButtonElement>('btn-calibration-fit').disabled = !hasCounts;
            byId<HTMLButtonElement>('btn-calibration-run').disabled =
                calibrationProblem(this.resolved?.measures ?? [], this.chosenKeys()) !== null;
        }
        byId<HTMLButtonElement>('btn-calibration-load').disabled = busy;
        for (const input of this.keyInputs.values()) input.disabled = busy;
    }

    private async loadFile(): Promise<void> {
        const f = this.file.files?.[0];
        this.file.value = '';
        if (!f) return;
        if (f.size > 2 * 1024 * 1024) {
            this.open();
            this.setMessage('That file is too big for observations (the limit is 2 MB).', true);
            return;
        }
        const text = await f.text();
        this.fileName = f.name;
        this.parsed = parseObservations(text);
        this.clearResults();
        this.refresh();
        this.open();
        this.setMessage(
            this.resolved && this.resolved.measures.length > 0
                ? 'Observations loaded. Compare now shows how the open map matches them.'
                : 'No usable observations in that file. The list under Observations says why.',
            !(this.resolved && this.resolved.measures.length > 0)
        );
    }

    private clearResults(): void {
        this.table.replaceChildren();
        this.demandResult.replaceChildren();
        this.behaviourResult.replaceChildren();
    }

    private showObservations(): void {
        const parsed = this.parsed;
        if (!parsed) {
            this.obsSummary.textContent =
                'Load a CSV file of counts, queues and travel times. The example shows the columns; Help explains them.';
            this.obsErrors.hidden = true;
            return;
        }
        const lines = [observationsSummary(parsed, this.resolved)];
        if (this.resolved) lines.push(measuresSummary(this.resolved));
        const peak = peakHour(parsed.rows);
        if (peak) {
            lines.push(
                `${peakHourText(peak)} Flows are averaged over every count row given; to model only the peak hour, load only its rows.`
            );
        }
        this.obsSummary.textContent = lines.join(' ');
        const errors = [...parsed.errors, ...(this.resolved?.errors ?? [])].sort(
            (a, b) => a.line - b.line
        );
        const rejected = rejectedRowCount(parsed, this.resolved);
        const notes = parsed.notes;
        this.obsErrors.hidden = errors.length === 0 && notes.length === 0;
        this.obsErrorsSummary.textContent =
            errors.length > 0
                ? `${rejected} ${rejected === 1 ? 'row was' : 'rows were'} left out (by line)`
                : 'Notes';
        this.obsErrorList.replaceChildren(
            ...errors.map((e) => el('li', undefined, lineErrorText(e))),
            ...notes.map((n) => el('li', undefined, n))
        );
        if (errors.length > 0) this.obsErrors.open = true;
    }

    /** Starts a job in the worker pool with progress and Stop. */
    private start<T>(
        what: string,
        job: (hooks: CalibrationHooks) => Promise<T>,
        done: (result: T) => void,
        keys: readonly BehaviourKey[] = []
    ): void {
        if (this.handle) return;
        this.stamp = this.controller.toProjectText(true);
        this.setBusy(true);
        this.progress.value = 0;
        this.setMessage(`${what}...`);
        const handle = runCalibrationJob(job, (p) => this.showProgress(p, keys));
        this.handle = handle;
        handle.promise.then(
            (result) => {
                this.handle = null;
                this.setBusy(false);
                this.setMessage('');
                done(result);
            },
            (error: unknown) => {
                this.handle = null;
                this.setBusy(false);
                const cancelled = error instanceof RunError && error.message.includes('cancelled');
                this.setMessage(
                    cancelled
                        ? 'Stopped. Nothing was changed.'
                        : error instanceof Error
                          ? error.message
                          : 'The calibration could not finish.',
                    !cancelled
                );
            }
        );
    }

    private showProgress(p: CalibrationRunProgress, keys: readonly BehaviourKey[]): void {
        if (p.stage === 'search' && p.budgetMs > 0) {
            this.progress.value = 0.8 * Math.min(1, p.elapsedMs / p.budgetMs);
        } else if (p.stage === 'final') {
            this.progress.value = 0.8 + 0.2 * p.batchFraction;
        } else {
            this.progress.value = p.batchFraction;
        }
        this.setMessage(progressText(p, keys));
    }

    private request(): { projectText: string; scenarioId: string | null } | null {
        if (!this.resolved || this.resolved.measures.length === 0) {
            this.setMessage('Load observations first.', true);
            return null;
        }
        return {
            projectText: this.controller.toProjectText(),
            scenarioId: this.controller.activeId,
        };
    }

    private compare(): void {
        const base = this.request();
        const measures = this.resolved?.measures;
        if (!base || !measures) return;
        this.start(
            'Running the open map',
            (hooks) => evaluateObservations({ ...base, measures }, COMPARE_RUNS, hooks),
            (evaluation: Evaluation) => {
                this.table.replaceChildren(
                    summaryBlock(evaluation.fit, evaluation.check),
                    measureTable(evaluation.rows, 'The open map against the observations')
                );
                this.setMessage(
                    `Compared on runs ${evaluation.seeds[0]} to ${evaluation.seeds[evaluation.seeds.length - 1]}.`
                );
            }
        );
    }

    /** True when the map and scenarios are as they were when the result was made. */
    private unchanged(): boolean {
        if (this.controller.toProjectText(true) === this.stamp) return true;
        this.setMessage(
            'The map or its scenarios changed since this result was made, so it was not applied. Run it again.',
            true
        );
        return false;
    }

    /** Applies trips, behaviour or both to the open map as one undo step. */
    private applyToMap(changes: { behaviour?: Behaviour; demand?: DemandEntry[] }): void {
        if (!this.unchanged()) return;
        this.graph.batch(() => {
            if (changes.behaviour) {
                this.graph.behaviour = isDefaultBehaviour(changes.behaviour)
                    ? null
                    : { ...changes.behaviour };
            }
            if (changes.demand) this.graph.setDemand(changes.demand);
            this.graph.notifyChanged();
        });
        this.stamp = this.controller.toProjectText(true);
        const where = this.controller.active
            ? `the scenario "${this.controller.active.name}"`
            : 'the Base map';
        this.setMessage(`Applied to ${where}. Undo takes it back.`);
    }

    private addScenario(
        name: string,
        notes: string,
        changes: { behaviour?: Behaviour; demand?: DemandEntry[] }
    ): void {
        if (!this.unchanged()) return;
        let overrides;
        try {
            overrides = scenarioOverridesWith(
                this.controller.toProjectText(),
                this.controller.activeId,
                changes
            );
        } catch (error) {
            this.setMessage(
                error instanceof CalibrationError ? error.message : 'It could not be added.',
                true
            );
            return;
        }
        const scenario = this.controller.addWithChanges(name, overrides, notes);
        if (!scenario) {
            this.setMessage('There are too many scenarios to add another. Delete one first.', true);
            return;
        }
        this.stamp = this.controller.toProjectText(true);
        this.setMessage(
            `Added the scenario "${scenario.name}". Open it from the Scenarios box, or compare it with the others.`
        );
    }

    private applyButtons(
        changes: { behaviour?: Behaviour; demand?: DemandEntry[] },
        name: string,
        notes: string
    ): HTMLElement {
        const row = el('div', 'fast-run-actions calibration-apply');
        const where = this.controller.active ? 'Apply to this scenario' : 'Apply to the map';
        const apply = el('button', undefined, where);
        apply.type = 'button';
        apply.addEventListener('click', () => this.applyToMap(changes));
        const add = el('button', undefined, 'Add as a scenario');
        add.type = 'button';
        add.addEventListener('click', () => this.addScenario(name, notes, changes));
        row.append(apply, add);
        return row;
    }

    private tripsFromCounts(): void {
        const measures = this.resolved?.measures;
        if (!measures) return;
        let result;
        let map: Graph;
        try {
            map = this.openMap();
            result = tripsFromCounts(map, measures);
        } catch (error) {
            this.setMessage(
                error instanceof CalibrationError ? error.message : 'Trips could not be made.',
                true
            );
            return;
        }
        this.stamp = this.controller.toProjectText(true);
        const name = (id: string): string => {
            const n = map.nodes.get(id);
            return n ? junctionLabel(n) : id;
        };
        const block = el('div', 'calibration-result');
        const total = result.demand.reduce((s, d) => s + d.vehPerHour, 0);
        block.append(
            el(
                'p',
                undefined,
                `${result.demand.length} trips, ${Math.round(total).toLocaleString('en-ZA')} vehicles an hour in all. ${result.untouched > 0 ? `${result.untouched} existing trips pass no count and keep their rate. ` : ''}These flows assume every vehicle gets through; Fit demand then corrects them with the simulation.`
            )
        );
        block.append(this.tripTable(result.demand, map, name));
        block.append(
            this.applyButtons(
                { demand: result.demand },
                'Trips from counts',
                `Trips made from ${this.fileName} with Trips from counts (no simulation).`
            )
        );
        this.demandResult.replaceChildren(block);
        this.setMessage('Trips made. Look them over, then apply them or add them as a scenario.');
    }

    private tripTable(
        demand: readonly DemandEntry[],
        map: Graph,
        name: (id: string) => string,
        before?: ReadonlyMap<string, number>
    ): HTMLElement {
        const table = el('table', 'compare-table');
        table.append(el('caption', 'visually-hidden', 'Trips'));
        const hr = el('tr');
        for (const h of before ? ['Trip', 'Before', 'After'] : ['Trip', 'Vehicles an hour']) {
            const th = el('th', undefined, h);
            th.scope = 'col';
            hr.append(th);
        }
        const head = el('thead');
        head.append(hr);
        const body = el('tbody');
        for (const d of demand) {
            const tr = el('tr');
            const th = el('th', 'compare-measure', `${name(d.from)} to ${name(d.to)}`);
            th.scope = 'row';
            tr.append(th);
            if (before) {
                tr.append(el('td', undefined, String(before.get(`${d.from}>${d.to}`) ?? 0)));
            }
            tr.append(el('td', undefined, String(d.vehPerHour)));
            body.append(tr);
        }
        void map;
        table.append(head, body);
        const details = el('details', 'calibration-trips');
        details.append(el('summary', undefined, 'The trips'), table);
        return details;
    }

    private fitDemand(): void {
        const base = this.request();
        const measures = this.resolved?.measures;
        if (!base || !measures) return;
        this.start(
            'Fitting the trips',
            (hooks) => fitDemand({ ...base, measures }, hooks),
            (result: FitDemandResult) => {
                const map = this.openMap();
                const name = (id: string): string => {
                    const n = map.nodes.get(id);
                    return n ? junctionLabel(n) : id;
                };
                const before = new Map(map.demand.map((d) => [`${d.from}>${d.to}`, d.vehPerHour]));
                const block = el('div', 'calibration-result');
                block.append(
                    el(
                        'p',
                        undefined,
                        `${result.changes.length} trips changed in ${result.iterations} ${result.iterations === 1 ? 'round' : 'rounds'}${result.converged ? '' : ' (still moving at the last round: run it again from the result to go further)'}. ${result.untouched > 0 ? `${result.untouched} trips pass no count and keep their rate.` : ''}`
                    ),
                    summaryBlock(result.before.fit, result.before.check, 'Before'),
                    summaryBlock(result.after.fit, result.after.check, 'After'),
                    this.tripTable(result.demand, map, name, before),
                    this.applyButtons(
                        { demand: result.demand },
                        'Fitted trips',
                        `Trips scaled by Fit demand to match the counts in ${this.fileName}.`
                    )
                );
                const rows = el('details', 'calibration-trips');
                rows.append(
                    el('summary', undefined, 'Every measure after fitting'),
                    measureTable(result.after.rows, 'Measures after Fit demand')
                );
                block.append(rows);
                if (worsenedByFit(result.before, result.after).length > 0) {
                    block.prepend(el('p', 'compare-warning', FIT_WORSE_WARNING));
                }
                this.demandResult.replaceChildren(block);
            }
        );
    }

    private calibrate(): void {
        const base = this.request();
        const measures = this.resolved?.measures;
        if (!base || !measures) return;
        const keys = this.chosenKeys();
        const problem = calibrationProblem(measures, keys);
        if (problem) {
            this.setMessage(problem, true);
            return;
        }
        this.start(
            'Searching',
            (hooks) => calibrateBehaviour({ ...base, measures, keys }, hooks),
            (result: CalibrateResult) => this.showCalibration(result),
            keys
        );
    }

    private showCalibration(result: CalibrateResult): void {
        const block = el('div', 'calibration-result');
        const table = el('table', 'compare-table');
        table.append(el('caption', 'visually-hidden', 'Driver values before and after'));
        const hr = el('tr');
        for (const h of ['Value', 'Before', 'Calibrated']) {
            const th = el('th', undefined, h);
            th.scope = 'col';
            hr.append(th);
        }
        const head = el('thead');
        head.append(hr);
        const body = el('tbody');
        for (const k of BEHAVIOUR_KEYS) {
            const tr = el('tr', result.keys.includes(k) ? 'is-searched' : 'is-fixed');
            const th = el(
                'th',
                'compare-measure',
                `${BEHAVIOUR_LABELS[k].label}${result.keys.includes(k) ? '' : ' (not searched)'}`
            );
            th.scope = 'row';
            tr.append(
                th,
                el('td', undefined, behaviourValueText(k, result.start[k])),
                el('td', undefined, behaviourValueText(k, result.best[k]))
            );
            body.append(tr);
        }
        table.append(head, body);
        const unchanged = result.keys.every((k) => result.best[k] === result.start[k]);
        block.append(
            el(
                'p',
                undefined,
                `${calibrationVerdict(unchanged, result.holdsUp)} ${result.evaluations} settings tried, ${result.runs} runs, stopped ${result.stoppedBy === 'converged' ? 'when no smaller step helped' : result.stoppedBy === 'budget' ? 'at the time limit' : 'at the round limit'}. ${result.freeValues} free ${result.freeValues === 1 ? 'value' : 'values'}, ${result.fitMeasures} fitting and ${result.checkMeasures} held-out observations.`
            ),
            table,
            summaryBlock(result.before.fit, result.before.check, 'Current values, on fresh runs'),
            summaryBlock(result.after.fit, result.after.check, 'Calibrated, on the same fresh runs')
        );
        if (result.checkMeasures === 0) {
            block.append(
                el(
                    'p',
                    'compare-warning',
                    'Nothing was held out, so this fit has not been checked on data it did not see. Mark some rows check (another day or hour is best) and run it again.'
                )
            );
        }
        if (!unchanged && result.holdsUp) {
            block.append(
                this.applyButtons(
                    { behaviour: result.best },
                    'Calibrated drivers',
                    `Driver values found by calibration against ${this.fileName}.`
                )
            );
        }
        const rows = el('details', 'calibration-trips');
        rows.append(
            el('summary', undefined, 'Every measure with the calibrated values'),
            measureTable(result.after.rows, 'Measures with the calibrated values')
        );
        block.append(rows);
        this.behaviourResult.replaceChildren(block);
    }

    private discharge(): void {
        const d = measureDischarge(this.tryOpenMap()?.behaviour ?? null);
        const block = el('div', 'calibration-result');
        const figure = el('p', 'calibration-figure');
        if (d.measured) {
            figure.append(
                el('strong', undefined, Math.round(d.saturationFlow).toLocaleString('en-ZA')),
                el('span', undefined, ' veh/h per lane')
            );
        } else {
            figure.append(el('strong', undefined, 'Green too short to measure'));
        }
        block.append(
            figure,
            el('p', undefined, dischargeText(d)),
            el('p', undefined, dischargeVerdict(d)),
            el('p', 'compare-small', `Reference: ${SATURATION_REFERENCE.source}`)
        );
        this.dischargeResult.replaceChildren(block);
    }
}
