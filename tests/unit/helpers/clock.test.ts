import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { clock } from '../../helpers/clock.js';

describe('Test Helpers / Clock', () => {
  beforeEach(() => {
    clock.unfreeze();
  });

  afterEach(() => {
    clock.unfreeze();
  });

  it('returns current time when not frozen', () => {
    const before = Date.now();
    const clockTime = clock.now().getTime();
    const after = Date.now();

    expect(clockTime).toBeGreaterThanOrEqual(before);
    expect(clockTime).toBeLessThanOrEqual(after);
    expect(clock.isFrozen()).toBe(false);
  });

  it('freezes time to an exact date and holds it constant', async () => {
    const fixedIso = '2026-06-15T12:00:00.000Z';
    clock.freeze(fixedIso);

    expect(clock.isFrozen()).toBe(true);
    expect(clock.nowIso()).toBe(fixedIso);

    // Virtual time should not advance with wall clock
    const firstCheck = clock.now().getTime();
    await new Promise((resolve) => setTimeout(resolve, 15));
    const secondCheck = clock.now().getTime();

    expect(firstCheck).toBe(secondCheck);
    expect(clock.nowIso()).toBe(fixedIso);
  });

  it('advances virtual time deterministically by specified milliseconds', () => {
    const startIso = '2026-06-15T12:00:00.000Z';
    clock.freeze(startIso);

    clock.advance(5000); // 5 seconds
    expect(clock.nowIso()).toBe('2026-06-15T12:00:05.000Z');

    clock.advance(120000); // 2 minutes
    expect(clock.nowIso()).toBe('2026-06-15T12:02:05.000Z');
  });

  it('restores real time upon unfreezing', () => {
    clock.freeze('2020-01-01T00:00:00.000Z');
    expect(clock.isFrozen()).toBe(true);

    clock.unfreeze();
    expect(clock.isFrozen()).toBe(false);
    expect(clock.now().getFullYear()).toBeGreaterThanOrEqual(2026);
  });
});
