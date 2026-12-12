import './optimise.css';
import {
    OptimiseError,
    RunError,
    overridesWithPlans,
    prepareOptimise,
    signalisedJunctions,
} from '../../sim';
import type {
    Graph,
    JunctionResult,
    OptimiseRequest,
    OptimiseResult,
    OptimiseScope,
    ScenarioJSON,
} from '../../sim';
import type { ScenarioController } from '../scenarios';
import { runOptimiser } from '../optimiseRun';
import type { OptimiseRunProgress } from '../optimiseRun';
import type { RunHandle } from '../headless';
import { byId } from '../dom';
import { renderComparison } from './compareResults';
import {
    ALL_LIGHTS,
    OPTIMISE_CAVEATS,
    progressText,
    scenarioNameFor,
    scenarioNotesFor,
    scopeChoices,
    searchText,
    shouldResetOptimise,
    stripParts,
    optimiseWarnings,
    verdictText,
    websterText,
} from './optimiseText';

/*
 * The Signal timings box (EXP-07): pick a light (or all of them, with one cycle), start the search,
 * watch the best plan so far, cancel. When it finishes the results dialog shows the current,
 * Webster's and the optimised plan side by side and the check against the current plan. A clear
 * improvement is added as a scenario ("Optimised: <light>"); anything else keeps the current plan.
 * Text only goes in through textContent.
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

/** A plan's cycle drawn as one bar: green, amber and all red in proportion, in running order. */
function strip(
    label: string,
    phases: JunctionResult['phases'],
    greens: number[],
    cycle: number
): HTMLElement {
    const row = el('div', 'optimise-strip-row');
    const name = el('span', 'optimise-strip-name', label);
    const parts = stripParts(phases, greens);
    const bar = el('div', 'optimise-strip');
    bar.setAttribute('role', 'img');
    bar.setAttribute(
        'aria-label',
        `${label}: ${cycle} s cycle. ${parts.map((p) => p.label).join(', ')}.`
    );
    for (const part of parts) {
        const block = el('span', `optimise-part is-${part.kind}`);
        block.style.flexGrow = String(part.seconds);
        block.title = part.label;
        if (part.kind === 'green' && part.fraction >= 0.1) block.textContent = String(part.seconds);
        bar.append(block);
    }
    row.append(name, bar, el('span', 'optimise-strip-cycle', `${cycle} s`));
    return row;
}

function junctionBlock(j: JunctionResult, showName: boolean): HTMLElement {
    const block = el('section', 'optimise-junction');
    if (showName) block.append(el('h3', undefined, j.name));
    block.append(
        strip(
            'Current',
            j.phases,
            j.phases.map((p) => p.current),
            j.currentCycle
        ),
        strip(
            'Webster',
            j.phases,
            j.phases.map((p) => p.webster),
            j.websterCycle
        ),
        strip(
            'Optimised',
            j.phases,
            j.phases.map((p) => p.optimised),
            j.optimisedCycle
        )
    );

    const table = el('table', 'compare-table optimise-table');
    const caption = el('caption', 'visually-hidden', `Green times at ${j.name}, in seconds`);
    const head = el('thead');
    const hr = el('tr');
    for (const h of ['Phase', 'Current', 'Webster', 'Optimised']) {
        const th = el('th', undefined, h);
        th.scope = 'col';
        hr.append(th);
    }
    head.append(hr);
    const body = el('tbody');
    for (const p of j.phases) {
        const tr = el('tr');
        const th = el('th', 'compare-measure', `${p.name} green`);
        th.scope = 'row';
        tr.append(
            th,
            el('td', undefined, `${p.current} s`),
            el('td', undefined, `${p.webster} s`),
            el('td', undefined, `${p.optimised} s`)
        );
        body.append(tr);
    }
    const cycleRow = el('tr', 'optimise-cycle-row');
    const cth = el('th', 'compare-measure', 'Cycle');
    cth.scope = 'row';
    cycleRow.append(
        cth,
        el('td', undefined, `${j.currentCycle} s`),
        el('td', undefined, `${j.websterCycle} s`),
        el('td', undefined, `${j.optimisedCycle} s`)
    );
    body.append(cycleRow);
    table.append(caption, head, body);
    block.append(table, el('p', 'optimise-note', websterText(j)));
    return block;
}

/** The warnings under a result, in the Compare warning style. */
function warningBox(warnings: string[]): HTMLElement {
    const box = el('div', 'compare-warning');
    box.setAttribute('role', 'alert');
    box.append(el('strong', undefined, 'Check before you use this plan'));
    const list = el('ul');
    for (const w of warnings) list.append(el('li', undefined, w));
    box.append(list);
    return box;
}

export class OptimisePanel {
    private readonly box = byId('optimise-run');
    private readonly hint = byId('optimise-hint');
    private readonly fields = byId('optimise-fields');
    private readonly scope = byId<HTMLSelectElement>('optimise-scope');
    private readonly source = byId('optimise-source');
    private readonly btnRun = byId<HTMLButtonElement>('btn-optimise-run');
    private readonly btnCancel = byId<HTMLButtonElement>('btn-optimise-cancel');
    private readonly progress = byId<HTMLProgressElement>('optimise-progress');
    private readonly message = byId('optimise-message');
    private readonly summary = byId('optimise-summary');
    private readonly resultActions = byId('optimise-result-actions');
    private readonly btnShow = byId<HTMLButtonElement>('btn-optimise-show');
    private readonly btnOpen = byId<HTMLButtonElement>('btn-optimise-open');
    private readonly modal = byId<HTMLDialogElement>('optimise-modal');
    private readonly results = byId('optimise-results');
    private readonly comparison = byId('optimise-comparison');
    private readonly btnAdd = byId<HTMLButtonElement>('btn-optimise-add');
    private readonly dialogActions = byId('optimise-dialog-actions');
    private handle: RunHandle<OptimiseResult> | null = null;
    private signature = '';
    /** Goes up at every reset, so a search that was running for an earlier map is ignored when it ends. */
    private epoch = 0;
    private last: {
        result: OptimiseResult;
        source: ScenarioJSON | null;
        stamp: string;
        scenarioId: string | null;
    } | null = null;

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph,
        private readonly onSwitched: (message: string) => void
    ) {
        byId('optimise-caveat').textContent = OPTIMISE_CAVEATS.join(' ');
        this.btnRun.addEventListener('click', () => this.start());
        this.btnCancel.addEventListener('click', () => this.handle?.cancel());
        this.btnShow.addEventListener('click', () => this.modal.showModal());
        this.btnOpen.addEventListener('click', () => this.openScenario());
        this.btnAdd.addEventListener('click', () => this.addAnyway());
        byId('btn-optimise-close').addEventListener('click', () => this.modal.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.close();
        });
        this.modal.addEventListener('close', () => {
            if (!this.resultActions.hidden) this.btnShow.focus();
        });
        // "Find better timings" under a light's plan in the node panel picks that light here.
        byId('node-phases-container').addEventListener('click', (e) => {
            const target = e.target;
            if (!(target instanceof HTMLButtonElement)) return;
            if (target.dataset.action !== 'optimise-light' || !target.dataset.node) return;
            this.refresh();
            this.scope.value = target.dataset.node;
            this.box.scrollIntoView({ block: 'nearest' });
            this.btnRun.focus();
        });
        controller.subscribe(() => this.refresh());
        graph.onChange((reason) => this.refresh(reason));
        this.refresh();
    }

    /** Forgets the message, the result and the warnings, and stops a search that is still running (BUG-27). */
    private reset(): void {
        this.epoch++;
        this.handle?.cancel();
        this.handle = null;
        this.setBusy(false);
        this.clearResult();
        this.setMessage('');
    }

    /** Rebuilds the light picker when the lights change, and says which scenario the search starts from. */
    private refresh(reason: 'edit' | 'import' | null = null): void {
        const lights = signalisedJunctions(this.graph);
        const choices = scopeChoices(lights);
        const signature = choices.map((c) => `${c.value}\u0000${c.label}`).join('\u0001');
        if (shouldResetOptimise(reason, this.signature, signature)) this.reset();
        if (signature !== this.signature) {
            this.signature = signature;
            const keep = this.scope.value;
            this.scope.replaceChildren(...choices.map((c) => new Option(c.label, c.value)));
            if (choices.some((c) => c.value === keep)) this.scope.value = keep;
        }
        const none = lights.length === 0;
        this.fields.hidden = none;
        this.btnRun.disabled = none || this.handle !== null;
        this.hint.textContent = none
            ? 'Add a traffic light with trips through it, then this can search for better green times.'
            : 'Runs the simulation many times to find a cycle length and green times that cut the mean delay. Amber, all red, the offset and the phase order stay as they are.';
        const open = this.controller.active;
        this.source.textContent = `Starts from: ${open ? open.name : 'Base map'}`;
    }

    private setMessage(text: string, isError = false): void {
        this.message.textContent = text;
        this.message.classList.toggle('is-error', isError);
    }

    private start(): void {
        if (this.handle) return;
        const value = this.scope.value;
        if (value === '') return;
        const scope: OptimiseScope =
            value === ALL_LIGHTS ? { kind: 'all' } : { kind: 'junction', nodeId: value };
        const request: OptimiseRequest = {
            projectText: this.controller.toProjectText(),
            scenarioId: this.controller.activeId,
            scope,
        };
        let setup;
        try {
            setup = prepareOptimise(request);
        } catch (error) {
            this.setMessage(
                error instanceof OptimiseError ? error.message : 'The search could not start.',
                true
            );
            return;
        }
        const source = setup.source ? structuredClone(setup.source) : null;
        const stamp = this.controller.toProjectText(true);
        this.clearResult();
        this.setBusy(true);
        this.setMessage('Starting the search...');
        const epoch = this.epoch;
        const handle = runOptimiser(request, (p) => {
            if (epoch === this.epoch) this.showProgress(p);
        });
        this.handle = handle;
        handle.promise.then(
            (result) => {
                if (epoch !== this.epoch) return;
                this.finish();
                this.last = { result, source, stamp, scenarioId: null };
                this.showResult();
            },
            (error: unknown) => {
                if (epoch !== this.epoch) return;
                this.finish();
                const cancelled = error instanceof RunError && error.message.includes('cancelled');
                this.setMessage(
                    cancelled
                        ? 'The search was cancelled. Nothing was changed.'
                        : error instanceof Error
                          ? error.message
                          : 'The search could not finish.',
                    !cancelled
                );
            }
        );
    }

    private showProgress(p: OptimiseRunProgress): void {
        const screen = Math.min(1, p.elapsedMs / Math.max(1, p.budgetMs));
        this.progress.value =
            p.stage === 'screen'
                ? 0.5 * screen
                : p.stage === 'final'
                  ? 0.5 + 0.25 * p.batchFraction
                  : 0.75 + 0.25 * p.batchFraction;
        this.setMessage(progressText(p));
    }

    private clearResult(): void {
        this.last = null;
        this.summary.hidden = true;
        this.summary.replaceChildren();
        this.resultActions.hidden = true;
        this.btnOpen.hidden = true;
        if (this.modal.open) this.modal.close();
        this.results.replaceChildren();
        this.comparison.replaceChildren();
    }

    /** True when the map and scenarios are as they were when the search started. */
    private unchanged(): boolean {
        return this.last !== null && this.controller.toProjectText(true) === this.last.stamp;
    }

    /** Adds the result as a scenario. Returns false (with a message) when it cannot. */
    private addScenario(): boolean {
        const last = this.last;
        if (!last || last.scenarioId !== null) return false;
        if (!this.unchanged()) {
            this.setMessage(
                'The map or its scenarios changed while the search ran, so the result was not added as a scenario. Run the search again.',
                true
            );
            return false;
        }
        const scenario = this.controller.addWithChanges(
            scenarioNameFor(last.result),
            overridesWithPlans(last.source, last.result.plans),
            scenarioNotesFor(last.result)
        );
        if (!scenario) {
            this.setMessage('There are too many scenarios to add another. Delete one first.', true);
            return false;
        }
        last.scenarioId = scenario.id;
        this.btnOpen.hidden = false;
        this.btnAdd.hidden = true;
        this.dialogActions.hidden = true;
        return true;
    }

    private showResult(): void {
        const last = this.last;
        if (!last) return;
        const { result } = last;
        const verdict = verdictText(result);
        const warnings = optimiseWarnings(result);
        let message = 'Done.';
        if (result.improved) {
            message = this.addScenario()
                ? `Done. Added the scenario "${scenarioNameFor(result)}" with the new plan. Compare it, or open it to see and change the plan.`
                : this.message.textContent || 'Done.';
        }
        this.summary.replaceChildren(
            el('p', result.improved ? 'optimise-verdict is-better' : 'optimise-verdict', verdict)
        );
        if (warnings.length > 0) this.summary.append(warningBox(warnings));
        this.summary.hidden = false;
        this.resultActions.hidden = false;
        this.btnOpen.hidden = last.scenarioId === null;
        this.setMessage(message, message !== 'Done.' && !message.startsWith('Done.'));

        // The dialog: verdict, the three plans per light, how Webster got there, then the check.
        const showNames = result.junctions.length > 1;
        this.results.replaceChildren(
            el('p', 'optimise-headline', verdict),
            ...(showNames ? [] : [el('h3', undefined, result.junctions[0]?.name ?? '')]),
            ...result.junctions.map((j) => junctionBlock(j, showNames))
        );
        if (warnings.length > 0) this.results.append(warningBox(warnings));
        const notes = el('div', 'compare-notes');
        notes.append(el('p', undefined, searchText(result)));
        for (const line of OPTIMISE_CAVEATS) notes.append(el('p', undefined, line));
        this.results.append(notes);
        this.btnAdd.hidden = result.improved || last.scenarioId !== null;
        this.dialogActions.hidden = this.btnAdd.hidden;
        this.comparison.replaceChildren();
        const check = el('div');
        renderComparison(check, result.comparison);
        this.comparison.append(el('h3', undefined, 'Check on fresh traffic'), check);
        this.modal.showModal();
    }

    private addAnyway(): void {
        if (this.addScenario()) {
            this.setMessage(
                `Added the scenario "${scenarioNameFor((this.last as { result: OptimiseResult }).result)}" so you can look at the plan. It was not clearly better.`
            );
        }
    }

    private openScenario(): void {
        const id = this.last?.scenarioId;
        if (!id) return;
        if (this.modal.open) this.modal.close();
        if (!this.controller.select(id)) {
            this.setMessage('That scenario has been deleted.', true);
            this.btnOpen.hidden = true;
            return;
        }
        this.onSwitched(
            `"${this.controller.active?.name ?? 'Scenario'}" open. Select the light to see its plan.`
        );
    }

    private finish(): void {
        this.handle = null;
        this.setBusy(false);
    }

    private setBusy(busy: boolean): void {
        this.btnRun.disabled = busy || signalisedJunctions(this.graph).length === 0;
        this.btnCancel.hidden = !busy;
        this.progress.hidden = !busy;
        this.progress.value = 0;
        this.scope.disabled = busy;
    }
}
