/**
 * Limits for the numbers a user can type, in one place. The editor fields, the
 * map file loader and index.html all use these.
 */
export const LIMITS = {
    speedLimit: { min: 10, max: 120 }, // km/h
    inflowRate: { min: 0, max: 100 }, // vehicles per minute
    phaseTime: { min: 5, max: 120 }, // seconds of green
};

/**
 * Checks the text of a number field. Nothing is clamped or repaired: a bad value is
 * refused, so the caller can leave everything as it was and show the message.
 * @param {string|number|null|undefined} raw What the field holds (an input's .value).
 * @param {{ label: string, min: number, max: number, unit?: string, integer?: boolean }} rules
 * @returns {{ ok: true, value: number } | { ok: false, message: string }}
 */
export function validateNumber(raw, { label, min, max, unit = '', integer = true }) {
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
