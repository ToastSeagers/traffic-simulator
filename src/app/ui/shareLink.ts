import { byId } from '../dom';
import {
    BROKEN_LINK_MESSAGE,
    codecAvailable,
    decodeShare,
    encodeShare,
    NO_SUPPORT_MESSAGE,
    readFragment,
    summariseProject,
} from '../io/share';
import { showMessage } from './status';

/**
 * The Copy link button (EXP-06). It packs the whole project into the address and copies it. A
 * project over the limit, or a browser with no compression, gets a plain explanation instead.
 * When the clipboard is refused the link appears in a box, selected, so it can be copied by hand.
 */
export class ShareLink {
    private readonly button = byId<HTMLButtonElement>('btn-share-link');
    private readonly hint = byId('share-hint');
    private readonly box = byId<HTMLInputElement>('share-link-text');
    private readonly defaultHint = this.hint.textContent ?? '';

    constructor(
        private readonly getProjectText: () => string,
        private readonly appVersion: string
    ) {
        this.button.addEventListener('click', () => void this.copy());
        if (!codecAvailable()) this.explain(NO_SUPPORT_MESSAGE);
    }

    private explain(text: string): void {
        this.hint.textContent = text;
    }

    private async copy(): Promise<void> {
        this.box.hidden = true;
        const page = `${window.location.origin}${window.location.pathname}`;
        const result = await encodeShare(this.getProjectText(), this.appVersion, page);
        if (!result.ok) {
            this.explain(result.message);
            showMessage(result.message, 'warning', { timeoutMs: null });
            return;
        }
        this.explain(this.defaultHint);
        try {
            await navigator.clipboard.writeText(result.link);
            showMessage(
                'Link copied. It holds your whole map, so share it only with people you trust.'
            );
        } catch {
            this.box.value = result.link;
            this.box.hidden = false;
            this.box.focus();
            this.box.select();
            showMessage('Copy the link from the box under the buttons.');
        }
    }
}

/** What opening a link needs from the app. */
export interface SharedOpenDeps {
    /** Throws when the project text is not a map the loader accepts. Must not change anything. */
    validate: (projectText: string) => void;
    /** Replaces the map (one undo step) and says so. */
    open: (projectText: string) => void;
}

function askToOpen(summary: string): Promise<boolean> {
    const modal = byId<HTMLDialogElement>('share-open-modal');
    if (modal.open) return Promise.resolve(false);
    byId('share-open-summary').textContent = summary;
    return new Promise((resolve) => {
        let answer = false;
        const finish = (): void => {
            modal.removeEventListener('close', finish);
            resolve(answer);
        };
        byId('btn-share-open').onclick = () => {
            answer = true;
            modal.close();
        };
        byId('btn-share-cancel').onclick = () => modal.close();
        modal.addEventListener('close', finish);
        modal.showModal();
    });
}

/**
 * Handles an address fragment. Does nothing unless it starts with `#p=`. The fragment is cleared
 * from the address first, so a refresh does not ask again. A link that cannot be read shows a plain
 * message and leaves the map alone. Returns true when the fragment was a project link.
 */
export async function openSharedFragment(hash: string, deps: SharedOpenDeps): Promise<boolean> {
    const encoded = readFragment(hash);
    if (encoded === null) return false;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);

    const decoded = await decodeShare(encoded);
    if (!decoded.ok) {
        showMessage(decoded.reason, 'error', { timeoutMs: null });
        return true;
    }
    try {
        deps.validate(decoded.projectText);
    } catch (err) {
        const why = err instanceof Error ? err.message : '';
        showMessage(`${BROKEN_LINK_MESSAGE}${why ? ` ${why}` : ''}`, 'error', { timeoutMs: null });
        return true;
    }
    const about = summariseProject(decoded.projectText) ?? 'a project';
    const fromVersion =
        decoded.appVersion === 'unknown' ? '' : ` (made in version ${decoded.appVersion})`;
    const yes = await askToOpen(`This link holds ${about}${fromVersion}.`);
    if (!yes) {
        showMessage('Kept your map. The link was not opened.');
        return true;
    }
    try {
        deps.open(decoded.projectText);
    } catch (err) {
        showMessage(
            `The shared project was not opened. ${err instanceof Error ? err.message : String(err)}`,
            'error',
            { timeoutMs: null }
        );
    }
    return true;
}
