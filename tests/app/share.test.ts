import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim';
import {
    browserCodec,
    compactProject,
    decodeShare,
    encodeShare,
    FRAGMENT_KEY,
    fromBase64Url,
    MAX_LINK_CHARS,
    NO_SUPPORT_MESSAGE,
    readFragment,
    SHARE_FORMAT,
    summariseProject,
    toBase64Url,
    TOO_BIG_MESSAGE,
} from '../../src/app/io/share';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const twoJunctions = read('../fixtures/two-junctions.json');
const kenilworth = read('../../public/examples/kenilworth.json');

async function envelopeOf(body: unknown): Promise<string> {
    const bytes = await browserCodec.deflate(new TextEncoder().encode(JSON.stringify(body)));
    return toBase64Url(bytes);
}

describe('base64url', () => {
    it('round-trips every length and uses only url-safe characters', () => {
        for (let n = 0; n < 12; n++) {
            const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 250) % 256);
            const text = toBase64Url(bytes);
            expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
            expect(Array.from(fromBase64Url(text) ?? [])).toEqual(Array.from(bytes));
        }
    });

    it('refuses text that is not base64url', () => {
        expect(fromBase64Url('ab+/')).toBeNull();
        expect(fromBase64Url('abcde')).toBeNull();
        expect(fromBase64Url('ab=c')).toBeNull();
    });
});

describe('share link', () => {
    it('round-trips the project text byte for byte', async () => {
        const project = compactProject(twoJunctions);
        const encoded = await encodeShare(project, '0.5.0', 'https://x.test/');
        expect(encoded.ok).toBe(true);
        if (!encoded.ok) return;
        expect(encoded.link).toBe(`https://x.test/#${FRAGMENT_KEY}${encoded.text}`);
        const decoded = await decodeShare(encoded.text);
        expect(decoded).toEqual({ ok: true, projectText: project, appVersion: '0.5.0' });
    });

    it('opens as the same map through the loader', async () => {
        const encoded = await encodeShare(twoJunctions, '0.5.0');
        if (!encoded.ok) throw new Error('should fit');
        const decoded = await decodeShare(encoded.text);
        if (!decoded.ok) throw new Error('should decode');
        const a = new Graph();
        a.fromJSON(twoJunctions);
        const b = new Graph();
        b.fromJSON(decoded.projectText);
        expect(b.toJSON()).toBe(a.toJSON());
    });

    it('fits the small maps and says so for a big one', async () => {
        const small = await encodeShare(twoJunctions, '0.5.0');
        expect(small.ok).toBe(true);
        if (small.ok) expect(small.text.length).toBeLessThan(4000);
        const big = JSON.stringify({
            version: 14,
            nodes: Array.from({ length: 4000 }, (_, i) => ({
                id: `n${i}`,
                lat: -34 + Math.sin(i * 12.9898) * 0.05,
                lng: 18 + Math.cos(i * 78.233) * 0.05,
                type: 'normal',
            })),
            edges: [],
        });
        const result = await encodeShare(big, '0.5.0');
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.reason).toBe('too-big');
            expect(result.message).toBe(TOO_BIG_MESSAGE);
            expect(result.length).toBeGreaterThan(MAX_LINK_CHARS);
        }
    });

    it('reports a browser with no codec instead of throwing', async () => {
        const result = await encodeShare(twoJunctions, '0.5.0', '', null);
        expect(result).toEqual({ ok: false, reason: 'no-support', message: NO_SUPPORT_MESSAGE });
        expect((await decodeShare('abcd', null)).ok).toBe(false);
    });

    it('rejects a truncated, corrupted or empty fragment without throwing', async () => {
        const encoded = await encodeShare(twoJunctions, '0.5.0');
        if (!encoded.ok) throw new Error('should fit');
        const text = encoded.text;
        const cases = [
            '',
            'not a link!',
            text.slice(0, text.length - 30),
            text.slice(0, 20),
            text.slice(0, 10) + 'AAAA' + text.slice(14),
            text.replace(/[A-Z]/g, 'q'),
            'x'.repeat(250_000),
        ];
        for (const bad of cases) {
            const result = await decodeShare(bad);
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
        }
    });

    it('rejects things that unpack but are not a project', async () => {
        for (const body of [
            [],
            'text',
            { project: {} },
            { share: 0, project: {} },
            { share: 1.5, project: {} },
            { share: 1 },
            { share: 1, project: [] },
        ]) {
            expect((await decodeShare(await envelopeOf(body))).ok).toBe(false);
        }
    });

    it('refuses a newer format with a message that says so, and reads the current one', async () => {
        const newer = await decodeShare(
            await envelopeOf({ share: SHARE_FORMAT + 1, app: '9.0.0', project: { nodes: [] } })
        );
        expect(newer.ok).toBe(false);
        if (!newer.ok) expect(newer.reason).toContain('newer version');
        const now = await decodeShare(
            await envelopeOf({ share: SHARE_FORMAT, project: { version: 14 } })
        );
        expect(now).toEqual({ ok: true, projectText: '{"version":14}', appVersion: 'unknown' });
    });

    it('stops a link that unpacks to an enormous text', async () => {
        const huge = await browserCodec.deflate(new Uint8Array(30_000_000));
        const text = toBase64Url(huge);
        expect(text.length).toBeLessThan(200_000);
        expect((await decodeShare(text)).ok).toBe(false);
    });

    it('reads the fragment only when it starts with p=', () => {
        expect(readFragment('#p=abc')).toBe('abc');
        expect(readFragment('p=abc')).toBe('abc');
        expect(readFragment('#other')).toBeNull();
        expect(readFragment('')).toBeNull();
    });

    it('describes a project in plain words', () => {
        expect(summariseProject(twoJunctions)).toMatch(
            /junctions?, .* road sections? and \d+ scenarios?/
        );
        expect(summariseProject('nope')).toBeNull();
    });

    it('fits the example maps in a link', async () => {
        for (const [name, text] of [
            ['two-junctions', twoJunctions],
            ['kenilworth', kenilworth],
        ]) {
            const r = await encodeShare(text, '0.5.0');
            const length = r.ok ? r.text.length : (r.length ?? 0);
            expect(r.ok, name).toBe(true);
            expect(length).toBeLessThan(4000);
        }
    });
});
