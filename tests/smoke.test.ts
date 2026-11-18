import { describe, it, expect } from 'vitest';
import { getAppInfo, type AppInfo } from '@/smoke.js';

describe('Smoke Test Suite', () => {
  it('should execute basic assertions', () => {
    expect(1 + 1).toBe(2);
  });

  it('should resolve path aliases and execute typed functions', () => {
    const info: AppInfo = getAppInfo();
    expect(info.name).toBe('tany-api');
    expect(info.version).toBe('0.1.0');
    expect(typeof info.environment).toBe('string');
  });
});
