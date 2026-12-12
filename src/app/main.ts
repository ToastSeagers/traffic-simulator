import { Graph, Simulation } from '../sim';
import type { ChangeReason } from '../sim';
import { MapManager } from './map';
import { UIManager } from './ui';
import { SearchBox } from './ui/searchBox';
import { Renderer } from './renderer';
import {
    isBelowRequested,
    makeLoopLimits,
    MAX_SPEED_BUDGET_MS,
    planFrame,
    SpeedMeter,
} from './loop';
import type { LoopLimits, LoopState, Speed } from './loop';
import { SpeedControl } from './speedControl';
import { SeedControl } from './seedControl';
import { needsRedraw } from './canvasSize';
import { DashboardTimer, renderDashboard } from './dashboard';
import { byId } from './dom';
import { LiveCharts } from './ui/liveCharts';
import { startSession } from './startup';
import { initAnalytics } from './analytics';
import { showVersion } from './footer';
import { initTheme } from './ui/theme';
import { wireGuideLinks } from './ui/guideLinks';

class Engine {
    graph: Graph;
    mapManager: MapManager;
    simulation: Simulation;
    renderer: Renderer;
    uiManager: UIManager;
    isRunning: boolean;
    lastTime: number;
    speed: Speed = 1;
    readonly dashboardTimer = new DashboardTimer();
    speedControl: SpeedControl;
    seedControl: SeedControl;
    loopState: LoopState = { accumulator: 0 };
    readonly speedMeter = new SpeedMeter(1);
    private readonly loopLimits: LoopLimits;
    private readonly liveCharts: LiveCharts;

    constructor() {
        // Before the renderer, so its first palette is the theme the page is showing.
        initTheme(byId<HTMLButtonElement>('btn-theme'));
        wireGuideLinks();
        this.graph = new Graph();
        this.mapManager = new MapManager('leaflet-map');

        this.simulation = new Simulation(this.graph, { seed: this.graph.run.seed });
        this.loopLimits = makeLoopLimits(this.simulation.clock.dt);
        this.liveCharts = new LiveCharts(
            () => this.simulation.getSeries(),
            () => this.simulation.getMetrics()
        );

        this.renderer = new Renderer(
            'simulation-canvas',
            this.mapManager,
            this.graph,
            this.simulation.physics,
            this.simulation.trafficLights
        );
        this.uiManager = new UIManager(this.graph, this.renderer, this.mapManager);
        new SearchBox(this.mapManager);
        // A loaded map starts a fresh run: old vehicles and light timings must not carry over.
        this.uiManager.onGraphReplaced = () => {
            this.seedControl.setSeed(this.graph.run.seed);
            this.reset();
        };
        // Editing a map under live traffic has no meaningful result: pause on entering Edit Mode.
        this.uiManager.onEnterEdit = () => this.pause();
        this.graph.onChange((reason) => this.onGraphChanged(reason));

        // Bind map events
        this.mapManager.onMapClick((lat, lng) => {
            this.uiManager.handleMapClick(lat, lng);
            this.renderer.requestDraw();
        });

        this.mapManager.onMapChange(() => {
            // When panning/zooming, Leaflet moves. The canvas must redraw to keep overlays in sync.
            this.renderer.requestDraw();
        });

        // Loop control
        this.isRunning = false;
        // Start from now, not 0, so the first frame is not measured from the page's time origin.
        this.lastTime = performance.now();

        // UI Event overrides for simulation control
        byId('btn-start').addEventListener('click', () => this.start());
        byId('btn-pause').addEventListener('click', () => this.pause());
        byId('btn-reset').addEventListener('click', () => this.reset());
        this.speedControl = new SpeedControl((speed) => {
            this.speed = speed;
            this.speedMeter.clear();
        });

        // The run number is the simulation's seed, saved with the map. A new number starts a new run,
        // so the figures on screen always belong to the number shown.
        this.seedControl = new SeedControl((seed) => {
            this.graph.run.seed = seed;
            this.reset();
        });
        this.seedControl.setSeed(this.graph.run.seed);

        // Bring back the autosaved map, offer the examples and the welcome (UX-02, UX-07).
        startSession(this.graph, this.uiManager, this.mapManager);

        // Start the frame loop. It steps the simulation and draws only while running.
        requestAnimationFrame((t) => this.loop(t));

        // Initial draw
        this.renderer.requestDraw();
    }

    start(): void {
        if (!this.isRunning) {
            // Controllers are rebuilt on reset and on every map change, so keep them as they are
            // (Pause then Start must carry on with the same phase and timer). Safety net only:
            // build them if there is a traffic light but no controller yet.
            if (this.simulation.trafficLights.controllers.size === 0) {
                this.simulation.init();
            }
            this.isRunning = true;
            this.loopState.accumulator = 0;
            this.speedMeter.clear();
        }
    }

    /**
     * Called after every map edit. A run in progress cannot carry on over a changed map, so it is
     * reset and the user is told. With no run, only the lights are rebuilt, so a new traffic light
     * is coloured straight away. An import is not an edit: onGraphReplaced already resets for it.
     */
    onGraphChanged(reason: ChangeReason): void {
        if (reason === 'import') return;
        if (this.simulation.physics.vehicles.length > 0 || this.isRunning) {
            this.reset();
            this.uiManager.updateSelectionUI('Simulation reset because the map changed');
        } else {
            this.simulation.init();
        }
    }

    pause(): void {
        this.isRunning = false;
        this.speedControl.showAchieved(null, false);
    }

    reset(): void {
        this.isRunning = false;
        this.loopState.accumulator = 0;
        this.speedControl.showAchieved(null, false);
        this.simulation.reset(this.graph.run.seed); // the same number repeats the same traffic
        this.dashboardTimer.due(performance.now(), true);
        this.updateDashboard();
        this.renderer.requestDraw();
    }

    loop(timestamp: number): void {
        // lastTime is updated on every frame, paused or not, so a pause never builds up a backlog.
        // The real frame time is clamped (a hidden tab or a stall cannot jump the sim), and
        // planFrame adds nothing while paused.
        const realDelta = Math.min(
            Math.max((timestamp - this.lastTime) / 1000, 0),
            this.loopLimits.maxFrameDelta
        );
        this.lastTime = timestamp;

        if (this.isRunning) {
            const { steps } = planFrame(
                this.loopState,
                realDelta,
                this.speed,
                this.loopLimits,
                true
            );
            const started = performance.now();
            let ran = 0;
            while (ran < steps) {
                this.simulation.step();
                ran++;
                // At max, stop early once the frame's time budget is spent, so drawing stays smooth.
                if (this.speed === 'max' && performance.now() - started > MAX_SPEED_BUDGET_MS)
                    break;
            }
            this.speedMeter.record(ran * this.loopLimits.dt, realDelta);
            const achieved = this.speedMeter.value;
            this.speedControl.showAchieved(achieved, isBelowRequested(achieved, this.speed));
            if (this.dashboardTimer.due(timestamp)) this.updateDashboard();
        } else {
            planFrame(this.loopState, realDelta, this.speed, this.loopLimits, false);
        }

        // Draw every frame while the simulation runs. When paused, drawing is on request only
        // (map move, selection, edits, hover), so an idle page does no canvas work.
        if (needsRedraw(this.isRunning, false)) this.renderer.drawNow();

        requestAnimationFrame((t) => this.loop(t));
    }

    updateDashboard(): void {
        renderDashboard(this.simulation.getMetrics());
        this.liveCharts.refresh();
    }
}

// Initialize the engine when the DOM is ready (or script is loaded as module)
new Engine();

// Counts visits with Cloudflare Web Analytics, only in a production build that has a token.
initAnalytics();
showVersion();
