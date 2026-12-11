import { byId } from '../dom';

/** A button in a notice. */
export interface NoticeAction {
    label: string;
    run: () => void;
}

/**
 * The notice under the Help button for things that need an answer: "Restored your map. Start
 * fresh", "Changed in another tab. Reload it". One at a time; a new one replaces the old. Unlike
 * the status line it stays until it is answered or dismissed. (A screen reader reads it out.)
 */
export function showNotice(
    text: string,
    actions: NoticeAction[] = [],
    options: { dismissible?: boolean } = {}
): void {
    const box = byId('notice');
    byId('notice-text').textContent = text;
    const row = byId('notice-actions');
    row.replaceChildren();
    for (const action of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.addEventListener('click', () => {
            hideNotice();
            action.run();
        });
        row.append(button);
    }
    if (options.dismissible ?? true) {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'notice-close';
        close.textContent = 'Dismiss';
        close.addEventListener('click', hideNotice);
        row.append(close);
    }
    box.hidden = false;
}

export function hideNotice(): void {
    byId('notice').hidden = true;
    byId('notice-text').textContent = '';
    byId('notice-actions').replaceChildren();
}
