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
