import type { SimMetrics, TypeMetrics } from '../../sim';

/*
 * The metrics in plain words, for the Dashboard and the Fast run list. Pure functions, so they
 * are tested without a page. The exact definitions are in src/sim/metrics.ts and public/help.md.
 */

const NONE = 'None yet';

/** A duration in seconds as "32 min 10 s" style words. */
export function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h} h ${m} min`;
    if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
    return `${s} s`;
}

/** Seconds with one decimal, "12.4 s", or "None yet". */
export function formatSeconds(seconds: number | null): string {
    return seconds === null ? NONE : `${seconds.toFixed(1)} s`;
}

/** Minutes and seconds, "3:07". */
export function formatClock(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    const s = total % 60;
    return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`;
}

/** A journey time: "45 s" under two minutes, else "3 min 7 s"; "None yet" when nothing has finished. */
export function formatJourney(seconds: number | null): string {
    if (seconds === null) return NONE;
    const total = Math.round(seconds);
    if (total < 120) return `${total} s`;
    const s = total % 60;
    return `${Math.floor(total / 60)} min${s > 0 ? ` ${s} s` : ''}`;
}

/** A whole number of vehicles an hour, or "None yet". */
export function formatPerHour(perHour: number | null): string {
    return perHour === null ? NONE : `${Math.round(perHour).toLocaleString('en-ZA')} veh/h`;
}

/**
 * The worst approach as "41.2 s: Murray Road, from North", or "None yet". The delay comes first so
 * it is never the part a narrow panel cuts off.
 */
export function formatWorst(metrics: SimMetrics): string {
    const { bottleneck } = metrics;
    return bottleneck === null ? NONE : `${bottleneck.meanDelay.toFixed(1)} s: ${bottleneck.label}`;
}

/**
 * Queue now and the longest seen after the warm-up, "3 now, longest 9". During the warm-up the
 * longest is not measured yet, so it says so rather than showing 0 next to a real queue.
 */
export function formatQueues(metrics: SimMetrics): string {
    if (!metrics.measuring) return `${metrics.queueNow} now, longest not measured yet`;
    const longest = metrics.approaches.reduce((max, a) => Math.max(max, a.maxQueue), 0);
    return `${metrics.queueNow} now, longest ${longest}`;
}

/** The line above the figures: warming up, measuring, or nothing to say yet. */
export function statusLine(metrics: SimMetrics): string {
    if (!metrics.measuring) {
        const left = metrics.warmupSeconds - metrics.t;
        return `Warming up: figures start in ${formatClock(left)}`;
    }
    return `Figures cover the last ${formatClock(metrics.window.seconds)} (after a ${formatClock(metrics.warmupSeconds)} warm-up)`;
}

/** The gridlock warning, or null when there is none. */
export function gridlockLine(metrics: SimMetrics): string | null {
    if (!metrics.gridlocked) return null;
    const at = metrics.gridlockedAt === null ? '' : ` at ${formatClock(metrics.gridlockedAt)}`;
    return `Gridlock${at}: no car crossed a junction or finished for 5 minutes. Treat these figures with care.`;
}

/** True when the run has had anything but cars, so a breakdown by type is worth showing. */
export function hasMixedTypes(metrics: SimMetrics): boolean {
    return metrics.byType.some((t) => t.id !== 'car');
}

/** One type's figures in a line: "34 finished, journey 2 min 5 s, delay 4.1 s". */
export function typeLine(t: TypeMetrics): string {
    return `${t.completed} finished, journey ${formatJourney(t.meanTravelTime)}, delay ${formatSeconds(t.meanDelay)}`;
}

/** Label and value pairs for the Dashboard, after the warm-up only (except the two counts). */
export function dashboardRows(metrics: SimMetrics): Record<string, string> {
    const w = metrics.window;
    return {
        vehicles: String(metrics.totals.inNetwork),
        waiting: String(metrics.totals.waitingToEnter),
        delay: formatSeconds(w.meanDelay),
        worst: formatWorst(metrics),
        queues: formatQueues(metrics),
        stops: w.stopsPerVehicle === null ? NONE : w.stopsPerVehicle.toFixed(2),
        throughput: formatPerHour(w.throughputPerHour),
        journey: formatJourney(w.meanTravelTime),
    };
}

/** "Lane changes per car", only on a run where cars changed lane (a map with one lane everywhere never does). */
function laneChangeRow(perVehicle: number | null | undefined): [string, string][] {
    return perVehicle === null || perVehicle === undefined || perVehicle <= 0
        ? []
        : [['Lane changes per car', perVehicle.toFixed(2)]];
}

/**
 * Taxi and bus stops (ADV-05): how many, how long they stood, and the delay they caused. Only on a
 * run where a taxi or bus stopped, so every other run lists exactly what it did.
 */
function stopRows(stops: SimMetrics['stops']): [string, string][] {
    if (stops === undefined) return [];
    const hails = stops.hailed > 0 ? `, ${stops.hailed} of them hails` : '';
    const perStop =
        stops.made > 0
            ? `, ${formatJourney(stops.delayCausedSeconds / stops.made)} for each stop`
            : '';
    return [
        ['Taxi and bus stops', `${stops.made}${hails}`],
        ['Time taxis and buses stood at stops', formatJourney(stops.dwellSeconds)],
        [
            'Delay caused by stopped taxis and buses',
            `${formatJourney(stops.delayCausedSeconds)} in all${perStop}`,
        ],
    ];
}

/** The Fast run list: the same figures plus the run's counts. */
export function resultRows(metrics: SimMetrics): [string, string][] {
    const rows = dashboardRows(metrics);
    const w = metrics.window;
    const byType: [string, string][] = hasMixedTypes(metrics)
        ? metrics.byType.map((t): [string, string] => [t.label, typeLine(t)])
        : [];
    return [
        ['Mean delay at junctions', rows.delay],
        ['Worst approach by delay', rows.worst],
        ['Queues, now and longest', rows.queues],
        ['Stops per car', rows.stops],
        ...laneChangeRow(w.laneChangesPerVehicle),
        ...stopRows(metrics.stops),
        ['Throughput', rows.throughput],
        ['Journey time, with waiting to enter', formatJourney(w.meanTravelTime)],
        ['Journey time, on the roads', formatJourney(w.meanTravelTimeInNetwork)],
        ['Average speed', w.meanSpeed === null ? NONE : `${Math.round(w.meanSpeed * 3.6)} km/h`],
        ['Cars that finished', String(w.completed)],
        ['Still on the map at the end', String(metrics.totals.inNetwork)],
        ['Still waiting to enter at the end', String(metrics.totals.waitingToEnter)],
        ...byType,
    ];
}
