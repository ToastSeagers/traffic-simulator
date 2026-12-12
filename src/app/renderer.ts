import { byId } from './dom';
import { BAY_OFFSET_LANES, cachedEdgeLength, effectiveArrows, positionAlongEdge } from '../sim';
import type { LaneArrow } from '../sim';
import type { Edge, Graph, LatLng, Node, PhysicsEngine, TrafficLightSystem, Vehicle } from '../sim';
import { controlSegmentMidpoint, controlSegmentOfPath, edgePath } from '../sim';
import type { MapManager } from './map';
import { SelectionModel } from './ui/selection';
import { backingStoreSize, DrawScheduler } from './canvasSize';
import {
    handleAt,
    midpointHandles,
    nearestSegmentIndex,
    pointToSegmentDistance,
} from './ui/curveGeometry';
import type { MidpointHandle } from './ui/curveGeometry';
import { MIN_NODE_GAP_PX, pickDrawTarget } from './ui/drawSnap';
import type { DrawTarget } from './ui/drawSnap';
import { closestOnPath } from './ui/drawSnap';
import {
    bendHitRadius as bendReach,
    COARSE_ROAD_REACH_PX,
    drawnSizes,
    isCoarsePointer,
    nodeHitRadius,
    roadHitReach,
} from './ui/touchTargets';
import { MISSING_COLOUR, readPagePalette } from './ui/palette';
import type { Palette } from './ui/palette';
import { THEME_EVENT } from './ui/theme';
import {
    carSizePx,
    laneCentrePx,
    laneDividersPx,
    offsetLeftOfHeading,
    offsetPath,
    roadStyle,
} from './ui/roadScale';

/** Turn arrows are drawn only when a lane is at least this wide on screen (pixels). */
const MIN_ARROW_LANE_PX = 9;
/** m. How far before the stop line the turn arrows are painted, and how long they are. */
const ARROW_FROM_LINE_M = 9;
const ARROW_LENGTH_M = 5;

/** Metres of paint and of gap in a dashed lane line (drawn, never below a few pixels). */
const DIVIDER_DASH_M = 3;
const DIVIDER_GAP_M = 6;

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
    /** The roads an import would bring in, drawn over the map (OSM-07), or null. Set through setImportPreview. */
    private importPreview: Graph | null = null;

    /**
     * Every colour the canvas uses, read from the --map-* and --vehicle-* variables in index.css.
     * Read at start and after each theme change (never per frame): see refreshPalette.
     */
    palette: Palette;

    NODE_RADIUS = 8;
    CP_RADIUS = 5;
    CP_SELECTED_RADIUS = 8;
    HANDLE_RADIUS = 4;

    /** Canvas size in CSS pixels. All drawing is in these units. */
    private cssWidth = 0;
    private cssHeight = 0;
    private dpr = 1;
    private readonly scheduler: DrawScheduler;
    /** Roads drawn as one half of a two-way road, worked out once per draw or hit test. */
    private twoWayCache: Set<string> | null = null;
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
        this.palette = readPagePalette();
        document.addEventListener(THEME_EVENT, () => this.refreshPalette());

        this.scheduler = new DrawScheduler(
            (cb) => requestAnimationFrame(cb),
            () => this.drawNow()
        );

        // Redraw when the selection or the map changes, so no polling is needed.
        this.selection.subscribe(() => this.requestDraw());
        this.graph.onChange(() => this.requestDraw());

        this.applyPointerSizes();
        this.watchPointerKind();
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
        this.twoWayCache = this.twoWayIds();
        try {
            this.drawScene();
        } finally {
            this.twoWayCache = null;
        }
    }

    private drawScene(): void {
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

        this.drawStops();
        this.drawSigns();
        this.drawImportPreview();
        this.drawDrawPreview();

        // Draw vehicles if physics exists
        if (this.physics && this.physics.vehicles) {
            for (const vehicle of this.physics.vehicles) {
                this.drawVehicle(vehicle);
            }
        }
    }

    /** Shows (or clears, with null) the roads an import would bring in, and redraws. */
    setImportPreview(graph: Graph | null): void {
        this.importPreview = graph;
        this.requestDraw();
    }

    /** Reads the colours again after a theme change and draws once with them. */
    refreshPalette(): void {
        this.palette = readPagePalette();
        this.requestDraw();
    }

    /** The roads of the import preview as one line each (a two-way road once), with its boundary points as rings. */
    private drawImportPreview(): void {
        const preview = this.importPreview;
        if (!preview) return;
        const ctx = this.ctx;
        const width = Math.max(3, roadStyle(this.mapManager.pixelsPerMetre(), true).width);
        ctx.save();
        ctx.strokeStyle = this.palette.preview;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const edge of preview.edges.values()) {
            if (edge.pairedEdgeId !== null && edge.id > edge.pairedEdgeId) continue;
            this.tracePath(this.centrePixels(edge));
            ctx.stroke();
        }
        // The bus stops and taxi ranks it would add (OSM-08): a small dot for a bus stop, a square for a taxi rank.
        ctx.fillStyle = this.palette.preview;
        for (const edge of preview.edges.values()) {
            for (const stop of edge.stops ?? []) {
                const where = positionAlongEdge(edge, stop.s);
                const at = this.mapManager.latLngToPixel(where.lat, where.lng);
                ctx.beginPath();
                if (stop.kind === 'bus') ctx.arc(at.x, at.y, 4, 0, Math.PI * 2);
                else ctx.rect(at.x - 4, at.y - 4, 8, 8);
                ctx.fill();
                ctx.strokeStyle = this.palette.ring;
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }
        }
        ctx.strokeStyle = this.palette.preview;
        ctx.lineWidth = 2;
        for (const node of preview.nodes.values()) {
            if (node.type !== 'inflow_outflow') continue;
            const at = this.mapManager.latLngToPixel(node.lat, node.lng);
            ctx.beginPath();
            ctx.arc(at.x, at.y, 5, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();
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
        const twoWay = this.twoWayIds();
        const roads = function* (r: Renderer) {
            for (const edge of r.graph.edges.values())
                yield { item: edge, path: r.edgePixels(edge, twoWay) };
        };
        const pointer = this.mapManager.latLngToPixel(lat, lng);
        const coarse = isCoarsePointer();
        const target = pickDrawTarget(
            pointer,
            nodes(this),
            roads(this),
            nodeHitRadius(coarse, this.NODE_RADIUS),
            coarse ? Math.max(MIN_NODE_GAP_PX, COARSE_ROAD_REACH_PX) : MIN_NODE_GAP_PX
        );
        if (target.kind !== 'road') return target;
        // The road is picked where it is drawn, but a side road joins at the middle of the road
        // (both directions are split), so the ring shows that spot.
        const middle = closestOnPath(this.centrePixels(target.edge), pointer);
        return { kind: 'road', edge: target.edge, x: middle.x, y: middle.y };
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
            const partner = target.edge.pairedEdgeId
                ? this.graph.edges.get(target.edge.pairedEdgeId)
                : undefined;
            if (partner) this.drawHoveredEdge(partner);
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
            ctx.strokeStyle = this.palette.halo;
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.setLineDash([9, 7]);
            ctx.strokeStyle = this.palette.nodeSelect;
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.lineWidth = 3;
        ctx.strokeStyle = this.palette.hover;
        if (target.kind === 'node') {
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS + 4, 0, 2 * Math.PI);
            ctx.stroke();
        } else if (target.kind === 'road') {
            // The side road will start here: a junction is made on the road at this point.
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS - 1, 0, 2 * Math.PI);
            ctx.fillStyle = this.palette.ghostStrong;
            ctx.fill();
            ctx.stroke();
        } else if (preview.from) {
            // A ghost of the junction a click would place.
            ctx.beginPath();
            ctx.arc(end.x, end.y, this.NODE_RADIUS, 0, 2 * Math.PI);
            ctx.fillStyle = this.palette.ghost;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = this.palette.ghostOutline;
            ctx.stroke();
        }
        ctx.restore();
    }

    drawNode(node: Node): void {
        const { x, y } = this.mapManager.latLngToPixel(node.lat, node.lng);

        this.ctx.beginPath();
        this.ctx.arc(x, y, this.NODE_RADIUS, 0, 2 * Math.PI);
        this.ctx.fillStyle =
            node === this.selection.highlightedNode ? this.palette.nodeSelect : this.palette.node;
        this.ctx.fill();
        this.ctx.strokeStyle = this.palette.nodeOutline;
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
                    let color = this.palette.lightRed;
                    if (state === 'green') color = this.palette.lightGreen;
                    else if (state === 'amber') color = this.palette.lightAmber;

                    // Find angle from node TO the incoming road
                    const path = edgePath(edge);
                    const prevP = path[path.length - 2];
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

                    this.ctx.strokeStyle = this.palette.nodeOutline;
                    this.ctx.lineWidth = 0.5;
                    this.ctx.stroke();
                }
            } else {
                // Fallback grey dot if uninitialized (e.g., in edit mode before start)
                this.ctx.fillStyle = this.palette.lightIdle;
                this.ctx.beginPath();
                this.ctx.arc(x, y, this.NODE_RADIUS - 3, 0, 2 * Math.PI);
                this.ctx.fill();
            }
        } else if (node.type === 'stop_sign') {
            this.ctx.fillStyle = this.palette.stopSign;
            // Draw a small octagon-like shape or just a square
            this.ctx.fillRect(x - 3, y - 3, 6, 6);
        }
    }

    /**
     * The sign at the end of a road (CORE-17): a stop sign is a square in the stop colour, a give
     * way sign a downward triangle in its own colour, both with the node outline round them. It sits
     * on the kerb side a few metres before the junction, where a driver would see it.
     */
    private drawSigns(): void {
        const ppm = this.mapManager.pixelsPerMetre();
        const twoWay = this.twoWayCache ?? this.twoWayIds();
        const ctx = this.ctx;
        for (const edge of this.graph.edges.values()) {
            if (edge.endControl === undefined) continue;
            const length = cachedEdgeLength(edge);
            const at = positionAlongEdge(
                edge,
                Math.max(0, length - Math.max(3, 8 / Math.max(ppm, 0.5)))
            );
            const middle = this.mapManager.latLngToPixel(at.lat, at.lng);
            const kerb = laneCentrePx(ppm, twoWay.has(edge.id), edge.laneCount, 0);
            const { lanePx } = roadStyle(ppm, twoWay.has(edge.id), edge.laneCount);
            const p = offsetLeftOfHeading(middle, at.heading, kerb + Math.max(7, lanePx) * 0.9);
            const r = 5;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = this.palette.nodeOutline;
            ctx.beginPath();
            if (edge.endControl === 'stop') {
                ctx.rect(-r, -r, 2 * r, 2 * r);
                ctx.fillStyle = this.palette.stopSign;
            } else {
                ctx.moveTo(-r - 1, -r);
                ctx.lineTo(r + 1, -r);
                ctx.lineTo(0, r + 1);
                ctx.closePath();
                ctx.fillStyle = this.palette.giveWay;
            }
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    }

    /**
     * The taxi and bus stops of every road (ADV-05): a small marker beside the kerb in the colour of
     * its kind (taxi yellow, bus blue). A stop in the lane is a filled marker with a short bar across
     * the kerb lane; a bay is an outline with the room for a vehicle to pull in. The stops of the
     * selected road have a white ring.
     */
    private drawStops(): void {
        const ppm = this.mapManager.pixelsPerMetre();
        const twoWay = this.twoWayCache ?? this.twoWayIds();
        const colour = (kind: 'taxi' | 'bus'): string => this.palette.vehicles[kind];
        const ctx = this.ctx;
        for (const edge of this.graph.edges.values()) {
            if (!edge.stops || edge.stops.length === 0) continue;
            const selected = this.isSelectedRoad(edge);
            const { lanePx } = roadStyle(ppm, twoWay.has(edge.id), edge.laneCount);
            for (const stop of edge.stops) {
                const at = positionAlongEdge(edge, stop.s);
                const middle = this.mapManager.latLngToPixel(at.lat, at.lng);
                const kerb = laneCentrePx(ppm, twoWay.has(edge.id), edge.laneCount, 0);
                const outside = Math.max(7, lanePx) * BAY_OFFSET_LANES;
                const long = Math.max(10, 5.5 * ppm);
                const wide = Math.max(6, 2.2 * ppm);
                const p = offsetLeftOfHeading(middle, at.heading, kerb + outside);
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(-at.heading);
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = colour(stop.kind);
                ctx.fillStyle = colour(stop.kind);
                if (stop.bay) {
                    // The bay: room for one vehicle, drawn as an outline with a light fill.
                    ctx.globalAlpha = 0.3;
                    ctx.fillRect(-long, -wide / 2, long, wide);
                    ctx.globalAlpha = 1;
                    ctx.strokeRect(-long, -wide / 2, long, wide);
                } else {
                    ctx.fillRect(-long, -wide / 2, long, wide);
                    // A short bar across the kerb lane where the front of the vehicle rests.
                    ctx.beginPath();
                    ctx.moveTo(0, wide / 2);
                    ctx.lineTo(0, outside + Math.max(7, lanePx) / 2);
                    ctx.stroke();
                }
                if (selected) {
                    ctx.strokeStyle = this.palette.ring;
                    ctx.lineWidth = 2;
                    ctx.strokeRect(-long - 2, -wide / 2 - 2, long + 4, wide + 4);
                }
                ctx.restore();
            }
        }
    }

    private vehicleColour(vehicle: Vehicle): string {
        return this.palette.vehicles[vehicle.type.id] ?? MISSING_COLOUR;
    }

    drawVehicle(vehicle: Vehicle): void {
        const pos = this.physics.getVehiclePosition(vehicle);
        const middle = this.mapManager.latLngToPixel(pos.lat, pos.lng);
        const ppm = this.mapManager.pixelsPerMetre();
        const size = carSizePx(vehicle.length, ppm, vehicle.width);
        const twoWay = (this.twoWayCache ?? this.twoWayIds()).has(vehicle.edge.id);
        // A vehicle drives in its own lane (ADV-01): on a two-way road all lanes are on the left
        // of its own direction, lane 0 at the kerb.
        const lanes = vehicle.edge.laneCount;
        // Part way between two lanes during a change (ADV-02).
        const lane = Math.min(vehicle.lanePosition, lanes - 1);
        // In a bay (ADV-05) it sits beside the kerb lane, a lane width nearer the kerb.
        const bayShift =
            vehicle.bayT === 0
                ? 0
                : vehicle.bayT * BAY_OFFSET_LANES * roadStyle(ppm, twoWay, lanes).lanePx;
        const { x, y } = offsetLeftOfHeading(
            middle,
            pos.heading,
            laneCentrePx(ppm, twoWay, lanes, lane) + bayShift
        );

        this.ctx.save();
        this.ctx.translate(x, y);
        // heading is counter-clockwise from east (see geometry.ts); canvas rotation is clockwise.
        this.ctx.rotate(-pos.heading);

        // Each type has its own colour, read from index.css (--vehicle-*), with a pale edge so
        // the dark ones stay visible on the map.
        this.ctx.fillStyle = this.vehicleColour(vehicle);
        this.ctx.fillRect(-size.length / 2, -size.width / 2, size.length, size.width);
        if (size.width >= 4) {
            this.ctx.strokeStyle = this.palette.vehicleEdge;
            this.ctx.lineWidth = 0.75;
            this.ctx.strokeRect(-size.length / 2, -size.width / 2, size.length, size.width);
        }

        this.ctx.restore();
    }

    /** True when this road, or the road it is paired with, is the one selected. */
    private isSelectedRoad(edge: Edge): boolean {
        const selected = this.selection.edge;
        if (!selected) return false;
        return (
            edge === selected ||
            (edge.pairedEdgeId === selected.id && selected.pairedEdgeId === edge.id)
        );
    }

    /** The drawn line thickness of a road at this zoom: all its lanes. */
    private roadWidth(edge: Edge, twoWay: Set<string>): number {
        return roadStyle(this.mapManager.pixelsPerMetre(), twoWay.has(edge.id), edge.laneCount)
            .width;
    }

    /** Dashed lines between the lanes of a road with more than one (ADV-01), when wide enough to see. */
    private drawLaneDividers(edge: Edge, twoWay: Set<string>): void {
        const ppm = this.mapManager.pixelsPerMetre();
        const dividers = laneDividersPx(ppm, twoWay.has(edge.id), edge.laneCount);
        if (dividers.length === 0) return;
        const centre = this.centrePixels(edge);
        const ctx = this.ctx;
        ctx.save();
        ctx.strokeStyle = this.palette.laneDivider;
        ctx.lineWidth = 1;
        ctx.setLineDash([Math.max(3, DIVIDER_DASH_M * ppm), Math.max(4, DIVIDER_GAP_M * ppm)]);
        for (const offset of dividers) {
            this.tracePath(offsetPath(centre, offset));
            ctx.stroke();
        }
        ctx.restore();
    }

    /** What each lane may do at its junction, kept until the map changes (ADV-03). */
    private arrowCache: { revision: number; byEdge: Map<string, LaneArrow[][]> } | null = null;

    /**
     * The turn arrows painted on the lanes of a road with more than one, a few metres before the
     * stop line (ADV-03), when the lanes are wide enough on screen to read them.
     */
    private drawLaneArrows(edge: Edge, twoWay: Set<string>): void {
        if (edge.laneCount < 2) return;
        const ppm = this.mapManager.pixelsPerMetre();
        const { lanePx } = roadStyle(ppm, twoWay.has(edge.id), edge.laneCount);
        if (lanePx < MIN_ARROW_LANE_PX) return;
        if (this.arrowCache?.revision !== this.graph.revision) {
            this.arrowCache = { revision: this.graph.revision, byEdge: new Map() };
        }
        let arrows = this.arrowCache.byEdge.get(edge.id);
        if (!arrows) {
            arrows = effectiveArrows(edge);
            this.arrowCache.byEdge.set(edge.id, arrows);
        }
        const length = this.physics.getEdgeLength(edge);
        const at = positionAlongEdge(edge, Math.max(0, length - ARROW_FROM_LINE_M));
        const middle = this.mapManager.latLngToPixel(at.lat, at.lng);
        const size = Math.min(lanePx * 0.8, ARROW_LENGTH_M * ppm) / 2;
        const ctx = this.ctx;
        for (let lane = 0; lane < edge.laneCount; lane++) {
            const p = offsetLeftOfHeading(
                middle,
                at.heading,
                laneCentrePx(ppm, twoWay.has(edge.id), edge.laneCount, lane)
            );
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(-at.heading);
            ctx.strokeStyle = this.palette.laneDivider;
            ctx.lineWidth = Math.max(1, size / 4);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (const a of arrows[lane]) this.strokeArrow(a, size);
            ctx.restore();
        }
    }

    /** One arrow in a frame where +x is the way the traffic goes and -y is its left. */
    private strokeArrow(arrow: LaneArrow, s: number): void {
        const ctx = this.ctx;
        const side = arrow === 'left' ? -1 : arrow === 'right' ? 1 : 0;
        ctx.beginPath();
        ctx.moveTo(-s, 0);
        if (side === 0) {
            ctx.lineTo(s, 0);
            ctx.moveTo(s * 0.35, -s * 0.5);
            ctx.lineTo(s, 0);
            ctx.lineTo(s * 0.35, s * 0.5);
        } else {
            const tx = s * 0.7;
            const ty = side * s * 0.7;
            ctx.lineTo(-s * 0.1, 0);
            ctx.lineTo(tx, ty);
            // The head sits on the end of the bent stroke.
            ctx.moveTo(tx - s * 0.5, ty);
            ctx.lineTo(tx, ty);
            ctx.lineTo(tx - s * 0.1, ty - side * s * 0.5);
        }
        ctx.stroke();
    }

    private tracePath(points: readonly Pixel[]): void {
        this.ctx.beginPath();
        this.ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            this.ctx.lineTo(points[i].x, points[i].y);
        }
    }

    drawEdge(edge: Edge): void {
        const twoWay = this.twoWayCache ?? this.twoWayIds();
        const points = this.edgePixels(edge, twoWay);
        const selected = this.isSelectedRoad(edge);

        this.tracePath(points);
        this.ctx.strokeStyle = selected ? this.palette.select : this.palette.road;
        this.ctx.lineWidth = this.roadWidth(edge, twoWay);
        this.ctx.stroke();
        this.drawLaneDividers(edge, twoWay);
        this.drawLaneArrows(edge, twoWay);

        // Draw arrowhead at the end segment (one per direction on a two-way road)
        const lastP = points[points.length - 1];
        const prevP = points[points.length - 2];
        this.drawArrowhead(prevP.x, prevP.y, lastP.x, lastP.y, this.ctx.strokeStyle);

        // Bend points belong to both directions, so the handles stay on the middle of the road.
        if (edge === this.selection.edge) {
            const centre = this.controlPixels(edge);
            for (const h of this.handlesOf(edge)) this.drawHandle(h.x, h.y);
            for (let i = 1; i < centre.length - 1; i++) {
                const chosen = this.selection.bendPoint === i - 1;
                this.ctx.beginPath();
                this.ctx.arc(
                    centre[i].x,
                    centre[i].y,
                    chosen ? this.CP_SELECTED_RADIUS : this.CP_RADIUS,
                    0,
                    2 * Math.PI
                );
                this.ctx.fillStyle = chosen ? this.palette.nodeSelect : this.palette.bend;
                this.ctx.fill();
                this.ctx.strokeStyle = this.palette.nodeOutline;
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
        this.ctx.fillStyle = this.palette.ghostStrong;
        this.ctx.fill();
        this.ctx.strokeStyle = this.palette.select;
        this.ctx.lineWidth = 1.5;
        this.ctx.stroke();
        this.ctx.beginPath();
        this.ctx.moveTo(x - r + 1, y);
        this.ctx.lineTo(x + r - 1, y);
        this.ctx.moveTo(x, y - r + 1);
        this.ctx.lineTo(x, y + r - 1);
        this.ctx.stroke();
    }

    /** The road's drawn middle line in pixels: the smooth path through its bend points (UX-15). */
    centrePixels(edge: Edge): Pixel[] {
        return edgePath(edge).map((p) => this.mapManager.latLngToPixel(p.lat, p.lng));
    }

    /** The road's control points in pixels: start node, bend points, end node (where the handles are). */
    controlPixels(edge: Edge): Pixel[] {
        return [edge.startNode, ...edge.controlPoints, edge.endNode].map((p) =>
            this.mapManager.latLngToPixel(p.lat, p.lng)
        );
    }

    /** The "+" handles of a road: one per long enough segment, sitting on the drawn curve. */
    private handlesOf(edge: Edge): MidpointHandle[] {
        const mids = [];
        for (let i = 0; i < edge.controlPoints.length + 1; i++) {
            const m = controlSegmentMidpoint(edge, i);
            mids.push(this.mapManager.latLngToPixel(m.lat, m.lng));
        }
        return midpointHandles(this.controlPixels(edge), undefined, mids);
    }

    /**
     * The road's points as drawn: the middle line, or on a two-way road the line half a lane to
     * the left of its direction of travel. Drawing, picking and the vehicles all use this one
     * place, so what you click is what you see. The offset is for the eye only: the simulation
     * still treats the two directions as one line (CORE-15).
     */
    edgePixels(edge: Edge, twoWay: Set<string> = this.twoWayCache ?? this.twoWayIds()): Pixel[] {
        const centre = this.centrePixels(edge);
        const { offset } = roadStyle(
            this.mapManager.pixelsPerMetre(),
            twoWay.has(edge.id),
            edge.laneCount
        );
        return offsetPath(centre, offset);
    }

    /**
     * Ids of the roads that have a road coming back: a paired road, or one that simply has
     * another road running the opposite way between the same two junctions.
     */
    private twoWayIds(): Set<string> {
        const ids = new Set<string>();
        const byEnds = new Map<string, Edge>();
        for (const edge of this.graph.edges.values()) {
            byEnds.set(`${edge.startNode.id}>${edge.endNode.id}`, edge);
        }
        for (const edge of this.graph.edges.values()) {
            const opposite = byEnds.get(`${edge.endNode.id}>${edge.startNode.id}`);
            if (opposite && opposite !== edge) {
                ids.add(edge.id);
                ids.add(opposite.id);
            }
        }
        return ids;
    }

    /** How close (pixels) the pointer must be to grab a bend point or a "+" handle. */
    private bendHitRadius(): number {
        return bendReach(isCoarsePointer(), this.CP_RADIUS);
    }

    /** Draws handles a little bigger for a finger than for a mouse (UX-05). */
    private applyPointerSizes(): void {
        const sizes = drawnSizes(isCoarsePointer());
        this.NODE_RADIUS = sizes.node;
        this.CP_RADIUS = sizes.bend;
        this.CP_SELECTED_RADIUS = sizes.bendSelected;
        this.HANDLE_RADIUS = sizes.handle;
    }

    private watchPointerKind(): void {
        if (typeof window.matchMedia !== 'function') return;
        window.matchMedia('(pointer: coarse)').addEventListener('change', () => {
            this.applyPointerSizes();
            this.requestDraw();
        });
    }

    drawHoveredEdge(edge: Edge): void {
        const twoWay = this.twoWayCache ?? this.twoWayIds();
        this.tracePath(this.edgePixels(edge, twoWay));

        this.ctx.save();
        this.ctx.strokeStyle = this.palette.hover;
        this.ctx.lineWidth = this.roadWidth(edge, twoWay) + 6;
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
        const reach = nodeHitRadius(isCoarsePointer(), this.NODE_RADIUS);

        for (const node of this.graph.nodes.values()) {
            const nodePixel = this.mapManager.latLngToPixel(node.lat, node.lng);
            const dist = Math.hypot(nodePixel.x - targetPixel.x, nodePixel.y - targetPixel.y);
            if (dist <= reach) {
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
        const handles = this.handlesOf(edge);
        const hit = handleAt(
            handles,
            this.mapManager.latLngToPixel(lat, lng),
            this.bendHitRadius()
        );
        return hit ? { edge, index: hit.index } : null;
    }

    /** The road drawn under the pointer (the nearest one), so each direction can be picked. */
    findEdgeAt(lat: number, lng: number): Edge | null {
        const target = this.mapManager.latLngToPixel(lat, lng);
        const twoWay = this.twoWayIds();
        const coarse = isCoarsePointer();

        let best: Edge | null = null;
        let bestDistance = Infinity;
        for (const edge of this.graph.edges.values()) {
            const reach = roadHitReach(coarse, this.roadWidth(edge, twoWay));
            const { distance } = closestOnPath(this.edgePixels(edge, twoWay), target);
            if (distance <= reach && distance < bestDistance) {
                bestDistance = distance;
                best = edge;
            }
        }
        return best;
    }

    /** The index to splice a new bend point into edge.controlPoints: the nearest segment. */
    findBestControlPointInsertion(edge: Edge, lat: number, lng: number): number {
        const along = nearestSegmentIndex(
            this.edgePixels(edge),
            this.mapManager.latLngToPixel(lat, lng)
        );
        // The drawn road has many small segments: say which pair of bend points it lies between.
        return controlSegmentOfPath(edge, along);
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
