/*
 * Chart scaling, ticks and downsampling (EXP-04). Pure functions with no DOM, so they are tested
 * without a page. `chart.ts` draws what `buildChart` returns.
 *
 * All x values are simulated seconds (never wall-clock time). All lines in one chart share the
 * same x values (`ChartSpec.t`), so a table row is one time with one value per line.
 */

export interface ChartLineSpec {
    id: string;
    /** Name shown in the legend and the table. */
    label: string;
    /** One value per entry of `ChartSpec.t`; null where there is nothing to draw. */
    y: readonly (number | null)[];
}

export interface ChartSpec {
    id: string;
    title: string;
    /** Y axis title with the unit, for example "Cars". */
    yTitle: string;
    /** Whole numbers only: no ticks at 0.5 for a count of cars. */
    integer: boolean;
    /** Simulated seconds, increasing. */
    t: readonly number[];
    lines: readonly ChartLineSpec[];
    /** The warm-up ends here (simulated seconds), or null when there is none to mark. */
    warmupSeconds: number | null;
    /** Number of decimals when a value is quoted in words. */
    decimals: number;
    /** Unit after a value in the words, for example " s" for seconds; none for counts. */
    unit?: string;
}

export interface Point {
    t: number;
    y: number;
}

export interface Tick {
    value: number;
    label: string;
}

/** The most points one line draws. More are averaged into buckets (a 4-hour run stays light). */
export const MAX_LINE_POINTS = 300;
/** The most rows in the text table. */
export const MAX_TABLE_ROWS = 12;
/** Dash patterns that tell lines apart without colour (index = line number). */
export const DASH_PATTERNS: readonly string[] = ['', '6 3', '2 3', '8 3 2 3'];

function niceStep(raw: number): number {
    const power = 10 ** Math.floor(Math.log10(raw));
    const f = raw / power;
    const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return m * power;
}

function tidy(value: number): number {
    return Number(value.toFixed(10));
}

/** Round tick values from `min` to `max` (widened to the next step). `integer` keeps steps at 1 or more. */
export function niceTicks(
    min: number,
    max: number,
    target = 4,
    integer = false
): { min: number; max: number; step: number; ticks: number[] } {
    let hi = max;
    if (!(hi > min)) hi = min + 1;
    let step = niceStep((hi - min) / Math.max(1, target));
    if (integer) step = Math.max(1, step);
    const lo = tidy(Math.floor(min / step + 1e-9) * step);
    const top = tidy(Math.ceil(hi / step - 1e-9) * step);
    const count = Math.round((top - lo) / step);
    const ticks: number[] = [];
    for (let i = 0; i <= count; i++) ticks.push(tidy(lo + i * step));
    return { min: lo, max: top, step, ticks };
}

const TIME_STEPS = [
    10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 43200, 86400,
];

/** "m:ss" for the short axes. */
function clock(seconds: number): string {
    const total = Math.round(seconds);
    const s = total % 60;
    return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`;
}

/** Time ticks for an axis from `t0` to `t1` simulated seconds, with the axis title naming the unit. */
export function timeTicks(
    t0: number,
    t1: number,
    target = 4
): { ticks: Tick[]; axisTitle: string } {
    const span = Math.max(1, t1 - t0);
    const step = TIME_STEPS.find((s) => span / s <= target) ?? 86400;
    let mode: 'clock' | 'minutes' | 'hours';
    if (step < 60) mode = 'clock';
    else if (t1 < 3600) mode = 'minutes';
    else mode = 'hours';
    const ticks: Tick[] = [];
    for (let v = Math.ceil(t0 / step) * step; v <= t1 + 1e-9; v += step) {
        let label: string;
        if (mode === 'clock') label = clock(v);
        else if (mode === 'minutes') label = String(Math.round(v / 60));
        else {
            const minutes = Math.round(v / 60);
            const m = minutes % 60;
            label = `${Math.floor(minutes / 60)}:${m < 10 ? '0' : ''}${m}`;
        }
        ticks.push({ value: v, label });
    }
    const axisTitle =
        mode === 'clock'
            ? 'Simulated time (min:s)'
            : mode === 'minutes'
              ? 'Simulated time (minutes)'
              : 'Simulated time (hours:minutes)';
    return { ticks, axisTitle };
}

/** Maps a value in [d0, d1] to [r0, r1]. A flat domain maps to the start of the range. */
export function linearScale(
    d0: number,
    d1: number,
    r0: number,
    r1: number
): (value: number) => number {
    const span = d1 - d0;
    return (value) => (span === 0 ? r0 : r0 + ((value - d0) / span) * (r1 - r0));
}

/**
 * The points of one line, at most `maxPoints`. Longer series are cut into equal buckets and each
 * bucket is averaged (time and value), so the shape stays and the point count is capped. Nulls
 * are left out (a bucket with only nulls draws nothing).
 */
export function downsample(
    t: readonly number[],
    y: readonly (number | null)[],
    maxPoints = MAX_LINE_POINTS
): Point[] {
    const n = Math.min(t.length, y.length);
    const bucket = Math.max(1, Math.ceil(n / Math.max(1, maxPoints)));
    const out: Point[] = [];
    for (let i = 0; i < n; i += bucket) {
        let tSum = 0;
        let ySum = 0;
        let count = 0;
        const end = Math.min(n, i + bucket);
        for (let j = i; j < end; j++) {
            const v = y[j];
            if (v === null || v === undefined || !Number.isFinite(v)) continue;
            tSum += t[j] ?? 0;
            ySum += v;
            count++;
        }
        if (count > 0) out.push({ t: tSum / count, y: ySum / count });
    }
    return out;
}

/**
 * Mean over the last `window` entries of `sum / count`, as a ratio of sums (so a second with ten
 * cars weighs more than a second with one). Null where the window holds no vehicles.
 */
export function rollingRatio(
    sum: readonly number[],
    count: readonly number[],
    window: number
): (number | null)[] {
    const out: (number | null)[] = [];
    let s = 0;
    let c = 0;
    for (let i = 0; i < sum.length; i++) {
        s += sum[i] ?? 0;
        c += count[i] ?? 0;
        if (i >= window) {
            s -= sum[i - window] ?? 0;
            c -= count[i - window] ?? 0;
        }
        out.push(c > 0 ? s / c : null);
    }
    return out;
}

/** Text-table rows: up to `maxRows` evenly spaced times, with the raw value of every line. */
export function tableRows(
    spec: ChartSpec,
    maxRows = MAX_TABLE_ROWS
): { t: number; values: (number | null)[] }[] {
    const n = spec.t.length;
    if (n === 0) return [];
    const rows = Math.min(n, maxRows);
    const out: { t: number; values: (number | null)[] }[] = [];
    let last = -1;
    for (let k = 0; k < rows; k++) {
        const i = rows === 1 ? n - 1 : Math.round((k * (n - 1)) / (rows - 1));
        if (i === last) continue;
        last = i;
        out.push({ t: spec.t[i] ?? 0, values: spec.lines.map((l) => l.y[i] ?? null) });
    }
    return out;
}

/** The index of the entry of `t` nearest to `value` (t is increasing). -1 when empty. */
export function nearestIndex(t: readonly number[], value: number): number {
    if (t.length === 0) return -1;
    let lo = 0;
    let hi = t.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if ((t[mid] ?? 0) <= value) lo = mid;
        else hi = mid;
    }
    return Math.abs((t[lo] ?? 0) - value) <= Math.abs((t[hi] ?? 0) - value) ? lo : hi;
}

export interface ChartSize {
    width: number;
    height: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface ChartLineModel {
    id: string;
    label: string;
    dash: string;
    /** 0-based position, for the colour variable and the dash pattern. */
    index: number;
    /** SVG path data, empty when the line has no points. */
    path: string;
    /** Number of points drawn. */
    points: number;
}

export interface ChartModel {
    size: ChartSize;
    plot: { x: number; y: number; width: number; height: number };
    xTicks: { x: number; label: string }[];
    yTicks: { y: number; label: string }[];
    xTitle: string;
    lines: ChartLineModel[];
    /** The shaded warm-up band across the plot (x range), or null. */
    warmup: { x0: number; x1: number } | null;
    /** True when there is nothing to draw yet. */
    empty: boolean;
    xDomain: [number, number];
    yDomain: [number, number];
    /** Maps simulated seconds to a pixel x (for the hover marker). */
    xOf: (t: number) => number;
}

/** A shortest x span so a run in its first seconds is not stretched across the whole width. */
export const MIN_X_SPAN = 60;

function numberLabel(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Builds everything the drawing needs: scales, ticks, paths. The x axis is fixed to the data's span. */
export function buildChart(spec: ChartSpec, size: ChartSize): ChartModel {
    const plot = {
        x: size.left,
        y: size.top,
        width: size.width - size.left - size.right,
        height: size.height - size.top - size.bottom,
    };
    const n = spec.t.length;
    const t0 = n > 0 ? (spec.t[0] ?? 0) : 0;
    const tLast = n > 0 ? (spec.t[n - 1] ?? 0) : 0;
    const t1 = Math.max(tLast, t0 + MIN_X_SPAN);

    let yMax = 0;
    let any = false;
    for (const line of spec.lines) {
        for (const v of line.y) {
            if (v !== null && Number.isFinite(v)) {
                any = true;
                if (v > yMax) yMax = v;
            }
        }
    }
    const yTicks = niceTicks(0, any ? yMax : spec.integer ? 4 : 1, 4, spec.integer);
    const xScale = linearScale(t0, t1, plot.x, plot.x + plot.width);
    const yScale = linearScale(yTicks.min, yTicks.max, plot.y + plot.height, plot.y);
    const time = timeTicks(t0, t1);

    const lines: ChartLineModel[] = spec.lines.map((line, index) => {
        const pts = downsample(spec.t, line.y);
        const path = pts
            .map(
                (p, i) =>
                    `${i === 0 ? 'M' : 'L'}${xScale(p.t).toFixed(1)} ${yScale(p.y).toFixed(1)}`
            )
            .join('');
        return {
            id: line.id,
            label: line.label,
            dash: DASH_PATTERNS[index % DASH_PATTERNS.length] ?? '',
            index,
            path,
            points: pts.length,
        };
    });

    let warmup: ChartModel['warmup'] = null;
    if (spec.warmupSeconds !== null && spec.warmupSeconds > t0) {
        const end = Math.min(spec.warmupSeconds, t1);
        warmup = { x0: xScale(t0), x1: xScale(end) };
    }

    return {
        size,
        plot,
        xTicks: time.ticks.map((tick) => ({ x: xScale(tick.value), label: tick.label })),
        yTicks: yTicks.ticks.map((value) => ({ y: yScale(value), label: numberLabel(value) })),
        xTitle: time.axisTitle,
        lines,
        warmup,
        empty: !any,
        xDomain: [t0, t1],
        yDomain: [yTicks.min, yTicks.max],
        xOf: xScale,
    };
}
