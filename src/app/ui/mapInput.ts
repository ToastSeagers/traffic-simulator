import type { Edge, Graph, LatLng, Node } from '../../sim';
import { controlSegmentMidpoint, distanceAlongEdge } from '../../sim';
import type { MapManager } from '../map';
import type { ControlPointHit, Renderer } from '../renderer';
import { pairedBendIndex } from './curveGeometry';
import type { DrawTarget } from './drawSnap';
import { describeRoad, nodeName } from './names';
import type { SelectionModel } from './selection';
import { showMessage } from './status';
import { addStop } from './stopsPanel';

/** A double-click this soon after a "+" handle made a point is the same gesture, not a removal. */
const HANDLE_DOUBLE_CLICK_MS = 500;

/** The editor's current mode and tool. UIManager changes it; the map input only reads it. */
export interface EditorState {
    mode: 'edit' | 'sim';
    editSubMode: 'select' | 'draw' | 'stop';
    /**
     * True on a phone until "Edit anyway" is pressed (UX-05): roads cannot be drawn, nodes and
     * bend points cannot be dragged. Selecting and changing values in the panel still work.
     */
    locked?: boolean;
}

/**
 * Everything the pointer does on the map in Edit Mode: select, drag nodes and bend points,
 * add a bend point with a double-click, and draw roads. Hit tests come from the renderer.
 */
export class MapInput {
    private draggingNode: Node | null = null;
    private draggingControlPoint: ControlPointHit | null = null;
    /** The pointer that holds the drag (a finger, a pen or the mouse), so another one cannot move it. */
    private dragPointerId: number | null = null;
    /** Whether the drag changed anything: a plain tap on a junction is a click, not an edit. */
    private dragChanged = false;
    /** Pointers now down on the map. A second one (a pinch) ends a drag. */
    private readonly pointersDown = new Set<number>();
    /** The last Draw-mode click, so the second click of a double-click can be ignored. */
    private lastClickPixel: { x: number; y: number } | null = null;
    private lastClickTime = 0;
    /** When a "+" handle last made a bend point. */
    private lastHandleInsert = -Infinity;
    /** Where the pointer last was over the map, for the Draw Road preview. */
    private lastPointer: LatLng | null = null;
    /**
     * The junction a click on a road just made, while no road has left it yet. The next click
     * joins the same undo step, so the split and the side road undo together.
     */
    private splitStart: Node | null = null;

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly mapManager: MapManager,
        private readonly selection: SelectionModel,
        private readonly state: EditorState,
        /** Runs an edit as part of the latest undo step (GraphHistory.amendLastStep). */
        private readonly amendLastStep: (edit: () => void) => void = (edit) => edit()
    ) {
        this.bindMapEvents();
    }

    /** Escape: drop the selection and any half-drawn road, then redraw. */
    dismiss(): void {
        this.selection.clear();
        this.finishRoad();
        this.renderer.draw();
    }

    /**
     * Ends the road being drawn (Enter, Esc or a double-click), so the next click starts a new
     * one. Returns true when there was a road to end.
     */
    finishRoad(): boolean {
        const drawing = this.selection.drawingStart !== null;
        this.selection.setDrawingStart(null);
        this.splitStart = null;
        this.refreshPreview();
        return drawing;
    }

    /** Drops half-finished gestures (a road being drawn, a drag) when the mode changes. */
    abortGestures(): void {
        this.selection.setDrawingStart(null);
        this.splitStart = null;
        this.lastPointer = null;
        this.renderer.setDrawPreview(null);
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.dragPointerId = null;
        this.dragChanged = false;
        this.mapManager.map.getContainer().style.touchAction = '';
        this.mapManager.map.dragging.enable();
    }

    /** A click on the map (not a drag): select, or place nodes and roads, depending on the tool. */
    handleClick(lat: number, lng: number): void {
        if (this.state.mode !== 'edit') return;
        if (this.draggingNode || this.draggingControlPoint) return;
        if (this.state.locked && this.state.editSubMode !== 'select') return;
        if (this.state.editSubMode === 'draw' && this.isRepeatClick(lat, lng)) return;

        if (this.state.editSubMode === 'select') {
            this.selectAt(this.renderer.findNodeAt(lat, lng), lat, lng);
        } else if (this.state.editSubMode === 'stop') {
            this.stopAt(lat, lng);
        } else {
            this.lastPointer = { lat, lng };
            this.drawAt(this.renderer.pickDrawTarget(lat, lng), lat, lng);
            this.refreshPreview();
        }
    }

    /** One click in the Add stop tool: puts a taxi stop on the road under the pointer (ADV-05). One undo step. */
    private stopAt(lat: number, lng: number): void {
        const edge = this.renderer.findEdgeAt(lat, lng);
        if (!edge) {
            showMessage('Click on a road to put a stop on it.');
            return;
        }
        const edit = addStop(edge, distanceAlongEdge(edge, lat, lng));
        if (edit === null) return;
        if ('refused' in edit) {
            showMessage(edit.refused, 'error');
            return;
        }
        this.graph.notifyChanged();
        this.selection.selectEdge(edge);
        showMessage(
            `Saved: ${edit.what}. Change it in the panel, or click the road again for another.`
        );
        this.renderer.draw();
    }

    private selectAt(clickedNode: Node | null, lat: number, lng: number): void {
        if (clickedNode) {
            this.selection.selectNode(clickedNode);
            return;
        }
        // A bend point of the selected road: select it, so Delete or Remove point can act on it.
        const bend = this.renderer.findControlPointAt(lat, lng);
        if (bend) {
            this.selection.selectBendPoint(bend.edge, bend.index);
            return;
        }
        const clickedEdge = this.renderer.findEdgeAt(lat, lng);
        if (clickedEdge) this.selection.selectEdge(clickedEdge);
        else this.selection.clear();
    }

    /**
     * One click in the Draw Road tool. On a junction it starts or ends a road there (no second
     * junction on top of it); on a road it splits the road with a new junction and carries on
     * from there; on open ground it places a new junction joined to the road being drawn.
     */
    private drawAt(target: DrawTarget<Node, Edge>, lat: number, lng: number): void {
        const start = this.selection.drawingStart;
        // The click after a split joins the split's undo step (unless the map changed under it).
        const joinsSplit =
            start !== null && start === this.splitStart && this.graph.nodes.get(start.id) === start;
        const run = (edit: () => void): void => (joinsSplit ? this.amendLastStep(edit) : edit());
        this.splitStart = null;

        if (target.kind === 'node') {
            if (start === target.node) {
                showMessage(
                    `${nodeName(start)} is where this road starts. Click somewhere else to carry on.`
                );
                return;
            }
            if (start) run(() => this.connectOrSay(start, target.node));
            // The renderer highlights the node the next road starts from.
            this.selection.setDrawingStart(target.node);
            return;
        }

        let node: Node | null = null;
        run(() => {
            this.graph.batch(() => {
                node =
                    target.kind === 'road'
                        ? this.graph.splitEdge(target.edge, lat, lng)
                        : this.graph.addNode(lat, lng);
                if (start) this.connectNodes(start, node);
            });
        });
        this.selection.setDrawingStart(node);
        // A split on its own is a step; the road drawn from it next joins that step.
        if (target.kind === 'road' && !start) this.splitStart = node;
    }

    /** Draws a road, and says so when one already runs that way. */
    private connectOrSay(from: Node, to: Node): void {
        if (!this.connectNodes(from, to)) {
            const existing = from.edges.find((e) => e.endNode === to);
            showMessage(
                existing
                    ? `${describeRoad(existing)} already exists.`
                    : 'That road could not be drawn.'
            );
        }
    }

    /**
     * Draws a road from one node to another. If the opposite road already exists on its own, the
     * two are joined into one two-way road (the older road keeps its curve). Returns false when a
     * road already runs that way.
     */
    private connectNodes(from: Node, to: Node): boolean {
        let drawn = false;
        this.graph.batch(() => {
            const edge = this.graph.addEdge(from, to);
            if (!edge) return;
            drawn = true;
            const opposite = to.edges.find((e) => e.endNode === from);
            if (opposite && !opposite.pairedEdgeId) this.graph.pairEdges(opposite, edge);
        });
        return drawn;
    }

    /** Redraws the dashed line and the ring for what a click at the pointer would hit. */
    private refreshPreview(): void {
        const pointer = this.lastPointer;
        if (!pointer || this.state.mode !== 'edit' || this.state.editSubMode !== 'draw') {
            this.renderer.setDrawPreview(null);
            return;
        }
        this.renderer.setDrawPreview({
            from: this.selection.drawingStart,
            cursor: pointer,
            target: this.renderer.pickDrawTarget(pointer.lat, pointer.lng),
        });
    }

    /**
     * True when this click is the second half of a double-click (within 5 px and 300 ms of the
     * last one), which would otherwise place two nodes on top of each other. Records the click.
     */
    private isRepeatClick(lat: number, lng: number): boolean {
        const pixel = this.mapManager.latLngToPixel(lat, lng);
        const now = performance.now();
        const last = this.lastClickPixel;
        const repeat =
            last !== null &&
            now - this.lastClickTime < 300 &&
            Math.hypot(pixel.x - last.x, pixel.y - last.y) <= 5;
        this.lastClickPixel = pixel;
        this.lastClickTime = now;
        return repeat;
    }

    private bindMapEvents(): void {
        const map = this.mapManager.map;
        const container = map.getContainer();

        // Pointer Events cover the mouse, a finger and a pen alike. The listener on the map's
        // container runs in the capture phase, so it sees a press before Leaflet's own handlers.
        container.addEventListener('pointerdown', (e) => this.onPointerDown(e), true);
        container.addEventListener('pointermove', (e) => this.onPointerMove(e));
        const release = (e: PointerEvent): void => {
            this.pointersDown.delete(e.pointerId);
            if (e.pointerId === this.dragPointerId) this.endDrag();
        };
        container.addEventListener('pointerup', release);
        container.addEventListener('pointercancel', release);
        container.addEventListener('lostpointercapture', release);
        // A press let go over the panel or outside the page does not reach the container.
        window.addEventListener('pointerup', (e) => this.pointersDown.delete(e.pointerId));
        window.addEventListener('pointercancel', (e) => this.pointersDown.delete(e.pointerId));
        window.addEventListener('blur', () => {
            this.pointersDown.clear();
            this.endDrag();
        });

        // The Draw Road preview follows the mouse; on a touch screen it follows the last tap.
        map.on('mousemove', (e) => {
            if (this.state.mode !== 'edit' || this.state.editSubMode !== 'draw') return;
            this.lastPointer = { lat: e.latlng.lat, lng: e.latlng.lng };
            this.refreshPreview();
        });
        map.on('mouseout', () => {
            this.lastPointer = null;
            this.refreshPreview();
        });

        map.on('dblclick', (e) => {
            if (this.state.mode !== 'edit') return;
            // Double-click while drawing ends the road. (Its first click already placed the point.)
            if (this.state.editSubMode === 'draw') {
                if (this.finishRoad()) showMessage('Road finished. Click to start another.');
                return;
            }
            if (this.state.locked) return;
            const bend = this.renderer.findControlPointAt(e.latlng.lat, e.latlng.lng);
            if (bend) {
                if (performance.now() - this.lastHandleInsert > HANDLE_DOUBLE_CLICK_MS) {
                    this.removeBendPoint(bend.edge, bend.index);
                }
                return;
            }
            this.addBendPoint(e.latlng);
        });
    }

    private onPointerDown(e: PointerEvent): void {
        this.pointersDown.add(e.pointerId);
        // A second finger is a pinch: let the map zoom and leave the junction where it is.
        if (this.pointersDown.size > 1) {
            this.endDrag();
            return;
        }
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (this.state.mode !== 'edit' || this.state.editSubMode !== 'select') return;
        if (this.state.locked) return;
        // The zoom buttons and other map controls are not the map.
        if ((e.target as Element | null)?.closest?.('.leaflet-control')) return;

        const map = this.mapManager.map;
        const { lat, lng } = map.mouseEventToLatLng(e);
        // Grab a node first, then a bend point of the selected road.
        const node = this.renderer.findNodeAt(lat, lng);
        const bend = node ? null : this.renderer.findControlPointAt(lat, lng);
        // Then a "+" handle: it adds a bend point there and drags it.
        const handle = node || bend ? null : this.renderer.findMidpointHandleAt(lat, lng);
        this.dragChanged = false;
        if (node) this.draggingNode = node;
        else if (bend) {
            this.draggingControlPoint = bend;
            this.selection.selectBendPoint(bend.edge, bend.index);
        } else if (handle) {
            this.draggingControlPoint = this.insertAtHandle(handle.edge, handle.index);
            this.dragChanged = true;
        } else return;

        // This press belongs to the drag: Leaflet must not pan the map under the finger.
        e.stopPropagation();
        this.dragPointerId = e.pointerId;
        const container = map.getContainer();
        container.style.touchAction = 'none';
        try {
            container.setPointerCapture(e.pointerId);
        } catch {
            // The pointer is already gone; the release handlers end the drag.
        }
        map.dragging.disable();
    }

    private onPointerMove(e: PointerEvent): void {
        if (e.pointerId !== this.dragPointerId) return;
        if (this.state.mode !== 'edit') return;
        // The button was released somewhere we did not hear about (outside the window, say).
        if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
            this.endDrag();
            return;
        }
        const at = this.mapManager.map.mouseEventToLatLng(e);
        if (this.draggingNode) {
            this.draggingNode.lat = at.lat;
            this.draggingNode.lng = at.lng;
            this.graph.invalidateNode(this.draggingNode);
        } else if (this.draggingControlPoint) {
            this.moveBendPoint(this.draggingControlPoint, at);
        } else return;
        this.dragChanged = true;
        this.renderer.draw();
    }

    /** Moves a bend point, and the matching one on the road coming back (they mirror each other). */
    private moveBendPoint({ edge, index }: ControlPointHit, to: LatLng): void {
        edge.controlPoints[index].lat = to.lat;
        edge.controlPoints[index].lng = to.lng;
        this.graph.invalidateEdge(edge);
        if (!edge.pairedEdgeId) return;
        const paired = this.graph.edges.get(edge.pairedEdgeId);
        if (paired && paired.controlPoints.length === edge.controlPoints.length) {
            const pairedIdx = pairedBendIndex(paired.controlPoints.length, index);
            paired.controlPoints[pairedIdx].lat = to.lat;
            paired.controlPoints[pairedIdx].lng = to.lng;
            this.graph.invalidateEdge(paired);
        }
    }

    /** Double-clicking the selected road adds a bend point there (and on the road coming back). */
    private addBendPoint(at: LatLng): void {
        const selected: Edge | null = this.selection.edge;
        if (this.state.editSubMode !== 'select' || !selected) return;
        const clicked = this.renderer.findEdgeAt(at.lat, at.lng);
        if (clicked !== selected && clicked?.pairedEdgeId !== selected.id) return;

        const index = this.renderer.findBestControlPointInsertion(selected, at.lat, at.lng);
        this.insertBendPoint(selected, index, at);
        this.selection.selectBendPoint(selected, index);
        this.graph.notifyChanged();
        this.renderer.draw();
    }

    /**
     * Puts a bend point into a road at splice index `index`, and the matching one into the road
     * coming back. Does not notify: the caller does, once, so the whole gesture is one undo step.
     */
    private insertBendPoint(edge: Edge, index: number, at: LatLng): void {
        // The road coming back lists the same points in reverse, so its index is mirrored.
        const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
        const pairedIdx = paired ? paired.controlPoints.length - index : 0;
        edge.controlPoints.splice(index, 0, { lat: at.lat, lng: at.lng });
        this.graph.invalidateEdge(edge);
        if (paired) {
            paired.controlPoints.splice(pairedIdx, 0, { lat: at.lat, lng: at.lng });
            this.graph.invalidateEdge(paired);
        }
    }

    /** Presses a "+" handle: adds a bend point halfway along that segment, ready to be dragged. */
    private insertAtHandle(edge: Edge, segment: number): ControlPointHit {
        // On the drawn curve, so the road does not jump when the new point is picked up.
        this.insertBendPoint(edge, segment, controlSegmentMidpoint(edge, segment));
        this.lastHandleInsert = performance.now();
        this.selection.selectBendPoint(edge, segment);
        return { edge, index: segment };
    }

    /** Removes the bend point (and the matching one on the road coming back). One undo step. */
    private removeBendPoint(edge: Edge, index: number): void {
        const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
        const pairedIdx = paired ? pairedBendIndex(paired.controlPoints.length, index) : -1;
        const mirrored =
            paired !== null &&
            paired !== undefined &&
            paired.controlPoints.length === edge.controlPoints.length;
        edge.controlPoints.splice(index, 1);
        this.graph.invalidateEdge(edge);
        if (paired && mirrored) {
            paired.controlPoints.splice(pairedIdx, 1);
            this.graph.invalidateEdge(paired);
        }
        this.selection.selectBendPoint(edge, null);
        this.graph.notifyChanged();
        this.renderer.draw();
    }

    /**
     * The "Add curve point" button: puts a bend point on the middle of the longest stretch of the
     * selected road (and the matching one on the road coming back) and selects it, so it can be
     * dragged next. The touch-screen way of the double-click. One undo step.
     */
    addCurvePointToSelectedRoad(): boolean {
        const edge = this.selection.edge;
        if (!edge) {
            showMessage('Select a road first, then add a curve point to it.');
            return false;
        }
        const index = longestStretch(edge);
        this.insertBendPoint(edge, index, controlSegmentMidpoint(edge, index));
        this.selection.selectBendPoint(edge, index);
        this.graph.notifyChanged();
        this.renderer.draw();
        showMessage('Curve point added. Drag the blue dot to bend the road.');
        return true;
    }

    /** Removes the selected bend point. Returns false (and says why) when none is selected. */
    removeSelectedBendPoint(): boolean {
        const edge = this.selection.edge;
        const index = this.selection.bendPoint;
        if (!edge || index === null || index >= edge.controlPoints.length) {
            showMessage(
                'Select a bend point first: click one of the blue dots on a selected road.'
            );
            return false;
        }
        this.removeBendPoint(edge, index);
        return true;
    }

    /** Ends a node or bend-point drag, however it ended. Safe to call when nothing is being dragged. */
    private endDrag(): void {
        if (!this.draggingNode && !this.draggingControlPoint) return;
        const changed = this.dragChanged;
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.dragPointerId = null;
        this.dragChanged = false;
        this.mapManager.map.getContainer().style.touchAction = '';
        this.mapManager.map.dragging.enable();
        // Once per drag, not on every move; a tap that moved nothing changed nothing.
        if (changed) this.graph.notifyChanged();
    }
}

/**
 * The stretch of a road between two neighbouring bend points (or an end) that is longest, as a
 * splice index into `controlPoints`. Straight-line distances are plenty to pick between them.
 */
export function longestStretch(edge: Edge): number {
    const ends = [edge.startNode, ...edge.controlPoints, edge.endNode];
    const cosLat = Math.cos((edge.startNode.lat * Math.PI) / 180);
    let best = 0;
    let bestLength = -1;
    for (let i = 0; i + 1 < ends.length; i++) {
        const length = Math.hypot(
            ends[i + 1].lat - ends[i].lat,
            (ends[i + 1].lng - ends[i].lng) * cosLat
        );
        if (length > bestLength) {
            bestLength = length;
            best = i;
        }
    }
    return best;
}
