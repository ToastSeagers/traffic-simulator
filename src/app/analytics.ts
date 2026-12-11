/**
 * Visit counting (OPS-06): Cloudflare Web Analytics, the same cookie-free service the main site uses.
 * It sets no cookies and collects no personal data. It does nothing unless this is a production
 * build and VITE_CF_BEACON_TOKEN is set (in .env.local; the token is not a secret, it shows in the
 * page source), so `npm run dev` and the tests never report. Vite only exposes variables that start
 * with VITE_, so no other setting is read here.
 */

/** The part of `import.meta.env` this file reads. A test passes its own. */
export interface AnalyticsEnv {
    PROD: boolean;
    VITE_CF_BEACON_TOKEN?: string;
}

/** The part of `document` this file uses. A test passes a fake. */
export interface AnalyticsDocument {
    createElement(tag: 'script'): HTMLScriptElement;
    head: { appendChild(node: Node): unknown };
}

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

/** Adds the beacon script to the page. Returns true when it did, false when it stayed quiet. */
export function initAnalytics(
    env: AnalyticsEnv = import.meta.env,
    doc: AnalyticsDocument = document
): boolean {
    const token = env.VITE_CF_BEACON_TOKEN?.trim();
    if (!env.PROD || !token) return false;
    const script = doc.createElement('script');
    script.defer = true;
    script.src = BEACON_SRC;
    script.setAttribute('data-cf-beacon', JSON.stringify({ token }));
    doc.head.appendChild(script);
    return true;
}
