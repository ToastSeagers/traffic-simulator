import './importRoads.css';
import type { Bounds } from '../../sim';
import type { ImportSummary } from '../../osm';
import { OsmImportError } from '../../osm';
import { OverpassError } from '../../osm/overpass';
import { byId } from '../dom';
import { checkView, describeImport, prepareImport, sizeLine } from '../osmImport';
import { showMessage } from './status';

/** After this long without an answer the progress line says the service is slow. */
const SLOW_NOTICE_MS = 10000;

/** What the panel needs from the app. */
export interface ImportRoadsHooks {
    /** The part of the map on screen. */
    getBounds(): Bounds;
    /** Calls `fn` after the map moves or zooms. */
    onViewChanged(fn: () => void): void;
    /** True when the map or its scenarios hold anything an import would replace. */
    hasContent(): boolean;
    /** True when scenarios exist (the confirmation says they go too). */
    hasScenarios(): boolean;
    /** Replaces the whole project with the imported map (one undo step). Returns the loader's warnings. */
    apply(text: string): string[];
}

/**
 * The "Import roads from OpenStreetMap" block (OSM-02): checks the size of the view, asks before
 * replacing a map, shows progress with Cancel, then the summary. The fetching and converting are in
 * ../osmImport.ts; this class only does the page.
 */
export class ImportRoadsPanel {
    private readonly size = byId('osm-size');
    private readonly button = byId<HTMLButtonElement>('btn-osm-import');
    private readonly confirm = byId('osm-confirm');
    private readonly confirmText = byId('osm-confirm-text');
    private readonly yes = byId<HTMLButtonElement>('btn-osm-yes');
    private readonly no = byId<HTMLButtonElement>('btn-osm-no');
    private readonly progress = byId('osm-progress');
    private readonly progressText = byId('osm-progress-text');
    private readonly cancel = byId<HTMLButtonElement>('btn-osm-cancel');
    private readonly result = byId('osm-result');
    private readonly lines = byId('osm-result-lines');
    private readonly warnings = byId<HTMLDetailsElement>('osm-warnings');
    private readonly warningsSummary = byId('osm-warnings-summary');
    private readonly warningsList = byId('osm-warnings-list');
    private abort: AbortController | null = null;
    private onYes: (() => void) | null = null;
    private onNo: (() => void) | null = null;

    constructor(private readonly hooks: ImportRoadsHooks) {
        this.button.addEventListener('click', () => this.begin());
        this.yes.addEventListener('click', () => this.onYes?.());
        this.no.addEventListener('click', () => this.onNo?.());
        this.cancel.addEventListener('click', () => this.abort?.abort());
        hooks.onViewChanged(() => this.updateSize());
        byId<HTMLDetailsElement>('osm-import').addEventListener('toggle', () => this.updateSize());
        this.updateSize();
    }

    private updateSize(): void {
        const { text, kind } = sizeLine(this.hooks.getBounds());
        this.size.textContent = text;
        this.size.className = kind === 'ok' ? 'osm-size' : `osm-size is-${kind}`;
        this.button.disabled = kind === 'error' || this.abort !== null;
    }

    private begin(): void {
        this.result.hidden = true;
        if (checkView(this.hooks.getBounds()).ok === false) return;
        if (!this.hooks.hasContent()) {
            void this.run();
            return;
        }
        const extra = this.hooks.hasScenarios() ? ' and its scenarios' : '';
        this.ask(
            `This replaces the map you have now${extra}. Undo brings it back.`,
            'Replace map',
            'Keep my map',
            () => void this.run()
        );
    }

    /** Shows a yes/no question; either answer closes it. */
    private ask(text: string, yes: string, no: string, onYes: () => void, onNo?: () => void): void {
        this.confirmText.textContent = text;
        this.yes.textContent = yes;
        this.no.textContent = no;
        const close = (): void => {
            this.confirm.hidden = true;
            this.onYes = null;
            this.onNo = null;
            this.button.disabled = false;
            this.updateSize();
        };
        this.onYes = () => {
            close();
            onYes();
        };
        this.onNo = () => {
            close();
            onNo?.();
        };
        this.confirm.hidden = false;
        this.button.disabled = true;
        this.no.focus();
    }

    private async run(): Promise<void> {
        const abort = new AbortController();
        this.abort = abort;
        this.button.disabled = true;
        this.progressText.textContent = 'Fetching roads from OpenStreetMap...';
        this.progress.hidden = false;
        // The free service can be slow when busy: say so, and remind the user they can stop.
        const slow = setTimeout(() => {
            this.progressText.textContent =
                'Still waiting for OpenStreetMap. The free road service is slow when it is busy. You can cancel and try again later.';
        }, SLOW_NOTICE_MS);
        try {
            const prepared = await prepareImport(this.hooks.getBounds(), { signal: abort.signal });
            this.progress.hidden = true;
            if (prepared.summary.needsConfirmation) {
                const roads = prepared.summary.edges;
                this.ask(
                    `This import has ${roads.toLocaleString('en-ZA')} road sections, which may make the simulator slow. Use it anyway?`,
                    'Use it',
                    'Discard',
                    () => this.finish(prepared.text, prepared.summary, prepared.loadWarnings),
                    () => this.showResult(['Nothing was changed.'], [], false)
                );
                return;
            }
            this.finish(prepared.text, prepared.summary, prepared.loadWarnings);
        } catch (error) {
            this.progress.hidden = true;
            const cancelled =
                abort.signal.aborted ||
                (error instanceof OverpassError && error.kind === 'aborted');
            if (cancelled) {
                this.showResult(['Import cancelled. Nothing was changed.'], [], false);
            } else if (error instanceof OverpassError || error instanceof OsmImportError) {
                this.showResult([error.message], [], true);
            } else {
                this.showResult(['The import did not work. Try again.'], [], true);
            }
        } finally {
            clearTimeout(slow);
            this.abort = null;
            this.updateSize();
        }
    }

    private finish(text: string, summary: ImportSummary, loadWarnings: string[]): void {
        try {
            const applied = this.hooks.apply(text);
            const warnings = [
                ...summary.warnings.map((w) => w.message),
                ...loadWarnings,
                ...applied,
            ];
            this.showResult(describeImport(summary), warnings, false);
            showMessage('Roads imported. Undo brings your old map back.');
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'The map could not be loaded.';
            this.showResult([`The roads were not imported. ${reason}`], [], true);
        }
    }

    private showResult(lines: string[], warnings: string[], isError: boolean): void {
        this.lines.replaceChildren(
            ...lines.map((line) => {
                const li = document.createElement('li');
                li.textContent = line;
                return li;
            })
        );
        this.warningsList.replaceChildren(
            ...warnings.map((w) => {
                const li = document.createElement('li');
                li.textContent = w;
                return li;
            })
        );
        this.warnings.hidden = warnings.length === 0;
        this.warnings.open = false;
        this.warningsSummary.textContent =
            warnings.length === 1 ? '1 thing to check' : `${warnings.length} things to check`;
        this.result.className = isError ? 'osm-box is-error' : 'osm-box';
        this.result.hidden = false;
    }
}
