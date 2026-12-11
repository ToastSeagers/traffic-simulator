import type { SimMetrics } from '../sim';
import { byId } from './dom';

/** Writes the simulation's metrics into the dashboard panel. */
export function renderDashboard(metrics: SimMetrics): void {
    byId('metric-vehicles').innerText = String(metrics.vehicles);
    byId('metric-inflow').innerText = metrics.inflowPerMin + ' veh/min';
    byId('metric-waiting').innerText = String(metrics.waitingToEnter);
    byId('metric-outflow').innerText = metrics.outflowPerMin + ' veh/min';
    byId('metric-journey').innerText = metrics.avgJourneySeconds.toFixed(1) + 's';
    byId('metric-bottleneck').innerText = metrics.bottleneck;
}
