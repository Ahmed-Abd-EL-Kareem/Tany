import { describe, it, expect } from 'vitest';
import { getStartOfDayInTimezone, isValidIanaTimezone } from '@/platform/timezone.js';

describe('Timezone & Calendar Day Boundary Helpers (TNY-005)', () => {
  it('validates standard IANA timezones correctly', () => {
    expect(isValidIanaTimezone('Africa/Cairo')).toBe(true);
    expect(isValidIanaTimezone('Europe/London')).toBe(true);
    expect(isValidIanaTimezone('America/New_York')).toBe(true);
    expect(isValidIanaTimezone('UTC')).toBe(true);

    expect(isValidIanaTimezone('Invalid/Zone')).toBe(false);
    expect(isValidIanaTimezone('Cairo')).toBe(false);
    expect(isValidIanaTimezone('')).toBe(false);
    expect(isValidIanaTimezone(null as any)).toBe(false);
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
