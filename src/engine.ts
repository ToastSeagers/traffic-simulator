import { MapManager } from './map';
import { Graph } from './graph';
import { UIManager } from './ui';
import { Renderer } from './renderer';
import { TrafficLightSystem } from './trafficLights';
import { PhysicsEngine } from './physics';
import { clampFrameDelta } from './loopTiming';
import { byId } from './dom';
import type { ChangeReason } from './graph';

class Engine {
    graph: Graph;
    mapManager: MapManager;
    trafficLights: TrafficLightSystem;
    physics: PhysicsEngine;
    renderer: Renderer;
    uiManager: UIManager;
    isRunning: boolean;
    lastTime: number;

    constructor() {
        this.graph = new Graph();
        this.mapManager = new MapManager('leaflet-map');

        this.trafficLights = new TrafficLightSystem();
        this.physics = new PhysicsEngine(this.trafficLights);

        this.renderer = new Renderer(
            'simulation-canvas',
            this.mapManager,
            this.graph,
            this.physics,
            this.trafficLights
        );
        this.uiManager = new UIManager(this.graph, this.renderer, this.mapManager);
        // A loaded map starts a fresh run: old vehicles and light timings must not carry over.
        this.uiManager.onGraphReplaced = () => this.reset();
        // Editing a map under live traffic has no meaningful result: pause on entering Edit Mode.
        this.uiManager.onEnterEdit = () => this.pause();
        this.graph.onChange((reason) => this.onGraphChanged(reason));

        // Bind map events
        this.mapManager.onMapClick((lat, lng) => {
            this.uiManager.handleMapClick(lat, lng);
            this.renderer.draw(); // Immediate redraw on interaction
        });

        this.mapManager.onMapChange(() => {
            // When panning/zooming, Leaflet moves. The canvas must redraw to keep overlays in sync.
            this.renderer.draw();
        });

        // Loop control
        this.isRunning = false;
        // Start from now, not 0, so the first frame is not measured from the page's time origin.
        this.lastTime = performance.now();

        // UI Event overrides for simulation control
        byId('btn-start').addEventListener('click', () => this.start());
        byId('btn-pause').addEventListener('click', () => this.pause());
        byId('btn-reset').addEventListener('click', () => this.reset());

        // Start rendering loop (always running to draw the canvas, physics updates only when isRunning=true)
        requestAnimationFrame((t) => this.loop(t));

        // Initial draw
        this.renderer.draw();
    }

    start(): void {
        if (!this.isRunning) {
            // Controllers are rebuilt on reset and on every map change, so keep them as they are
            // (Pause then Start must carry on with the same phase and timer). Safety net only:
            // build them if there is a traffic light but no controller yet.
            if (this.trafficLights.controllers.size === 0) {
                this.trafficLights.init(this.graph);
            }
            this.isRunning = true;
        }
    }

    /**
     * Called after every map edit. A run in progress cannot carry on over a changed map, so it is
     * reset and the user is told. With no run, only the lights are rebuilt, so a new traffic light
     * is coloured straight away. An import is not an edit: onGraphReplaced already resets for it.
     */
    onGraphChanged(reason: ChangeReason): void {
        if (reason === 'import') return;
        if (this.physics.vehicles.length > 0 || this.isRunning) {
            this.reset();
            this.uiManager.updateSelectionUI('Simulation reset because the map changed');
        } else {
            this.trafficLights.init(this.graph);
        }
    }

    pause(): void {
        this.isRunning = false;
    }

    reset(): void {
        this.isRunning = false;
        this.physics.reset();
        this.trafficLights.reset(this.graph);
        this.updateDashboard();
        this.renderer.draw();
    }

    loop(timestamp: number): void {
        // lastTime is updated on every frame, paused or not, so a pause never builds up a backlog.
        // The clamp covers a hidden tab (rAF stalls) and a slow device. Stopgap, replaced by the
        // fixed step in CORE-02.
        const deltaTime = clampFrameDelta(timestamp - this.lastTime);
        this.lastTime = timestamp;

        if (this.isRunning) {
            this.trafficLights.update(deltaTime);
            this.physics.update(deltaTime, this.graph);
            this.updateDashboard();
        }

        // Render continuously to ensure canvas stays responsive even when sim is paused
        this.renderer.draw();

        requestAnimationFrame((t) => this.loop(t));
    }

    updateDashboard(): void {
        byId('metric-vehicles').innerText = String(this.physics.vehicles.length);
        byId('metric-inflow').innerText = this.physics.getSystemInflow() + ' veh/min';
        byId('metric-waiting').innerText = String(this.physics.getVehiclesWaitingToEnter());
        byId('metric-outflow').innerText = this.physics.getSystemOutflow() + ' veh/min';

        let avgJourney = 0;
        if (this.physics.completedJourneys > 0) {
            avgJourney = this.physics.totalJourneyTimesMs / this.physics.completedJourneys / 1000;
        }
        byId('metric-journey').innerText = avgJourney.toFixed(1) + 's';

        byId('metric-bottleneck').innerText = this.physics.currentBottleneckName;
    }
}

// Initialize the engine when the DOM is ready (or script is loaded as module)
new Engine();
