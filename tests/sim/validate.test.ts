import { describe, it, expect } from 'vitest';
import { validateNumber, LIMITS } from '../../src/sim/validate';

const speed = { label: 'Speed limit', ...LIMITS.speedLimit, unit: 'km/h' };

describe('validateNumber', () => {
    it('refuses blank and whitespace-only values', () => {
        for (const raw of ['', '   ', null, undefined]) {
            const r = validateNumber(raw, speed);
            expect(r).toEqual({
                ok: false,
                message: 'Speed limit is blank. Enter a whole number from 10 to 120 km/h.',
            });
        }
    });

    it('refuses NaN, Infinity and text', () => {
        for (const raw of ['abc', 'NaN', 'Infinity', '-Infinity', NaN, Infinity, '1e999']) {
            expect(validateNumber(raw, speed).ok).toBe(false);
        }
    });

    it('refuses zero and negative values when the minimum is above them', () => {
        expect(validateNumber('0', speed).ok).toBe(false);
        expect(validateNumber('-5', speed).ok).toBe(false);
        expect(validateNumber('-5', { label: 'Inflow', ...LIMITS.demandRate }).ok).toBe(false);
    });

    it('accepts zero when zero is in range', () => {
        expect(validateNumber('0', { label: 'Inflow', ...LIMITS.demandRate })).toEqual({
            ok: true,
            value: 0,
        });
    });

    it('refuses absurd values above the maximum', () => {
        const r = validateNumber('500', speed);
        expect(r).toEqual({
            ok: false,
            message: 'Speed limit must be a whole number from 10 to 120 km/h.',
        });
        expect(validateNumber('99999999999', speed).ok).toBe(false);
    });

    it('refuses fractions when a whole number is needed, accepts them otherwise', () => {
        expect(validateNumber('15.5', speed).ok).toBe(false);
        expect(validateNumber('15.5', { ...speed, integer: false })).toEqual({
            ok: true,
            value: 15.5,
        });
    });

    it('accepts a valid in-range value unchanged, including the limits themselves', () => {
        expect(validateNumber('60', speed)).toEqual({ ok: true, value: 60 });
        expect(validateNumber(' 60 ', speed)).toEqual({ ok: true, value: 60 });
        expect(validateNumber('10', speed)).toEqual({ ok: true, value: 10 });
        expect(validateNumber('120', speed)).toEqual({ ok: true, value: 120 });
        expect(validateNumber(45, speed)).toEqual({ ok: true, value: 45 });
    });
});
