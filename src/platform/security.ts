import helmet from 'helmet';
import type { CorsOptions } from 'cors';
import type { RequestHandler } from 'express';
import { AppError, BadRequestError } from '@/platform/errors.js';
import { logger } from '@/config/logger.js';

export function parseCorsOrigins(rawOrigins = '', isProduction = false): string[] {
  const parsed = (rawOrigins || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (isProduction && parsed.includes('*')) {
    logger.warn(
      'Wildcard "*" in CORS_ORIGINS is disallowed in production with credentials=true and was stripped',
    );
    return parsed.filter((origin) => origin !== '*');
  }

  return Array.from(new Set(parsed));
}

export function createCorsOptions(rawOrigins: string, isProduction: boolean): CorsOptions {
  const allowedOrigins = parseCorsOrigins(rawOrigins, isProduction);
  const allowWildcard = !isProduction && allowedOrigins.includes('*');

  return {
    origin: (origin, callback) => {
      // Requests without Origin (curl, mobile apps, server-to-server) are allowed by CORS spec
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowWildcard || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new AppError(403, 'CORS_ORIGIN_NOT_ALLOWED', 'Origin not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-Request-Id',
      'X-Business-Id',
      'X-Organization-Id',
      'Idempotency-Key',
    ],
    exposedHeaders: [
      'X-Request-Id',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
    maxAge: 600,
  };
}

export function createHelmetMiddleware(isProduction: boolean): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
}

export function createDocsHelmetMiddleware(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

export function buildTrustedOrigins(params: {
  betterAuthUrl: string;
  appBaseUrl?: string;
  corsOrigins?: string;
}): string[] {
  const candidates = [
    params.betterAuthUrl,
    ...(params.appBaseUrl ? [params.appBaseUrl] : []),
    ...(params.corsOrigins
      ? params.corsOrigins
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s !== '*')
      : []),
  ];

  const origins = new Set<string>();
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      origins.add(url.origin);
    } catch {
      // Ignore malformed candidate strings
    }
  }
  return Array.from(origins);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeGoogleWalletSaveUrl(url: string): boolean {
  return url.startsWith('https://pay.google.com/');
}

export function assertSafeGoogleWalletRedirect(url: string): string {
  if (!isSafeGoogleWalletSaveUrl(url)) {
    throw new BadRequestError('Invalid Google Wallet redirect URL');
  }
  return url;
}

export function isApiDocsEnabled(env: {
  NODE_ENV: string;
  ENABLE_API_DOCS?: boolean;
}): boolean {
  if (env.ENABLE_API_DOCS !== undefined) {
    return env.ENABLE_API_DOCS;
  }
  return env.NODE_ENV !== 'production';
}
