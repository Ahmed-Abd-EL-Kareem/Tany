import { describe, it, expect } from 'vitest';
import { createLogger, REDACTED_PATHS } from '@/config/logger.js';

describe('Config / logger', () => {
  it('selects silent level for test environment', () => {
    const testLogger = createLogger('test');
    expect(testLogger.level).toBe('silent');
  });

  it('selects debug level for development environment', () => {
    const devLogger = createLogger('development');
    expect(devLogger.level).toBe('debug');
  });

  it('selects info level for production environment', () => {
    const prodLogger = createLogger('production');
    expect(prodLogger.level).toBe('info');
  });

  it('includes sensitive paths in redaction configuration', () => {
    expect(REDACTED_PATHS).toContain('password');
    expect(REDACTED_PATHS).toContain('token');
    expect(REDACTED_PATHS).toContain('secret');
    expect(REDACTED_PATHS).toContain('card_token');
    expect(REDACTED_PATHS).toContain('req.headers.authorization');
  });
});
