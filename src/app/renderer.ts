import { byId } from './dom';
import type { Edge, Graph, LatLng, Node, PhysicsEngine, TrafficLightSystem, Vehicle } from '../sim';
import type { MapManager } from './map';
import { SelectionModel } from './ui/selection';
import { backingStoreSize, DrawScheduler } from './canvasSize';
import {
    handleAt,
    midpointHandles,
    nearestSegmentIndex,
    pointToSegmentDistance,
} from './ui/curveGeometry';
import { MIN_NODE_GAP_PX, pickDrawTarget } from './ui/drawSnap';
import type { DrawTarget } from './ui/drawSnap';

/** A bend point of a road, found under the pointer. */
export interface ControlPointHit {
    edge: Edge;
    index: number;
}

/** What the Draw Road tool shows under the pointer: the dashed line and what a click would hit. */
export interface DrawPreview {
    /** The node the road being drawn starts from, or null before the first click. */
    from: Node | null;
    cursor: LatLng;
    target: DrawTarget<Node, Edge>;
}

interface Pixel {
    x: number;
    y: number;
}

/** A "+" handle on the selected road: dragging it adds a bend point at splice index `index`. */
export interface MidpointHit {
    edge: Edge;
    index: number;
}

/** Extra reach for fingers: bend points and handles are easier to hit on a touch screen. */
const HIT_SLOP_PX = 5;
const COARSE_HIT_RADIUS_PX = 22;

export class Renderer {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    mapManager: MapManager;
    graph: Graph;
    physics: PhysicsEngine;
    trafficLights: TrafficLightSystem;

    /** What the editor has selected. The renderer only reads it. */
    selection: SelectionModel;
    hoveredEdges: Edge[] | null = null;
    /** The Draw Road preview, or null when the tool is not in use. Set through setDrawPreview. */
    drawPreview: DrawPreview | null = null;

    // Colors
    NODE_RADIUS = 8;
    NODE_COLOR = '#ffffff';
    NODE_SELECTED_COLOR = '#ffeb3b'; // Yellow

    EDGE_WIDTH = 4;
    EDGE_COLOR = '#888888';
    EDGE_SELECTED_COLOR = '#ffeb3b'; // Yellow

    CP_RADIUS = 5;
    CP_COLOR = '#03a9f4'; // Blue
    CP_SELECTED_RADIUS = 8;
    HANDLE_RADIUS = 4;

    /** Canvas size in CSS pixels. All drawing is in these units. */
    private cssWidth = 0;
    private cssHeight = 0;
    private dpr = 1;
    private readonly scheduler: DrawScheduler;
    private stopWatchingDpr: (() => void) | null = null;
    /** How many times the canvas has been drawn. Handy for checking the app is idle. */
    drawCount = 0;

    constructor(
        canvasId: string,
        mapManager: MapManager,
        graph: Graph,
        physics: PhysicsEngine,
        trafficLights: TrafficLightSystem,
        selection: SelectionModel = new SelectionModel()
    ) {
        this.selection = selection;
        this.canvas = byId<HTMLCanvasElement>(canvasId);
        const ctx = this.canvas.getContext('2d');
        if (!ctx) throw new Error('This browser cannot draw on a canvas.');
        this.ctx = ctx;
        this.mapManager = mapManager;
        this.graph = graph;
        this.physics = physics;
        this.trafficLights = trafficLights;

        this.scheduler = new DrawScheduler(
            (cb) => requestAnimationFrame(cb),
            () => this.drawNow()
        );

        // Redraw when the selection or the map changes, so no polling is needed.
        this.selection.subscribe(() => this.requestDraw());
        this.graph.onChange(() => this.requestDraw());

        this.resize();
        // The container changes size with the window and with the panel width.
        const parent = this.canvas.parentElement;
        if (parent && typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(() => {
                this.mapManager.invalidateSize();
                this.resize();
            }).observe(parent);
        } else {
            window.addEventListener('resize', () => this.resize());
        }
        this.watchDpr();
    }

    /** Re-sizes the canvas when the pixel ratio changes, for example on another monitor or zoom. */
    private watchDpr(): void {
        if (typeof window.matchMedia !== 'function') return;
        this.stopWatchingDpr?.();
        const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        const onChange = (): void => {
            this.resize();
            this.watchDpr();
        };
        query.addEventListener('change', onChange, { once: true });
        this.stopWatchingDpr = () => query.removeEventListener('change', onChange);
    }

    /** Matches the pixel buffer to the container and the screen's pixel ratio, then redraws. */
    resize(): void {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const size = backingStoreSize(
            parent.clientWidth,
            parent.clientHeight,
            window.devicePixelRatio || 1
        );
        this.cssWidth = parent.clientWidth;
        this.cssHeight = parent.clientHeight;
        this.dpr = size.dpr;
        // Setting width or height clears the canvas, so only do it when the size changed.
        if (this.canvas.width !== size.width) this.canvas.width = size.width;
        if (this.canvas.height !== size.height) this.canvas.height = size.height;
        this.canvas.style.width = `${this.cssWidth}px`;
        this.canvas.style.height = `${this.cssHeight}px`;
        this.requestDraw();
    }

    /** Asks for a draw on the next frame. Many calls in one frame give one draw. */
    requestDraw(): void {
        this.scheduler.request();
    }

    /** Same as requestDraw. Kept so existing callers need no change. */
    draw(): void {
        this.requestDraw();
    }

    /** Draws now. Used by the run loop, which draws every frame while the simulation runs. */
    drawNow(): void {
        this.scheduler.drawn();
        this.drawCount++;
        // CSS pixels from here on; the transform maps them onto the sharper pixel buffer.
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

        // Draw edges first (so they are under nodes)
        for (const edge of this.graph.edges.values()) {
            this.drawEdge(edge);
        }

        // Draw hovered edges highlight
        if (this.hoveredEdges) {
            for (const edge of this.hoveredEdges) {
                this.drawHoveredEdge(edge);
            }
        }

        // Draw nodes
        for (const node of this.graph.nodes.values()) {
            this.drawNode(node);
        }

        this.drawDrawPreview();

        // Draw vehicles if physics exists
        if (this.physics && this.physics.vehicles) {
            for (const vehicle of this.physics.vehicles) {
                this.drawVehicle(vehicle);
            }
        }
    }

    /** Sets (or clears, with null) the Draw Road preview and redraws. */
    setDrawPreview(preview: DrawPreview | null): void {
        this.drawPreview = preview;
        this.requestDraw();
    }

    /** What a click at this spot would hit in the Draw Road tool: a node, a road or the ground. */
    pickDrawTarget(lat: number, lng: number): DrawTarget<Node, Edge> {
        const nodes = function* (r: Renderer) {
            for (const node of r.graph.nodes.values()) {
                yield { item: node, at: r.mapManager.latLngToPixel(node.lat, node.lng) };
            }
        };
        const roads = function* (r: Renderer) {
            for (const edge of r.graph.edges.values())
                yield { item: edge, path: r.edgePixels(edge) };
        };
        return pickDrawTarget(
            this.mapManager.latLngToPixel(lat, lng),
            nodes(this),
            roads(this),
            this.NODE_RADIUS + 5,
            MIN_NODE_GAP_PX
        );
    }

    /** The dashed line from the road's start to the pointer, and a ring on what a click would hit. */
    private drawDrawPreview(): void {
        const preview = this.drawPreview;
        if (!preview) return;
        const ctx = this.ctx;
        const { target } = preview;
        const cursor = this.mapManager.latLngToPixel(preview.cursor.lat, preview.cursor.lng);
        let end: Pixel = cursor;

        if (target.kind === 'road') {
            this.drawHoveredEdge(target.edge);
            end = { x: target.x, y: target.y };
        } else if (target.kind === 'node') {
            end = this.mapManager.latLngToPixel(target.node.lat, target.node.lng);
        }

        if (preview.from) {
            const from = this.mapManager.latLngToPixel(preview.from.lat, preview.from.lng);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(end.x, end.y);
            ctx.lineCap = 'round';
            // A dark line under the dashes keeps them readable on any map tile.
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.setLineDash([9, 7]);
            ctx.strokeStyle = this.NODE_SELECTED_COLOR;
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#00ffff';
        if (target.kind === 'node') {
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS + 4, 0, 2 * Math.PI);
            ctx.stroke();
        } else if (target.kind === 'road') {
            // The side road will start here: a junction is made on the road at this point.
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS - 1, 0, 2 * Math.PI);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.fill();
            ctx.stroke();
        } else if (preview.from) {
            // A ghost of the junction a click would place.
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS, 0, 2 * Math.PI);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.stroke();
        }
        ctx.restore();
    }

    drawNode(node: Node): void {
        const { x, y } = this.mapManager.latLngToPixel(node.lat, node.lng);

        this.ctx.beginPath();
        this.ctx.arc(x, y, this.NODE_RADIUS, 0, 2 * Math.PI);
        this.ctx.fillStyle =
            node === this.selection.highlightedNode ? this.NODE_SELECTED_COLOR : this.NODE_COLOR;
        this.ctx.fill();
        this.ctx.strokeStyle = '#000000';
        this.ctx.lineWidth = 1.5;
        this.ctx.stroke();

        // Draw type indicators
        if (node.type === 'traffic_light') {
            const controller = this.trafficLights
                ? this.trafficLights.controllers.get(node.id)
                : undefined;
            if (controller) {
                for (const edge of controller.incomingEdges) {
                    const state = controller.getStateForEdge(edge);
                    let color = '#f44336'; // red
                    if (state === 'green') color = '#4caf50';
                    else if (state === 'amber') color = '#ff9800';

                    // Find angle from node TO the incoming road
                    const prevP =
                        edge.controlPoints.length > 0
                            ? edge.controlPoints[edge.controlPoints.length - 1]
                            : edge.startNode;
                    const prevPixel = this.mapManager.latLngToPixel(prevP.lat, prevP.lng);
                    const angle = Math.atan2(prevPixel.y - y, prevPixel.x - x);

                    // Draw a pie slice
                    this.ctx.fillStyle = color;
                    this.ctx.beginPath();
                    this.ctx.moveTo(x, y);
                    const spread = Math.PI / 8; // 22.5 degrees half-angle
                    this.ctx.arc(x, y, this.NODE_RADIUS - 1, angle - spread, angle + spread);
                    this.ctx.lineTo(x, y);
                    this.ctx.fill();

                    this.ctx.strokeStyle = '#000000';
                    this.ctx.lineWidth = 0.5;
                    this.ctx.stroke();
                }
            } else {
                // Fallback grey dot if uninitialized (e.g., in edit mode before start)
                this.ctx.fillStyle = '#9e9e9e';
                this.ctx.beginPath();
                this.ctx.arc(x, y, this.NODE_RADIUS - 3, 0, 2 * Math.PI);
                this.ctx.fill();
            }
        } else if (node.type === 'stop_sign') {
            this.ctx.fillStyle = '#e91e63'; // Pinkish/Red for stop
            // Draw a small octagon-like shape or just a square
            this.ctx.fillRect(x - 3, y - 3, 6, 6);
        }
    }

    drawVehicle(vehicle: Vehicle): void {
        const pos = this.physics.getVehiclePosition(vehicle);
        const { x, y } = this.mapManager.latLngToPixel(pos.lat, pos.lng);

        // Approximate pixel length for the vehicle (simplified)
        const vLength = vehicle.length; // meters
        const vWidth = 2; // meters

        this.ctx.save();
        this.ctx.translate(x, y);
        // heading is counter-clockwise from east (see geo.js); canvas rotation is clockwise.
        this.ctx.rotate(-pos.heading);

        this.ctx.fillStyle = '#ff5722'; // Orange car
        this.ctx.fillRect(-vLength / 2, -vWidth, vLength, vWidth * 2);

        this.ctx.restore();
    }

    drawEdge(edge: Edge): void {
        const start = this.mapManager.latLngToPixel(edge.startNode.lat, edge.startNode.lng);
        const end = this.mapManager.latLngToPixel(edge.endNode.lat, edge.endNode.lng);

        // Build array of all points
        const points: Pixel[] = [start];
        for (const cp of edge.controlPoints) {
            points.push(this.mapManager.latLngToPixel(cp.lat, cp.lng));
        }
        points.push(end);

        this.ctx.beginPath();
        this.ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            this.ctx.lineTo(points[i].x, points[i].y);
        }

        this.ctx.strokeStyle =
            edge === this.selection.edge ? this.EDGE_SELECTED_COLOR : this.EDGE_COLOR;
        this.ctx.lineWidth = this.EDGE_WIDTH;
        this.ctx.stroke();

        // Draw arrowhead at the end segment
        const lastP = points[points.length - 1];
        const prevP = points[points.length - 2];
        this.drawArrowhead(prevP.x, prevP.y, lastP.x, lastP.y, this.ctx.strokeStyle);

        // Draw control points and midpoint handles if selected
        if (edge === this.selection.edge) {
            for (const h of midpointHandles(points)) this.drawHandle(h.x, h.y);
            for (let i = 1; i < points.length - 1; i++) {
                const chosen = this.selection.bendPoint === i - 1;
                this.ctx.beginPath();
                this.ctx.arc(
                    points[i].x,
                    points[i].y,
                    chosen ? this.CP_SELECTED_RADIUS : this.CP_RADIUS,
                    0,
                    2 * Math.PI
                );
                this.ctx.fillStyle = chosen ? this.NODE_SELECTED_COLOR : this.CP_COLOR;
                this.ctx.fill();
                this.ctx.strokeStyle = chosen ? '#000000' : '#fff';
                this.ctx.lineWidth = chosen ? 2 : 1;
                this.ctx.stroke();
            }
        }
    }

    /** A small hollow circle with a plus: drag it to add a bend point. */
    private drawHandle(x: number, y: number): void {
        const r = this.HANDLE_RADIUS;
        this.ctx.beginPath();
        this.ctx.arc(x, y, r + 2, 0, 2 * Math.PI);
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        this.ctx.fill();
        this.ctx.strokeStyle = this.CP_COLOR;
        this.ctx.lineWidth = 1.5;
        this.ctx.stroke();
        this.ctx.beginPath();
        this.ctx.moveTo(x - r + 1, y);
        this.ctx.lineTo(x + r - 1, y);
        this.ctx.moveTo(x, y - r + 1);
        this.ctx.lineTo(x, y + r - 1);
        this.ctx.stroke();
    }

    /** The road's points in pixels: start node, bend points, end node. */
    edgePixels(edge: Edge): Pixel[] {
        return [edge.startNode, ...edge.controlPoints, edge.endNode].map((p) =>
            this.mapManager.latLngToPixel(p.lat, p.lng)
        );
    }

    /** How close (pixels) the pointer must be to grab a bend point or a "+" handle. */
    private bendHitRadius(): number {
        const coarse =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches;
        return coarse ? COARSE_HIT_RADIUS_PX : this.CP_RADIUS + HIT_SLOP_PX;
    }

    drawHoveredEdge(edge: Edge): void {
        const start = this.mapManager.latLngToPixel(edge.startNode.lat, edge.startNode.lng);
        const end = this.mapManager.latLngToPixel(edge.endNode.lat, edge.endNode.lng);

        const points: Pixel[] = [start];
        for (const cp of edge.controlPoints) {
            points.push(this.mapManager.latLngToPixel(cp.lat, cp.lng));
        }
        points.push(end);

        this.ctx.beginPath();
        this.ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            this.ctx.lineTo(points[i].x, points[i].y);
        }

        this.ctx.save();
        this.ctx.strokeStyle = '#00ffff'; // Cyan highlight
        this.ctx.lineWidth = this.EDGE_WIDTH + 6;
        this.ctx.globalAlpha = 0.6;
        this.ctx.stroke();
        this.ctx.restore();
    }

    drawArrowhead(
        fromX: number,
        fromY: number,
        toX: number,
        toY: number,
        color: string | CanvasGradient | CanvasPattern
    ): void {
        const headlen = 10;
        const dx = toX - fromX;
        const dy = toY - fromY;
        const angle = Math.atan2(dy, dx);

        const nodeOffset = this.NODE_RADIUS + 2;
        const arrowX = toX - nodeOffset * Math.cos(angle);
        const arrowY = toY - nodeOffset * Math.sin(angle);

        this.ctx.beginPath();
        this.ctx.moveTo(arrowX, arrowY);
        this.ctx.lineTo(
            arrowX - headlen * Math.cos(angle - Math.PI / 6),
            arrowY - headlen * Math.sin(angle - Math.PI / 6)
        );
        this.ctx.lineTo(
            arrowX - headlen * Math.cos(angle + Math.PI / 6),
            arrowY - headlen * Math.sin(angle + Math.PI / 6)
        );
        this.ctx.lineTo(arrowX, arrowY);
        this.ctx.fillStyle = color;
        this.ctx.fill();
    }

    findNodeAt(lat: number, lng: number): Node | null {
        const targetPixel = this.mapManager.latLngToPixel(lat, lng);

        for (const node of this.graph.nodes.values()) {
            const nodePixel = this.mapManager.latLngToPixel(node.lat, node.lng);
            const dist = Math.hypot(nodePixel.x - targetPixel.x, nodePixel.y - targetPixel.y);
            if (dist <= this.NODE_RADIUS + 5) {
                return node;
            }
        }
        return null;
    }

    findControlPointAt(lat: number, lng: number): ControlPointHit | null {
        const edge = this.selection.edge;
        if (!edge) return null;

        const target = this.mapManager.latLngToPixel(lat, lng);
        const radius = this.bendHitRadius();
        const chosen = this.selection.bendPoint;
        let best: ControlPointHit | null = null;
        let bestDistance = Infinity;
        for (let i = 0; i < edge.controlPoints.length; i++) {
            const p = this.mapManager.latLngToPixel(
                edge.controlPoints[i].lat,
                edge.controlPoints[i].lng
            );
            // The selected point is drawn larger, so it is also easier to hit.
            const reach =
                i === chosen ? Math.max(radius, this.CP_SELECTED_RADIUS + HIT_SLOP_PX) : radius;
            const dist = Math.hypot(p.x - target.x, p.y - target.y);
            if (dist <= reach && dist < bestDistance) {
                bestDistance = dist;
                best = { edge, index: i };
            }
        }
        return best;
    }

    /** The "+" handle of the selected road under the pointer, or null. */
    findMidpointHandleAt(lat: number, lng: number): MidpointHit | null {
        const edge = this.selection.edge;
        if (!edge) return null;
        const handles = midpointHandles(this.edgePixels(edge));
        const hit = handleAt(
            handles,
            this.mapManager.latLngToPixel(lat, lng),
            this.bendHitRadius()
        );
        return hit ? { edge, index: hit.index } : null;
    }

    findEdgeAt(lat: number, lng: number): Edge | null {
        const targetPixel = this.mapManager.latLngToPixel(lat, lng);
        const threshold = this.EDGE_WIDTH + 5;

        for (const edge of this.graph.edges.values()) {
            const points = [edge.startNode, ...edge.controlPoints, edge.endNode];
            for (let i = 0; i < points.length - 1; i++) {
                const p1 = this.mapManager.latLngToPixel(points[i].lat, points[i].lng);
                const p2 = this.mapManager.latLngToPixel(points[i + 1].lat, points[i + 1].lng);
                const dist = this.pointToSegmentDistance(
                    targetPixel.x,
                    targetPixel.y,
                    p1.x,
                    p1.y,
                    p2.x,
                    p2.y
                );
                if (dist <= threshold) {
                    return edge;
                }
            }
        }
        return null;
    }

    /** The index to splice a new bend point into edge.controlPoints: the nearest segment. */
    findBestControlPointInsertion(edge: Edge, lat: number, lng: number): number {
        return nearestSegmentIndex(this.edgePixels(edge), this.mapManager.latLngToPixel(lat, lng));
    }

    pointToSegmentDistance(
        x: number,
        y: number,
        x1: number,
        y1: number,
        x2: number,
        y2: number
    ): number {
        return pointToSegmentDistance(x, y, x1, y1, x2, y2);
    }
}
