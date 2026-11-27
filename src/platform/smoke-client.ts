import { randomInt } from 'node:crypto';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SmokeHttpResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
  durationMs: number;
}

export interface SmokeStepTiming {
  step: string;
  status: number;
  durationMs: number;
  detail?: string;
}

export interface SmokeSuiteOptions {
  baseUrl: string;
  origin?: string;
  fetchFn?: FetchLike;
  checkDocsDisabled?: boolean;
  runId?: string;
  timeoutMs?: number;
}

export interface SmokeSuiteReport {
  baseUrl: string;
  runId: string;
  businessId: string;
  branchId: string;
  programId: string;
  programSlug: string;
  customerId: string;
  cardId: string;
  cardPublicId: string;
  email: string;
  phone: string;
  saveUrl: string;
  totalDurationMs: number;
  steps: SmokeStepTiming[];
  healthLatency: {
    databaseMs: number | null;
    redisMs: number | null;
  };
}

interface HealthBody {
  status?: string;
  data?: {
    services?: {
      database?: { status?: string; latencyMs?: number };
      redis?: { status?: string; latencyMs?: number };
    };
  };
}

interface RegisterBusinessBody {
  data?: {
    user?: { id?: string; email?: string };
    business?: { id?: string; slug?: string };
    branch?: { id?: string };
  };
}

interface ProgramBody {
  data?: {
    id?: string;
    slug?: string;
    status?: string;
  };
}

interface PublicJoinBody {
  data?: {
    card?: { publicId?: string; stamps?: number };
    customer?: { id?: string; phone?: string };
    isNewCard?: boolean;
  };
}

interface CardLookupBody {
  data?: {
    card?: { id?: string; publicId?: string; stamps?: number };
  };
}

interface StampBody {
  data?: {
    card?: { id?: string; stamps?: number };
    transaction?: { id?: string; qty?: number };
  };
}

interface WalletLinkBody {
  data?: {
    saveUrl?: string;
  };
}

interface AnalyticsOverviewBody {
  data?: {
    metrics?: {
      visits?: { current?: number };
      stamps?: { current?: number };
    };
  };
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid smoke target URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Smoke target URL must use http or https: "${rawUrl}"`);
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function generateSmokePhone(): string {
  // Valid Egyptian Vodafone prefix (010) + 8 random digits.
  const suffix = String(randomInt(10_000_000, 99_999_999));
  return `010${suffix}`;
}

export function parseCookieHeader(headers: Headers): string {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const rawCookies =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : headers.get('set-cookie')
        ? [headers.get('set-cookie') as string]
        : [];

  const pairs: string[] = [];
  for (const header of rawCookies) {
    const firstPart = header.split(';')[0]?.trim();
    if (firstPart && firstPart.includes('=')) {
      pairs.push(firstPart);
    }
  }

  return pairs.join('; ');
}

export async function requestJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  fetchFn: FetchLike = fetch,
  timeoutMs = 15_000,
): Promise<SmokeHttpResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await fetchFn(url, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
    const text = await response.text();
    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;

    let body: unknown = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    return {
      status: response.status,
      headers: response.headers,
      body: body as T,
      durationMs,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`HTTP request failed for ${init.method ?? 'GET'} ${url}: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}

export function assertHttpStatus(
  result: SmokeHttpResult<unknown>,
  expectedStatus: number,
  stepName: string,
): void {
  if (result.status !== expectedStatus) {
    const bodyPreview = typeof result.body === 'string' ? result.body : JSON.stringify(result.body);
    throw new Error(
      `Smoke step "${stepName}" expected HTTP ${expectedStatus}, got ${result.status}: ${bodyPreview}`,
    );
  }
}

export function resolveSmokeOrigin(explicitOrigin?: string): string {
  if (explicitOrigin && explicitOrigin.trim()) {
    return explicitOrigin.trim();
  }
  if (process.env.SMOKE_ORIGIN && process.env.SMOKE_ORIGIN.trim()) {
    return process.env.SMOKE_ORIGIN.trim();
  }
  if (process.env.CORS_ORIGINS && process.env.CORS_ORIGINS.trim()) {
    const first = process.env.CORS_ORIGINS.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'http://localhost:3000';
}

export function buildJsonHeaders(
  originOrExtra?: string | Record<string, string>,
  extra?: Record<string, string>,
): Record<string, string> {
  const origin = typeof originOrExtra === 'string' ? originOrExtra : undefined;
  const mergedExtra = typeof originOrExtra === 'string' ? extra : originOrExtra;
  return {
    'content-type': 'application/json',
    ...(origin ? { origin } : {}),
    ...(mergedExtra ?? {}),
  };
}

export async function runSmokeSuite(options: SmokeSuiteOptions): Promise<SmokeSuiteReport> {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const origin = resolveSmokeOrigin(options.origin);
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const runId = (
    options.runId ?? `${Date.now().toString(36)}-${randomInt(1000, 9999)}`
  ).toLowerCase();

  const email = `smoke.${runId}@tany-smoke.local`;
  const password = `Sm0ke!${runId}Aa`;
  const phone = generateSmokePhone();
  const programSlug = `smoke-${runId}`;
  const suiteStart = performance.now();
  const steps: SmokeStepTiming[] = [];

  // 1. Health check (DB + Redis)
  const healthRes = await requestJson<HealthBody>(
    `${baseUrl}/api/v1/health`,
    { method: 'GET' },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(healthRes, 200, 'health');
  const dbService = healthRes.body?.data?.services?.database;
  const redisService = healthRes.body?.data?.services?.redis;
  if (dbService?.status !== 'ok' || redisService?.status !== 'ok') {
    throw new Error(
      `Health check degraded: database=${dbService?.status ?? 'unknown'}, redis=${redisService?.status ?? 'unknown'}`,
    );
  }
  const healthLatency = {
    databaseMs: typeof dbService.latencyMs === 'number' ? dbService.latencyMs : null,
    redisMs: typeof redisService.latencyMs === 'number' ? redisService.latencyMs : null,
  };
  steps.push({
    step: 'health',
    status: healthRes.status,
    durationMs: healthRes.durationMs,
    detail: `db=${healthLatency.databaseMs ?? 'n/a'}ms, redis=${healthLatency.redisMs ?? 'n/a'}ms`,
  });

  // Optional production docs gate check
  if (options.checkDocsDisabled) {
    const docsRes = await requestJson(`${baseUrl}/docs`, { method: 'GET' }, fetchFn, timeoutMs);
    assertHttpStatus(docsRes, 404, 'docsDisabled');
    steps.push({
      step: 'docsDisabled',
      status: docsRes.status,
      durationMs: docsRes.durationMs,
      detail: '/docs gated (404)',
    });
  }

  // 2. Register pilot smoke business
  const registerRes = await requestJson<RegisterBusinessBody>(
    `${baseUrl}/api/v1/auth/register-business`,
    {
      method: 'POST',
      headers: buildJsonHeaders(origin),
      body: JSON.stringify({
        businessName: `Smoke Cafe ${runId}`,
        ownerName: 'Smoke Owner',
        email,
        password,
      }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(registerRes, 201, 'register');
  const businessId = registerRes.body?.data?.business?.id;
  const branchId = registerRes.body?.data?.branch?.id;
  if (!businessId || !branchId) {
    throw new Error('Smoke step "register" missing business.id or branch.id');
  }
  steps.push({ step: 'register', status: registerRes.status, durationMs: registerRes.durationMs });

  // 3. Sign in with Better Auth email/password to obtain session cookie
  const signInRes = await requestJson(
    `${baseUrl}/api/auth/sign-in/email`,
    {
      method: 'POST',
      headers: buildJsonHeaders(origin),
      body: JSON.stringify({ email, password }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(signInRes, 200, 'signIn');
  const cookieHeader = parseCookieHeader(signInRes.headers);
  if (!cookieHeader) {
    throw new Error('Smoke step "signIn" did not return any Set-Cookie session header');
  }
  steps.push({ step: 'signIn', status: signInRes.status, durationMs: signInRes.durationMs });

  const authedHeaders = (extra: Record<string, string> = {}) =>
    buildJsonHeaders(origin, { cookie: cookieHeader, ...extra });

  // 4. Configure brand profile
  const brandRes = await requestJson(
    `${baseUrl}/api/v1/brand`,
    {
      method: 'PUT',
      headers: authedHeaders(),
      body: JSON.stringify({
        primaryColor: '#18181B',
        secondaryColor: '#71717A',
        accentColor: '#0284C7',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'md',
        fontKey: 'cairo',
      }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(brandRes, 200, 'brand');
  steps.push({ step: 'brand', status: brandRes.status, durationMs: brandRes.durationMs });

  // 5. Create stamp program
  const programRes = await requestJson<ProgramBody>(
    `${baseUrl}/api/v1/programs`,
    {
      method: 'POST',
      headers: authedHeaders(),
      body: JSON.stringify({
        name: `Smoke Stamps ${runId}`,
        slug: programSlug,
        stampsRequired: 8,
        rewardText: 'Free Smoke Coffee',
      }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(programRes, 201, 'createProgram');
  const programId = programRes.body?.data?.id;
  if (!programId) {
    throw new Error('Smoke step "createProgram" missing program id');
  }
  steps.push({
    step: 'createProgram',
    status: programRes.status,
    durationMs: programRes.durationMs,
  });

  // 6. Publish program
  const publishRes = await requestJson<ProgramBody>(
    `${baseUrl}/api/v1/programs/${encodeURIComponent(programId)}/publish`,
    {
      method: 'POST',
      headers: authedHeaders(),
      body: JSON.stringify({}),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(publishRes, 200, 'publishProgram');
  if (publishRes.body?.data?.status !== 'published') {
    throw new Error(
      `Smoke step "publishProgram" expected status "published", got "${publishRes.body?.data?.status}"`,
    );
  }
  steps.push({
    step: 'publishProgram',
    status: publishRes.status,
    durationMs: publishRes.durationMs,
  });

  // 7. Public customer join
  const joinRes = await requestJson<PublicJoinBody>(
    `${baseUrl}/api/v1/public/join/${encodeURIComponent(programSlug)}`,
    {
      method: 'POST',
      headers: buildJsonHeaders(origin),
      body: JSON.stringify({
        name: 'Smoke Customer',
        phone,
        marketingConsent: true,
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(joinRes, 201, 'join');
  const cardPublicId = joinRes.body?.data?.card?.publicId;
  const customerId = joinRes.body?.data?.customer?.id;
  if (!cardPublicId || !customerId) {
    throw new Error('Smoke step "join" missing card.publicId or customer.id');
  }
  steps.push({ step: 'join', status: joinRes.status, durationMs: joinRes.durationMs });

  // 8. POS card lookup by phone + programId to get internal card ID
  const lookupRes = await requestJson<CardLookupBody>(
    `${baseUrl}/api/v1/cards/lookup?phone=${encodeURIComponent(phone)}&programId=${encodeURIComponent(programId)}`,
    {
      method: 'GET',
      headers: authedHeaders(),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(lookupRes, 200, 'lookupCard');
  const cardId = lookupRes.body?.data?.card?.id;
  if (!cardId) {
    throw new Error('Smoke step "lookupCard" missing internal card.id');
  }
  steps.push({ step: 'lookupCard', status: lookupRes.status, durationMs: lookupRes.durationMs });

  // 9. Issue a loyalty stamp (POS hot path)
  const stampRes = await requestJson<StampBody>(
    `${baseUrl}/api/v1/stamps`,
    {
      method: 'POST',
      headers: authedHeaders(),
      body: JSON.stringify({
        cardId,
        branchId,
        qty: 1,
        idempotencyKey: `smoke-${runId}-stamp-1`,
      }),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(stampRes, 200, 'stamp');
  const stampsAfter = stampRes.body?.data?.card?.stamps;
  if (typeof stampsAfter !== 'number' || stampsAfter < 1) {
    throw new Error(`Smoke step "stamp" expected stamps >= 1, got ${stampsAfter}`);
  }
  steps.push({ step: 'stamp', status: stampRes.status, durationMs: stampRes.durationMs });

  // 10. Generate Google Wallet Save link
  const walletRes = await requestJson<WalletLinkBody>(
    `${baseUrl}/api/v1/public/cards/${encodeURIComponent(cardPublicId)}/google-wallet`,
    { method: 'GET' },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(walletRes, 200, 'walletLink');
  const saveUrl = walletRes.body?.data?.saveUrl;
  if (!saveUrl || !saveUrl.startsWith('https://pay.google.com/')) {
    throw new Error(`Smoke step "walletLink" returned invalid saveUrl: "${saveUrl}"`);
  }
  steps.push({ step: 'walletLink', status: walletRes.status, durationMs: walletRes.durationMs });

  // 11. Verify analytics overview reflects the visit and stamp
  const analyticsRes = await requestJson<AnalyticsOverviewBody>(
    `${baseUrl}/api/v1/analytics/overview?period=30d`,
    {
      method: 'GET',
      headers: authedHeaders(),
    },
    fetchFn,
    timeoutMs,
  );
  assertHttpStatus(analyticsRes, 200, 'analytics');
  const stampsCount = analyticsRes.body?.data?.metrics?.stamps?.current ?? 0;
  const visitsCount = analyticsRes.body?.data?.metrics?.visits?.current ?? 0;
  if (stampsCount < 1 || visitsCount < 1) {
    throw new Error(
      `Smoke step "analytics" expected visits >= 1 and stamps >= 1, got visits=${visitsCount}, stamps=${stampsCount}`,
    );
  }
  steps.push({
    step: 'analytics',
    status: analyticsRes.status,
    durationMs: analyticsRes.durationMs,
    detail: `visits=${visitsCount}, stamps=${stampsCount}`,
  });

  const totalDurationMs = Math.round((performance.now() - suiteStart) * 100) / 100;

  return {
    baseUrl,
    runId,
    businessId,
    branchId,
    programId,
    programSlug,
    customerId,
    cardId,
    cardPublicId,
    email,
    phone,
    saveUrl,
    totalDurationMs,
    steps,
    healthLatency,
  };
}
