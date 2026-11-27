import { describe, it, expect } from 'vitest';
import { getStartOfDayInTimezone, isValidIanaTimezone } from '@/platform/timezone.js';

describe('Timezone & Calendar Day Boundary Helpers (TNY-005, TNY-030)', () => {
  it('validates standard IANA timezones correctly', () => {
    expect(isValidIanaTimezone('Africa/Cairo')).toBe(true);
    expect(isValidIanaTimezone('Europe/London')).toBe(true);
    expect(isValidIanaTimezone('America/New_York')).toBe(true);
    expect(isValidIanaTimezone('UTC')).toBe(true);

    expect(isValidIanaTimezone('Invalid/Zone')).toBe(false);
    expect(isValidIanaTimezone('Cairo')).toBe(false);
    expect(isValidIanaTimezone('')).toBe(false);
    expect(isValidIanaTimezone(null)).toBe(false);
    expect(isValidIanaTimezone(undefined)).toBe(false);
  });

  it('calculates start of day for Africa/Cairo during standard winter time (UTC+2)', () => {
    // 2026-01-15 14:30:00 UTC -> 16:30 Cairo time
    const fixedNow = new Date('2026-01-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('Africa/Cairo', fixedNow);

    // Cairo midnight on 2026-01-15 was 2026-01-14 22:00:00 UTC (UTC+2)
    expect(startOfDay.toISOString()).toBe('2026-01-14T22:00:00.000Z');
  });

  it('calculates start of day for Africa/Cairo during summer daylight saving time (UTC+3)', () => {
    // 2026-07-15 14:30:00 UTC -> 17:30 Cairo time
    const fixedNow = new Date('2026-07-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('Africa/Cairo', fixedNow);

    // Cairo midnight on 2026-07-15 was 2026-07-14 21:00:00 UTC (UTC+3)
    expect(startOfDay.toISOString()).toBe('2026-07-14T21:00:00.000Z');
  });

  it('calculates start of day for negative offset America/New_York during winter (UTC-5) (TNY-030)', () => {
    // 2026-01-15 14:30:00 UTC -> 09:30 New York time
    const fixedNow = new Date('2026-01-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('America/New_York', fixedNow);

    // New York midnight on 2026-01-15 was 2026-01-15 05:00:00 UTC (UTC-5)
    expect(startOfDay.toISOString()).toBe('2026-01-15T05:00:00.000Z');
  });

  it('calculates start of day for negative offset America/New_York during summer (EDT UTC-4) (TNY-030)', () => {
    // 2026-07-15 14:30:00 UTC -> 10:30 New York time
    const fixedNow = new Date('2026-07-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('America/New_York', fixedNow);

    // New York midnight on 2026-07-15 was 2026-07-15 04:00:00 UTC (UTC-4)
    expect(startOfDay.toISOString()).toBe('2026-07-15T04:00:00.000Z');
  });

  it('calculates start of day for half-hour offset Asia/Kolkata (UTC+5:30) (TNY-030)', () => {
    // 2026-01-15 14:30:00 UTC -> 20:00 Kolkata time
    const fixedNow = new Date('2026-01-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('Asia/Kolkata', fixedNow);

    // Kolkata midnight on 2026-01-15 was 2026-01-14 18:30:00 UTC (UTC+5:30)
    expect(startOfDay.toISOString()).toBe('2026-01-14T18:30:00.000Z');
  });

  it('safely falls back to Africa/Cairo when given an invalid timezone', () => {
    const fixedNow = new Date('2026-01-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('Invalid/Timezone', fixedNow);

    expect(startOfDay.toISOString()).toBe('2026-01-14T22:00:00.000Z');
  });

  it('handles UTC timezone cleanly', () => {
    const fixedNow = new Date('2026-01-15T14:30:00.000Z');
    const startOfDay = getStartOfDayInTimezone('UTC', fixedNow);

    expect(startOfDay.toISOString()).toBe('2026-01-15T00:00:00.000Z');
  });
});
