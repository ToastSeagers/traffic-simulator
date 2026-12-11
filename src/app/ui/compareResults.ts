import type { Comparison, ComparisonRow, ProposalCell } from '../../sim';
import {
    differenceRange,
    differenceText,
    excludedLines,
    fewRunsLine,
    headlineLines,
    plusMinus,
    setupLine,
    spreadText,
    unreliableNote,
    verdictSentence,
    VERDICT_WORDS,
} from './compareText';

/*
 * Draws a finished comparison into a container (EXP-03). Text only goes in through textContent,
 * so scenario and road names from a project file cannot inject markup. One table per proposal:
 * Measure, Base map, the proposal, Difference, Verdict.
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

/** A cell with a main line and a smaller line under it. */
function twoLine(main: string, small: string, className?: string): HTMLTableCellElement {
    const td = el('td', className);
    td.append(el('span', 'compare-main', main));
    if (small !== '') td.append(el('span', 'compare-small', small));
    return td;
}

function rowFor(row: ComparisonRow, cell: ProposalCell, baseName: string): HTMLTableRowElement {
    const tr = el('tr');
    const th = el('th', 'compare-measure', row.label);
    th.scope = 'row';
    tr.append(th);
    tr.append(
        twoLine(
            plusMinus(row.baseline.summary, row.unit),
            spreadText(row.baseline.summary, row.unit),
            'compare-num'
        )
    );
    tr.append(
        twoLine(
            plusMinus(cell.summary, row.unit),
            spreadText(cell.summary, row.unit),
            'compare-num'
        )
    );
    const noNumbers = cell.diff.summary === null;
    tr.append(
        noNumbers
            ? twoLine('None', '', 'compare-num')
            : twoLine(
                  differenceText(cell, row.unit),
                  differenceRange(cell, row.unit),
                  'compare-num'
              )
    );
    const verdict = el('td', `compare-verdict is-${cell.verdict}`);
    verdict.append(el('span', 'compare-main', VERDICT_WORDS[cell.verdict]));
    verdict.title = verdictSentence(row, cell, baseName);
    if (cell.verdict === 'unreliable') {
        verdict.append(el('span', 'compare-small', unreliableNote(row, cell)));
    }
    tr.append(verdict);
    return tr;
}

function table(
    rows: ComparisonRow[],
    index: number,
    baseName: string,
    proposalName: string,
    caption: string
): HTMLTableElement {
    const t = el('table', 'compare-table');
    t.append(el('caption', 'visually-hidden', `${caption}: ${proposalName} against ${baseName}`));
    const head = el('thead');
    const tr = el('tr');
    for (const label of ['Measure', baseName, proposalName, 'Difference', 'Verdict']) {
        const th = el('th', undefined, label);
        th.scope = 'col';
        tr.append(th);
    }
    head.append(tr);
    t.append(head);
    const body = el('tbody');
    for (const row of rows)
        body.append(rowFor(row, row.proposals[index] as ProposalCell, baseName));
    t.append(body);
    return t;
}

export function renderComparison(into: HTMLElement, c: Comparison): void {
    into.replaceChildren();
    into.append(el('p', 'compare-setup', setupLine(c)));

    const few = fewRunsLine(c);
    if (few !== null) into.append(el('p', 'compare-warning', few));

    const problems = excludedLines(c);
    if (problems.length > 0) {
        const box = el('div', 'compare-warning');
        box.setAttribute('role', 'alert');
        box.append(el('strong', undefined, 'Some runs could not be trusted'));
        const list = el('ul');
        for (const line of problems) list.append(el('li', undefined, line));
        box.append(list);
        into.append(box);
    }
    for (const d of c.demandProblems) {
        into.append(
            el(
                'p',
                'compare-warning',
                `${d.scenario}: ${d.count} ${d.count === 1 ? 'trip cannot' : 'trips cannot'} run, so the traffic is lighter than you set. Check the trips.`
            )
        );
    }

    const lines = headlineLines(c);
    if (lines.length > 0) {
        const list = el('ul', 'compare-headline');
        for (const line of lines) list.append(el('li', undefined, line));
        into.append(list);
    }

    c.proposalNames.forEach((name, index) => {
        const section = el('section', 'compare-proposal');
        section.append(el('h3', undefined, `${name} against ${c.baselineName}`));
        const groups: [string, string][] = [
            ['overall', 'Whole map'],
            ['approach', 'Each approach to a junction'],
            ['exit', 'Each exit'],
        ];
        for (const [group, title] of groups) {
            const rows = c.rows.filter((r) => r.group === group);
            if (rows.length === 0) continue;
            const t = table(rows, index, c.baselineName, name, title);
            if (group === 'overall') {
                section.append(t);
            } else {
                const details = el('details', 'compare-more');
                details.append(el('summary', undefined, `${title} (${rows.length} figures)`));
                details.append(t);
                section.append(details);
            }
        }
        into.append(section);
    });

    const notes = el('div', 'compare-notes');
    notes.append(
        el(
            'p',
            undefined,
            'Each figure is the mean over the runs, with the 95% range it probably lies in after \u00b1. The Difference is worked out run by run, because run 3 of every scenario has the same traffic, and its range is what the verdict reads. Better or Worse means that range is clear of zero. No clear difference means it includes zero: the runs cannot tell the scenarios apart, which is not the same as proving they are equal.'
        ),
        el(
            'p',
            undefined,
            'These are simulated results. The trips and rates are your inputs, not measurements.'
        )
    );
    into.append(notes);
}
