import './fastRun.css';
import { DEFAULT_SCENARIO_RUN } from '../../sim';
import type { Graph, RunProgress, RunResult, SimMetrics } from '../../sim';
import type { ScenarioController } from '../scenarios';
import { runHeadless } from '../headless';
import type { RunHandle } from '../headless';
import { byId } from '../dom';

/** A duration in seconds as "32 min 10 s" style words. */
export function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h} h ${m} min`;
    if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
    return `${s} s`;
}

/** The result as label and value pairs for the list under the button. */
export function resultRows(metrics: SimMetrics): [string, string][] {
    return [
        ['Vehicles on the map', String(metrics.vehicles)],
        ['Entered, last minute', String(Math.round(metrics.inflowPerMin))],
        ['Left, last minute', String(Math.round(metrics.outflowPerMin))],
        [
            'Average journey',
            metrics.avgJourneySeconds > 0 ? formatDuration(metrics.avgJourneySeconds) : 'None yet',
        ],
        ['Waiting to enter', String(metrics.waitingToEnter)],
        ['Longest queue at', metrics.bottleneck],
    ];
}

/** The line shown once a run is done: how much was simulated and how fast. */
export function summaryLine(result: RunResult, realSeconds: number): string {
    const rate = realSeconds > 0 ? Math.round(result.simSeconds / realSeconds) : 0;
    const speed = rate > 0 ? `, ${rate.toLocaleString('en-ZA')} times faster than real time` : '';
    const took = realSeconds < 1 ? 'under a second' : formatDuration(realSeconds);
    return `Run ${result.seed}: ${formatDuration(result.simSeconds)} simulated in ${took}${speed}. Figures cover the whole run, warm-up included.`;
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
    private handle: RunHandle<RunResult> | null = null;
    private shownFor: string | null = null;
    private openId: string | null | undefined;

    constructor(
        private readonly controller: ScenarioController,
        private readonly graph: Graph
    ) {
        this.btnRun.addEventListener('click', () => this.start());
        this.btnCancel.addEventListener('click', () => this.handle?.cancel());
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
        this.list.hidden = true;
        this.list.replaceChildren();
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

    private showResult(result: RunResult, realSeconds: number): void {
        const problems = result.demandProblems.length;
        const note =
            problems > 0
                ? ` ${problems} ${problems === 1 ? 'trip cannot run' : 'trips cannot run'}: check the trips.`
                : '';
        this.setMessage(summaryLine(result, realSeconds) + note);
        this.list.replaceChildren();
        for (const [label, value] of resultRows(result.metrics)) {
            const dt = document.createElement('dt');
            dt.textContent = label;
            const dd = document.createElement('dd');
            dd.textContent = value;
            this.list.append(dt, dd);
        }
        this.list.hidden = false;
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
