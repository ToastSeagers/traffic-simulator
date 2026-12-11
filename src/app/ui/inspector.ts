import { isNodeType, LIMITS, setPhaseGreenSeconds } from '../../sim';
import type { Graph } from '../../sim';
import { byId } from '../dom';
import { readDemandInputs, renderDemandRows, withNodeTrips } from './demand';
import type { Renderer } from '../renderer';
import { clearFieldErrors, readField } from './fields';
import { describeNode, describeRoad, nodeName } from './names';
import { readPhaseInputs, renderPhaseInputs } from './phases';
import type { SelectionModel } from './selection';
import { showMessage } from './status';

/**
 * The Selection panel: the message line, the node form and the road form. It shows whatever the
 * SelectionModel holds (it subscribes) and writes the edits back to the graph. It also owns
 * deleting the selection, because the Delete buttons live in these forms.
 */
export class Inspector {
    private readonly details = byId('selection-details');
    private readonly nodeControls = byId('node-controls');
    private readonly nodeName = byId<HTMLInputElement>('node-name');
    private readonly nodeType = byId<HTMLSelectElement>('node-type');
    private readonly demandBox = byId('node-demand-container');
    private readonly phasesBox = byId('node-phases-container');
    private readonly edgeControls = byId('edge-controls');
    private readonly speedLimit = byId<HTMLInputElement>('speed-limit');
    private readonly edgeDirection = byId<HTMLSelectElement>('edge-direction');

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly selection: SelectionModel
    ) {
        selection.subscribe(() => this.render());
        this.nodeType.addEventListener('change', () => {
            this.toggleNodeFields();
            showMessage('Not applied yet: press Update Node.');
        });
        byId('btn-update-node').addEventListener('click', () => this.updateNode());
        byId('btn-update-edge').addEventListener('click', () => this.updateEdge());
        byId('btn-delete-node').addEventListener('click', () => this.deleteSelection());
        byId('btn-delete-edge').addEventListener('click', () => this.deleteSelection());
    }

    /** Says what is selected, in words ("Junction A (lights)"), on the line under "Selection". */
    private describeSelection(): void {
        const { node, edge } = this.selection;
        if (node) this.details.textContent = describeNode(node);
        else if (edge) this.details.textContent = describeRoad(edge);
        else this.details.textContent = 'Nothing selected';
    }

    /** Shows the selection: fills in and reveals the matching form, or hides both. */
    private render(): void {
        clearFieldErrors();
        const { node, edge } = this.selection;
        if (node) {
            this.describeSelection();
            this.nodeName.value = node.name;
            // A type the dropdown does not offer would leave it blank, so show "none" instead.
            const knownType = [...this.nodeType.options].some((o) => o.value === node.type);
            this.nodeType.value = knownType ? node.type : 'none';
            this.toggleNodeFields();
            this.nodeControls.classList.remove('hidden');
            this.edgeControls.classList.add('hidden');
        } else if (edge) {
            this.describeSelection();
            this.speedLimit.value = String(edge.speedLimit);
            this.edgeDirection.value = edge.pairedEdgeId ? 'two-way' : 'one-way';
            this.edgeControls.classList.remove('hidden');
            this.nodeControls.classList.add('hidden');
        } else {
            this.renderer.hoveredEdges = null;
            this.describeSelection();
            this.edgeControls.classList.add('hidden');
            this.nodeControls.classList.add('hidden');
        }
    }

    /** Shows the trip rows, the phase rows or neither, depending on the chosen node type. */
    private toggleNodeFields(): void {
        const type = this.nodeType.value;
        this.demandBox.classList.toggle('hidden', type !== 'inflow_outflow');
        if (type === 'inflow_outflow') {
            renderDemandRows(this.demandBox, this.selection.node, this.graph, this.renderer);
        }
        this.phasesBox.classList.toggle('hidden', type !== 'traffic_light');
        if (type === 'traffic_light') {
            renderPhaseInputs(this.phasesBox, this.selection.node, this.graph, this.renderer);
        }
    }

    private updateNode(): void {
        const node = this.selection.node;
        if (!node) return;
        const type = this.nodeType.value;

        // Check every number first: if any is bad, refuse the whole update and change nothing.
        let trips: ReturnType<typeof readDemandInputs> = { valid: true, trips: [] };
        let phaseChanges: ReturnType<typeof readPhaseInputs>['changes'] = [];
        let valid = true;
        if (type === 'inflow_outflow') {
            trips = readDemandInputs(this.demandBox, node);
            if (!trips.valid) valid = false;
        }
        if (type === 'traffic_light') {
            const phases = readPhaseInputs(this.phasesBox, this.graph);
            if (!phases.valid) valid = false;
            phaseChanges = phases.changes;
        }
        if (!valid) {
            showMessage('Nothing was changed. Fix the highlighted fields and try again.', 'error');
            return;
        }

        node.name = this.nodeName.value;
        // The dropdown only offers real types; the guard is for the compiler.
        if (isNodeType(type)) node.type = type;
        // A spawn/exit point sets its own trips; any other type takes the node out of every trip.
        this.graph.demand = withNodeTrips(
            this.graph.demand,
            node,
            trips.trips,
            node.type === 'inflow_outflow'
        );
        for (const [phaseEdges, seconds] of phaseChanges)
            setPhaseGreenSeconds(node, phaseEdges, seconds);

        this.describeSelection();
        showMessage(`${nodeName(node)} updated.`);
        // After the message above, so a reset notice from the engine is not overwritten.
        this.graph.notifyChanged();
        this.renderer.draw();
    }

    private updateEdge(): void {
        const edge = this.selection.edge;
        if (!edge) return;
        const newSpeed = readField(this.speedLimit, {
            label: 'Speed limit',
            ...LIMITS.speedLimit,
            unit: 'km/h',
        });
        if (newSpeed === null) {
            showMessage('Nothing was changed. Fix the highlighted field and try again.', 'error');
            return;
        }
        edge.speedLimit = newSpeed;

        const dir = this.edgeDirection.value;
        // One user action, so the listeners hear about it once, after the message below.
        this.graph.batch(() => {
            let message = `${describeRoad(edge)} updated.`;
            let kind: 'info' | 'warning' = 'info';
            if (dir === 'two-way' && !edge.pairedEdgeId) {
                // Use the road that already runs the other way, or make one. This road's shape wins.
                const reverse =
                    this.graph.addEdge(edge.endNode, edge.startNode, newSpeed) ??
                    edge.endNode.edges.find((e) => e.endNode === edge.startNode);
                if (!reverse || !this.graph.pairEdges(edge, reverse)) {
                    this.edgeDirection.value = 'one-way';
                    kind = 'warning';
                    message = `${describeRoad(edge)} updated, but it stays one-way because the road coming back could not be joined to it.`;
                }
            } else if (dir === 'one-way' && edge.pairedEdgeId) {
                // Remove the reverse road. removeEdge clears this road's pairedEdgeId.
                const paired = this.graph.edges.get(edge.pairedEdgeId);
                if (paired) this.graph.removeEdge(paired);
                edge.pairedEdgeId = null;
            }

            // Sync paired edge speed
            if (edge.pairedEdgeId) {
                const paired = this.graph.edges.get(edge.pairedEdgeId);
                if (paired) paired.speedLimit = newSpeed;
            }

            this.describeSelection();
            showMessage(message, kind);
            // Make sure a notification goes out even when only the speed changed.
            this.graph.notifyChanged();
        });
        this.renderer.draw();
    }

    /**
     * Deletes the selected node or road. Asks first when it would remove a junction that has roads
     * or a two-way road; an unconnected node or a one-way road goes without a prompt.
     * Returns true when something was deleted.
     */
    deleteSelection(): boolean {
        const { node, edge } = this.selection;
        if (!node && !edge) return false;

        // confirm() goes away once undo exists (UX-01).
        if (node) {
            const hasRoads = [...this.graph.edges.values()].some(
                (e) => e.startNode === node || e.endNode === node
            );
            if (
                hasRoads &&
                !window.confirm(
                    'Delete this node and the roads connected to it? This cannot be undone.'
                )
            )
                return false;
        } else if (
            edge &&
            edge.pairedEdgeId &&
            !window.confirm('Delete this two-way road, both directions? This cannot be undone.')
        ) {
            return false;
        }

        // Say what went before the delete, so a reset notice from the engine is not overwritten.
        showMessage(
            node
                ? `${nodeName(node)} deleted.`
                : edge?.pairedEdgeId
                  ? 'Two-way road deleted.'
                  : 'Road deleted.'
        );
        // Clear the selection first: the engine may report a reset in the status area.
        this.selection.clear();
        if (node) {
            this.graph.removeNode(node);
        } else if (edge) {
            // A two-way road goes in both directions.
            const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
            if (paired) this.graph.removeEdge(paired);
            this.graph.removeEdge(edge);
        }
        this.renderer.draw();
        return true;
    }
}
