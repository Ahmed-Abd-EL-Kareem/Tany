import { describe, expect, it, vi } from 'vitest';
import {
  assertHttpStatus,
  generateSmokePhone,
  normalizeBaseUrl,
  parseCookieHeader,
  requestJson,
  runSmokeSuite,
  type FetchLike,
} from '@/platform/smoke-client.js';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  });
}

describe('smoke-client helpers', () => {
  it('normalizes valid http/https URLs and rejects invalid URLs', () => {
    expect(normalizeBaseUrl('https://api.tany.app///')).toBe('https://api.tany.app');
    expect(normalizeBaseUrl(' http://127.0.0.1:4000/ ')).toBe('http://127.0.0.1:4000');
    expect(() => normalizeBaseUrl('ftp://api.tany.app')).toThrow(/must use http or https/);
    expect(() => normalizeBaseUrl('not-a-url')).toThrow(/Invalid smoke target URL/);
  });

  it('generates valid 11-digit Egyptian 010 mobile numbers', () => {
    for (let i = 0; i < 10; i += 1) {
      const phone = generateSmokePhone();
      expect(phone).toMatch(/^010\d{8}$/);
    }
  });

  it('extracts cookie name=value pairs from Headers', () => {
    const headers = new Headers();
    headers.append('set-cookie', 'tany.session_token=abc123; Path=/; HttpOnly; SameSite=Lax');
    headers.append('set-cookie', 'tany.csrf=xyz789; Path=/; Secure');

    expect(parseCookieHeader(headers)).toBe('tany.session_token=abc123; tany.csrf=xyz789');
  });

  it('assertHttpStatus throws descriptive error on status mismatch', () => {
    expect(() =>
      assertHttpStatus(
        {
          status: 500,
          headers: new Headers(),
          body: { error: { code: 'INTERNAL' } },
          durationMs: 5,
        },
        200,
        'health',
      ),
    ).toThrow(/Smoke step "health" expected HTTP 200, got 500/);
  });

  it('wraps network errors in requestJson with method and URL context', async () => {
    const failingFetch: FetchLike = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(
      requestJson('http://127.0.0.1:4000/api/v1/health', { method: 'GET' }, failingFetch),
    ).rejects.toThrow(
      /HTTP request failed for GET http:\/\/127\.0\.0\.1:4000\/api\/v1\/health: ECONNREFUSED/,
    );
  });

  it('executes the full smoke flow against a mocked API server', async () => {
    const calls: Array<{ url: string; method: string; cookie?: string; origin?: string }> = [];

    const mockFetch: FetchLike = vi.fn(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method,
        cookie: headers.get('cookie') ?? undefined,
        origin: headers.get('origin') ?? undefined,
      });

      if (url.endsWith('/api/v1/health')) {
        return jsonResponse({
          status: 'ok',
          data: {
            services: {
              database: { status: 'ok', latencyMs: 12 },
              redis: { status: 'ok', latencyMs: 4 },
            },
          },
        });
      }
      if (url.endsWith('/docs')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.endsWith('/api/v1/auth/register-business')) {
        return jsonResponse(
          {
            data: {
              user: { id: 'usr_1', email: 'smoke@tany-smoke.local' },
              business: { id: 'biz_1', slug: 'smoke-cafe' },
              branch: { id: 'brn_1' },
            },
          },
          201,
        );
      }
      if (url.endsWith('/api/auth/sign-in/email')) {
        return jsonResponse({ token: 'tok' }, 200, {
          'set-cookie': 'tany.session_token=sess_abc; Path=/; HttpOnly',
        });
      }
      if (url.endsWith('/api/v1/brand')) {
        return jsonResponse({ data: { id: 'brd_1', primaryColor: '#18181B' } });
      }
      if (url.endsWith('/api/v1/programs')) {
        return jsonResponse({ data: { id: 'prg_1', slug: 'smoke-run1', status: 'draft' } }, 201);
      }
      if (url.endsWith('/api/v1/programs/prg_1/publish')) {
        return jsonResponse({ data: { id: 'prg_1', slug: 'smoke-run1', status: 'published' } });
      }
      if (url.endsWith('/api/v1/public/join/smoke-run1')) {
        return jsonResponse(
          {
            data: {
              card: { publicId: 'crd_public_1', stamps: 0 },
              customer: { id: 'cst_1', phone: '+201012345678' },
              isNewCard: true,
            },
          },
          201,
        );
      }
      if (url.includes('/api/v1/cards/lookup?')) {
        return jsonResponse({
          data: {
            card: { id: 'crd_internal_1', publicId: 'crd_public_1', stamps: 0 },
          },
        });
      }
      if (url.endsWith('/api/v1/stamps')) {
        const payload = JSON.parse(String(init?.body ?? '{}'));
        expect(payload).toMatchObject({ cardId: 'crd_internal_1', branchId: 'brn_1', qty: 1 });
        return jsonResponse({
          data: {
            card: { id: 'crd_internal_1', stamps: 1 },
            transaction: { id: 'tx_1', qty: 1 },
          },
        });
      }
      if (url.endsWith('/api/v1/public/cards/crd_public_1/google-wallet')) {
        return jsonResponse({
          data: { saveUrl: 'https://pay.google.com/gp/v/save/smoke-jwt-token' },
        });
      }
      if (url.endsWith('/api/v1/analytics/overview?period=30d')) {
        return jsonResponse({
          data: {
            metrics: {
              visits: { current: 1 },
              stamps: { current: 1 },
            },
          },
        });
      }

      throw new Error(`Unexpected mock request: ${method} ${url}`);
    });

    const report = await runSmokeSuite({
      baseUrl: 'https://staging.tany.app/',
      fetchFn: mockFetch,
      checkDocsDisabled: true,
      runId: 'run1',
    });

    expect(report.baseUrl).toBe('https://staging.tany.app');
    expect(report.businessId).toBe('biz_1');
    expect(report.branchId).toBe('brn_1');
    expect(report.programId).toBe('prg_1');
    expect(report.cardId).toBe('crd_internal_1');
    expect(report.cardPublicId).toBe('crd_public_1');
    expect(report.healthLatency).toEqual({ databaseMs: 12, redisMs: 4 });
    expect(report.steps.map((s) => s.step)).toEqual([
      'health',
      'docsDisabled',
      'register',
      'signIn',
      'brand',
      'createProgram',
      'publishProgram',
      'join',
      'lookupCard',
      'stamp',
      'walletLink',
      'analytics',
    ]);

    const brandCall = calls.find((c) => c.url.endsWith('/api/v1/brand'));
    expect(brandCall?.cookie).toBe('tany.session_token=sess_abc');
    expect(brandCall?.origin).toBe('https://staging.tany.app');
  });

  it('fails fast when database or redis health check is not ok', async () => {
    const degradedFetch: FetchLike = vi.fn(async () =>
      jsonResponse({
        status: 'degraded',
        data: {
          services: {
            database: { status: 'ok', latencyMs: 15 },
            redis: { status: 'error', latencyMs: 100 },
          },
        },
      }),
    );

    await expect(
      runSmokeSuite({ baseUrl: 'http://127.0.0.1:4000', fetchFn: degradedFetch, runId: 'bad1' }),
    ).rejects.toThrow(/Health check degraded: database=ok, redis=error/);
  });
});
