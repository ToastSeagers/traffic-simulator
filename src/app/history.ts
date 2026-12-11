import type { Graph } from '../sim';

/** How many undo steps are kept. The oldest step is dropped past this. */
export const HISTORY_LIMIT = 100;

/**
 * A list of snapshots (one JSON string each) with a position in it. Plain TypeScript, no DOM.
 * The first snapshot is the starting point; every later one is a step the user can undo.
 */
export class History {
    private states: string[] = [];
    private index = -1;

    /** `limit` is the number of undo steps kept (so up to `limit + 1` snapshots are stored). */
    constructor(private readonly limit: number = HISTORY_LIMIT) {}

    /** Forgets everything and starts again from this snapshot. */
    reset(initialJson: string): void {
        this.states = [initialJson];
        this.index = 0;
    }

    /**
     * Records the state after a finished edit. A state equal to the current one is ignored, the
     * redo steps are discarded, and the oldest snapshot goes once there are more than `limit` steps.
     * Returns true when a step was added.
     */
    commit(json: string): boolean {
        if (this.index >= 0 && this.states[this.index] === json) return false;
        this.states.length = this.index + 1;
        this.states.push(json);
        this.index = this.states.length - 1;
        if (this.states.length > this.limit + 1) {
            this.states.shift();
            this.index = this.states.length - 1;
        }
        return true;
    }

    /**
     * Like commit, but folds the edit into the latest step instead of adding one, so one undo
     * takes both back. With no step to fold into it records a new one. Returns true on a change.
     */
    amend(json: string): boolean {
        if (this.index < 1) return this.commit(json);
        if (this.states[this.index] === json) return false;
        this.states.length = this.index + 1;
        this.states[this.index] = json;
        return true;
    }

    /** Steps back. Returns the snapshot to restore, or null when there is nothing to undo. */
    undo(): string | null {
        if (!this.canUndo) return null;
        this.index--;
        return this.states[this.index];
    }

    /** Steps forward again. Returns the snapshot to restore, or null when there is nothing to redo. */
    redo(): string | null {
        if (!this.canRedo) return null;
        this.index++;
        return this.states[this.index];
    }

    get canUndo(): boolean {
        return this.index > 0;
    }

    get canRedo(): boolean {
        return this.index >= 0 && this.index < this.states.length - 1;
    }
}

/** Every snapshot is written with this run number, so changing the run number is not a step. */
const SNAPSHOT_SEED = 1;

/**
 * How a GraphHistory takes a snapshot and puts one back. The default works on the Graph alone; the
 * app passes one that covers the whole project (the base map and its scenarios, EXP-01), so a
 * scenario created, renamed, deleted or switched is an undo step like any other edit.
 */
export interface SnapshotAdapter {
    /** The state as text. The run number and map view must not be part of it. */
    snapshot(): string;
    /** Puts a snapshot back. Must keep the current run number and map view, and throw on a bad one. */
    restore(text: string): void;
}

/**
 * Undo and redo for a Graph. It listens to `graph.onChange`, which fires once per finished user
 * action (a drag fires it on release, `graph.batch` groups several edits), and keeps a snapshot of
 * the map after each. Restoring goes through `graph.fromJSON`, so a snapshot is always checked
 * like a map file. The run number and the saved map view are not part of history: undo keeps the
 * current ones. Kept in memory only.
 */
export class GraphHistory {
    /** Called after anything that changes what can be undone or redone (use it for the buttons). */
    onUpdate: () => void = () => {};

    private readonly history: History;
    private restoring = false;
    private amending = false;
    private readonly adapter: SnapshotAdapter;

    constructor(
        private readonly graph: Graph,
        limit: number = HISTORY_LIMIT,
        adapter?: SnapshotAdapter
    ) {
        this.adapter = adapter ?? {
            snapshot: () => this.graphSnapshot(),
            restore: (text) => this.graphRestore(text),
        };
        this.history = new History(limit);
        this.history.reset(this.snapshot());
        graph.onChange(() => {
            // The restore below changes the graph too; it must not count as an edit.
            if (this.restoring) return;
            const json = this.snapshot();
            if (this.amending ? this.history.amend(json) : this.history.commit(json)) {
                this.onUpdate();
            }
        });
    }

    get canUndo(): boolean {
        return this.history.canUndo;
    }

    get canRedo(): boolean {
        return this.history.canRedo;
    }

    /**
     * Runs `edit`, and whatever it changes joins the latest undo step instead of being a new one.
     * The Draw Road tool uses it so that a road split and the side road drawn from it undo together.
     */
    amendLastStep(edit: () => void): void {
        this.amending = true;
        try {
            edit();
        } finally {
            this.amending = false;
        }
    }

    /** Puts the map back as it was before the last step. Returns false when there is none. */
    undo(): boolean {
        return this.apply(this.history.undo());
    }

    /** Re-does the step that was undone. Returns false when there is none. */
    redo(): boolean {
        return this.apply(this.history.redo());
    }

    /**
     * Records the state now as a step, for a change that did not touch the graph (a scenario
     * renamed or deleted). Equal to the current state means nothing is added.
     */
    record(): void {
        if (this.restoring) return;
        if (this.history.commit(this.snapshot())) this.onUpdate();
    }

    private apply(json: string | null): boolean {
        if (json === null) return false;
        this.restoring = true;
        try {
            this.adapter.restore(json);
        } finally {
            this.restoring = false;
        }
        this.onUpdate();
        return true;
    }

    private snapshot(): string {
        return this.adapter.snapshot();
    }

    private graphRestore(json: string): void {
        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.graph.fromJSON(json);
        this.graph.run.seed = seed;
        this.graph.view = view;
    }

    private graphSnapshot(): string {
        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.graph.run.seed = SNAPSHOT_SEED;
        this.graph.view = null;
        try {
            return this.graph.toJSON();
        } finally {
            this.graph.run.seed = seed;
            this.graph.view = view;
        }
    }
}
