/**
 * Which layout the page is in, and whether editing is locked (UX-05). Pure, so it is tested
 * without a browser. The widths here must match the media queries in index.css.
 */

/** The widest a phone layout gets: below 700 px the panel becomes a bottom sheet. */
export const PHONE_MAX_WIDTH_PX = 699;
/** From here up the panel is back at its full 350 px. Between the two it is 300 px. */
export const DESKTOP_MIN_WIDTH_PX = 1000;

export const PHONE_QUERY = `(max-width: ${PHONE_MAX_WIDTH_PX}px)`;
/** A narrow screen held in the hand: the one place road drawing is put behind "Edit anyway". */
export const PHONE_TOUCH_QUERY = `${PHONE_QUERY} and (pointer: coarse)`;

export type LayoutKind = 'phone' | 'tablet' | 'desktop';

export function layoutFor(widthPx: number): LayoutKind {
    if (widthPx <= PHONE_MAX_WIDTH_PX) return 'phone';
    if (widthPx < DESKTOP_MIN_WIDTH_PX) return 'tablet';
    return 'desktop';
}

/**
 * True when drawing and dragging roads are switched off: a narrow, touch-first screen where the
 * user has not pressed "Edit anyway". A narrow window with a mouse is never locked.
 */
export function editLocked(widthPx: number, coarsePointer: boolean, editAnyway: boolean): boolean {
    return widthPx <= PHONE_MAX_WIDTH_PX && coarsePointer && !editAnyway;
}

/** The label of the bottom sheet's toggle button, for the state the press would lead to. */
export function sheetToggleLabel(open: boolean): string {
    return open ? 'Hide panel' : 'Show panel';
}
