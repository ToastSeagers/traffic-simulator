import type { CorridorTrace } from '../../sim';
import { MISSING_COLOUR } from './palette';

/**
 * Draws a time-space diagram (ADV-06) on a canvas: distance along the road runs down the side,
 * time runs along the bottom. Each light is a horizontal bar of green, amber and red, so the
 * diagram reads left to right as that light's cycle. A vehicle is a line that slopes down as it
 * travels, and goes flat while it waits. A green wave shows as vehicle lines running through the
 * green bars without going flat. Dashed lines show where a car leaving the first light as its
 * green begins would be at the speed limit. Colours come from the page's CSS variables, so the
 * diagram follows the theme. The light colours are the ones the map uses.
 */

export interface TimeSpaceOptions {
    /** Speed (m/s) for the dashed wave lines, or null for none. */
    waveSpeed: number | null;
}

const css = (name: string): string =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || MISSING_COLOUR;

/** Round numbers for the time axis: 10, 20, 30, 60 ... enough for about eight labels. */
export function tickStep(span: number): number {
    for (const step of [5, 10, 15, 20, 30, 60, 120, 300]) if (span / step <= 9) return step;
    return 600;
}

export function drawTimeSpace(
    canvas: HTMLCanvasElement,
    trace: CorridorTrace,
    { waveSpeed }: TimeSpaceOptions
): void {
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 900;
    const height = canvas.clientHeight || 480;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const colours = {
        text: css('--text-colour'),
        quiet: css('--chart-text'),
        grid: css('--chart-grid'),
        green: css('--map-light-green'),
        amber: css('--map-light-amber'),
        red: css('--map-light-red'),
        car: css('--chart-1'),
    };
    const left = 120;
    const right = 16;
    const top = 20;
    const bottom = 38;
    const w = Math.max(10, width - left - right);
    const h = Math.max(10, height - top - bottom);
    const span = trace.to - trace.from;
    const x = (t: number): number => left + ((t - trace.from) / span) * w;
    const y = (metres: number): number => top + (metres / trace.length) * h;

    ctx.font = '12px system-ui, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';

    // Time axis and grid.
    const step = tickStep(span);
    ctx.strokeStyle = colours.grid;
    ctx.fillStyle = colours.quiet;
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    for (let t = 0; t <= span + 1e-6; t += step) {
        const px = Math.round(x(trace.from + t)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.lineTo(px, top + h);
        ctx.stroke();
        ctx.fillText(`${t}`, px, top + h + 14);
    }
    ctx.fillText('Seconds into the picture', left + w / 2, top + h + 30);

    // Each light: a faint line across, its name on the left, and the bar of its colours.
    ctx.textAlign = 'right';
    for (const light of trace.lights) {
        const py = y(light.position);
        ctx.strokeStyle = colours.grid;
        ctx.beginPath();
        ctx.moveTo(left, Math.round(py) + 0.5);
        ctx.lineTo(left + w, Math.round(py) + 0.5);
        ctx.stroke();
        ctx.fillStyle = colours.text;
        ctx.fillText(light.name, left - 8, py - 6);
        ctx.fillStyle = colours.quiet;
        ctx.fillText(`${Math.round(light.position)} m`, left - 8, py + 8);
        for (const bar of light.bars) {
            ctx.fillStyle =
                bar.state === 'green'
                    ? colours.green
                    : bar.state === 'amber'
                      ? colours.amber
                      : colours.red;
            ctx.fillRect(x(bar.start), py - 5, Math.max(1, x(bar.end) - x(bar.start)), 10);
        }
    }

    // The clip keeps lines inside the plot.
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();

    if (waveSpeed !== null && trace.lights[0]) {
        ctx.strokeStyle = colours.green;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        const first = trace.lights[0];
        for (const bar of first.bars) {
            if (bar.state !== 'green') continue;
            ctx.beginPath();
            ctx.moveTo(x(bar.start), y(first.position));
            ctx.lineTo(x(bar.start + (trace.length - first.position) / waveSpeed), y(trace.length));
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }

    ctx.strokeStyle = colours.car;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1.2;
    for (const v of trace.vehicles) {
        ctx.beginPath();
        v.points.forEach(([t, p], i) => {
            if (i === 0) ctx.moveTo(x(t), y(p));
            else ctx.lineTo(x(t), y(p));
        });
        ctx.stroke();
    }
    ctx.restore();
}

/** A sentence for screen readers and the page: what the picture shows. */
export function describeTrace(trace: CorridorTrace, groupName: string): string {
    const names = trace.lights.map((l) => l.name).join(', ');
    const all =
        trace.stopsPerVehicle === null
            ? ''
            : ` All vehicles that finished their trip, on any route, stopped ${trace.stopsPerVehicle.toFixed(2)} times on average.`;
    const through =
        trace.endToEndStops === null
            ? ' No vehicle drove the whole route in this picture.'
            : ` The ${trace.endToEndCount} vehicles that drove the whole route stopped ${trace.endToEndStops.toFixed(2)} times on average, which is what a green wave is for.`;
    const stops = through + all;
    return `${groupName}: ${trace.lights.length} lights (${names}) over ${Math.round(trace.length)} m, ${Math.round(trace.to - trace.from)} seconds of a simulated run.${stops}`;
}
