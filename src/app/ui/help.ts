import { byId } from '../dom';

/** Turns the Help text (a small subset of Markdown) into HTML. Unchanged from the old ui.ts. */
function renderHelp(text: string): string {
    return text
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        .replace(/^- (.*$)/gim, '<ul><li>$1</li></ul>')
        .replace(/<\/ul>\r?\n<ul>/gim, '')
        .replace(/^\d+\. (.*$)/gim, '<ol><li>$1</li></ol>')
        .replace(/<\/ol>\r?\n<ol>/gim, '')
        .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/gim, '<em>$1</em>')
        .replace(/`(.*?)`/gim, '<code>$1</code>')
        .replace(
            /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gim,
            '<a href="$2" target="_blank" rel="noopener">$1</a>'
        )
        .replace(/^---/gim, '<hr>')
        .replace(/\n\n/gim, '<p></p>');
}

/**
 * The Help dialog: a native <dialog> shown with showModal(), so the browser traps Tab inside it,
 * closes it on Escape and leaves the page behind it inert. Loads help.md each time it opens.
 * Closing (X, Escape or a click on the backdrop) puts focus back on the Help button.
 */
export class HelpDialog {
    private readonly modal = byId<HTMLDialogElement>('readme-modal');
    private readonly content = byId('readme-content');
    private readonly opener = byId('btn-readme');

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
    }

    get isOpen(): boolean {
        return this.modal.open;
    }

    open(): void {
        if (!this.modal.open) this.modal.showModal();
        fetch('./help.md')
            .then((res) => res.text())
            .then((text) => {
                this.content.innerHTML = renderHelp(text);
            })
            .catch(() => {
                this.content.innerHTML = '<p>Error loading help.md</p>';
            });
    }

    close(): void {
        this.modal.close();
    }
}
