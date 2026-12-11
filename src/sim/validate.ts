/** An allowed range, both ends included. */
export interface NumberLimits {
    min: number;
    max: number;
}

/**
 * Limits for the numbers a user can type, in one place. The editor fields, the
 * map file loader and index.html all use these.
 */
export const LIMITS: Record<
    'speedLimit' | 'demandRate' | 'phaseTime' | 'amberTime' | 'allRedTime' | 'signalOffset',
    NumberLimits
> = {
    speedLimit: { min: 10, max: 120 }, // km/h
    demandRate: { min: 0, max: 10000 }, // vehicles per hour, for one origin and destination pair
    phaseTime: { min: 5, max: 120 }, // seconds of green
    amberTime: { min: 1, max: 10 }, // seconds of amber after a green (CORE-10)
    allRedTime: { min: 0, max: 10 }, // seconds with every road red between two phases (CORE-10)
    signalOffset: { min: 0, max: 300 }, // seconds into its cycle a light starts at (CORE-10)
};

export interface NumberRules extends NumberLimits {
    label: string;
    unit?: string;
    integer?: boolean;
}

export type NumberResult = { ok: true; value: number } | { ok: false; message: string };

/**
 * Checks the text of a number field. Nothing is clamped or repaired: a bad value is
 * refused, so the caller can leave everything as it was and show the message.
 */
export function validateNumber(
    raw: string | number | null | undefined,
    { label, min, max, unit = '', integer = true }: NumberRules
): NumberResult {
    const range = `${integer ? 'a whole number' : 'a number'} from ${min} to ${max}${unit ? ' ' + unit : ''}`;
    const text = raw === null || raw === undefined ? '' : String(raw).trim();
    if (text === '') {
        return { ok: false, message: `${label} is blank. Enter ${range}.` };
    }
    const value = Number(text);
    if (!Number.isFinite(value)) {
        return { ok: false, message: `${label} must be ${range}.` };
    }
    if (integer && !Number.isInteger(value)) {
        return { ok: false, message: `${label} must be ${range}.` };
    }
    if (value < min || value > max) {
        return { ok: false, message: `${label} must be ${range}.` };
    }
    return { ok: true, value };
}
