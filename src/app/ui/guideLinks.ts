/**
 * Links from the app into the user guide (DOC-10): the small "?" next to a control and the
 * "Read the full guide" link in Help.
 *
 * This table is the one list of where those links point. `tests/docs/guideLinks.test.ts` checks
 * every entry against the headings in docs/user/*.md with the docs build's own slug rules, so a
 * renamed heading or page fails a test instead of leaving a dead link.
 *
 * The addresses are relative (`docs/...`), so they work at the site root and on a sub-path. The
 * guide is built by `npm run build` into dist/docs/, next to the app. `npm run dev` serves the
 * same folder at /docs/ (see vite.config.ts), and `npm run dev` rebuilds it first.
 */

export interface GuideLink {
    /** The guide page without `.html` (`''` is the guide's front page). */
    page: string;
    /** A heading id on that page, from the heading text (`## Cycle length` is `cycle-length`). */
    anchor?: string;
    /** What the link is about, said after "Learn more about": used for the screen reader label. */
    about: string;
}

export const GUIDE_LINKS = {
    guide: { page: '', about: 'the full guide' },
    'junction-type': {
        page: '03-building-a-network',
        anchor: 'junction-properties',
        about: 'junction types',
    },
    trips: { page: '03-building-a-network', anchor: 'trips', about: 'trips from a spawn point' },
    phases: { page: '04-junctions-and-lights', anchor: 'read-a-phase', about: 'light phases' },
    'speed-limit': {
        page: '03-building-a-network',
        anchor: 'road-properties',
        about: 'speed limits',
    },
    merges: {
        page: '12-lanes-and-turn-arrows',
        anchor: 'freeway-merges',
        about: 'freeway merges and lane drops',
    },
    dashboard: { page: '07-reference-numbers', anchor: 'the-dashboard', about: 'the dashboard' },
    delay: { page: '07-reference-numbers', anchor: 'delay', about: 'mean delay' },
    queues: { page: '07-reference-numbers', anchor: 'queue', about: 'queues' },
    stops: { page: '07-reference-numbers', anchor: 'stops', about: 'stops per car' },
    journey: { page: '07-reference-numbers', anchor: 'journey-time', about: 'journey time' },
} as const satisfies Record<string, GuideLink>;

export type GuideKey = keyof typeof GUIDE_LINKS;

export function isGuideKey(key: string): key is GuideKey {
    return Object.prototype.hasOwnProperty.call(GUIDE_LINKS, key);
}

/** The relative address of a guide link: `docs/`, or `docs/07-reference-numbers.html#delay`. */
export function guideHref(key: GuideKey): string {
    const link: GuideLink = GUIDE_LINKS[key];
    if (link.page === '') return 'docs/';
    return `docs/${link.page}.html${link.anchor ? `#${link.anchor}` : ''}`;
}

/** The label a screen reader hears for a "?" link. */
export function guideLabel(key: GuideKey): string {
    return `Learn more about ${GUIDE_LINKS[key].about} in the guide (opens in a new tab)`;
}

/** Fills in a link element: address, new tab and label. A "?" link keeps its visible text. */
export function setGuideLink(a: HTMLAnchorElement, key: GuideKey): void {
    a.href = guideHref(key);
    a.target = '_blank';
    a.rel = 'noopener';
    if (key !== 'guide') a.setAttribute('aria-label', guideLabel(key));
    a.dataset.guide = key;
}

/** A new "?" link, for the parts of the panel that are built in code. */
export function guideLinkElement(key: GuideKey): HTMLAnchorElement {
    const a = document.createElement('a');
    a.className = 'guide-link';
    a.textContent = '?';
    setGuideLink(a, key);
    return a;
}

/** Gives every `<a data-guide="key">` in the page its address. Call once at start. */
export function wireGuideLinks(root: ParentNode = document): void {
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[data-guide]')) {
        const key = a.dataset.guide ?? '';
        if (isGuideKey(key)) setGuideLink(a, key);
    }
}
