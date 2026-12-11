import { byId } from '../dom';
import type { ExampleInfo } from '../io/examples';
import type { StorageLike } from '../autosave';

/** Set once the welcome has been closed, so it only shows on a first visit. */
export const WELCOME_SEEN_KEY = 'trafficSim.welcomeSeen';

/**
 * Whether to open the welcome when the page loads: on a first visit, and not when autosave has
 * just brought back a map (that person has been here before). A browser with no storage cannot
 * remember, so it sees the welcome each visit.
 */
export function shouldShowWelcome(storage: StorageLike | null, restoredMap: boolean): boolean {
    if (restoredMap) return false;
    if (storage === null) return true;
    try {
        return storage.getItem(WELCOME_SEEN_KEY) === null;
    } catch {
        return true;
    }
}

/** Remembers that the welcome was seen. Quietly does nothing when storage is not available. */
export function markWelcomeSeen(storage: StorageLike | null): void {
    if (storage === null) return;
    try {
        storage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
        // Nothing to do: the welcome will show again next time.
    }
}

export interface WelcomeActions {
    /** Open this example map. */
    openExample: (file: string) => void;
    /** Start with a blank map. */
    startBlank: () => void;
    /** Open Help. */
    openHelp: () => void;
}

/**
 * The welcome: a native <dialog> in the style of Help and Shortcuts. It says what the app does,
 * offers a few example maps and a blank start. Closing it in any way (a choice, X, Escape or a
 * click outside) counts as seen. The "Welcome" button in the panel opens it again.
 */
export class WelcomeDialog {
    private readonly modal = byId<HTMLDialogElement>('welcome-modal');
    private readonly list = byId('welcome-examples');
    private readonly opener = byId('btn-welcome');

    constructor(
        private readonly storage: StorageLike | null,
        private readonly actions: WelcomeActions
    ) {
        this.opener.addEventListener('click', () => this.open());
        byId('btn-close-welcome').addEventListener('click', () => this.modal.close());
        byId('btn-welcome-blank').addEventListener('click', () => {
            this.modal.close();
            this.actions.startBlank();
        });
        byId('btn-welcome-help').addEventListener('click', () => {
            this.modal.close();
            this.actions.openHelp();
        });
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.close();
        });
        this.modal.addEventListener('close', () => markWelcomeSeen(this.storage));
    }

    get isOpen(): boolean {
        return this.modal.open;
    }

    /** Fills in the example cards. `null` means the list could not be loaded. */
    setExamples(examples: ExampleInfo[] | null): void {
        this.list.replaceChildren();
        if (examples === null || examples.length === 0) {
            const note = document.createElement('p');
            note.className = 'welcome-note';
            note.textContent =
                'The example maps could not be loaded. You can still start with a blank map.';
            this.list.append(note);
            return;
        }
        const shown = examples.filter((e) => e.featured);
        for (const example of shown.length > 0 ? shown : examples.slice(0, 3)) {
            this.list.append(this.card(example));
        }
    }

    open(): void {
        if (!this.modal.open) this.modal.showModal();
    }

    private card(example: ExampleInfo): HTMLElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'welcome-card';
        const title = document.createElement('span');
        title.className = 'welcome-card-title';
        title.textContent = example.title;
        const text = document.createElement('span');
        text.className = 'welcome-card-text';
        text.textContent = example.description;
        button.append(title, text);
        button.addEventListener('click', () => {
            this.modal.close();
            this.actions.openExample(example.file);
        });
        return button;
    }
}
