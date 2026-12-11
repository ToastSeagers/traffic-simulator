import type { Provenance } from '../../sim';
import { matchNote, provenanceRows, reproduceSteps } from '../export/provenanceText';

/*
 * The "Details and how to repeat this" box under a result (EXP-08), shared by the Fast run box and
 * the comparison dialog. Text goes in through textContent only.
 */

const HASH_LABELS = /^(Fingerprint|Base map hash|Changes hash|Physics values hash)/;

/** Fills the list with the provenance rows, hashes in a code element. */
export function fillTrace(list: HTMLElement, p: Provenance): void {
    list.replaceChildren();
    for (const [label, value] of provenanceRows(p)) {
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        if (HASH_LABELS.test(label)) {
            const code = document.createElement('code');
            code.textContent = value;
            dd.append(code);
        } else {
            dd.textContent = value;
        }
        list.append(dt, dd);
    }
}

/** The line under the list: how to repeat it, and whether the open map still matches. */
export function traceNote(p: Provenance, changedSince: boolean): string {
    return `${reproduceSteps(p)} ${matchNote(changedSince)}`;
}
