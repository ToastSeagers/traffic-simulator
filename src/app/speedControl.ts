import { SPEEDS } from './loop';
import type { Speed } from './loop';
import { byId } from './dom';

/** The speed buttons and the line showing the speed actually achieved. */
export class SpeedControl {
    private speed: Speed = 1;
    private readonly buttons: HTMLButtonElement[];
    private readonly readout: HTMLElement;

    /** @param onChange Called with the new speed when a button is pressed. */
    constructor(onChange: (speed: Speed) => void) {
        this.readout = byId('speed-readout');
        this.buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));
        for (const button of this.buttons) {
            const speed = parseSpeed(button.dataset.speed);
            if (speed === null) continue;
            button.addEventListener('click', () => {
                this.setSpeed(speed);
                onChange(speed);
            });
        }
    }

    get current(): Speed {
        return this.speed;
    }

    /** Marks one button as pressed. */
    setSpeed(speed: Speed): void {
        this.speed = speed;
        for (const button of this.buttons) {
            const pressed = parseSpeed(button.dataset.speed) === speed;
            button.setAttribute('aria-pressed', String(pressed));
        }
    }

    /**
     * Shows the achieved speed. Empty when not running. Marked when it falls short of the request.
     */
    showAchieved(achieved: number | null, below: boolean): void {
        if (achieved === null) {
            this.readout.textContent = '';
            this.readout.classList.remove('below-requested');
            return;
        }
        const text = formatAchieved(achieved);
        this.readout.textContent = below
            ? `Running at ${text}, slower than asked`
            : `Running at ${text}`;
        this.readout.classList.toggle('below-requested', below);
    }
}

export function parseSpeed(value: string | undefined): Speed | null {
    if (value === undefined) return null;
    if (value === 'max') return 'max';
    const n = Number(value);
    return SPEEDS.find((s) => s === n) ?? null;
}

export function formatAchieved(achieved: number): string {
    return `${achieved >= 10 ? Math.round(achieved) : achieved.toFixed(1)}x`;
}
