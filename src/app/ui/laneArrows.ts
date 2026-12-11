import { LANE_ARROWS, defaultArrows, paintedArrows, sortedArrows, trimArrows } from '../../sim';
import type { Edge, LaneArrow } from '../../sim';

/**
 * The arrow picker for the lanes of the selected road (ADV-03): one row per lane with a Left,
 * Through and Right toggle. Only what differs from the usual arrows is stored on the road.
 */

const WORDS: Record<LaneArrow, string> = { left: 'Left', through: 'Through', right: 'Right' };

/** What a lane is called in the picker: lane 1 is the kerb (left) lane. */
function laneName(lane: number, lanes: number): string {
    if (lane === 0) return 'Lane 1, kerb side';
    if (lane === lanes - 1) return `Lane ${lane + 1}, right-hand side`;
    return `Lane ${lane + 1}`;
}

/** The result of one click: the new lane list, or why nothing changed. */
export type ArrowEdit = { what: string } | { refused: string } | null;

/** Fills the picker for `edge`. Empty (and hidden by the caller) for a one-lane road. */
export function renderLaneArrows(box: HTMLElement, edge: Edge | null): void {
    box.innerHTML = '';
    if (!edge || edge.laneCount < 2) return;
    const intro = document.createElement('p');
    intro.className = 'plan-intro';
    intro.textContent =
        'Turn arrows at the end of this road. A car picks a lane that allows its turn and changes lane early to get into it.';
    box.append(intro);
    for (let lane = 0; lane < edge.laneCount; lane++) {
        const row = document.createElement('div');
        row.className = 'arrow-row';
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', laneName(lane, edge.laneCount));
        const name = document.createElement('span');
        name.className = 'arrow-lane';
        name.textContent = laneName(lane, edge.laneCount);
        row.append(name);
        const painted = paintedArrows(edge, lane);
        for (const arrow of LANE_ARROWS) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'arrow-btn';
            b.textContent = WORDS[arrow];
            b.dataset.lane = String(lane);
            b.dataset.arrow = arrow;
            b.setAttribute('aria-pressed', String(painted.includes(arrow)));
            row.append(b);
        }
        box.append(row);
    }
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'plan-btn';
    reset.dataset.action = 'reset-arrows';
    reset.textContent = 'Use the usual arrows';
    reset.disabled = edge.laneArrows === undefined;
    box.append(reset);
}

/** Applies a click on the picker to the road. Null when the click was not on a control. */
export function editLaneArrows(edge: Edge, target: HTMLElement): ArrowEdit {
    if (target.dataset.action === 'reset-arrows') {
        if (edge.laneArrows === undefined) return null;
        delete edge.laneArrows;
        return { what: 'usual lane arrows' };
    }
    const lane = Number(target.dataset.lane);
    const arrow = target.dataset.arrow;
    if (!Number.isInteger(lane) || lane < 0 || lane >= edge.laneCount) return null;
    if (arrow !== 'left' && arrow !== 'through' && arrow !== 'right') return null;
    const now = new Set(paintedArrows(edge, lane));
    if (now.has(arrow)) now.delete(arrow);
    else now.add(arrow);
    if (now.size === 0) return { refused: 'A lane needs at least one arrow.' };
    const next = sortedArrows(now);
    const usual = defaultArrows(lane, edge.laneCount);
    const same = next.length === usual.length && next.every((a, i) => a === usual[i]);
    const list: (LaneArrow[] | null)[] = [];
    for (let i = 0; i < edge.laneCount; i++) {
        if (i === lane) list.push(same ? null : next);
        else list.push(edge.laneArrows?.[i] ?? null);
    }
    const trimmed = trimArrows(list);
    if (trimmed) edge.laneArrows = trimmed;
    else delete edge.laneArrows;
    return { what: 'lane arrows' };
}
