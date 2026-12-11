import './importRoads.css';
import type { Bounds, Graph } from '../../sim';
import type { AreaChoice, ImportSummary } from '../../osm';
import {
    AREA_CHOICES,
    NO_KINDS_MESSAGE,
    OsmImportError,
    ROAD_KINDS,
    defaultKinds,
    isAreaChoice,
} from '../../osm';
import { OverpassError } from '../../osm/overpass';
import { byId } from '../dom';
import {
    checkView,
    describeImport,
    prepareImport,
    sizeLine,
    slowNote,
    TRIPS_HINT,
} from '../osmImport';
import type { PreparedImport } from '../osmImport';
import { describeMerge, mergeIntoProject } from '../osmMerge';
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
    /** True when scenarios exist (replacing removes them too). */
    hasScenarios(): boolean;
    /** The whole project as map file text, as it is right now (adding roads works from this). */
    getProjectText(): string;
    /** Draws the roads of an import over the map, or clears them with null. */
    showPreview(graph: Graph | null): void;
    /** Replaces the whole project with this map file text (one undo step). Returns the loader's warnings. */
    apply(text: string): string[];
}

/**
 * The "Import roads from OpenStreetMap" block (OSM-02, OSM-07): choose which kinds of road, check the
 * size of the view, fetch, then look at a preview on the map and choose Add to my map, Replace my
 * map or Cancel. Nothing on the live map changes until that choice. The fetching, converting and
 * merging are in ../osmImport.ts; this class only does the page.
 */
export class ImportRoadsPanel {
    private readonly size = byId('osm-size');
    private readonly kinds = byId<HTMLFieldSetElement>('osm-kinds');
    private readonly kindsNote = byId('osm-kinds-note');
    private readonly area = byId<HTMLSelectElement>('osm-area');
    private readonly button = byId<HTMLButtonElement>('btn-osm-import');
    private readonly progress = byId('osm-progress');
    private readonly progressText = byId('osm-progress-text');
    private readonly cancel = byId<HTMLButtonElement>('btn-osm-cancel');
    private readonly preview = byId('osm-preview');
    private readonly previewLines = byId('osm-preview-lines');
    private readonly mergeHead = byId('osm-merge-head');
    private readonly mergeLines = byId('osm-merge-lines');
    private readonly previewWarnings = byId<HTMLDetailsElement>('osm-preview-warnings');
    private readonly previewWarningsSummary = byId('osm-preview-warnings-summary');
    private readonly previewWarningsList = byId('osm-preview-warnings-list');
    private readonly choiceText = byId('osm-choice-text');
    private readonly merge = byId<HTMLButtonElement>('btn-osm-merge');
    private readonly replace = byId<HTMLButtonElement>('btn-osm-replace');
    private readonly discard = byId<HTMLButtonElement>('btn-osm-discard');
    private readonly result = byId('osm-result');
    private readonly lines = byId('osm-result-lines');
    private readonly warnings = byId<HTMLDetailsElement>('osm-warnings');
    private readonly warningsSummary = byId('osm-warnings-summary');
    private readonly warningsList = byId('osm-warnings-list');
    private readonly boxes: HTMLInputElement[] = [];
    private abort: AbortController | null = null;
    private prepared: PreparedImport | null = null;

    constructor(private readonly hooks: ImportRoadsHooks) {
        this.buildChoices();
        this.button.addEventListener('click', () => void this.begin());
        this.cancel.addEventListener('click', () => this.abort?.abort());
        this.merge.addEventListener('click', () => this.addToMap());
        this.replace.addEventListener('click', () => this.replaceMap());
        this.discard.addEventListener('click', () => {
            this.clearPreview();
            this.showResult(['Nothing was changed.'], [], false);
        });
        hooks.onViewChanged(() => this.updateSize());
        byId<HTMLDetailsElement>('osm-import').addEventListener('toggle', (event) => {
            if (!(event.target as HTMLDetailsElement).open) this.clearPreview();
            this.updateSize();
        });
        this.updateSize();
    }

    /** The tick boxes and the speed choice, from the lists in src/osm/filters.ts. */
    private buildChoices(): void {
        for (const kind of ROAD_KINDS) {
            const label = document.createElement('label');
            label.className = 'osm-kind';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.value = kind.id;
            box.checked = defaultKinds().includes(kind.id);
            box.addEventListener('change', () => this.updateSize());
            const text = document.createElement('span');
            const name = document.createElement('span');
            name.className = 'osm-kind-name';
            name.textContent = kind.label;
            const hint = document.createElement('span');
            hint.className = 'osm-kind-hint';
            hint.textContent = kind.hint;
            text.append(name, hint);
            label.append(box, text);
            this.kinds.append(label);
            this.boxes.push(box);
        }
        for (const choice of AREA_CHOICES) {
            this.area.append(new Option(choice.label, choice.id));
        }
    }

    private chosenKinds(): string[] {
        return this.boxes.filter((b) => b.checked).map((b) => b.value);
    }

    private chosenArea(): AreaChoice {
        return isAreaChoice(this.area.value) ? this.area.value : 'urban';
    }

    private updateSize(): void {
        const { text, kind } = sizeLine(this.hooks.getBounds());
        this.size.textContent = text;
        this.size.className = kind === 'ok' ? 'osm-size' : `osm-size is-${kind}`;
        const none = this.chosenKinds().length === 0;
        this.kindsNote.textContent = none ? NO_KINDS_MESSAGE : '';
        this.kindsNote.hidden = !none;
        this.button.disabled = kind === 'error' || none || this.abort !== null;
    }

    private async begin(): Promise<void> {
        this.clearPreview();
        this.result.hidden = true;
        if (checkView(this.hooks.getBounds()).ok === false) return;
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
            const prepared = await prepareImport(this.hooks.getBounds(), {
                signal: abort.signal,
                kinds: this.chosenKinds(),
                area: this.chosenArea(),
            });
            this.progress.hidden = true;
            this.showPreview(prepared);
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

    /** Draws the new roads on the map and offers the choice. Cancel has the focus. */
    private showPreview(prepared: PreparedImport): void {
        this.prepared = prepared;
        this.hooks.showPreview(prepared.graph);
        const { summary } = prepared;
        const lines = describeImport(summary, 'preview');
        const slow = slowNote(summary);
        if (slow) lines.unshift(slow);
        this.fill(this.previewLines, lines);
        this.fillWarnings(
            this.previewWarnings,
            this.previewWarningsSummary,
            this.previewWarningsList,
            this.warningTexts(summary, prepared.loadWarnings)
        );

        const hasContent = this.hooks.hasContent();
        this.replace.hidden = !hasContent;
        this.merge.textContent = hasContent ? 'Add to my map' : 'Import these roads';
        this.mergeHead.hidden = !hasContent;
        this.mergeLines.hidden = !hasContent;
        if (hasContent) {
            const extra = this.hooks.hasScenarios() ? ', scenarios' : '';
            this.choiceText.textContent = `Add to my map keeps everything you have and joins the new roads on where they meet. Replace my map swaps it for the new roads and removes your roads, trips${extra} and all. Undo brings back either.`;
            try {
                const merged = mergeIntoProject(this.hooks.getProjectText(), prepared.graph);
                this.fill(this.mergeLines, describeMerge(merged.summary));
                this.merge.disabled = false;
            } catch (error) {
                this.fill(this.mergeLines, [this.reason(error)]);
                this.merge.disabled = true;
            }
        } else {
            this.choiceText.textContent = 'Your map is empty, so the roads will fill it.';
            this.merge.disabled = false;
        }
        this.preview.hidden = false;
        this.discard.focus();
    }

    private warningTexts(summary: ImportSummary, loadWarnings: string[]): string[] {
        return [...summary.warnings.map((w) => w.message), ...loadWarnings];
    }

    private clearPreview(): void {
        this.prepared = null;
        this.preview.hidden = true;
        this.hooks.showPreview(null);
    }

    private addToMap(): void {
        const prepared = this.prepared;
        if (!prepared) return;
        if (!this.hooks.hasContent()) {
            // Nothing to add to: the roads simply fill the empty map.
            this.replaceMap();
            return;
        }
        try {
            const merged = mergeIntoProject(this.hooks.getProjectText(), prepared.graph);
            const applied = this.hooks.apply(merged.text);
            this.clearPreview();
            this.showResult(
                [...describeMerge(merged.summary), TRIPS_HINT],
                [...this.warningTexts(prepared.summary, prepared.loadWarnings), ...applied],
                false
            );
            showMessage('Roads added. Undo takes them off again.');
        } catch (error) {
            this.clearPreview();
            this.showResult([`The roads were not added. ${this.reason(error)}`], [], true);
        }
    }

    private replaceMap(): void {
        const prepared = this.prepared;
        if (!prepared) return;
        try {
            const applied = this.hooks.apply(prepared.text);
            this.clearPreview();
            this.showResult(
                describeImport(prepared.summary),
                [...this.warningTexts(prepared.summary, prepared.loadWarnings), ...applied],
                false
            );
            showMessage('Roads imported. Undo brings your old map back.');
        } catch (error) {
            this.clearPreview();
            this.showResult([`The roads were not imported. ${this.reason(error)}`], [], true);
        }
    }

    private reason(error: unknown): string {
        return error instanceof Error ? error.message : 'The map could not be loaded.';
    }

    private fill(list: HTMLElement, lines: string[]): void {
        list.replaceChildren(
            ...lines.map((line) => {
                const li = document.createElement('li');
                li.textContent = line;
                return li;
            })
        );
    }

    private fillWarnings(
        box: HTMLDetailsElement,
        summary: HTMLElement,
        list: HTMLElement,
        warnings: string[]
    ): void {
        this.fill(list, warnings);
        box.hidden = warnings.length === 0;
        box.open = false;
        summary.textContent =
            warnings.length === 1 ? '1 thing to check' : `${warnings.length} things to check`;
    }

    private showResult(lines: string[], warnings: string[], isError: boolean): void {
        this.fill(this.lines, lines);
        this.fillWarnings(this.warnings, this.warningsSummary, this.warningsList, warnings);
        this.result.className = isError ? 'osm-box is-error' : 'osm-box';
        this.result.hidden = false;
    }
}
