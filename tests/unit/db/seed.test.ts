import { describe, it, expect } from 'vitest';
import { assertSafeSeedPassword, isMainModule } from '@/db/seed.js';

describe('DB Seed / Password Safety & Entry-Point Guard', () => {
  it('does not treat module import under Vitest as direct CLI execution', () => {
    expect(isMainModule()).toBe(false);
  });

  it('rejects empty or too-short passwords across all environments', () => {
    expect(() => assertSafeSeedPassword('', 'development')).toThrow(/at least 8 characters/);
    expect(() => assertSafeSeedPassword('short', 'test')).toThrow(/at least 8 characters/);
    expect(() => assertSafeSeedPassword('1234567', 'production')).toThrow(/at least 8 characters/);
  });

  it('rejects placeholder passwords in non-development environments', () => {
    for (const placeholder of [
      'change_me_superadmin_password_123!',
      'replace_with_real_password',
      'tany_development_password',
    ]) {
      expect(() => assertSafeSeedPassword(placeholder, 'test')).toThrow(/placeholder/);
      expect(() => assertSafeSeedPassword(placeholder, 'production')).toThrow(/placeholder/);
    }
  });

  it('allows placeholder passwords in development with a warning', () => {
    expect(() =>
      assertSafeSeedPassword('change_me_superadmin_password_123!', 'development'),
    ).not.toThrow();
  });

  it('allows explicit non-placeholder passwords in development, test, and production', () => {
    for (const env of ['development', 'test', 'production']) {
      expect(() => assertSafeSeedPassword('V3ryStr0ng!AdminPass#2026', env)).not.toThrow();
    }
  });
});
