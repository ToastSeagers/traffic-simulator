/*
 * Share a project as a link (EXP-06). The project is the same text Export Map writes (the map,
 * every scenario, the run number and the view). It is packed as compact JSON inside a small
 * envelope, deflated with the browser's CompressionStream('deflate-raw'), written as base64url and
 * put after `#p=`. Everything after `#` stays in the browser: it is never sent to a server.
 * Pure apart from the codec, which is injected in tests. No DOM.
 */

/** The envelope version this build writes and reads. A newer one is refused with a plain message. */
export const SHARE_FORMAT = 1;

/** The most characters of encoded text a link may carry. Longer projects are saved as a file. */
export const MAX_LINK_CHARS = 8000;

/** The most encoded text a link may hold when opening one (a limit against abuse, not a promise). */
export const MAX_OPEN_CHARS = 200_000;

/** The most the text may grow to when unpacked, so a tiny link cannot swell to gigabytes. */
export const MAX_UNPACKED_BYTES = 20_000_000;

/** The prefix of the address fragment, after the `#`. */
export const FRAGMENT_KEY = 'p=';

export const TOO_BIG_MESSAGE = 'This project is too big for a link. Download the file instead.';
export const NO_SUPPORT_MESSAGE =
    'This browser cannot make links. Use Export Map to save a file instead.';
export const BROKEN_LINK_MESSAGE =
    'This link could not be opened. It may be cut short or damaged. Ask for it again, or ask for the project file instead.';

/** Packs and unpacks bytes. The browser's is built from CompressionStream; tests may inject one. */
export interface Codec {
    deflate: (bytes: Uint8Array) => Promise<Uint8Array>;
    inflate: (bytes: Uint8Array) => Promise<Uint8Array>;
}

/** Whether this browser has CompressionStream and DecompressionStream. */
export function codecAvailable(): boolean {
    return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function pipe(
    bytes: Uint8Array,
    transform: TransformStream<Uint8Array, Uint8Array>,
    limit: number
): Promise<Uint8Array> {
    const writer = transform.writable.getWriter();
    // Not awaited here: reading must run alongside writing or a large input would stall.
    const written = writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close());
    written.catch(() => undefined); // a read failure below reports the problem
    const reader = transform.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) {
            await reader.cancel();
            throw new Error('too large');
        }
        chunks.push(value);
    }
    await written;
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
    }
    return out;
}

/** The browser's codec: raw deflate (no zlib header), the format `deflate-raw` names. */
export const browserCodec: Codec = {
    deflate: (bytes) =>
        pipe(bytes, new CompressionStream('deflate-raw') as TransformStream, MAX_UNPACKED_BYTES),
    inflate: (bytes) =>
        pipe(bytes, new DecompressionStream('deflate-raw') as TransformStream, MAX_UNPACKED_BYTES),
};

// --- base64url ---------------------------------------------------------------------------------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Bytes to base64url, no padding. */
export function toBase64Url(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
        out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
        if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
        if (i + 2 < bytes.length) out += ALPHABET[n & 63];
    }
    return out;
}

/** base64url (no padding) to bytes, or null when the text is not base64url. */
export function fromBase64Url(text: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
    const out = new Uint8Array(Math.floor((text.length * 3) / 4));
    let at = 0;
    for (let i = 0; i < text.length; i += 4) {
        let n = 0;
        let chars = 0;
        for (let j = 0; j < 4 && i + j < text.length; j++) {
            n = (n << 6) | ALPHABET.indexOf(text[i + j]);
            chars++;
        }
        n <<= 6 * (4 - chars);
        out[at++] = (n >> 16) & 255;
        if (chars > 2) out[at++] = (n >> 8) & 255;
        if (chars > 3) out[at++] = n & 255;
    }
    return out;
}

// --- Encode and decode -------------------------------------------------------------------------

/** What a link holds, as read. */
export type DecodeResult =
    { ok: true; projectText: string; appVersion: string } | { ok: false; reason: string };

export type EncodeResult =
    | { ok: true; text: string; link: string }
    | { ok: false; reason: 'too-big' | 'no-support'; message: string; length?: number };

/**
 * The project as compact JSON: the same data as the file with the spaces taken out, so a link is
 * as short as it can be. Throws when the text is not JSON (the app always passes valid text).
 */
export function compactProject(projectText: string): string {
    return JSON.stringify(JSON.parse(projectText));
}

/**
 * Packs a project (the text `toProjectText()` gives) into the encoded text for `#p=`. Never throws:
 * a project over the limit, or a browser with no codec, comes back as `ok: false` with the words to
 * show. `origin` is the page address without a fragment, used to build the whole link.
 */
export async function encodeShare(
    projectText: string,
    appVersion: string,
    origin = '',
    codec: Codec | null = codecAvailable() ? browserCodec : null
): Promise<EncodeResult> {
    if (codec === null) return { ok: false, reason: 'no-support', message: NO_SUPPORT_MESSAGE };
    try {
        const envelope = `{"share":${SHARE_FORMAT},"app":${JSON.stringify(appVersion)},"project":${compactProject(projectText)}}`;
        const packed = await codec.deflate(new TextEncoder().encode(envelope));
        const text = toBase64Url(packed);
        if (text.length > MAX_LINK_CHARS) {
            return { ok: false, reason: 'too-big', message: TOO_BIG_MESSAGE, length: text.length };
        }
        return { ok: true, text, link: `${origin}#${FRAGMENT_KEY}${text}` };
    } catch {
        return { ok: false, reason: 'no-support', message: NO_SUPPORT_MESSAGE };
    }
}

/**
 * Unpacks the encoded text after `#p=`. Never throws: anything damaged, cut short, from a newer
 * format or not a project comes back as `ok: false` with a plain reason. The project text it
 * returns still has to go through the map loader, which checks the map itself.
 */
export async function decodeShare(
    text: string,
    codec: Codec | null = codecAvailable() ? browserCodec : null
): Promise<DecodeResult> {
    if (codec === null) return { ok: false, reason: NO_SUPPORT_MESSAGE };
    if (text.length === 0 || text.length > MAX_OPEN_CHARS) {
        return { ok: false, reason: BROKEN_LINK_MESSAGE };
    }
    const packed = fromBase64Url(text);
    if (packed === null) return { ok: false, reason: BROKEN_LINK_MESSAGE };
    let raw: unknown;
    try {
        const bytes = await codec.inflate(packed);
        raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return { ok: false, reason: BROKEN_LINK_MESSAGE };
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, reason: BROKEN_LINK_MESSAGE };
    }
    const envelope = raw as Record<string, unknown>;
    const format = envelope.share;
    if (typeof format !== 'number' || !Number.isInteger(format) || format < 1) {
        return { ok: false, reason: BROKEN_LINK_MESSAGE };
    }
    if (format > SHARE_FORMAT) {
        return {
            ok: false,
            reason: 'This link was made by a newer version of the simulator. Reload the page to get the latest version, then open the link again.',
        };
    }
    const project = envelope.project;
    if (project === null || typeof project !== 'object' || Array.isArray(project)) {
        return { ok: false, reason: BROKEN_LINK_MESSAGE };
    }
    return {
        ok: true,
        projectText: JSON.stringify(project),
        appVersion: typeof envelope.app === 'string' ? envelope.app.slice(0, 40) : 'unknown',
    };
}

/** The encoded text in an address fragment such as `#p=abc`, or null when it is not a project link. */
export function readFragment(hash: string): string | null {
    const body = hash.startsWith('#') ? hash.slice(1) : hash;
    return body.startsWith(FRAGMENT_KEY) ? body.slice(FRAGMENT_KEY.length) : null;
}

/** "2 junctions, 6 road sections and 1 scenario", read from project text; null when unreadable. */
export function summariseProject(projectText: string): string | null {
    let raw: unknown;
    try {
        raw = JSON.parse(projectText);
    } catch {
        return null;
    }
    if (raw === null || typeof raw !== 'object') return null;
    const file = raw as Record<string, unknown>;
    const count = (v: unknown): number => (Array.isArray(v) ? v.length : 0);
    const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
    return [
        plural(count(file.nodes), 'junction', 'junctions'),
        plural(count(file.edges), 'road section', 'road sections'),
        plural(count(file.scenarios), 'scenario', 'scenarios'),
    ]
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1');
}
