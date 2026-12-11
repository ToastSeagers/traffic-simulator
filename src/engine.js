import { MapManager } from './map.js';
import { Graph } from './graph.js';
import { UIManager } from './ui.js';
import { Renderer } from './renderer.js';
import { TrafficLightSystem } from './trafficLights.js';
import { PhysicsEngine } from './physics.js';
import { clampFrameDelta } from './loopTiming.js';

class Engine {
    constructor() {
        this.graph = new Graph();
        this.mapManager = new MapManager('leaflet-map');
        
        this.trafficLights = new TrafficLightSystem();
        this.physics = new PhysicsEngine(this.trafficLights);
        
        this.renderer = new Renderer('simulation-canvas', this.mapManager, this.graph, this.physics, this.trafficLights);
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
        document.getElementById('btn-start').addEventListener('click', () => this.start());
        document.getElementById('btn-pause').addEventListener('click', () => this.pause());
        document.getElementById('btn-reset').addEventListener('click', () => this.reset());

        // Start rendering loop (always running to draw the canvas, physics updates only when isRunning=true)
        requestAnimationFrame((t) => this.loop(t));
        
        // Initial draw
        this.renderer.draw();
    }

    start() {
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
    onGraphChanged(reason) {
        if (reason === 'import') return;
        if (this.physics.vehicles.length > 0 || this.isRunning) {
            this.reset();
            this.uiManager.updateSelectionUI('Simulation reset because the map changed');
        } else {
            this.trafficLights.init(this.graph);
        }
    }

    pause() {
        this.isRunning = false;
    }

    reset() {
        this.isRunning = false;
        this.physics.reset();
        this.trafficLights.reset(this.graph);
        this.updateDashboard();
        this.renderer.draw();
    }

    loop(timestamp) {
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

    updateDashboard() {
        document.getElementById('metric-vehicles').innerText = this.physics.vehicles.length;
        document.getElementById('metric-inflow').innerText = this.physics.getSystemInflow() + ' veh/min';
        document.getElementById('metric-waiting').innerText = this.physics.getVehiclesWaitingToEnter();
        document.getElementById('metric-outflow').innerText = this.physics.getSystemOutflow() + ' veh/min';
        
        let avgJourney = 0;
        if (this.physics.completedJourneys > 0) {
            avgJourney = (this.physics.totalJourneyTimesMs / this.physics.completedJourneys) / 1000;
        }
        document.getElementById('metric-journey').innerText = avgJourney.toFixed(1) + 's';
        
        document.getElementById('metric-bottleneck').innerText = this.physics.currentBottleneckName;
    }
}

// Initialize the engine when the DOM is ready (or script is loaded as module)
const engine = new Engine();
