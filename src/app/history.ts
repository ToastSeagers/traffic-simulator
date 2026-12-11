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

    constructor(
        private readonly graph: Graph,
        limit: number = HISTORY_LIMIT
    ) {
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

    private apply(json: string | null): boolean {
        if (json === null) return false;
        const { seed } = this.graph.run;
        const { view } = this.graph;
        this.restoring = true;
        try {
            this.graph.fromJSON(json);
        } finally {
            this.restoring = false;
        }
        this.graph.run.seed = seed;
        this.graph.view = view;
        this.onUpdate();
        return true;
    }

    private snapshot(): string {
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
