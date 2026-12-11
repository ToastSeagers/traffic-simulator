import type { Edge, Node } from '../../sim';

/** Called after the selection changes (or is set again to the same thing). */
export type SelectionListener = () => void;

/**
 * What is selected in the editor: one node, one road, or nothing. The single source of truth:
 * the inspector shows it and the renderer draws it, and neither keeps its own copy.
 *
 * It also holds the node a road is being drawn from (Draw Road tool), because the renderer
 * highlights that node in the same way. Plain TypeScript, no DOM, so it can be unit tested.
 */
export class SelectionModel {
    private selectedNode: Node | null = null;
    private selectedEdge: Edge | null = null;
    private selectedBend: number | null = null;
    private drawingStartNode: Node | null = null;
    private readonly listeners = new Set<SelectionListener>();

    get node(): Node | null {
        return this.selectedNode;
    }

    get edge(): Edge | null {
        return this.selectedEdge;
    }

    /** Index of the selected bend point on the selected road, or null. */
    get bendPoint(): number | null {
        return this.selectedBend;
    }

    /** True when a node or a road is selected. */
    get hasSelection(): boolean {
        return this.selectedNode !== null || this.selectedEdge !== null;
    }

    /** The node a new road starts from in Draw Road mode, or null. */
    get drawingStart(): Node | null {
        return this.drawingStartNode;
    }

    /** The node to highlight: the selected node, else the road's starting node while drawing. */
    get highlightedNode(): Node | null {
        return this.selectedNode ?? this.drawingStartNode;
    }

    /** Selects a node (and drops any selected road). */
    selectNode(node: Node): void {
        this.selectedNode = node;
        this.selectedEdge = null;
        this.selectedBend = null;
        this.notify();
    }

    /** Selects a road (and drops any selected node). */
    selectEdge(edge: Edge): void {
        this.selectedEdge = edge;
        this.selectedNode = null;
        this.selectedBend = null;
        this.notify();
    }

    /** Selects a road and one of its bend points (null keeps just the road). */
    selectBendPoint(edge: Edge, index: number | null): void {
        this.selectedEdge = edge;
        this.selectedNode = null;
        this.selectedBend = index;
        this.notify();
    }

    /** Selects nothing. Listeners are told even if nothing was selected. */
    clear(): void {
        this.selectedNode = null;
        this.selectedEdge = null;
        this.selectedBend = null;
        this.notify();
    }

    /** Sets or drops the node a road is being drawn from. Does not notify: it is not a selection. */
    setDrawingStart(node: Node | null): void {
        this.drawingStartNode = node;
    }

    /** Listens for changes. Returns a function that stops listening. */
    subscribe(listener: SelectionListener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    private notify(): void {
        for (const listener of [...this.listeners]) listener();
    }
}
