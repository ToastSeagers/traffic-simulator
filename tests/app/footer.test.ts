import { describe, expect, it } from 'vitest';
import { versionText } from '../../src/app/footer';

describe('versionText (BUG-17)', () => {
    it('writes the version and the build date in plain words', () => {
        expect(versionText('0.5.0', '2026-12-12')).toBe('Version 0.5.0, built 12 December 2026');
        expect(versionText('1.0.0', '2027-01-03')).toBe('Version 1.0.0, built 3 January 2027');
    });

    it('gives just the version when the date cannot be read', () => {
        expect(versionText('0.5.0', 'not a date')).toBe('Version 0.5.0');
    });
});
