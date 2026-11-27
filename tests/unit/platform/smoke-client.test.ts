import { describe, it, expect } from 'vitest';
import { buildJsonHeaders, resolveSmokeOrigin } from '@/platform/smoke-client.js';

describe('Smoke Client Headers & CORS Compatibility (R1 / E5)', () => {
  it('includes origin header when origin string is provided', () => {
    const headers = buildJsonHeaders('http://localhost:3000');
    expect(headers).toEqual({
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    });
  });

  it('merges extra headers such as cookie and authorization alongside origin', () => {
    const headers = buildJsonHeaders('http://localhost:3000', {
      cookie: 'better-auth.session_token=test_tok',
      'x-custom': 'val',
    });

    expect(headers).toEqual({
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
      cookie: 'better-auth.session_token=test_tok',
      'x-custom': 'val',
    });
  });

  it('handles record-only extra headers without origin', () => {
    const headers = buildJsonHeaders({
      'x-custom': 'val',
    });

    expect(headers).toEqual({
      'content-type': 'application/json',
      'x-custom': 'val',
    });
    expect(headers.origin).toBeUndefined();
  });

  it('resolves smoke origin from explicit param, SMOKE_ORIGIN env, or fallback', () => {
    expect(resolveSmokeOrigin('https://app.tany.eg')).toBe('https://app.tany.eg');

    const originalSmokeOrigin = process.env.SMOKE_ORIGIN;
    try {
      process.env.SMOKE_ORIGIN = 'https://staging.tany.eg';
      expect(resolveSmokeOrigin()).toBe('https://staging.tany.eg');
    } finally {
      process.env.SMOKE_ORIGIN = originalSmokeOrigin;
    }
  });
});
