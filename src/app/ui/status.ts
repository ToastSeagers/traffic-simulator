import { byId } from '../dom';

export type MessageKind = 'info' | 'warning' | 'error';

/** How long an info or warning message stays before it hides. Errors stay until replaced. */
export const MESSAGE_TIMEOUT_MS = 6000;

/** The hint under the tool buttons for each tool. Says the whole truth about what the tool does. */
export const TOOL_HINTS = {
    select: 'Click a node or road to edit it. Drag a node to move it. On a selected road, drag a + to add a bend point, drag a blue dot to move it, and double-click a dot to remove it. Delete removes the selection.',
    draw: 'Click empty ground to place a node, or click a road to start a side road from it. Click a node to start a road, then click another to finish. A dashed line shows where it will go. Double-click or press Enter to finish the road, and Esc stops.',
    stop: 'Click a road to put a taxi stop on it. Then pick its kind (taxi or bus), how long vehicles stay and whether it is a bay in the panel below. Each click adds one stop. Esc stops.',
} as const;

/** Milliseconds until a message hides, or null to keep it. An explicit value wins. */
export function messageTimeout(kind: MessageKind, timeoutMs?: number | null): number | null {
    if (timeoutMs !== undefined) return timeoutMs;
    return kind === 'error' ? null : MESSAGE_TIMEOUT_MS;
}

let hideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Shows one line in the status area under the Help button (a screen reader reads it out).
 * A newer message replaces the one showing. Errors stay until the next message.
 */
export function showMessage(
    text: string,
    kind: MessageKind = 'info',
    options: { timeoutMs?: number | null } = {}
): void {
    const el = byId('status');
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
    el.textContent = text;
    el.className = kind === 'info' ? 'status' : `status ${kind}`;
    el.hidden = false;
    const wait = messageTimeout(kind, options.timeoutMs);
    if (wait !== null) hideTimer = setTimeout(clearMessage, wait);
}

/** Hides the status line. */
export function clearMessage(): void {
    const el = byId('status');
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
    el.hidden = true;
    el.textContent = '';
}
