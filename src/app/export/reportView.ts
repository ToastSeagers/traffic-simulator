import './report.css';
import { ChartSet } from '../ui/chart';
import type { ReportData, ReportTable } from './reportData';

/*
 * Draws a ReportData into the hidden #print-report element and opens the browser's print dialog
 * (EXP-05). On screen the report stays hidden; report.css shows only it when printing, so "Save
 * as PDF" in the print dialog makes the PDF. No PDF library. Text goes in through textContent.
 */

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** A table cell: the first line normal, any line after "\n" smaller. */
function fill(cell: HTMLElement, text: string): void {
    const [first, ...rest] = text.split('\n');
    cell.append(first ?? '');
    for (const line of rest) cell.append(el('span', 'report-small', line));
}

function tableEl(t: ReportTable): HTMLElement {
    const wrap = el('div', 'report-table-wrap');
    const table = el('table', 'report-table');
    table.append(el('caption', undefined, t.caption));
    const head = el('thead');
    const hr = el('tr');
    for (const h of t.head) {
        const th = el('th', undefined, h);
        th.scope = 'col';
        hr.append(th);
    }
    head.append(hr);
    const body = el('tbody');
    for (const row of t.rows) {
        const tr = el('tr');
        row.forEach((text, i) => {
            const cell = i === 0 ? el('th') : el('td');
            if (cell instanceof HTMLTableCellElement && i === 0) cell.scope = 'row';
            fill(cell, text);
            tr.append(cell);
        });
        body.append(tr);
    }
    table.append(head, body);
    wrap.append(table);
    return wrap;
}

/** Fills `into` with the report. */
export function renderReport(into: HTMLElement, data: ReportData): void {
    into.replaceChildren();
    const page = el('article', 'report');
    page.append(el('h1', 'report-title', data.title));

    const facts = el('dl', 'report-facts');
    for (const [label, value] of data.facts) {
        facts.append(el('dt', undefined, label), el('dd', undefined, value));
    }
    page.append(facts);

    if (data.warnings.length > 0) {
        const box = el('div', 'report-warning');
        box.append(el('strong', undefined, 'Read this first'));
        const list = el('ul');
        for (const w of data.warnings) list.append(el('li', undefined, w));
        box.append(list);
        page.append(box);
    }

    for (const s of data.sections) {
        const sec = el('section', 'report-section');
        sec.append(el('h2', undefined, s.heading));
        for (const p of s.paragraphs) sec.append(el('p', undefined, p));
        if (s.list.length > 0) {
            const list = el('ul');
            for (const item of s.list) list.append(el('li', undefined, item));
            sec.append(list);
        }
        for (const t of s.tables) sec.append(tableEl(t));
        page.append(sec);
    }

    if (data.charts.length > 0) {
        const sec = el('section', 'report-section report-charts');
        sec.append(el('h2', undefined, data.chartsHeading));
        const holder = el('div', 'report-chart-grid');
        sec.append(holder);
        page.append(sec);
        new ChartSet(holder).update(data.charts);
    }

    const notes = el('section', 'report-section report-notes');
    notes.append(el('h2', undefined, 'What these numbers mean'));
    for (const n of data.notes) notes.append(el('p', undefined, n));
    page.append(notes);

    into.append(page);
}

/**
 * Shows the report and opens the print dialog. `documentTitle` becomes the page title while
 * printing, which browsers offer as the PDF's file name.
 */
export function printReport(data: ReportData, documentTitle: string): void {
    const into = document.getElementById('print-report');
    if (!into) return;
    renderReport(into, data);
    const previousTitle = document.title;
    document.title = documentTitle;
    document.body.classList.add('printing-report');
    const done = (): void => {
        window.removeEventListener('afterprint', done);
        document.body.classList.remove('printing-report');
        document.title = previousTitle;
        into.replaceChildren();
    };
    window.addEventListener('afterprint', done);
    window.print();
}
