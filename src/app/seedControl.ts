import { DEFAULT_SEED, isValidSeed, MAX_SEED } from '../sim';
import { byId } from './dom';

/**
 * Reads what was typed in the run number box.
 * @returns The number when it is a whole number from 0 to 4294967295, otherwise null.
 */
export function parseSeed(text: string): number | null {
    const trimmed = text.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return isValidSeed(n) ? n : null;
}

/** A new random run number. The app may use `Math.random`: the simulation core never does. */
export function randomSeed(): number {
    return Math.floor(Math.random() * (MAX_SEED + 1));
}

/**
 * The "run number" box and its "Pick random" button. Same number, same traffic: the number is the
 * simulation's seed, saved with the map. The control only reports a valid number; the owner applies it.
 */
export class SeedControl {
    private seed = DEFAULT_SEED;
    private readonly input: HTMLInputElement;
    private readonly message: HTMLElement;

    /** @param onChange Called with the new number when the user types a valid one or picks one. */
    constructor(onChange: (seed: number) => void) {
        this.input = byId<HTMLInputElement>('seed-input');
        this.message = byId('seed-message');
        this.show(this.seed);

        this.input.addEventListener('change', () => {
            const parsed = parseSeed(this.input.value);
            if (parsed === null) {
                this.message.textContent = `Use a whole number from 0 to ${MAX_SEED}.`;
                this.input.setAttribute('aria-invalid', 'true');
                this.input.value = String(this.seed);
                return;
            }
            this.clearMessage();
            if (parsed === this.seed) return;
            this.seed = parsed;
            onChange(parsed);
        });
        byId('btn-random-seed').addEventListener('click', () => {
            const picked = randomSeed();
            this.setSeed(picked);
            onChange(picked);
        });
    }

    get current(): number {
        return this.seed;
    }

    /** Shows `seed` without telling the owner (for example after a map is loaded). */
    setSeed(seed: number): void {
        this.seed = seed;
        this.show(seed);
        this.clearMessage();
    }

    private show(seed: number): void {
        this.input.value = String(seed);
    }

    private clearMessage(): void {
        this.message.textContent = '';
        this.input.removeAttribute('aria-invalid');
    }
}
