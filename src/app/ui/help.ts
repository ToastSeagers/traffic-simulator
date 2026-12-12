import { byId } from '../dom';

/**
 * The Help dialog: a native <dialog> shown with showModal(), so the browser traps Tab inside it,
 * closes it on Escape and leaves the page behind it inert. Closing (X, Escape or a click on the
 * backdrop) puts focus back on the Help button.
 *
 * The text is public/help.md. It is fetched and turned into DOM elements the first time Help
 * opens (DOC-10): the reader is a separate chunk (`markdown.ts`), loaded then, like the analysis
 * panels, so the page starts without it. Nothing from the file is ever set as HTML.
 */
export class HelpDialog {
    private readonly modal = byId<HTMLDialogElement>('readme-modal');
    private readonly content = byId('readme-content');
    private readonly opener = byId('btn-readme');
    private loaded = false;
    private loading = false;

    constructor() {
        this.opener.addEventListener('click', () => this.open());
        byId('btn-close-modal').addEventListener('click', () => this.close());
        // The dialog fills the screen's centre; a click on the dialog itself (not its content) is
        // a click on the backdrop.
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.close();
        });
        // Fires for the X, the backdrop and Escape alike.
        this.modal.addEventListener('close', () => this.opener.focus());
        // The contents list jumps within the dialog. A plain "#" link would change the address,
        // and a shared project lives in the address.
        this.content.addEventListener('click', (e) => this.jump(e));
    }

    get isOpen(): boolean {
        return this.modal.open;
    }

    open(): void {
        if (!this.modal.open) this.modal.showModal();
        if (!this.loaded) void this.load();
    }

    close(): void {
        this.modal.close();
    }

    private async load(): Promise<void> {
        if (this.loading) return;
        this.loading = true;
        this.content.setAttribute('aria-busy', 'true');
        try {
            const [res, markdown] = await Promise.all([fetch('./help.md'), import('./markdown')]);
            if (!res.ok) throw new Error(`help.md ${res.status}`);
            const text = await res.text();
            this.content.replaceChildren(...markdown.renderMarkdown(text).nodes);
            this.loaded = true;
        } catch {
            const p = document.createElement('p');
            p.className = 'help-error';
            p.setAttribute('role', 'alert');
            p.textContent =
                'The help text could not be loaded. Check your connection and open Help again. The full guide has the same information.';
            this.content.replaceChildren(p);
        } finally {
            this.content.removeAttribute('aria-busy');
            this.loading = false;
        }
    }

    private jump(e: MouseEvent): void {
        const link = e.target instanceof Element ? e.target.closest('a') : null;
        const hash = link?.getAttribute('href') ?? '';
        if (!link || !hash.startsWith('#') || hash.length < 2) return;
        const target = this.content.querySelector<HTMLElement>(
            `[id="${CSS.escape(hash.slice(1))}"]`
        );
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ block: 'start' });
        target.focus({ preventScroll: true });
    }
}
