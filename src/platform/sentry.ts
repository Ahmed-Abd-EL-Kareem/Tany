import * as Sentry from '@sentry/node';
import type { Breadcrumb, ErrorEvent, NodeOptions } from '@sentry/node';
import { config as globalConfig, type Env } from '@/config/env.js';
import { logger } from '@/config/logger.js';

const SENSITIVE_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'password',
  'token',
  'secret',
  'card_token',
  'cardtoken',
  'phone',
  'email',
  'otpcode',
  'verificationtoken',
  'apikey',
]);

const EGYPT_PHONE_REGEX = /(?:\+?20|0)1[0125]\d{8}\b/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_REGEX = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;

export function maskPiiInString(value: string): string {
  return value
    .replace(BEARER_REGEX, 'Bearer [REDACTED]')
    .replace(EGYPT_PHONE_REGEX, '[REDACTED_PHONE]')
    .replace(EMAIL_REGEX, '[REDACTED_EMAIL]');
}

function scrubUnknown(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return maskPiiInString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubUnknown(item, depth + 1));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const scrubbed: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        scrubbed[key] = '[REDACTED]';
      } else {
        scrubbed[key] = scrubUnknown(val, depth + 1);
      }
    }
    return scrubbed;
  }
  return value;
}

export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const copy: Breadcrumb = { ...breadcrumb };
  if (typeof copy.message === 'string') {
    copy.message = maskPiiInString(copy.message);
  }
  if (copy.data && typeof copy.data === 'object') {
    copy.data = scrubUnknown(copy.data) as Record<string, unknown>;
  }
  return copy;
}

export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  const scrubbed: ErrorEvent = { ...event };

  if (typeof scrubbed.message === 'string') {
    scrubbed.message = maskPiiInString(scrubbed.message);
  }

  if (scrubbed.user) {
    const { email: _e, ip_address: _ip, username: _u, ...safeUser } = scrubbed.user;
    scrubbed.user = safeUser;
  }

  if (scrubbed.request) {
    const reqCopy = { ...scrubbed.request };
    if (reqCopy.headers) {
      reqCopy.headers = scrubUnknown(reqCopy.headers) as Record<string, string>;
    }
    if (reqCopy.cookies) {
      reqCopy.cookies = { redacted: '[REDACTED]' };
    }
    if (reqCopy.data !== undefined) {
      reqCopy.data = scrubUnknown(reqCopy.data);
    }
    if (typeof reqCopy.query_string === 'string') {
      reqCopy.query_string = maskPiiInString(reqCopy.query_string);
    }
    scrubbed.request = reqCopy;
  }

  if (scrubbed.exception?.values) {
    scrubbed.exception = {
      ...scrubbed.exception,
      values: scrubbed.exception.values.map((ex) => ({
        ...ex,
        value: typeof ex.value === 'string' ? maskPiiInString(ex.value) : ex.value,
      })),
    };
  }

  if (scrubbed.breadcrumbs) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.map((b) => scrubSentryBreadcrumb(b));
  }

  if (scrubbed.extra) {
    scrubbed.extra = scrubUnknown(scrubbed.extra) as Record<string, unknown>;
  }

  return scrubbed;
}

export interface SentrySdkLike {
  init(options: NodeOptions): void;
  withScope(
    callback: (scope: {
      setTag(k: string, v: string): void;
      setExtras(e: Record<string, unknown>): void;
    }) => void,
  ): void;
  captureException(err: unknown): string;
  flush(timeout?: number): Promise<boolean>;
}

let initialized = false;
let activeSdk: SentrySdkLike = Sentry;

export function buildSentryOptions(
  envConfig: Pick<Env, 'NODE_ENV' | 'SENTRY_DSN' | 'SENTRY_TRACES_SAMPLE_RATE'>,
): NodeOptions {
  return {
    dsn: envConfig.SENTRY_DSN,
    environment: envConfig.NODE_ENV,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
      httpHeaders: {
        request: { deny: ['authorization', 'cookie', 'set-cookie', 'x-api-key'] },
        response: false,
      },
      databaseQueryData: false,
    },
    tracesSampleRate: envConfig.SENTRY_TRACES_SAMPLE_RATE,
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
  };
}

export function initSentry(
  envConfig: Pick<Env, 'NODE_ENV' | 'SENTRY_DSN' | 'SENTRY_TRACES_SAMPLE_RATE'> = globalConfig,
  sdk: SentrySdkLike = Sentry,
): boolean {
  if (initialized) {
    return true;
  }

  if (
    envConfig.NODE_ENV === 'test' ||
    !envConfig.SENTRY_DSN ||
    envConfig.SENTRY_DSN.trim() === ''
  ) {
    return false;
  }

  activeSdk = sdk;
  activeSdk.init(buildSentryOptions(envConfig));
  initialized = true;
  logger.info({ environment: envConfig.NODE_ENV }, 'Sentry error monitoring initialized');
  return true;
}

export function captureException(
  err: unknown,
  context: { requestId?: string; method?: string; path?: string } = {},
): void {
  if (!initialized) {
    return;
  }

  try {
    activeSdk.withScope((scope) => {
      if (context.requestId) {
        scope.setTag('requestId', context.requestId);
      }
      if (context.method) {
        scope.setTag('http.method', context.method);
      }
      if (context.path) {
        scope.setExtras({ path: maskPiiInString(context.path) });
      }
      activeSdk.captureException(err);
    });
  } catch (captureErr) {
    logger.warn({ err: captureErr }, 'Failed to report exception to Sentry');
  }
}

export async function flushSentry(timeoutMs = 2000): Promise<void> {
  if (!initialized) {
    return;
  }

  try {
    await activeSdk.flush(timeoutMs);
  } catch (err) {
    logger.warn({ err }, 'Failed to flush Sentry events during shutdown');
  }
}

export function resetSentryForTesting(): void {
  initialized = false;
  activeSdk = Sentry;
}
