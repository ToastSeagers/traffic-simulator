import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

// The browser reads these files as UTF-8. A byte saved in another encoding (such as a Latin-1
// copyright sign) shows up as a question-mark box in the Help dialog or the page.
const files = [
    'index.html',
    'index.css',
    'public/help.md',
    ...readdirSync('docs/user').map((f) => `docs/user/${f}`),
];

describe('text files', () => {
    for (const file of files.filter((f) => /\.(md|html|css)$/.test(f))) {
        it(`${file} is valid UTF-8`, () => {
            const bytes = readFileSync(file);
            expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow();
        });
    }
});
