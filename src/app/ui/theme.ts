/**
 * Dark and light (UX-11). Dark is the default. A first visit follows the system setting
 * (prefers-color-scheme); after that the choice is kept in localStorage under "theme". The inline
 * script in index.html applies it before the first paint and uses the same rule as `resolveTheme`.
 * The page reads colours from CSS, so switching is one attribute: <html data-theme="light">.
 */
export type Theme = 'dark' | 'light';

export const THEME_KEY = 'theme';
/** The event on `document` after the theme changes; the renderer listens to re-read its palette. */
export const THEME_EVENT = 'themechange';
/** The navy of the header, which is also the browser's toolbar colour in both themes. */
export const THEME_COLOUR = '#0d1326';

/** What to use: a saved "dark" or "light", else the system setting, else dark. */
export function resolveTheme(stored: string | null, prefersLight: boolean): Theme {
    if (stored === 'light' || stored === 'dark') return stored;
    return prefersLight ? 'light' : 'dark';
}

export function otherTheme(theme: Theme): Theme {
    return theme === 'dark' ? 'light' : 'dark';
}

/** The label of the button: it names the theme a press switches to. */
export function themeButtonText(current: Theme): { text: string; label: string } {
    return current === 'dark'
        ? { text: 'Light', label: 'Switch to the light theme' }
        : { text: 'Dark', label: 'Switch to the dark theme' };
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** The theme now on the page (set by the inline script, or dark). */
export function currentTheme(): Theme {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/** Puts a theme on the page, remembers it when asked and tells the listeners. */
export function applyTheme(theme: Theme, remember: boolean): void {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    if (remember) {
        try {
            storage()?.setItem(THEME_KEY, theme);
        } catch {
            // Storage is blocked or full: the theme still changes, it is only not remembered.
        }
    }
    document.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: theme }));
}

/** Wires the header button. Call once the page exists. */
export function initTheme(button: HTMLButtonElement): void {
    let stored: string | null;
    try {
        stored = storage()?.getItem(THEME_KEY) ?? null;
    } catch {
        stored = null;
    }
    const light =
        typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches;
    const refresh = (): void => {
        const { text, label } = themeButtonText(currentTheme());
        button.textContent = text;
        button.setAttribute('aria-label', label);
    };
    applyTheme(resolveTheme(stored, light), false);
    refresh();
    button.addEventListener('click', () => {
        applyTheme(otherTheme(currentTheme()), true);
        refresh();
    });
}
