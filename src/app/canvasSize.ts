/** Sizes for a canvas that stays sharp on high-DPI screens. */
export interface BackingStoreSize {
    /** Width of the pixel buffer, in device pixels. */
    width: number;
    /** Height of the pixel buffer, in device pixels. */
    height: number;
    /** The ratio the drawing is scaled by, never below 1 and always finite. */
    dpr: number;
}

/**
 * Pixel buffer size for a canvas shown at `cssWidth` by `cssHeight` CSS pixels.
 * Drawing code keeps working in CSS pixels; the context is scaled by `dpr`.
 */
export function backingStoreSize(
    cssWidth: number,
    cssHeight: number,
    dpr: number
): BackingStoreSize {
    const ratio = Number.isFinite(dpr) && dpr >= 1 ? dpr : 1;
    const safe = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);
    return {
        width: Math.round(safe(cssWidth) * ratio),
        height: Math.round(safe(cssHeight) * ratio),
        dpr: ratio,
    };
}

/** True when a frame must be drawn: the simulation is moving, or something asked for a redraw. */
export function needsRedraw(running: boolean, requested: boolean): boolean {
    return running || requested;
}

/**
 * Turns many draw requests into one draw per frame. `schedule` runs its callback on the next
 * frame (requestAnimationFrame in the app).
 */
export class DrawScheduler {
    private pending = false;
    private requested = false;

    constructor(
        private readonly schedule: (callback: () => void) => void,
        private readonly draw: () => void
    ) {}

    /** Asks for a draw on the next frame. Many calls before that frame give one draw. */
    request(): void {
        this.requested = true;
        if (this.pending) return;
        this.pending = true;
        this.schedule(() => {
            this.pending = false;
            if (this.requested) this.draw();
        });
    }

    /** Call when a draw happened another way, so the waiting frame has nothing left to do. */
    drawn(): void {
        this.requested = false;
    }

    /** True while a requested draw has not yet happened. */
    get isRequested(): boolean {
        return this.requested;
    }
}
