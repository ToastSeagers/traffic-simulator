import { vehicleType } from '../sim';
import type { SimMetrics } from '../sim';
import { byId } from './dom';
import {
    dashboardRows,
    formatJourney,
    formatSeconds,
    gridlockLine,
    hasMixedTypes,
    statusLine,
} from './ui/metricsText';

/** How often the dashboard is rewritten while the simulation runs: 4 times a second, not every frame. */
export const DASHBOARD_INTERVAL_MS = 250;

/**
 * Decides whether the dashboard is due. The loop calls it every frame with the frame's time; it
 * says yes once `DASHBOARD_INTERVAL_MS` has passed since the last yes, or when `force` is true
 * (after Reset, so the numbers go back to zero at once). Pure apart from its own state.
 */
export class DashboardTimer {
    private last = -Infinity;

    due(nowMs: number, force = false): boolean {
        if (!force && nowMs - this.last < DASHBOARD_INTERVAL_MS) return false;
        this.last = nowMs;
        return true;
    }
}

/** Writes the simulation's metrics into the dashboard panel. */
export function renderDashboard(metrics: SimMetrics): void {
    const rows = dashboardRows(metrics);
    byId('metric-status').textContent = statusLine(metrics);
    const gridlock = gridlockLine(metrics);
    const banner = byId('metric-gridlock');
    banner.hidden = gridlock === null;
    banner.textContent = gridlock ?? '';
    byId('metric-vehicles').textContent = rows.vehicles ?? '';
    byId('metric-waiting').textContent = rows.waiting ?? '';
    byId('metric-delay').textContent = rows.delay ?? '';
    const worst = byId('metric-bottleneck');
    worst.textContent = rows.worst ?? '';
    worst.title = rows.worst ?? ''; // the full name when it is cut short
    byId('metric-queues').textContent = rows.queues ?? '';
    byId('metric-stops').textContent = rows.stops ?? '';
    byId('metric-throughput').textContent = rows.throughput ?? '';
    byId('metric-journey').textContent = rows.journey ?? '';
    renderTypes(metrics);
}

/** The ids of the types the legend shows now, so it is only rebuilt when they change. */
let legendKey = '';

/**
 * The by-type table and the map legend (ADV-04). Both appear only once the run has had something
 * besides cars, so an all-cars map looks as it always did.
 */
function renderTypes(metrics: SimMetrics): void {
    const mixed = hasMixedTypes(metrics);
    byId('metric-types').hidden = !mixed;
    const legend = byId('vehicle-legend');
    legend.hidden = !mixed;
    if (!mixed) {
        legendKey = '';
        return;
    }
    const body = byId('metric-types-body');
    body.textContent = '';
    for (const t of metrics.byType) {
        const tr = document.createElement('tr');
        for (const text of [
            t.label,
            String(t.completed),
            formatJourney(t.meanTravelTime),
            formatSeconds(t.meanDelay),
        ]) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
        }
        body.appendChild(tr);
    }
    const key = metrics.byType.map((t) => t.id).join();
    if (key === legendKey) return;
    legendKey = key;
    legend.textContent = '';
    for (const t of metrics.byType) {
        const type = vehicleType(t.id);
        const li = document.createElement('li');
        const swatch = document.createElement('span');
        swatch.className = 'vehicle-swatch';
        swatch.style.backgroundColor = `var(${type.colourVar})`;
        swatch.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.textContent = type.label;
        const size = document.createElement('span');
        size.className = 'vehicle-size';
        size.textContent = `${type.length} m`;
        li.append(swatch, name, size);
        legend.appendChild(li);
    }
}
