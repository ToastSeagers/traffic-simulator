import { byId } from '../dom';
import { isMacPlatform, keyLabel, SHORTCUTS } from './shortcuts';
import type { Shortcut } from './shortcuts';

/** True when this browser is on an Apple device, so the list says Cmd and not Ctrl. */
export function onMac(): boolean {
    return isMacPlatform(navigator);
}

/** One row: what it does on the left, the keys on the right. */
function renderRow(shortcut: Shortcut, mac: boolean): HTMLLIElement {
    const row = document.createElement('li');
    row.className = 'shortcut-row';

    const label = document.createElement('span');
    label.className = 'shortcut-label';
    label.textContent =
        shortcut.mode === 'sim'
            ? `${shortcut.label} (Simulation Mode)`
            : shortcut.mode === 'edit'
              ? `${shortcut.label} (Edit Mode)`
              : shortcut.label;

    const keys = document.createElement('span');
    keys.className = 'shortcut-keys';
    shortcut.keys.forEach((way, i) => {
        if (i > 0) keys.append(joiner('or'));
        way.forEach((token, j) => {
            if (j > 0) keys.append(joiner('+'));
            const cap = document.createElement('kbd');
            cap.textContent = keyLabel(token, mac);
            keys.append(cap);
        });
    });

    row.append(label, keys);
    return row;
}

function joiner(text: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = 'key-joiner';
    span.textContent = text;
    return span;
}

/** The whole list, grouped under headings, built from the same table the key handler uses. */
export function renderShortcutList(container: HTMLElement, mac: boolean): void {
    container.replaceChildren();
    const groups = new Map<string, Shortcut[]>();
    for (const s of SHORTCUTS) {
        const list = groups.get(s.group) ?? [];
        list.push(s);
        groups.set(s.group, list);
    }
    for (const [name, shortcuts] of groups) {
        const heading = document.createElement('h3');
        heading.textContent = name;
        const list = document.createElement('ul');
        list.className = 'shortcut-list';
        for (const s of shortcuts) list.append(renderRow(s, mac));
        container.append(heading, list);
    }
}

/**
 * The Keyboard shortcuts dialog: a native <dialog> in the same style as Help. Opens from its
 * button or the ? key; closing (X, Escape, backdrop) puts focus back where it was.
 */
export class ShortcutsDialog {
    private readonly modal = byId<HTMLDialogElement>('shortcuts-modal');
    private readonly opener = byId('btn-shortcuts');
    private returnFocus: HTMLElement | null = null;

    constructor() {
        renderShortcutList(byId('shortcuts-content'), onMac());
        this.opener.addEventListener('click', () => this.open());
        byId('btn-close-shortcuts').addEventListener('click', () => this.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.close();
        });
        this.modal.addEventListener('close', () => {
            const target = this.returnFocus?.isConnected ? this.returnFocus : this.opener;
            target.focus();
            this.returnFocus = null;
        });
    }

    get isOpen(): boolean {
        return this.modal.open;
    }

    open(): void {
        if (this.modal.open) return;
        this.returnFocus =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        this.modal.showModal();
    }

    close(): void {
        this.modal.close();
    }
}
