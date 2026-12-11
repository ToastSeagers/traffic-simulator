import './chart.css';
import { buildChart, nearestIndex, tableRows } from './chartScale';
import type { ChartModel, ChartSize, ChartSpec } from './chartScale';

/*
 * Draws the charts of EXP-04 as small SVG figures (no library). The numbers and scales come from
 * chartScale.ts. Each figure has a legend, a readout under the pointer, and a text table in a
 * <details> as the alternative to the picture. Colours are the --chart-* variables in index.css.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIZE: ChartSize = { width: 320, height: 150, left: 34, right: 8, top: 8, bottom: 32 };

/** "3:07" for a simulated time. */
export function clockText(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    const s = total % 60;
    return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`;
}

/** A value in words: whole for counts, one decimal for seconds, with the unit if there is one. */
export function valueText(value: number | null, decimals: number, unit = ''): string {
    return value === null ? 'none' : `${value.toFixed(decimals)}${unit}`;
}

function svgEl(name: string, attrs: Record<string, string | number>, parent?: Element): SVGElement {
    const el = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    parent?.appendChild(el);
    return el;
}

/** The one-sentence description read out for the picture. */
export function describeChart(spec: ChartSpec): string {
    const n = spec.t.length;
    if (n === 0) return `${spec.title}: nothing to show yet.`;
    const last = n - 1;
    const parts = spec.lines.map(
        (l) => `${l.label} ${valueText(l.y[last] ?? null, spec.decimals, spec.unit)}`
    );
    return `${spec.title}, from ${clockText(spec.t[0] ?? 0)} to ${clockText(spec.t[last] ?? 0)} of simulated time. Latest: ${parts.join(', ')}. The table below has the numbers.`;
}

class ChartFigure {
    readonly root: HTMLElement;
    private readonly legend: HTMLUListElement;
    private readonly svg: SVGSVGElement;
    private readonly readout: HTMLElement;
    private readonly details: HTMLDetailsElement;
    private readonly table: HTMLTableElement;
    private spec: ChartSpec | null = null;
    private model: ChartModel | null = null;
    private hoverIndex = -1;

    constructor(id: string) {
        this.root = document.createElement('figure');
        this.root.className = 'chart';
        this.root.dataset.chart = id;
        const caption = document.createElement('figcaption');
        caption.className = 'chart-title';
        this.legend = document.createElement('ul');
        this.legend.className = 'chart-legend';
        this.svg = document.createElementNS(SVG_NS, 'svg');
        this.svg.setAttribute('viewBox', `0 0 ${SIZE.width} ${SIZE.height}`);
        this.svg.setAttribute('class', 'chart-svg');
        this.svg.setAttribute('role', 'img');
        this.readout = document.createElement('p');
        this.readout.className = 'chart-readout';
        this.details = document.createElement('details');
        this.details.className = 'chart-details';
        const summary = document.createElement('summary');
        summary.textContent = 'Show the numbers';
        this.table = document.createElement('table');
        this.table.className = 'chart-table';
        this.details.append(summary, this.table);
        this.root.append(caption, this.legend, this.svg, this.readout, this.details);
        this.svg.addEventListener('pointermove', (e) => this.onPointer(e));
        this.svg.addEventListener('pointerleave', () => this.setHover(-1));
        this.details.addEventListener('toggle', () => this.drawTable());
    }

    private onPointer(e: PointerEvent): void {
        if (!this.spec || !this.model) return;
        const box = this.svg.getBoundingClientRect();
        if (box.width === 0) return;
        const x = ((e.clientX - box.left) / box.width) * SIZE.width;
        const { plot, xDomain } = this.model;
        const frac = (x - plot.x) / plot.width;
        const t = xDomain[0] + Math.min(1, Math.max(0, frac)) * (xDomain[1] - xDomain[0]);
        this.setHover(nearestIndex(this.spec.t, t));
    }

    private setHover(index: number): void {
        if (index === this.hoverIndex) return;
        this.hoverIndex = index;
        if (this.spec) this.draw(this.spec);
    }

    draw(spec: ChartSpec): void {
        this.spec = spec;
        const model = buildChart(spec, SIZE);
        this.model = model;
        this.root.querySelector('.chart-title')!.textContent = spec.title;
        this.svg.setAttribute('aria-label', describeChart(spec));
        this.svg.replaceChildren();
        const { plot } = model;

        if (model.warmup) {
            svgEl(
                'rect',
                {
                    class: 'chart-warmup',
                    x: model.warmup.x0,
                    y: plot.y,
                    width: Math.max(0, model.warmup.x1 - model.warmup.x0),
                    height: plot.height,
                },
                this.svg
            );
        }
        for (const tick of model.yTicks) {
            svgEl(
                'line',
                {
                    class: 'chart-grid',
                    x1: plot.x,
                    x2: plot.x + plot.width,
                    y1: tick.y,
                    y2: tick.y,
                },
                this.svg
            );
            const label = svgEl(
                'text',
                { class: 'chart-tick', x: plot.x - 4, y: tick.y + 3, 'text-anchor': 'end' },
                this.svg
            );
            label.textContent = tick.label;
        }
        for (const tick of model.xTicks) {
            svgEl(
                'line',
                {
                    class: 'chart-axis',
                    x1: tick.x,
                    x2: tick.x,
                    y1: plot.y + plot.height,
                    y2: plot.y + plot.height + 3,
                },
                this.svg
            );
            const label = svgEl(
                'text',
                {
                    class: 'chart-tick',
                    x: tick.x,
                    y: plot.y + plot.height + 13,
                    'text-anchor': 'middle',
                },
                this.svg
            );
            label.textContent = tick.label;
        }
        svgEl(
            'line',
            {
                class: 'chart-axis',
                x1: plot.x,
                x2: plot.x + plot.width,
                y1: plot.y + plot.height,
                y2: plot.y + plot.height,
            },
            this.svg
        );
        const xTitle = svgEl(
            'text',
            {
                class: 'chart-axis-title',
                x: plot.x + plot.width / 2,
                y: SIZE.height - 3,
                'text-anchor': 'middle',
            },
            this.svg
        );
        xTitle.textContent = model.xTitle;
        const yTitle = svgEl(
            'text',
            {
                class: 'chart-axis-title',
                transform: `translate(9 ${plot.y + plot.height / 2}) rotate(-90)`,
                'text-anchor': 'middle',
            },
            this.svg
        );
        yTitle.textContent = spec.yTitle;
        if (model.warmup) {
            const w = svgEl(
                'text',
                { class: 'chart-note', x: model.warmup.x0 + 3, y: plot.y + 10 },
                this.svg
            );
            if (model.warmup.x1 - model.warmup.x0 > 50) w.textContent = 'Warm-up';
        }
        for (const line of model.lines) {
            if (line.path === '') continue;
            svgEl(
                'path',
                {
                    class: `chart-line chart-line-${line.index}`,
                    d: line.path,
                    ...(line.dash === '' ? {} : { 'stroke-dasharray': line.dash }),
                },
                this.svg
            );
        }
        if (this.hoverIndex >= 0 && spec.t[this.hoverIndex] !== undefined) {
            const x = model.xOf(spec.t[this.hoverIndex] ?? 0);
            svgEl(
                'line',
                { class: 'chart-cursor', x1: x, x2: x, y1: plot.y, y2: plot.y + plot.height },
                this.svg
            );
        }

        this.drawLegend(spec, model);
        this.readout.textContent = this.readoutText(spec);
        this.drawTable();
    }

    private drawLegend(spec: ChartSpec, model: ChartModel): void {
        this.legend.hidden = spec.lines.length < 2;
        this.legend.replaceChildren();
        for (const line of model.lines) {
            const item = document.createElement('li');
            const swatch = document.createElementNS(SVG_NS, 'svg');
            swatch.setAttribute('class', 'chart-swatch');
            swatch.setAttribute('viewBox', '0 0 24 8');
            swatch.setAttribute('aria-hidden', 'true');
            svgEl(
                'line',
                {
                    class: `chart-line chart-line-${line.index}`,
                    x1: 0,
                    x2: 24,
                    y1: 4,
                    y2: 4,
                    ...(line.dash === '' ? {} : { 'stroke-dasharray': line.dash }),
                },
                swatch
            );
            const text = document.createElement('span');
            text.textContent = line.label;
            item.append(swatch, text);
            this.legend.appendChild(item);
        }
    }

    private readoutText(spec: ChartSpec): string {
        const n = spec.t.length;
        if (n === 0) return 'Nothing to show yet.';
        const i = this.hoverIndex >= 0 ? this.hoverIndex : n - 1;
        const at = this.hoverIndex >= 0 ? 'At' : 'Latest, at';
        const parts = spec.lines.map(
            (l) => `${l.label} ${valueText(l.y[i] ?? null, spec.decimals, spec.unit)}`
        );
        return `${at} ${clockText(spec.t[i] ?? 0)}: ${parts.join(', ')}`;
    }

    private drawTable(): void {
        if (!this.details.open || !this.spec) return;
        const spec = this.spec;
        const head = document.createElement('tr');
        const time = document.createElement('th');
        time.scope = 'col';
        time.textContent = 'Time';
        head.appendChild(time);
        for (const line of spec.lines) {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = line.label;
            head.appendChild(th);
        }
        const rows = tableRows(spec).map((row) => {
            const tr = document.createElement('tr');
            const th = document.createElement('th');
            th.scope = 'row';
            th.textContent = clockText(row.t);
            tr.appendChild(th);
            for (const v of row.values) {
                const td = document.createElement('td');
                td.textContent = valueText(v, spec.decimals);
                tr.appendChild(td);
            }
            return tr;
        });
        this.table.replaceChildren(head, ...rows);
    }
}

/** A set of chart figures in one container, one per chart id. */
export class ChartSet {
    private readonly figures = new Map<string, ChartFigure>();

    constructor(private readonly container: HTMLElement) {}

    update(specs: readonly ChartSpec[]): void {
        for (const spec of specs) {
            let figure = this.figures.get(spec.id);
            if (!figure) {
                figure = new ChartFigure(spec.id);
                this.figures.set(spec.id, figure);
                this.container.appendChild(figure.root);
            }
            figure.draw(spec);
        }
    }

    clear(): void {
        this.figures.clear();
        this.container.replaceChildren();
    }
}
