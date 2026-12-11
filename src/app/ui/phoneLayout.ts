import { byId } from '../dom';
import { PHONE_QUERY, PHONE_TOUCH_QUERY, editLocked, sheetToggleLabel } from './layoutMode';

/**
 * The phone layout (UX-05). Below 700 px the panel is a bottom sheet with a real toggle button
 * (aria-expanded), and on a touch screen road drawing is locked until "Edit anyway" is pressed.
 * The look is all in index.css, keyed on `data-sheet` and `.phone-locked` on #app; this class
 * only keeps those and the button's state in step with the screen.
 */
export class PhoneLayout {
    /** Called when the lock changes, with the new value. UIManager drops half-made gestures. */
    onLockChange: (locked: boolean) => void = () => {};

    /** Called with the pixels of map the sheet covers (0 off a phone) when it changes. */
    onSheetChange: (coveredPx: number) => void = () => {};

    private readonly app = byId('app');
    private readonly panel = byId('ui-panel');
    private coveredNow = 0;
    private readonly toggle = byId<HTMLButtonElement>('btn-sheet-toggle');
    private readonly body = byId('ui-panel-body');
    private readonly gate = byId('edit-gate');
    private open = true;
    private editAnyway = false;
    private lockedNow = false;

    constructor() {
        this.toggle.addEventListener('click', () => {
            this.open = !this.open;
            this.update();
        });
        byId('btn-edit-anyway').addEventListener('click', () => {
            this.editAnyway = true;
            this.update();
            // The button that was pressed is gone, so keep the keyboard user's place.
            byId('btn-tool-draw').focus();
        });
        for (const query of [PHONE_QUERY, PHONE_TOUCH_QUERY]) {
            if (typeof window.matchMedia === 'function') {
                window.matchMedia(query).addEventListener('change', () => this.update());
            }
        }
        // The sheet is a share of the screen height, so turning the phone changes it.
        window.addEventListener('resize', () => this.update());
        this.update();
    }

    /** Pixels of the map's bottom the sheet covers: 0 off a phone. */
    get coveredPx(): number {
        return this.coveredNow;
    }

    /** True while drawing and dragging are switched off. */
    get locked(): boolean {
        return this.lockedNow;
    }

    private matches(query: string): boolean {
        return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    }

    private update(): void {
        const phone = this.matches(PHONE_QUERY);
        const locked = editLocked(
            phone ? 0 : Infinity,
            this.matches('(pointer: coarse)'),
            this.editAnyway
        );
        // On a wider screen the panel is always whole, whatever the sheet was left at.
        const collapsed = phone && !this.open;
        this.body.hidden = collapsed;
        if (phone) this.app.dataset.sheet = this.open ? 'open' : 'closed';
        else delete this.app.dataset.sheet;
        this.toggle.setAttribute('aria-expanded', String(!collapsed));
        this.toggle.textContent = sheetToggleLabel(!collapsed);

        // Read after the attributes above, so the height is the one the screen now shows.
        const covered = phone ? this.panel.offsetHeight : 0;
        if (covered !== this.coveredNow) {
            this.coveredNow = covered;
            this.onSheetChange(covered);
        }

        this.app.classList.toggle('phone-locked', locked);
        this.gate.hidden = !locked;
        if (locked !== this.lockedNow) {
            this.lockedNow = locked;
            this.onLockChange(locked);
        }
    }
}
