import type { MetricSeries, SimMetrics } from '../../sim';
import { byId } from '../dom';
import { ChartSet } from './chart';
import { liveChartSpecs } from './chartData';

/**
 * The Charts box under the Dashboard (EXP-04). It redraws on the dashboard's 4 Hz timer, and only
 * while it is open and the simulated time has moved, so a paused run costs nothing and reset
 * clears the lines (the series is empty again).
 */
export class LiveCharts {
    private readonly box = byId<HTMLDetailsElement>('live-charts');
    private readonly set = new ChartSet(byId('live-charts-body'));
    private lastSignature = '';

    constructor(
        private readonly readSeries: () => MetricSeries,
        private readonly readMetrics: () => SimMetrics
    ) {
        this.box.addEventListener('toggle', () => {
            this.lastSignature = '';
            this.refresh();
        });
    }

    refresh(): void {
        if (!this.box.open) return;
        const series = this.readSeries();
        const last = series.t.length > 0 ? series.t[series.t.length - 1] : -1;
        const signature = `${series.t.length}:${last}`;
        if (signature === this.lastSignature) return;
        this.lastSignature = signature;
        this.set.update(liveChartSpecs(series, this.readMetrics()));
    }
}
