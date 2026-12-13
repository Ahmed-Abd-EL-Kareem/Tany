import { type Request } from 'express';
import crypto from 'node:crypto';
import { createRateLimiter, type RateLimitOptions } from '@/middleware/rate-limit.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';

export const JOIN_IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const JOIN_IP_MAX = 20; // max 20 join attempts per IP per 15 mins

export const JOIN_PHONE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const JOIN_PHONE_MAX = 5; // max 5 join attempts per phone number per hour

export const OTP_VERIFY_PHONE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_VERIFY_PHONE_MAX = 10; // max 10 OTP verification attempts per phone number per 15 mins

function phoneBodyKeyGenerator(req: Request): string {
  const phone = req.body?.phone;
  if (typeof phone === 'string' && phone.trim().length > 0) {
    try {
      const normalized = normalizeEgyptianPhone(phone);
      // Hash to avoid storing raw phone numbers in Redis keys / logs
      const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
      return `+${hash}`;
    } catch {
      return 'unknown_phone';
    }
  }
  return 'unknown_phone';
}

/**
 * Creates rate limiter middleware targeting client IP for public program join.
 */
export function createJoinIpRateLimiter(options: RateLimitOptions = {}) {
  return createRateLimiter({
    keyPrefix: 'join_ip',
    windowMs: options.windowMs ?? JOIN_IP_WINDOW_MS,
    maxRequests: options.maxRequests ?? JOIN_IP_MAX,
    message: 'Too many join attempts from this IP address. Please try again later.',
    failClosed: options.failClosed ?? true,
    ...options,
  });
}

/**
 * Creates rate limiter middleware targeting normalized phone number for public program join.
 * Ensures all formatting variants of a single phone number share the same quota.
 */
export function createJoinPhoneRateLimiter(options: RateLimitOptions = {}) {
  return createRateLimiter({
    keyPrefix: 'join_phone',
    windowMs: options.windowMs ?? JOIN_PHONE_WINDOW_MS,
    maxRequests: options.maxRequests ?? JOIN_PHONE_MAX,
    keyGenerator: phoneBodyKeyGenerator,
    message: 'Too many join attempts for this phone number. Please try again later.',
    failClosed: options.failClosed ?? true,
    ...options,
  });
}

/**
 * Creates rate limiter middleware targeting normalized phone number for OTP code verification.
 */
export function createOtpVerifyPhoneRateLimiter(options: RateLimitOptions = {}) {
  return createRateLimiter({
    keyPrefix: 'otp_verify_phone',
    windowMs: options.windowMs ?? OTP_VERIFY_PHONE_WINDOW_MS,
    maxRequests: options.maxRequests ?? OTP_VERIFY_PHONE_MAX,
    keyGenerator: phoneBodyKeyGenerator,
    message: 'Too many OTP verification attempts for this phone number. Please try again later.',
    failClosed: options.failClosed ?? true,
    ...options,
  });
}

export const joinIpRateLimiter = createJoinIpRateLimiter();
export const joinPhoneRateLimiter = createJoinPhoneRateLimiter();
export const otpVerifyPhoneRateLimiter = createOtpVerifyPhoneRateLimiter();

export const PUBLIC_CARD_WINDOW_MS = 60 * 1000; // 1 minute
export const PUBLIC_CARD_MAX = 60; // max 60 public card views per IP per minute

/**
 * Creates rate limiter middleware targeting client IP for public card views.
 * Prevents automated publicId enumeration and scraping.
 * Intentionally defaults to fail-open (`failClosed: false`): card URLs carry 144 bits of
 * random entropy (`crd_` + 36 hex chars) and return only sanitized non-PII stamp progress,
 * so preserving customer card-viewing availability during brief Redis blips is preferred.
 */
export function createPublicCardRateLimiter(options: RateLimitOptions = {}) {
  return createRateLimiter({
    keyPrefix: 'public_card',
    windowMs: options.windowMs ?? PUBLIC_CARD_WINDOW_MS,
    maxRequests: options.maxRequests ?? PUBLIC_CARD_MAX,
    message: 'Too many requests for card details. Please try again later.',
    failClosed: options.failClosed ?? false,
    ...options,
  });
}

export const publicCardRateLimiter = createPublicCardRateLimiter();
