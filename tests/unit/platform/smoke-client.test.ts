import { describe, it, expect } from 'vitest';
import { buildJsonHeaders } from '@/platform/smoke-client.js';

describe('Smoke Client Headers & CORS Compatibility (E5)', () => {
  it('omits origin header to prevent CORS rejection on non-browser calls', () => {
    const headers = buildJsonHeaders('https://api.tany.eg');
    expect(headers).toEqual({
      'content-type': 'application/json',
    });
    expect(headers.origin).toBeUndefined();
  });

  it('merges extra headers such as cookie and authorization', () => {
    const headers = buildJsonHeaders('https://api.tany.eg', {
      cookie: 'better-auth.session_token=test_tok',
      'x-custom': 'val',
    });

    expect(headers).toEqual({
      'content-type': 'application/json',
      cookie: 'better-auth.session_token=test_tok',
      'x-custom': 'val',
    });
    expect(headers.origin).toBeUndefined();
  });
});
