import './fastRun.css';
import { DEFAULT_SCENARIO_RUN } from '../../sim';
import type { Graph, RunProgress, RunResult } from '../../sim';
import { formatDuration, gridlockLine, resultRows } from './metricsText';

export { formatDuration };
import type { ScenarioController } from '../scenarios';
import { runHeadless } from '../headless';
import type { RunHandle } from '../headless';
import { byId } from '../dom';
import { ChartSet } from './chart';
import { fastRunChartSpecs } from './chartData';
import { downloadText } from '../export/download';
import { exportMeta } from '../export/context';
import { fileName } from '../export/meta';
import { runFiguresCsv, runSeriesCsv } from '../export/runExport';
import { runReport } from '../export/reportData';
import type { ScenarioChanges } from '../export/reportData';
import { printReport } from '../export/reportView';

/** The line shown once a run is done: how much was simulated and how fast. */
export function summaryLine(result: RunResult, realSeconds: number): string {
    const rate = realSeconds > 0 ? Math.round(result.simSeconds / realSeconds) : 0;
    const speed = rate > 0 ? `, ${rate.toLocaleString('en-ZA')} times faster than real time` : '';
    const took = realSeconds < 1 ? 'under a second' : formatDuration(realSeconds);
    const warmup =
        result.warmupSeconds > 0
            ? `The first ${formatDuration(result.warmupSeconds)} (the warm-up) is left out of the figures.`
            : 'There was no warm-up, so the figures include the empty start.';
    return `Run ${result.seed}: ${formatDuration(result.simSeconds)} simulated in ${took}${speed}. ${warmup}`;
}

/**
 * The Fast run block (EXP-02): runs the open map or scenario in a Web Worker without drawing, and
 * shows the numbers when it finishes. The page stays usable while it runs. A result belongs to the
 * map it was run on, so any change to the map or scenarios clears it.
 */
export class FastRunPanel {
    private readonly warmup = byId<HTMLInputElement>('fast-warmup');
    private readonly duration = byId<HTMLInputElement>('fast-duration');
    private readonly btnRun = byId<HTMLButtonElement>('btn-fast-run');
    private readonly btnCancel = byId<HTMLButtonElement>('btn-fast-cancel');
    private readonly progress = byId<HTMLProgressElement>('fast-progress');
    private readonly message = byId('fast-message');
    private readonly list = byId('fast-result');
    private readonly chartsBox = byId<HTMLDetailsElement>('fast-charts-box');
    private readonly charts = new ChartSet(byId('fast-charts'));
    private handle: RunHandle<RunResult> | null = null;
    private shownFor: string | null = null;
    private openId: string | null | undefined;
    private readonly exportBox = byId('fast-export');
    /** The finished run the export buttons use, with the scenario's name and changes as they were. */
    private last: { result: RunResult; name: string; changes: ScenarioChanges[] } | null = null;

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph
    ) {
        this.btnRun.addEventListener('click', () => this.start());
        this.btnCancel.addEventListener('click', () => this.handle?.cancel());
        byId('btn-fast-csv').addEventListener('click', () => this.download('figures'));
        byId('btn-fast-csv-series').addEventListener('click', () => this.download('series'));
        byId('btn-fast-print').addEventListener('click', () => this.print());
        controller.subscribe(() => this.onProjectChanged());
        graph.onChange(() => this.onProjectChanged());
        this.onProjectChanged();
    }

    private onProjectChanged(): void {
        const id = this.controller.active?.id ?? null;
        if (id !== this.openId) {
            // A different scenario is open: offer its saved warm-up and length.
            this.openId = id;
            const run = this.controller.active?.run ?? DEFAULT_SCENARIO_RUN;
            this.warmup.value = String(Math.round(run.warmupSeconds / 60));
            this.duration.value = String(Math.max(1, Math.round(run.durationSeconds / 60)));
        }
        if (this.shownFor !== null && this.handle === null) {
            if (this.controller.toProjectText(true) !== this.shownFor) this.clearResult();
        }
    }

    private clearResult(): void {
        this.shownFor = null;
        this.last = null;
        this.exportBox.hidden = true;
        this.list.hidden = true;
        this.list.replaceChildren();
        this.chartsBox.hidden = true;
        this.charts.clear();
        this.setMessage('');
    }

    private setMessage(text: string, isError = false): void {
        this.message.textContent = text;
        this.message.classList.toggle('is-error', isError);
    }

    private start(): void {
        if (this.handle) return;
        const warmupMin = Number(this.warmup.value);
        const durationMin = Number(this.duration.value);
        if (!Number.isFinite(warmupMin) || warmupMin < 0 || warmupMin > 1440) {
            this.setMessage('Warm-up must be between 0 and 1440 minutes.', true);
            return;
        }
        if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 1440) {
            this.setMessage('Run length must be between 1 and 1440 minutes.', true);
            return;
        }
        this.clearResult();
        const projectText = this.controller.toProjectText();
        const stamp = this.controller.toProjectText(true);
        const started = performance.now();
        this.setBusy(true);
        this.setMessage('Running...');
        const handle = runHeadless(
            {
                projectText,
                scenarioId: this.controller.active?.id ?? null,
                seed: this.graph.run.seed,
                warmupSeconds: Math.round(warmupMin * 60),
                durationSeconds: Math.round(durationMin * 60),
            },
            (p) => this.showProgress(p)
        );
        this.handle = handle;
        handle.promise.then(
            (result) => {
                const real = (performance.now() - started) / 1000;
                this.finish();
                this.shownFor = stamp;
                this.showResult(result, real);
            },
            (error: unknown) => {
                this.finish();
                this.setMessage(
                    error instanceof Error ? error.message : 'The run could not finish.',
                    true
                );
            }
        );
    }

    private showProgress(p: RunProgress): void {
        this.progress.value = p.fraction;
        this.setMessage(`Running... ${Math.round(p.fraction * 100)}%`);
    }

    private download(kind: 'figures' | 'series'): void {
        if (!this.last) return;
        const { result, name } = this.last;
        const meta = exportMeta(this.graph);
        if (kind === 'figures') {
            downloadText(fileName(meta, 'run-figures'), runFiguresCsv(result, name, meta));
        } else {
            downloadText(fileName(meta, 'run-by-minute'), runSeriesCsv(result, name, meta));
        }
    }

    private print(): void {
        if (!this.last) return;
        const { result, name, changes } = this.last;
        const meta = exportMeta(this.graph);
        printReport(
            runReport(result, name, { meta, scenarios: changes }),
            fileName(meta, 'run-report', 'pdf').replace(/\.pdf$/, '')
        );
    }

    private showResult(result: RunResult, realSeconds: number): void {
        const active = this.controller.active;
        this.last = {
            result,
            name: active?.name ?? 'Base map',
            changes: active
                ? [{ name: active.name, lines: this.controller.changeLines().map((l) => l.text) }]
                : [],
        };
        this.exportBox.hidden = false;
        const problems = result.demandProblems.length;
        const note =
            problems > 0
                ? ` ${problems} ${problems === 1 ? 'trip cannot run' : 'trips cannot run'}: check the trips.`
                : '';
        const gridlock = gridlockLine(result.metrics);
        this.setMessage(
            summaryLine(result, realSeconds) + note + (gridlock === null ? '' : ` ${gridlock}`)
        );
        this.list.replaceChildren();
        for (const [label, value] of resultRows(result.metrics)) {
            const dt = document.createElement('dt');
            dt.textContent = label;
            const dd = document.createElement('dd');
            dd.textContent = value;
            this.list.append(dt, dd);
        }
        this.list.hidden = false;
        if (result.series.length > 0) {
            this.charts.update(fastRunChartSpecs(result.series, result.warmupSeconds));
            this.chartsBox.hidden = false;
        }
    }

    private finish(): void {
        this.handle = null;
        this.setBusy(false);
    }

    private setBusy(busy: boolean): void {
        this.btnRun.disabled = busy;
        this.btnCancel.hidden = !busy;
        this.progress.hidden = !busy;
        this.progress.value = 0;
        this.warmup.disabled = busy;
        this.duration.disabled = busy;
    }
}
