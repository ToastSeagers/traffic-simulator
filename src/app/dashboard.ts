import type { SimMetrics } from '../sim';
import { byId } from './dom';
import { dashboardRows, gridlockLine, statusLine } from './ui/metricsText';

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
}
