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

/** The Help dialog: opens from the Help button, loads help.md each time, closes on X or backdrop. */
export class HelpDialog {
    private readonly modal = byId('readme-modal');
    private readonly content = byId('readme-content');

    constructor() {
        byId('btn-readme').addEventListener('click', () => this.open());
        byId('btn-close-modal').addEventListener('click', () => this.close());
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) this.close();
        });
    }

    get isOpen(): boolean {
        return !this.modal.classList.contains('hidden');
    }

    open(): void {
        this.modal.classList.remove('hidden');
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
        this.modal.classList.add('hidden');
    }
}
