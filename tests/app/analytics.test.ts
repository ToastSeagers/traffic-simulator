import { describe, expect, it } from 'vitest';
import { BEACON_SRC, initAnalytics } from '../../src/app/analytics';
import type { AnalyticsDocument } from '../../src/app/analytics';

/** A page that records what was added to it. */
function fakeDocument() {
    const appended: unknown[] = [];
    const doc = {
        createElement: () => {
            const attributes: Record<string, string> = {};
            return {
                defer: false,
                src: '',
                setAttribute: (name: string, value: string) => (attributes[name] = value),
                attributes,
            };
        },
        head: { appendChild: (node: unknown) => appended.push(node) },
    } as unknown as AnalyticsDocument;
    return { doc, appended };
}

describe('initAnalytics', () => {
    it('does nothing in a development build, even with a token', () => {
        const { doc, appended } = fakeDocument();
        expect(initAnalytics({ PROD: false, VITE_CF_BEACON_TOKEN: 'abc' }, doc)).toBe(false);
        expect(appended).toHaveLength(0);
    });

    it('does nothing in a production build without a token', () => {
        const { doc, appended } = fakeDocument();
        expect(initAnalytics({ PROD: true }, doc)).toBe(false);
        expect(initAnalytics({ PROD: true, VITE_CF_BEACON_TOKEN: '' }, doc)).toBe(false);
        expect(initAnalytics({ PROD: true, VITE_CF_BEACON_TOKEN: '   ' }, doc)).toBe(false);
        expect(appended).toHaveLength(0);
    });

    it('adds the beacon script in a production build with a token', () => {
        const { doc, appended } = fakeDocument();
        expect(initAnalytics({ PROD: true, VITE_CF_BEACON_TOKEN: 'abc123' }, doc)).toBe(true);
        expect(appended).toHaveLength(1);
        const script = appended[0] as {
            defer: boolean;
            src: string;
            attributes: Record<string, string>;
        };
        expect(script.src).toBe(BEACON_SRC);
        expect(script.defer).toBe(true);
        expect(JSON.parse(script.attributes['data-cf-beacon'])).toEqual({ token: 'abc123' });
    });
});
