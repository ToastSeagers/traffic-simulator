import { Graph } from '../sim';
import {
    applyScenarioJSON,
    cleanName,
    DEFAULT_SCENARIO_RUN,
    diffAgainstBase,
    emptyOverrides,
    listChanges,
    newScenarioId,
    parseScenarios,
    sanitiseOverrides,
    uniqueName,
    MAX_SCENARIOS,
} from '../sim';
import type { ChangeLine, GraphJSON, ScenarioJSON } from '../sim';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Scenarios in the app (EXP-01). The live `Graph` always holds the map being shown: the base map,
 * or the base with the open scenario's overrides applied. So the simulation, the renderer and the
 * editor need no changes. This class keeps the rest: the base while a scenario is open, the list of
 * scenarios, and the rule for where an edit goes:
 *
 *  - Base map open: every edit changes the base, as before. Overrides that point at something the
 *    edit removed are dropped (`onPruned` says so).
 *  - Scenario open: after each edit the live map is compared with the base. Light timings, speed
 *    limits, trips and removed roads become that scenario's overrides. Anything else (a moved,
 *    added or removed junction, a new road) is undone straight away and `onBlocked` says why.
 *
 * No DOM, so the tests drive it with a plain `Graph`. Register it on the graph before anything
 * that records undo steps, so a blocked edit is put back before it is recorded.
 */
export class ScenarioController {
    scenarios: ScenarioJSON[] = [];
    /** The id of the open scenario, or null while the base map is open. */
    activeId: string | null = null;
    /** Called with the reason when an edit was refused and put back. */
    onBlocked: (reason: string) => void = () => {};
    /** Called with how many scenario changes an edit to the base dropped. */
    onPruned: (dropped: number) => void = () => {};

    /** The base map while a scenario is open (null while the base itself is open). */
    private base: GraphJSON | null = null;
    private lastAccepted: string;
    private busy = false;
    private readonly listeners: Array<() => void> = [];

    constructor(private readonly graph: Graph) {
        this.lastAccepted = graph.toJSON();
        graph.onChange(() => this.handleChange());
    }

    /** Calls `fn` after anything about the scenarios changes: the list, a name, the open one, its changes. */
    subscribe(fn: () => void): void {
        this.listeners.push(fn);
    }

    get active(): ScenarioJSON | null {
        return this.scenarios.find((s) => s.id === this.activeId) ?? null;
    }

    /** What the open scenario changes, in words. Empty while the base map is open. */
    changeLines(): ChangeLine[] {
        const active = this.active;
        if (!active || !this.base) return [];
        return listChanges(this.base, active.overrides);
    }

    /** What a scenario changes in words, whichever scenario is open (for the report, EXP-05). */
    changeLinesFor(id: string): ChangeLine[] {
        const scenario = this.scenarios.find((s) => s.id === id);
        if (!scenario) return [];
        const base = this.base ?? (JSON.parse(this.graph.toJSON()) as GraphJSON);
        return listChanges(base, scenario.overrides);
    }

    // --- Switching and managing ---------------------------------------------------------------

    /** Opens a scenario, or the base map for null. Returns false when there is no such scenario. */
    select(id: string | null): boolean {
        if (id === this.activeId) return true;
        const target = id === null ? null : (this.scenarios.find((s) => s.id === id) ?? null);
        if (id !== null && !target) return false;
        const base = this.base ?? (JSON.parse(this.graph.toJSON()) as GraphJSON);
        this.activeId = id;
        this.base = target ? base : null;
        this.show(target ? applyScenarioJSON(base, target) : base);
        this.emit();
        return true;
    }

    /** Adds a scenario with no changes and opens it. Returns it, or null at the limit. */
    create(name?: string): ScenarioJSON | null {
        return this.add(name ?? `Scenario ${this.scenarios.length + 1}`, emptyOverrides(), '');
    }

    /**
     * Adds a scenario with these changes and notes (the signal optimiser's result, EXP-07). It is
     * not opened, so the map on screen stays as it is. Returns it, or null at the limit.
     */
    addWithChanges(
        name: string,
        overrides: ScenarioJSON['overrides'],
        notes: string
    ): ScenarioJSON | null {
        return this.add(name, clone(overrides), notes.slice(0, 2000), DEFAULT_SCENARIO_RUN, false);
    }

    /** Copies a scenario (its changes and notes) and opens the copy. */
    duplicate(id: string): ScenarioJSON | null {
        const source = this.scenarios.find((s) => s.id === id);
        if (!source) return null;
        return this.add(`${source.name} copy`, clone(source.overrides), source.notes, source.run);
    }

    /** Renames a scenario. Returns the reason when the name cannot be used. */
    rename(id: string, name: string): { ok: true } | { ok: false; reason: string } {
        const scenario = this.scenarios.find((s) => s.id === id);
        const clean = cleanName(name);
        if (!scenario) return { ok: false, reason: 'That scenario no longer exists.' };
        if (clean === null) return { ok: false, reason: 'Give the scenario a name.' };
        if (
            this.scenarios.some((s) => s.id !== id && s.name.toLowerCase() === clean.toLowerCase())
        ) {
            return { ok: false, reason: `Another scenario is already called "${clean}".` };
        }
        scenario.name = clean;
        this.emit();
        return { ok: true };
    }

    /** Deletes a scenario. If it was open, the base map opens first. */
    remove(id: string): boolean {
        const index = this.scenarios.findIndex((s) => s.id === id);
        if (index < 0) return false;
        // Take it out of the list first, so the undo step recorded by opening the base has no trace of it.
        this.scenarios.splice(index, 1);
        if (this.activeId === id) this.select(null);
        this.emit();
        return true;
    }

    /** Takes a road out of the open scenario's closed list and shows it again. */
    reopenRoad(edgeId: string): boolean {
        const active = this.active;
        if (!active || !this.base || !active.overrides.closed.includes(edgeId)) return false;
        active.overrides.closed = active.overrides.closed.filter((id) => id !== edgeId);
        this.show(applyScenarioJSON(this.base, active));
        this.emit();
        return true;
    }

    // --- Files ---------------------------------------------------------------------------------

    /**
     * The whole project as map file text: the base map, then the scenarios and which one is open.
     * With no scenarios it is the same file `graph.toJSON()` writes. `forHistory` writes the
     * run number as 1 and no view, so changing either is not an undo step.
     */
    toProjectText(forHistory = false): string {
        const file: GraphJSON = this.base
            ? clone(this.base)
            : (JSON.parse(this.graph.toJSON()) as GraphJSON);
        file.run = { seed: forHistory ? 1 : this.graph.run.seed };
        const view = this.graph.view;
        if (forHistory || !view) delete file.view;
        else file.view = { lat: view.lat, lng: view.lng, zoom: view.zoom };
        if (this.scenarios.length > 0) {
            file.scenarios = this.scenarios;
            file.activeScenario = this.activeId;
        }
        return JSON.stringify(file, null, 2);
    }

    /**
     * Replaces everything with a project file's text. Checked first: a bad file throws the loader's
     * MapFileError and nothing changes. Scenario changes that do not fit the map are dropped with a
     * warning. `keepRunAndView` leaves the run number and the map view as they are (undo uses it).
     * Returns the warnings.
     */
    loadProjectText(text: string, options: { keepRunAndView?: boolean } = {}): string[] {
        const probe = new Graph();
        const { warnings } = probe.fromJSON(text);
        const base = JSON.parse(probe.toJSON()) as GraphJSON;
        let raw: unknown = {};
        try {
            raw = JSON.parse(text);
        } catch {
            // probe.fromJSON would have thrown already
        }
        const record =
            raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
        const parsed = parseScenarios(record.scenarios, record.activeScenario, base);

        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.scenarios = parsed.scenarios;
        this.activeId = parsed.activeId;
        const open = this.active;
        this.base = open ? base : null;
        this.show(open ? applyScenarioJSON(base, open) : base);
        // show() keeps the run number and view as they were, which suits switching scenarios. A
        // loaded file brings its own (BUG-18), unless the caller asks to keep them (undo, redo).
        if (options.keepRunAndView) {
            this.graph.run.seed = seed;
            this.graph.view = view;
        } else {
            this.graph.run.seed = probe.run.seed;
            this.graph.view = probe.view;
        }
        this.emit();
        return [...warnings, ...parsed.warnings];
    }

    // --- Internals -----------------------------------------------------------------------------

    private add(
        wanted: string,
        overrides: ScenarioJSON['overrides'],
        notes: string,
        run: ScenarioJSON['run'] = DEFAULT_SCENARIO_RUN,
        open = true
    ): ScenarioJSON | null {
        if (this.scenarios.length >= MAX_SCENARIOS) return null;
        const scenario: ScenarioJSON = {
            id: newScenarioId(this.scenarios),
            name: uniqueName(cleanName(wanted) ?? 'Scenario', this.scenarios),
            notes,
            overrides,
            run: { ...run },
        };
        this.scenarios.push(scenario);
        if (open) this.select(scenario.id);
        else this.emit();
        return scenario;
    }

    /** Puts a map into the live graph. The run number and view stay the user's. */
    private show(file: GraphJSON): void {
        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.busy = true;
        try {
            this.graph.fromJSON(JSON.stringify(file));
        } finally {
            this.busy = false;
        }
        this.graph.run.seed = seed;
        this.graph.view = view;
        this.lastAccepted = this.graph.toJSON();
    }

    private handleChange(): void {
        if (this.busy) return;
        const active = this.active;
        if (active && this.base) {
            const live = JSON.parse(this.graph.toJSON()) as GraphJSON;
            const diff = diffAgainstBase(this.base, live);
            if (!diff.ok) {
                this.putBack();
                this.onBlocked(diff.reason);
                return;
            }
            active.overrides = diff.overrides;
            this.lastAccepted = this.graph.toJSON();
            this.emit();
            return;
        }
        this.lastAccepted = this.graph.toJSON();
        this.pruneAll();
    }

    /** Puts the last accepted map back after a refused edit. */
    private putBack(): void {
        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.busy = true;
        try {
            this.graph.fromJSON(this.lastAccepted);
        } finally {
            this.busy = false;
        }
        this.graph.run.seed = seed;
        this.graph.view = view;
    }

    /** After an edit to the base: forget scenario changes whose road or junction is gone. */
    private pruneAll(): void {
        if (this.scenarios.length === 0) return;
        const nodeIds = new Set(this.graph.nodes.keys());
        const edgeIds = new Set(this.graph.edges.keys());
        let total = 0;
        for (const scenario of this.scenarios) {
            const { overrides, dropped } = sanitiseOverrides(scenario.overrides, nodeIds, edgeIds);
            if (dropped > 0) {
                scenario.overrides = overrides;
                total += dropped;
            }
        }
        if (total > 0) {
            this.onPruned(total);
            this.emit();
        }
    }

    private emit(): void {
        for (const fn of this.listeners) fn();
    }
}
