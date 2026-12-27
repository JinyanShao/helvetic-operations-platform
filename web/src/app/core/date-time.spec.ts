import { describe, expect, it } from 'vitest';
import { FormControl } from '@angular/forms';
import { dateTimeLocalValidator, formatDateTimeLocal, parseDateTimeLocal } from './date-time';

describe('date-time local conversion', () => {
  it('formats and parses local wall-clock values without UTC drift', () => {
    const samples = [
      '2026-01-15T09:30', // Winter (CET in Europe/Zurich)
      '2026-07-15T09:30', // Summer (CEST in Europe/Zurich)
      '2026-03-29T01:30', // Before spring-forward DST
      '2026-03-29T03:30', // After spring-forward DST
      '2026-10-25T01:30', // Before fall-back DST
      '2026-10-25T03:30'  // After fall-back DST
    ];

    for (const input of samples) {
      const parsed = parseDateTimeLocal(input);
      expect(parsed).not.toBeNull();
      expect(formatDateTimeLocal(parsed)).toBe(input);
    }
  });

  it('matches Europe/Zurich CET and CEST offsets when running in Europe/Zurich', () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone !== 'Europe/Zurich') {
      return;
    }

    expect(parseDateTimeLocal('2026-03-29T02:30')).toBeNull();

    // Winter CET (+01:00): 09:30 Zurich === 08:30Z
    const winter = parseDateTimeLocal('2026-01-15T09:30');
    expect(winter?.toISOString()).toBe('2026-01-15T08:30:00.000Z');
    expect(formatDateTimeLocal(new Date('2026-01-15T08:30:00.000Z'))).toBe('2026-01-15T09:30');

    // Summer CEST (+02:00): 09:30 Zurich === 07:30Z
    const summer = parseDateTimeLocal('2026-07-15T09:30');
    expect(summer?.toISOString()).toBe('2026-07-15T07:30:00.000Z');
    expect(formatDateTimeLocal(new Date('2026-07-15T07:30:00.000Z'))).toBe('2026-07-15T09:30');

    // Spring-forward day (2026-03-29): 01:30 CET === 00:30Z, 03:30 CEST === 01:30Z (1 real hour apart)
    const beforeSpring = parseDateTimeLocal('2026-03-29T01:30')!;
    const afterSpring = parseDateTimeLocal('2026-03-29T03:30')!;
    expect(beforeSpring.toISOString()).toBe('2026-03-29T00:30:00.000Z');
    expect(afterSpring.toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(afterSpring.getTime() - beforeSpring.getTime()).toBe(60 * 60 * 1000);

    // Fall-back day (2026-10-25): 01:30 CEST === 23:30Z (Oct 24), 03:30 CET === 02:30Z (Oct 25) (3 real hours apart)
    const beforeFall = parseDateTimeLocal('2026-10-25T01:30')!;
    const afterFall = parseDateTimeLocal('2026-10-25T03:30')!;
    expect(beforeFall.toISOString()).toBe('2026-10-24T23:30:00.000Z');
    expect(afterFall.toISOString()).toBe('2026-10-25T02:30:00.000Z');
    expect(afterFall.getTime() - beforeFall.getTime()).toBe(3 * 60 * 60 * 1000);
  });

  it('rejects malformed or impossible calendar dates', () => {
    expect(parseDateTimeLocal('')).toBeNull();
    expect(parseDateTimeLocal('not-a-date')).toBeNull();
    expect(parseDateTimeLocal('2026-02-31T10:00')).toBeNull();
    expect(parseDateTimeLocal('2026-13-01T10:00')).toBeNull();
    expect(formatDateTimeLocal(undefined)).toBe('');

    const invalidControl = new FormControl('2026-02-31T10:00', { nonNullable: true });
    expect(dateTimeLocalValidator(invalidControl)).toEqual({ dateTimeLocal: true });

    const validControl = new FormControl('2026-08-04T10:00', { nonNullable: true });
    expect(dateTimeLocalValidator(validControl)).toBeNull();
  });
});
