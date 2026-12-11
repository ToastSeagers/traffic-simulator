import type { Graph, Node } from '../sim';
import { byId } from './dom';
import type { MapManager } from './map';
import type { ControlPointHit, Renderer } from './renderer';
import { describeWarnings, exportMap, importMap } from './io/mapFile';
import { clearFieldErrorOnInput } from './ui/fields';
import { HelpDialog } from './ui/help';
import { Inspector } from './ui/inspector';
import type { SelectionModel } from './ui/selection';

export class UIManager {
    graph: Graph;
    renderer: Renderer;
    mapManager: MapManager;
    /** Called after a map file has replaced the graph. Engine sets it to reset the run. */
    onGraphReplaced: () => void = () => {};
    /** Called when the user switches to Edit Mode. Engine sets it to pause the run. */
    onEnterEdit: () => void = () => {};

    /** 'edit' or 'sim' */
    mode: 'edit' | 'sim' = 'edit';
    /** 'select' or 'draw' */
    editSubMode: 'select' | 'draw' = 'select';

    /** What is selected. Shared with the renderer, which draws it. */
    selection: SelectionModel;

    draggingNode: Node | null = null;
    draggingControlPoint: ControlPointHit | null = null;
    /** The last Draw-mode click, so the second click of a double-click can be ignored. */
    lastClickPixel: { x: number; y: number } | null = null;
    lastClickTime = 0;

    // DOM Elements
    btnEditMode: HTMLButtonElement;
    btnSimMode: HTMLButtonElement;
    editTools: HTMLElement;
    simTools: HTMLElement;
    btnToolSelect: HTMLButtonElement;
    btnToolDraw: HTMLButtonElement;
    toolInstruction: HTMLElement;
    btnExport: HTMLButtonElement;
    btnImportTrigger: HTMLButtonElement;
    fileImport: HTMLInputElement;
    help: HelpDialog;
    inspector: Inspector;

    constructor(graph: Graph, renderer: Renderer, mapManager: MapManager) {
        this.graph = graph;
        this.renderer = renderer;
        this.selection = renderer.selection;
        this.mapManager = mapManager;

        // DOM Elements
        this.btnEditMode = byId<HTMLButtonElement>('btn-edit-mode');
        this.btnSimMode = byId<HTMLButtonElement>('btn-sim-mode');
        this.editTools = byId('edit-tools');
        this.simTools = byId('sim-tools');

        // Edit Sub-modes
        this.btnToolSelect = byId<HTMLButtonElement>('btn-tool-select');
        this.btnToolDraw = byId<HTMLButtonElement>('btn-tool-draw');
        this.toolInstruction = byId('tool-instruction');

        // File Actions
        this.btnExport = byId<HTMLButtonElement>('btn-export');
        this.btnImportTrigger = byId<HTMLButtonElement>('btn-import-trigger');
        this.fileImport = byId<HTMLInputElement>('file-import');

        this.inspector = new Inspector(graph, renderer, this.selection);
        this.help = new HelpDialog();

        this.initEventListeners();
        this.initMapEvents();
        // Make the starting state consistent (also turns double-click zoom off in Edit Mode).
        this.setMode('edit');
    }

    initEventListeners(): void {
        this.btnEditMode.addEventListener('click', () => this.setMode('edit'));
        this.btnSimMode.addEventListener('click', () => this.setMode('sim'));

        this.btnToolSelect.addEventListener('click', () => this.setEditSubMode('select'));
        this.btnToolDraw.addEventListener('click', () => this.setEditSubMode('draw'));

        // Save / Load
        this.btnExport.addEventListener('click', () =>
            exportMap(this.graph, this.mapManager.getView())
        );
        this.btnImportTrigger.addEventListener('click', () => this.fileImport.click());
        this.fileImport.addEventListener('change', () =>
            importMap(this.fileImport, this.graph, { onLoaded: (w) => this.afterImport(w) })
        );

        clearFieldErrorOnInput();

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (this.mode !== 'edit') return;

            if (e.key === 'Escape') {
                this.clearSelection();
                this.selection.setDrawingStart(null);
                this.renderer.draw();
                return;
            }

            // Typing, or a focused button or dropdown, must never delete the selection.
            if (
                e.target instanceof Element &&
                e.target.closest('input, select, textarea, button, [contenteditable]')
            )
                return;
            if (this.help.isOpen) return;

            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this.inspector.deleteSelection() && e.key === 'Backspace') {
                    // Old browsers treat Backspace as "back".
                    e.preventDefault();
                }
            }
        });
    }

    initMapEvents(): void {
        const map = this.mapManager.map;

        map.on('mousedown', (e) => {
            if (this.mode !== 'edit') return;
            const lat = e.latlng.lat;
            const lng = e.latlng.lng;

            if (this.editSubMode === 'select') {
                // Check if grabbing a node
                const clickedNode = this.renderer.findNodeAt(lat, lng);
                if (clickedNode) {
                    this.draggingNode = clickedNode;
                    map.dragging.disable();
                    return;
                }

                // Check if grabbing a control point
                const cp = this.renderer.findControlPointAt(lat, lng);
                if (cp) {
                    this.draggingControlPoint = cp;
                    map.dragging.disable();
                    return;
                }
            }
        });

        map.on('mousemove', (e) => {
            if (this.mode !== 'edit') return;

            // The button was released somewhere we did not hear about (outside the window, say).
            if (
                (this.draggingNode || this.draggingControlPoint) &&
                (e.originalEvent.buttons & 1) === 0
            ) {
                this.endDrag();
                return;
            }

            if (this.draggingNode) {
                this.draggingNode.lat = e.latlng.lat;
                this.draggingNode.lng = e.latlng.lng;
                this.graph.invalidateNode(this.draggingNode);
                this.renderer.draw();
            } else if (this.draggingControlPoint) {
                const { edge, index } = this.draggingControlPoint;
                edge.controlPoints[index].lat = e.latlng.lat;
                edge.controlPoints[index].lng = e.latlng.lng;
                this.graph.invalidateEdge(edge);
                // Update paired edge control points in reverse
                if (edge.pairedEdgeId) {
                    const paired = this.graph.edges.get(edge.pairedEdgeId);
                    if (paired && paired.controlPoints.length === edge.controlPoints.length) {
                        const pairedIdx = paired.controlPoints.length - 1 - index;
                        paired.controlPoints[pairedIdx].lat = e.latlng.lat;
                        paired.controlPoints[pairedIdx].lng = e.latlng.lng;
                        this.graph.invalidateEdge(paired);
                    }
                }
                this.renderer.draw();
            }
        });

        map.on('mouseup', () => this.endDrag());
        // Releasing the button over the panel, outside the page, or switching window must end the drag too.
        window.addEventListener('mouseup', () => this.endDrag());
        window.addEventListener('blur', () => this.endDrag());

        map.on('dblclick', (e) => {
            if (this.mode !== 'edit') return;

            if (this.editSubMode === 'select' && this.selection.edge) {
                const clickedEdge = this.renderer.findEdgeAt(e.latlng.lat, e.latlng.lng);
                if (
                    clickedEdge === this.selection.edge ||
                    clickedEdge?.pairedEdgeId === this.selection.edge.id
                ) {
                    const edgeToUpdate = this.selection.edge;
                    const index = this.renderer.findBestControlPointInsertion(
                        edgeToUpdate,
                        e.latlng.lat,
                        e.latlng.lng
                    );
                    edgeToUpdate.controlPoints.splice(index, 0, {
                        lat: e.latlng.lat,
                        lng: e.latlng.lng,
                    });
                    this.graph.invalidateEdge(edgeToUpdate);

                    if (edgeToUpdate.pairedEdgeId) {
                        const paired = this.graph.edges.get(edgeToUpdate.pairedEdgeId);
                        if (paired) {
                            const pairedIdx = paired.controlPoints.length - index;
                            paired.controlPoints.splice(pairedIdx, 0, {
                                lat: e.latlng.lat,
                                lng: e.latlng.lng,
                            });
                            this.graph.invalidateEdge(paired);
                        }
                    }
                    this.graph.notifyChanged();
                    this.renderer.draw();
                }
            }
        });
    }

    /** A map file has replaced the graph: start a fresh run, drop the selection, show its view. */
    afterImport(warnings: string[]): void {
        this.onGraphReplaced();
        this.clearSelection();
        this.mapManager.showView(this.graph.view, this.graph.getBounds());
        this.renderer.draw();
        const message = describeWarnings(warnings);
        if (message) this.updateSelectionUI(message);
    }

    /** Ends a node or bend-point drag, however it ended. Safe to call when nothing is being dragged. */
    endDrag(): void {
        if (!this.draggingNode && !this.draggingControlPoint) return;
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.mapManager.map.dragging.enable();
        // Once per drag, not on every mousemove.
        this.graph.notifyChanged();
    }

    setMode(mode: 'edit' | 'sim'): void {
        this.mode = mode;
        // Drop half-finished gestures and highlights so nothing stale carries across modes.
        this.selection.setDrawingStart(null);
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.renderer.hoveredEdges = null;
        this.mapManager.map.dragging.enable();
        if (mode === 'edit') {
            this.onEnterEdit();
            this.btnEditMode.classList.add('active');
            this.btnSimMode.classList.remove('active');
            this.editTools.classList.remove('hidden');
            this.simTools.classList.add('hidden');
            this.mapManager.map.doubleClickZoom.disable();
        } else {
            this.btnSimMode.classList.add('active');
            this.btnEditMode.classList.remove('active');
            this.simTools.classList.remove('hidden');
            this.editTools.classList.add('hidden');
            this.clearSelection();
            this.mapManager.map.doubleClickZoom.enable();
        }
    }

    setEditSubMode(subMode: 'select' | 'draw'): void {
        this.editSubMode = subMode;
        if (subMode === 'select') {
            this.btnToolSelect.classList.add('active');
            this.btnToolDraw.classList.remove('active');
            this.toolInstruction.innerText = 'Select nodes or roads to edit their properties.';
            this.selection.setDrawingStart(null);
        } else {
            this.btnToolDraw.classList.add('active');
            this.btnToolSelect.classList.remove('active');
            this.toolInstruction.innerText =
                'Click to place nodes. Click two nodes consecutively to connect them.';
            this.clearSelection();
        }
    }

    handleMapClick(lat: number, lng: number): void {
        if (this.mode !== 'edit') return;
        if (this.draggingNode || this.draggingControlPoint) return;

        if (this.editSubMode === 'draw' && this.isRepeatClick(lat, lng)) return;

        const clickedNode = this.renderer.findNodeAt(lat, lng);

        if (this.editSubMode === 'select') {
            if (clickedNode) {
                this.selection.selectNode(clickedNode);
            } else {
                const clickedEdge = this.renderer.findEdgeAt(lat, lng);
                if (clickedEdge) {
                    this.selection.selectEdge(clickedEdge);
                } else {
                    this.clearSelection();
                }
            }
        } else if (this.editSubMode === 'draw') {
            if (clickedNode) {
                if (this.selection.drawingStart && this.selection.drawingStart !== clickedNode) {
                    // Create road
                    this.connectNodes(this.selection.drawingStart, clickedNode);
                }
                // The renderer highlights the node the next road starts from.
                this.selection.setDrawingStart(clickedNode);
            } else {
                // Clicked empty space: Create a new node
                let newNode: Node | null = null;
                this.graph.batch(() => {
                    newNode = this.graph.addNode(lat, lng);
                    if (this.selection.drawingStart) {
                        this.connectNodes(this.selection.drawingStart, newNode);
                    }
                });
                this.selection.setDrawingStart(newNode);
            }
        }
    }

    /**
     * Draws a road from one node to another. If the opposite road already exists on its own, the
     * two are joined into one two-way road (the older road keeps its curve).
     */
    connectNodes(from: Node, to: Node): void {
        this.graph.batch(() => {
            const edge = this.graph.addEdge(from, to);
            if (!edge) return;
            const opposite = to.edges.find((e) => e.endNode === from);
            if (opposite && !opposite.pairedEdgeId) this.graph.pairEdges(opposite, edge);
        });
    }

    /**
     * True when this click is the second half of a double-click (within 5 px and 300 ms of the
     * last one), which would otherwise place two nodes on top of each other. Records the click.
     */
    isRepeatClick(lat: number, lng: number): boolean {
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

    /** Writes a message on the line under "Selection". */
    updateSelectionUI(text: string): void {
        this.inspector.setMessage(text);
    }

    clearSelection(): void {
        this.selection.clear();
    }
}
