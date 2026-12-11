import './compare.css';
import { RunError, sameFigures } from '../../sim';
import type { Comparison } from '../../sim';
import type { ScenarioController } from '../scenarios';
import type { Graph } from '../../sim';
import { DEFAULT_SEEDS, MAX_SEEDS, MIN_SEEDS, runComparison, seedList } from '../compareRun';
import type { ComparisonProgress, ComparisonRequest } from '../compareRun';
import type { RunHandle } from '../headless';
import { byId } from '../dom';
import { renderComparison } from './compareResults';
import { formatDuration } from './fastRun';
import { downloadText } from '../export/download';
import { exportMeta } from '../export/context';
import { comparisonRunsCsv, comparisonSummaryCsv } from '../export/comparisonExport';
import { fileName } from '../export/meta';
import { comparisonReport } from '../export/reportData';
import type { ScenarioChanges } from '../export/reportData';
import { printReport } from '../export/reportView';
import {
    comparisonRequestFromRecord,
    mapFileOfRecord,
    provenanceOfComparison,
    stampOfProjectText,
} from '../export/traceability';
import type { RunRecord } from '../export/traceability';
import { fillTrace, traceNote } from './traceBox';

/**
 * The Compare scenarios box (EXP-03): pick scenarios, the number of runs and the run length, then
 * run the Base map and each pick on the same run numbers and show the comparison in a dialog.
 * The result belongs to the project it was run on: it stays after an edit, with a note that the map
 * has changed, and "Re-run this" uses the stored map and settings (EXP-08).
 */
export class ComparePanel {
    private readonly list = byId('compare-list');
    private readonly choices = byId('compare-choices');
    private readonly hint = byId('compare-hint');
    private readonly seeds = byId<HTMLInputElement>('compare-seeds');
    private readonly warmup = byId<HTMLInputElement>('compare-warmup');
    private readonly duration = byId<HTMLInputElement>('compare-duration');
    private readonly btnRun = byId<HTMLButtonElement>('btn-compare-run');
    private readonly btnCancel = byId<HTMLButtonElement>('btn-compare-cancel');
    private readonly btnShow = byId<HTMLButtonElement>('btn-compare-show');
    private readonly progress = byId<HTMLProgressElement>('compare-progress');
    private readonly message = byId('compare-message');
    private readonly modal = byId<HTMLDialogElement>('compare-modal');
    private readonly results = byId('compare-results');
    private readonly traceList = byId('compare-trace-list');
    private readonly traceNoteEl = byId('compare-trace-note');
    private handle: RunHandle<Comparison> | null = null;
    private shownFor: string | null = null;
    private signature = '';
    private readonly unchecked = new Set<string>();
    /** The finished comparison the export buttons use, with what each scenario changes. */
    private last: {
        comparison: Comparison;
        changes: ScenarioChanges[];
        record: RunRecord;
        mapSize: string;
    } | null = null;

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph
    ) {
        this.seeds.value = String(DEFAULT_SEEDS);
        this.btnRun.addEventListener('click', () => this.start());
        this.btnCancel.addEventListener('click', () => this.handle?.cancel());
        this.btnShow.addEventListener('click', () => this.modal.showModal());
        byId('btn-compare-close').addEventListener('click', () => this.modal.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.close();
        });
        this.modal.addEventListener('close', () => {
            if (!this.btnShow.hidden) this.btnShow.focus();
            else this.btnRun.focus();
        });
        byId('btn-compare-csv').addEventListener('click', () => this.download('summary'));
        byId('btn-compare-csv-runs').addEventListener('click', () => this.download('runs'));
        byId('btn-compare-print').addEventListener('click', () => this.print());
        byId('btn-compare-rerun').addEventListener('click', () => this.rerun());
        byId('btn-compare-map').addEventListener('click', () => this.saveMap());
        controller.subscribe(() => this.onProjectChanged());
        graph.onChange(() => this.onProjectChanged());
        this.onProjectChanged();
    }

    private onProjectChanged(): void {
        this.refreshChoices();
        if (this.shownFor !== null && this.handle === null) this.showTraceNote();
    }

    /** Rebuilds the checkbox list only when the scenarios (ids or names) changed. */
    private refreshChoices(): void {
        const scenarios = this.controller.scenarios;
        const signature = scenarios.map((s) => `${s.id}\u0000${s.name}`).join('\u0001');
        if (signature === this.signature) return;
        this.signature = signature;
        this.list.replaceChildren();
        for (const s of scenarios) {
            const label = document.createElement('label');
            label.className = 'compare-choice';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.value = s.id;
            box.checked = !this.unchecked.has(s.id);
            box.addEventListener('change', () => {
                if (box.checked) this.unchecked.delete(s.id);
                else this.unchecked.add(s.id);
            });
            const text = document.createElement('span');
            text.textContent = s.name;
            label.append(box, text);
            this.list.append(label);
        }
        const none = scenarios.length === 0;
        this.choices.hidden = none;
        this.btnRun.disabled = none || this.handle !== null;
        this.hint.textContent = none
            ? 'Make a scenario first (New, in the Scenario box), change something in it, then compare it with the Base map here.'
            : 'Runs the Base map and each ticked scenario on the same traffic, several times, and says whether the difference is clear.';
    }

    private chosen(): { id: string; name: string }[] {
        const ids = new Set(
            [...this.list.querySelectorAll<HTMLInputElement>('input:checked')].map((b) => b.value)
        );
        return this.controller.scenarios
            .filter((s) => ids.has(s.id))
            .map((s) => ({ id: s.id, name: s.name }));
    }

    private clearResult(): void {
        this.shownFor = null;
        this.last = null;
        this.btnShow.hidden = true;
        if (this.modal.open) this.modal.close();
        this.results.replaceChildren();
        this.setMessage('');
    }

    private download(kind: 'summary' | 'runs'): void {
        if (!this.last) return;
        const meta = this.exportMetaForResult();
        const { comparison, record } = this.last;
        const p = record.provenance;
        if (kind === 'summary') {
            downloadText(
                fileName(meta, 'comparison-summary'),
                comparisonSummaryCsv(comparison, meta, p)
            );
        } else {
            downloadText(fileName(meta, 'comparison-runs'), comparisonRunsCsv(comparison, meta, p));
        }
    }

    private print(): void {
        if (!this.last) return;
        const meta = this.exportMetaForResult();
        const { comparison, changes, record } = this.last;
        // The dialog is in the top layer and would sit over the report, so close it first.
        if (this.modal.open) this.modal.close();
        printReport(
            comparisonReport(comparison, {
                meta,
                scenarios: changes,
                provenance: record.provenance,
            }),
            fileName(meta, 'comparison-report', 'pdf').replace(/\.pdf$/, '')
        );
    }

    private setMessage(text: string, isError = false): void {
        this.message.textContent = text;
        this.message.classList.toggle('is-error', isError);
    }

    private start(): void {
        if (this.handle) return;
        const runs = Number(this.seeds.value);
        const warmupMin = Number(this.warmup.value);
        const durationMin = Number(this.duration.value);
        if (!Number.isInteger(runs) || runs < MIN_SEEDS || runs > MAX_SEEDS) {
            this.setMessage(`Runs must be a whole number from ${MIN_SEEDS} to ${MAX_SEEDS}.`, true);
            return;
        }
        if (!Number.isFinite(warmupMin) || warmupMin < 0 || warmupMin > 1440) {
            this.setMessage('Warm-up must be between 0 and 1440 minutes.', true);
            return;
        }
        if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 1440) {
            this.setMessage('Run length must be between 1 and 1440 minutes.', true);
            return;
        }
        const picks = this.chosen();
        if (picks.length === 0) {
            this.setMessage('Tick at least one scenario to compare with the Base map.', true);
            return;
        }
        this.launch(
            {
                projectText: this.controller.toProjectText(),
                baseline: { id: null, name: 'Base map' },
                proposals: picks.map((p) => ({ id: p.id, name: p.name })),
                seeds: seedList(runs),
                warmupSeconds: Math.round(warmupMin * 60),
                durationSeconds: Math.round(durationMin * 60),
            },
            picks.map((p) => ({
                name: p.name,
                lines: this.controller.changeLinesFor(p.id).map((l) => l.text),
            })),
            null
        );
    }

    /** Runs the stored comparison again on the stored map (EXP-08). */
    private rerun(): void {
        if (this.handle || !this.last) return;
        const { record, changes, comparison } = this.last;
        const request = comparisonRequestFromRecord(record);
        this.seeds.value = String(request.seeds.length);
        this.warmup.value = String(request.warmupSeconds / 60);
        this.duration.value = String(request.durationSeconds / 60);
        this.modal.close();
        this.launch(request, changes, comparison);
    }

    private saveMap(): void {
        if (!this.last) return;
        downloadText(
            fileName(exportMeta(this.graph), 'map-as-run', 'json'),
            mapFileOfRecord(this.last.record),
            'application/json;charset=utf-8'
        );
    }

    /** The export facts, with the map size from when the result was made. */
    private exportMetaForResult(): ReturnType<typeof exportMeta> {
        const meta = exportMeta(this.graph);
        return this.last ? { ...meta, mapSize: this.last.mapSize } : meta;
    }

    private showTraceNote(): void {
        if (!this.last) return;
        const changed =
            this.controller.toProjectText(true) !==
            stampOfProjectText(this.last.record.projectText);
        this.traceNoteEl.textContent = traceNote(this.last.record.provenance, changed);
    }

    /** Starts a comparison. `earlier` is the comparison being repeated, to check the new figures against it. */
    private launch(
        request: ComparisonRequest,
        changes: ScenarioChanges[],
        earlier: Comparison | null
    ): void {
        const mapSize =
            earlier === null ? exportMeta(this.graph).mapSize : (this.last?.mapSize ?? '');
        const provenance = provenanceOfComparison(request);
        this.clearResult();
        const handle = runComparison(request, (p) => this.showProgress(p));
        this.handle = handle;
        this.setBusy(true);
        this.setMessage(
            `Running ${(request.proposals.length + 1) * request.seeds.length} runs of ${formatDuration(request.durationSeconds)}...`
        );
        handle.promise.then(
            (comparison) => {
                this.finish();
                this.shownFor = stampOfProjectText(request.projectText);
                this.last = {
                    comparison,
                    changes,
                    record: { projectText: request.projectText, provenance },
                    mapSize,
                };
                renderComparison(this.results, comparison);
                fillTrace(this.traceList, provenance);
                this.showTraceNote();
                this.btnShow.hidden = false;
                const left = comparison.excluded.length;
                const base =
                    left > 0
                        ? `Done, but ${left} ${left === 1 ? 'run was' : 'runs were'} left out. Read the warning in the results.`
                        : 'Done.';
                const check =
                    earlier === null
                        ? ''
                        : sameFigures(earlier.rows, comparison.rows)
                          ? ' Run again from the saved settings: the figures are identical to the first time.'
                          : ' Run again from the saved settings, but the figures differ from the first time. Report this.';
                this.setMessage(base + check);
                this.modal.showModal();
            },
            (error: unknown) => {
                this.finish();
                const cancelled = error instanceof RunError && error.message.includes('cancelled');
                this.setMessage(
                    cancelled
                        ? 'The comparison was cancelled.'
                        : error instanceof Error
                          ? error.message
                          : 'The comparison could not finish.',
                    !cancelled
                );
            }
        );
    }

    private showProgress(p: ComparisonProgress): void {
        this.progress.value = p.fraction;
        this.setMessage(`Running... ${p.finished} of ${p.total} runs done`);
    }

    private finish(): void {
        this.handle = null;
        this.setBusy(false);
    }

    private setBusy(busy: boolean): void {
        this.btnRun.disabled = busy || this.controller.scenarios.length === 0;
        this.btnCancel.hidden = !busy;
        this.progress.hidden = !busy;
        this.progress.value = 0;
        for (const input of [this.seeds, this.warmup, this.duration]) input.disabled = busy;
        for (const box of this.list.querySelectorAll('input')) box.disabled = busy;
    }
}
