import { isLaneCount, isNodeType, LIMITS, mergeProblem, sameMix } from '../../sim';
import type { DemandEntry, Edge, Graph, Node } from '../../sim';
import { byId } from '../dom';
import { editBans, renderBannedTurns } from './bans';
import { handleMixButton, readDemandInputs, renderDemandRows, withNodeTrips } from './demand';
import type { Renderer } from '../renderer';
import { clearFieldErrors, readSnapped } from './fields';
import { describeNode, describeRoad, nodeName } from './names';
import { editLaneArrows, renderLaneArrows } from './laneArrows';
import { editStops, renderStops } from './stopsPanel';
import { editPlan, renderPhaseInputs } from './phases';
import type { SelectionModel } from './selection';
import { shortcutText } from './shortcuts';
import { onMac } from './shortcutsDialog';
import { showMessage } from './status';

/** True when two lists of trips hold the same trips, in any order. */
function sameTrips(a: readonly DemandEntry[], b: readonly DemandEntry[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((x) =>
        b.some((y) => y.to === x.to && y.vehPerHour === x.vehPerHour && sameMix(x.mix, y.mix))
    );
}

/**
 * The Selection panel: the message line, the node form and the road form. It shows whatever the
 * SelectionModel holds (it subscribes) and writes the edits back to the graph. It also owns
 * deleting the selection, because the Delete buttons live in these forms.
 */
export class Inspector {
    /** The name of the open scenario, or null on the Base map. Deleting a road then closes it. */
    scenarioName: () => string | null = () => null;

    private readonly details = byId('selection-details');
    private readonly nodeControls = byId('node-controls');
    private readonly nodeName = byId<HTMLInputElement>('node-name');
    private readonly nodeType = byId<HTMLSelectElement>('node-type');
    private readonly demandBox = byId('node-demand-container');
    private readonly phasesBox = byId('node-phases-container');
    private readonly bansBox = byId('node-bans-container');
    private readonly mergeRow = byId('node-merge-row');
    private readonly mergeBox = byId<HTMLInputElement>('node-merge');
    private readonly mergeNote = byId('node-merge-note');
    private readonly edgeControls = byId('edge-controls');
    private readonly speedLimit = byId<HTMLInputElement>('speed-limit');
    private readonly edgeDirection = byId<HTMLSelectElement>('edge-direction');
    private readonly edgeLanes = byId<HTMLSelectElement>('edge-lanes');
    private readonly edgeLanesBack = byId<HTMLSelectElement>('edge-lanes-back');
    private readonly edgeLanesBackRow = byId('edge-lanes-back-row');
    private readonly edgeSign = byId<HTMLSelectElement>('edge-sign');
    private readonly laneDropRow = byId('edge-lane-drop-row');
    private readonly laneDrop = byId<HTMLSelectElement>('edge-lane-drop');
    private readonly edgeArrows = byId('edge-arrows');
    private readonly edgeStops = byId('edge-stops');

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly selection: SelectionModel
    ) {
        selection.subscribe(() => this.render());
        // Live apply: a value is saved when the user finishes with a field (`change`, or leaving
        // it), never on every keystroke. Each apply method does nothing when nothing differs, so
        // `change` followed by leaving the field saves once and makes one undo step.
        for (const type of ['change', 'focusout']) {
            this.nodeControls.addEventListener(type, (e) => this.onNodeFieldChange(e.target));
            this.edgeControls.addEventListener(type, (e) => this.onEdgeFieldChange(e.target));
        }
        // The plan editor has buttons as well as fields, so it also listens for clicks.
        this.phasesBox.addEventListener('click', (e) => {
            if (e.target instanceof HTMLButtonElement) this.applyPhases(e.target);
        });
        // The mix presets are buttons too: they fill the boxes, then the trip is saved.
        this.demandBox.addEventListener('click', (e) => {
            const node = this.selection.node;
            if (e.target instanceof HTMLButtonElement && node && handleMixButton(e.target)) {
                this.applyDemand(node);
            }
        });
        this.edgeArrows.addEventListener('click', (e) => {
            if (e.target instanceof HTMLButtonElement) this.applyArrows(e.target);
        });
        this.edgeStops.addEventListener('click', (e) => {
            if (e.target instanceof HTMLButtonElement) this.applyStops(e.target);
        });
        this.bansBox.addEventListener('click', (e) => {
            if (e.target instanceof HTMLButtonElement) this.applyBans(e.target);
        });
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
            this.renderLanes(edge);
            this.edgeSign.value = edge.endControl ?? 'none';
            renderStops(this.edgeStops, edge);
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
        this.renderMerge();
        // Banned turns apply at every junction except a spawn/exit point.
        this.bansBox.classList.toggle('hidden', type === 'inflow_outflow');
        if (type !== 'inflow_outflow') {
            renderBannedTurns(this.bansBox, this.selection.node, this.graph);
        }
    }

    /**
     * The merge setting (ADV-09): offered on a plain junction, or wherever it is already ticked, with
     * a note when the junction is not one where roads can join side by side.
     */
    private renderMerge(): void {
        const node = this.selection.node;
        const merge = node?.merge === true;
        this.mergeRow.classList.toggle(
            'hidden',
            !node || (this.nodeType.value !== 'none' && !merge)
        );
        this.mergeBox.checked = merge;
        const problem = node ? mergeProblem(this.graph, node) : null;
        this.mergeNote.textContent = problem ? `${problem} Until then cars give way here.` : '';
        this.mergeNote.classList.toggle('hidden', problem === null);
    }

    private applyMerge(node: Node): void {
        const merge = this.mergeBox.checked;
        if ((node.merge === true) === merge) return;
        if (merge) node.merge = true;
        else delete node.merge;
        this.commit(merge ? 'roads join side by side' : 'roads give way');
        this.renderMerge();
    }

    /** Shows "Saved: ..." with any snapped-value notes in front, then tells the map it changed. */
    private commit(what: string, notes: readonly string[] = []): void {
        // The message goes first, so a reset notice from the engine is not overwritten.
        showMessage([...notes, `Saved: ${what}.`].join(' '));
        this.graph.notifyChanged();
        this.renderer.draw();
    }

    /** Sends a finished edit in the node form to the right apply method. */
    private onNodeFieldChange(target: EventTarget | null): void {
        if (!(target instanceof HTMLElement) || !this.selection.node) return;
        if (target === this.nodeName) this.applyName(this.selection.node);
        else if (target === this.nodeType) this.applyType(this.selection.node);
        else if (target === this.mergeBox) this.applyMerge(this.selection.node);
        else if (this.demandBox.contains(target)) this.applyDemand(this.selection.node);
        else if (this.phasesBox.contains(target) && !(target instanceof HTMLButtonElement))
            this.applyPhases(target);
        else if (this.bansBox.contains(target) && !(target instanceof HTMLButtonElement))
            this.applyBans(target);
    }

    private applyName(node: Node): void {
        if (node.name === this.nodeName.value) return;
        node.name = this.nodeName.value;
        this.describeSelection();
        this.commit('name');
    }

    private applyType(node: Node): void {
        const type = this.nodeType.value;
        // The dropdown only offers real types; the guard is for the compiler.
        if (!isNodeType(type) || node.type === type) return;
        node.type = type;
        // A spawn/exit point keeps its own trips; any other type takes the node out of every trip.
        this.graph.demand = withNodeTrips(
            this.graph.demand,
            node,
            this.graph.demand.filter((d) => d.from === node.id),
            type === 'inflow_outflow'
        );
        this.toggleNodeFields();
        this.describeSelection();
        this.commit(describeNode(node));
    }

    private applyDemand(node: Node): void {
        if (node.type !== 'inflow_outflow') return;
        const trips = readDemandInputs(this.demandBox, node);
        if (!trips.valid) {
            showMessage('Not saved. Fix the highlighted field.', 'error');
            return;
        }
        const before = this.graph.demand.filter((d) => d.from === node.id);
        if (sameTrips(before, trips.trips)) {
            if (trips.notes.length > 0) showMessage(trips.notes.join(' '));
            return;
        }
        this.graph.demand = withNodeTrips(this.graph.demand, node, trips.trips, true);
        this.commit('trips', trips.notes);
    }

    /** One control of the light plan editor changed or was clicked (CORE-10). */
    private applyPhases(target: HTMLElement): void {
        const node = this.selection.node;
        if (!node || node.type !== 'traffic_light' || !this.phasesBox.contains(target)) return;
        const edit = editPlan(node, this.graph, target);
        if (edit === null) {
            if (target.dataset.action === 'toggle-lane') {
                showMessage('Keep at least one lane with green for each movement.', 'error');
            } else if (target instanceof HTMLInputElement && target.getAttribute('aria-invalid')) {
                showMessage('Not saved. Fix the highlighted field.', 'error');
            } else if (
                target instanceof HTMLSelectElement &&
                (target.dataset.action === 'add-movement' ||
                    target.dataset.action === 'move-movement')
            ) {
                target.value = '';
            }
            return;
        }
        node.signalPlan = edit.plan ?? undefined;
        this.commit(edit.what, edit.notes);
        // The blocks were built from the old plan: build them again from the new one.
        renderPhaseInputs(this.phasesBox, node, this.graph, this.renderer);
        if (target.dataset.action === 'toggle-lane') {
            // Keep the keyboard where it was: the buttons were just built again.
            for (const b of this.phasesBox.querySelectorAll<HTMLElement>('.plan-lane-btn')) {
                const d = b.dataset;
                if (
                    d.phase === target.dataset.phase &&
                    d.movement === target.dataset.movement &&
                    d.lane === target.dataset.lane
                ) {
                    b.focus();
                }
            }
        }
    }

    /** A click on "Allow" or a choice in "Ban a turn" (OSM-09). */
    private applyBans(target: HTMLElement): void {
        const node = this.selection.node;
        if (!node || !this.bansBox.contains(target)) return;
        const edit = editBans(node, this.graph, target);
        if (edit === null) return;
        this.commit(edit.what);
        // The list was built from the old bans: build it again, and the plan editor with it, because
        // a banned turn is no longer offered there.
        this.toggleNodeFields();
    }

    /** Sends a finished edit in the road form to the right apply method. */
    private onEdgeFieldChange(target: EventTarget | null): void {
        const edge = this.selection.edge;
        if (!edge) return;
        if (target instanceof HTMLElement && this.edgeStops.contains(target)) {
            if (!(target instanceof HTMLButtonElement)) this.applyStops(target);
        } else if (target === this.speedLimit) this.applySpeed(edge);
        else if (target === this.edgeDirection) this.applyDirection(edge);
        else if (target === this.edgeLanes) this.applyLanes(edge, this.edgeLanes);
        else if (target === this.edgeSign) this.applySign(edge);
        else if (target === this.laneDrop) this.applyLaneDrop(edge);
        else if (target === this.edgeLanesBack) {
            const back = this.reverseOf(edge);
            if (back) this.applyLanes(back, this.edgeLanesBack);
        }
    }

    /** The road coming back along a two-way road, or undefined for a one-way road. */
    private reverseOf(edge: Edge): Edge | undefined {
        return edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : undefined;
    }

    /** Shows the lane counts of the selected direction and, on a two-way road, the other one (ADV-01). */
    private renderLanes(edge: Edge): void {
        this.edgeLanes.value = String(edge.laneCount);
        const back = this.reverseOf(edge);
        this.edgeLanesBackRow.classList.toggle('hidden', back === undefined);
        if (back) this.edgeLanesBack.value = String(back.laneCount);
        this.renderArrows(edge);
        this.renderLaneDrop(edge);
    }

    /** "Where a lane ends" (ADV-09): only a road of two or more lanes can drop one. */
    private renderLaneDrop(edge: Edge): void {
        this.laneDropRow.classList.toggle(
            'hidden',
            edge.laneCount < 2 && edge.laneDrop === undefined
        );
        this.laneDrop.value = edge.laneDrop ?? 'centre';
    }

    private applyLaneDrop(edge: Edge): void {
        const kerb = this.laneDrop.value === 'kerb';
        if ((edge.laneDrop === 'kerb') === kerb) return;
        if (kerb) edge.laneDrop = 'kerb';
        else delete edge.laneDrop;
        this.commit(kerb ? 'a lane ends on the kerb side' : 'a lane ends on the centre side');
    }

    /** Fills the arrow picker for the selected direction (ADV-03). */
    private renderArrows(edge: Edge): void {
        renderLaneArrows(this.edgeArrows, edge);
        this.edgeArrows.classList.toggle('hidden', edge.laneCount < 2);
    }

    /** A field changed or Delete was pressed in the list of stops on the road (ADV-05). One undo step. */
    private applyStops(target: HTMLElement): void {
        const edge = this.selection.edge;
        if (!edge) return;
        const edit = editStops(edge, target);
        if (edit === null) return;
        if ('refused' in edit) {
            showMessage(edit.refused, 'error');
            return;
        }
        this.commit(edit.what);
        renderStops(this.edgeStops, edge);
    }

    /** A click in the arrow picker. One undo step. */
    private applyArrows(target: HTMLButtonElement): void {
        const edge = this.selection.edge;
        if (!edge) return;
        const edit = editLaneArrows(edge, target);
        if (edit === null) return;
        if ('refused' in edit) {
            showMessage(edit.refused, 'error');
            return;
        }
        this.commit(edit.what);
        this.renderArrows(edge);
    }

    /** A lane count chosen for one direction of the road (ADV-01). One undo step. */
    private applyLanes(edge: Edge, field: HTMLSelectElement): void {
        const count = Number(field.value);
        if (!isLaneCount(count) || count === edge.laneCount) return;
        edge.laneCount = count;
        // Arrows painted for lanes the road no longer has are dropped.
        if (edge.laneArrows) {
            const kept = edge.laneArrows.slice(0, count);
            if (kept.some((a) => a !== null) && count > 1) edge.laneArrows = kept;
            else delete edge.laneArrows;
        }
        this.commit(count === 1 ? '1 lane' : `${count} lanes`);
        this.renderArrows(edge);
        if (edge === this.selection.edge) this.renderLaneDrop(edge);
    }

    /** A sign chosen for the end of this direction of the road (CORE-17). One undo step. */
    private applySign(edge: Edge): void {
        const value = this.edgeSign.value;
        const sign = value === 'stop' || value === 'give_way' ? value : undefined;
        if (sign === edge.endControl) return;
        if (sign === undefined) delete edge.endControl;
        else edge.endControl = sign;
        this.commit(
            sign === 'stop' ? 'stop sign' : sign === 'give_way' ? 'give way sign' : 'no sign'
        );
    }

    private applySpeed(edge: Edge): void {
        const read = readSnapped(this.speedLimit, {
            label: 'Speed limit',
            ...LIMITS.speedLimit,
            unit: 'km/h',
        });
        if (read === null) {
            showMessage('Not saved. Fix the highlighted field.', 'error');
            return;
        }
        if (read.value === edge.speedLimit) {
            if (read.note) showMessage(read.note);
            return;
        }
        edge.speedLimit = read.value;
        // A two-way road has the same limit both ways.
        const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : undefined;
        if (paired) paired.speedLimit = read.value;
        // The value no longer comes from OpenStreetMap (an imported road keeps its other details).
        delete edge.speedSource;
        if (paired) delete paired.speedSource;
        this.commit('speed limit', read.note ? [read.note] : []);
    }

    private applyDirection(edge: Edge): void {
        const dir = this.edgeDirection.value;
        if ((dir === 'two-way') === (edge.pairedEdgeId !== null)) return;
        let message = `Saved: ${describeRoad(edge)}.`;
        let kind: 'info' | 'warning' = 'info';
        // One user action, so the listeners hear about it once, after the message below.
        this.graph.batch(() => {
            if (dir === 'two-way') {
                // Use the road that already runs the other way, or make one. This road's shape wins.
                const reverse =
                    this.graph.addEdge(edge.endNode, edge.startNode, edge.speedLimit) ??
                    edge.endNode.edges.find((e) => e.endNode === edge.startNode);
                if (!reverse || !this.graph.pairEdges(edge, reverse)) {
                    this.edgeDirection.value = 'one-way';
                    kind = 'warning';
                    message = `${describeRoad(edge)} stays one-way because the road coming back could not be joined to it.`;
                }
            } else {
                // Remove the reverse road. removeEdge clears this road's pairedEdgeId.
                const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
                if (paired) this.graph.removeEdge(paired);
                edge.pairedEdgeId = null;
            }
            this.describeSelection();
            this.renderLanes(edge);
            showMessage(message, kind);
            this.graph.notifyChanged();
        });
        this.renderer.draw();
    }

    /**
     * Deletes the selected node or road, and the roads joined to it. There is no prompt: the delete
     * is one undo step, and the message says how to get it back.
     * Returns true when something was deleted.
     */
    deleteSelection(): boolean {
        const { node, edge } = this.selection;
        if (!node && !edge) return false;

        // Say what went before the delete, so a reset notice from the engine is not overwritten.
        const scenario = this.scenarioName();
        const what = node
            ? `${nodeName(node)} deleted.`
            : scenario !== null
              ? `${edge?.pairedEdgeId ? 'Two-way road' : 'Road'} closed in "${scenario}". Reopen it from the list under Scenario.`
              : edge?.pairedEdgeId
                ? 'Two-way road deleted.'
                : 'Road deleted.';
        showMessage(`${what} Undo (${shortcutText('undo', onMac())}).`);
        // Clear the selection first: the engine may report a reset in the status area.
        this.selection.clear();
        // One user action, so one undo step even for a two-way road.
        this.graph.batch(() => {
            if (node) {
                this.graph.removeNode(node);
            } else if (edge) {
                // A two-way road goes in both directions.
                const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
                if (paired) this.graph.removeEdge(paired);
                this.graph.removeEdge(edge);
            }
        });
        this.renderer.draw();
        return true;
    }
}
