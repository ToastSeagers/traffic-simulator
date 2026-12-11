import { validateNumber } from '../../sim';
import type { NumberRules } from '../../sim';

/** Shows a message under a number field and marks it invalid. */
export function showFieldError(input: HTMLElement, message: string): void {
    let note = input.nextElementSibling;
    if (!note || !note.classList.contains('field-error')) {
        note = document.createElement('p');
        note.className = 'field-error';
        note.setAttribute('role', 'alert');
        input.insertAdjacentElement('afterend', note);
    }
    note.textContent = message;
    input.setAttribute('aria-invalid', 'true');
}

export function clearFieldError(input: HTMLElement): void {
    input.removeAttribute('aria-invalid');
    const note = input.nextElementSibling;
    if (note && note.classList.contains('field-error')) note.remove();
}

export function clearFieldErrors(): void {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[aria-invalid]'))
        clearFieldError(input);
}

/** A message under a field goes away as soon as the user edits that field. */
export function clearFieldErrorOnInput(): void {
    document.addEventListener('input', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.matches('input[aria-invalid]'))
            clearFieldError(e.target);
    });
}

/**
 * Checks a number field. On a bad value the message goes under the field and null comes back,
 * so the caller can stop before changing anything. Otherwise returns the number.
 */
export function readField(input: HTMLInputElement, rules: NumberRules): number | null {
    const result = validateNumber(input.value, rules);
    if (result.ok) {
        clearFieldError(input);
        return result.value;
    }
    showFieldError(input, result.message);
    return null;
}

/** A number read from a field, with a note when it had to be moved into the allowed range. */
export interface SnappedNumber {
    value: number;
    note: string | null;
}

/**
 * Like `validateNumber`, but a number that is only too big, too small or not whole is moved to the
 * nearest allowed value and says so ("Speed limit snapped to 120 km/h, the most allowed."). Blank
 * or non-numeric text is still refused. Plain TypeScript, no DOM.
 */
export function snapNumber(
    raw: string,
    rules: NumberRules
): ({ ok: true } & SnappedNumber) | { ok: false; message: string } {
    const checked = validateNumber(raw, rules);
    if (checked.ok) return { ok: true, value: checked.value, note: null };
    const typed = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(typed)) return { ok: false, message: checked.message };
    const { min, max, label, unit = '', integer = true } = rules;
    const space = unit ? ` ${unit}` : '';
    if (typed < min) {
        return {
            ok: true,
            value: min,
            note: `${label} snapped to ${min}${space}, the least allowed.`,
        };
    }
    if (typed > max) {
        return {
            ok: true,
            value: max,
            note: `${label} snapped to ${max}${space}, the most allowed.`,
        };
    }
    const value = integer ? Math.round(typed) : typed;
    return { ok: true, value, note: `${label} rounded to ${value}${space}.` };
}

/**
 * Reads a number field for a live change. A number outside the range is moved into it and the
 * field shows the new value; the note says what happened. Blank or non-numeric text puts a
 * message under the field and returns null, so the caller changes nothing.
 */
export function readSnapped(input: HTMLInputElement, rules: NumberRules): SnappedNumber | null {
    const result = snapNumber(input.value, rules);
    if (!result.ok) {
        showFieldError(input, result.message);
        return null;
    }
    if (result.note !== null) input.value = String(result.value);
    clearFieldError(input);
    return { value: result.value, note: result.note };
}
