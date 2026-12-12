/*
 * The version line at the foot of the panel (BUG-17): "Version 0.5.0, built 12 December 2026".
 * The version comes from package.json and the date is the day the build was made; Vite puts both
 * in at build time (vite.config.ts), and `npm run dev` gets them when the server starts.
 */

declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILT__: string | undefined;

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

/** "Version 0.5.0, built 12 December 2026". `builtIso` is a date such as 2026-12-12. */
export function versionText(version: string, builtIso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(builtIso);
    const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
    if (!m || month === undefined) return `Version ${version}`;
    return `Version ${version}, built ${Number(m[3])} ${month} ${m[1]}`;
}

/** Writes the version line into the footer. Does nothing where Vite did not set the values. */
export function showVersion(): void {
    if (typeof __APP_VERSION__ !== 'string' || typeof __APP_BUILT__ !== 'string') return;
    const el = document.querySelector('.version-info');
    if (el) el.textContent = versionText(__APP_VERSION__, __APP_BUILT__);
}
