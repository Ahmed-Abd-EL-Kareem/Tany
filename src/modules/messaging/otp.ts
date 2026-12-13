import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import { getRedisClient } from '@/platform/redis.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import {
  BadRequestError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '@/platform/errors.js';
import { config } from '@/config/env.js';
import { otpMessagingProvider as defaultOtpMessagingProvider } from './factory.js';
import type { MessagingProvider, WhatsAppTemplatePayload } from './types.js';

export interface OtpServiceDependencies {
  redis?: Redis;
  messagingProvider?: MessagingProvider;
  secret?: string;
  expirySeconds?: number;
  maxAttempts?: number;
  cooldownSeconds?: number;
  otpTemplateName?: string;
  otpTemplateLanguage?: string;
}

export interface SendOtpResult {
  success: boolean;
  phone: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  messageId?: string;
}

export interface VerifyOtpResult {
  valid: boolean;
  verificationToken: string;
  phone: string;
}

const CONSUME_OTP_ATTEMPT_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {-1, ''}
end
local hash = string.match(raw, '"hash"%s*:%s*"([^"]+)"')
local attemptsStr = string.match(raw, '"attempts"%s*:%s*(%d+)')
if not hash or not attemptsStr then
  redis.call('DEL', KEYS[1])
  return {-1, ''}
end
local attempts = tonumber(attemptsStr)
local maxAttempts = tonumber(ARGV[1])
if attempts >= maxAttempts then
  redis.call('DEL', KEYS[1])
  return {-2, ''}
end
local nextAttempts = attempts + 1
if nextAttempts >= maxAttempts then
  redis.call('DEL', KEYS[1])
else
  local pttl = redis.call('PTTL', KEYS[1])
  if pttl <= 0 then
    redis.call('DEL', KEYS[1])
    return {-1, ''}
  end
  local updated = '{"hash":"' .. hash .. '","attempts":' .. tostring(nextAttempts) .. '}'
  redis.call('SET', KEYS[1], updated, 'PX', pttl)
end
return {1, hash}
`;

const CONSUME_VERIFICATION_LUA = `
local stored = redis.call('GET', KEYS[1])
if not stored then
  return 0
end
if ARGV[1] ~= '' and stored ~= ARGV[1] then
  return 0
end
return redis.call('DEL', KEYS[1])
`;

export class OtpService {
  private redis: Redis;
  private messagingProvider: MessagingProvider;
  private secret: string;
  private expirySeconds: number;
  private maxAttempts: number;
  private cooldownSeconds: number;
  private otpTemplateName: string;
  private otpTemplateLanguage: string;

  constructor(deps: OtpServiceDependencies = {}) {
    this.redis = deps.redis ?? getRedisClient();
    this.messagingProvider = deps.messagingProvider ?? defaultOtpMessagingProvider;
    this.secret = deps.secret ?? config.CARD_TOKEN_SECRET;
    this.expirySeconds = deps.expirySeconds ?? config.OTP_EXPIRY_SECONDS;
    this.maxAttempts = deps.maxAttempts ?? config.OTP_MAX_ATTEMPTS;
    this.cooldownSeconds = deps.cooldownSeconds ?? config.OTP_RESEND_COOLDOWN_SECONDS;
    this.otpTemplateName = deps.otpTemplateName ?? config.WHATSAPP_OTP_TEMPLATE_NAME;
    this.otpTemplateLanguage = deps.otpTemplateLanguage ?? config.WHATSAPP_OTP_TEMPLATE_LANGUAGE;
  }

  /**
   * Generates a cryptographically strong 6-digit numeric OTP code.
   */
  generateCode(): string {
    return crypto.randomInt(100000, 1000000).toString();
  }

  /**
   * Hashes the code with HMAC-SHA256 to prevent plaintext storage in Redis.
   */
  hashCode(phone: string, code: string): string {
    return crypto.createHmac('sha256', this.secret).update(`${phone}:${code}`).digest('hex');
  }

  /**
   * Sends an OTP code to the given Egyptian phone number.
   * Enforces cooldown rate limit and stores hashed code in Redis with TTL.
   */
  async sendOtp(phone: string, purpose = 'join'): Promise<SendOtpResult> {
    const normalizedPhone = normalizeEgyptianPhone(phone);
    const cooldownKey = `otp_cooldown:${purpose}:${normalizedPhone}`;
    const otpKey = `otp:${purpose}:${normalizedPhone}`;

    // Check resend cooldown
    const cooldownRemaining = await this.redis.ttl(cooldownKey);
    if (cooldownRemaining > 0) {
      throw new TooManyRequestsError(
        `يرجى الانتظار ${cooldownRemaining} ثانية قبل إعادة طلب رمز التحقق`,
        { retryAfterSeconds: cooldownRemaining },
      );
    }

    const code = this.generateCode();
    const hash = this.hashCode(normalizedPhone, code);

    // Store hashed OTP payload with expiration
    await this.redis.setex(otpKey, this.expirySeconds, JSON.stringify({ hash, attempts: 0 }));

    // Set cooldown key
    await this.redis.setex(cooldownKey, this.cooldownSeconds, '1');

    const templateMessage: WhatsAppTemplatePayload = {
      name: this.otpTemplateName,
      language: { code: this.otpTemplateLanguage },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: code }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: 0,
          parameters: [{ type: 'text', text: code }],
        },
      ],
    };

    // Send via automated OTP messaging provider; clean up stored OTP/cooldown state if delivery fails
    let sendResult;
    try {
      sendResult = await this.messagingProvider.send({
        to: normalizedPhone,
        template: 'otp',
        vars: { code },
        channel: 'whatsapp',
        templateMessage,
      });
    } catch {
      await this.redis.del(otpKey, cooldownKey);
      throw new ServiceUnavailableError(
        'Unable to deliver verification code right now. Please try again shortly.',
      );
    }

    if (
      !sendResult.success ||
      sendResult.status === 'awaiting_manual_action' ||
      sendResult.status === 'failed'
    ) {
      await this.redis.del(otpKey, cooldownKey);
      throw new ServiceUnavailableError(
        'Unable to deliver verification code right now. Please try again shortly.',
      );
    }

    return {
      success: sendResult.success,
      phone: normalizedPhone,
      expiresInSeconds: this.expirySeconds,
      cooldownSeconds: this.cooldownSeconds,
      messageId: sendResult.messageId,
    };
  }

  /**
   * Verifies an OTP code for the given phone number.
   * Enforces maximum attempt limits, timing-safe equality, and issues a verified token upon success.
   */
  async verifyOtp(phone: string, code: string, purpose = 'join'): Promise<VerifyOtpResult> {
    const normalizedPhone = normalizeEgyptianPhone(phone);
    const otpKey = `otp:${purpose}:${normalizedPhone}`;
    const cooldownKey = `otp_cooldown:${purpose}:${normalizedPhone}`;

    const [status, expectedHash] = (await this.redis.eval(
      CONSUME_OTP_ATTEMPT_LUA,
      1,
      otpKey,
      this.maxAttempts,
    )) as [number, string];

    const numericStatus = Number(status);
    if (numericStatus === -1) {
      throw new BadRequestError('Verification code expired or not found');
    }

    if (numericStatus === -2) {
      throw new BadRequestError(
        'Maximum verification attempts exceeded. Please request a new code.',
      );
    }

    // Verify hash using timing-safe comparison
    const candidateHash = this.hashCode(normalizedPhone, code.trim());
    const bufCandidate = Buffer.from(candidateHash, 'hex');
    const bufExpected = Buffer.from(String(expectedHash), 'hex');

    const isValid =
      bufCandidate.length > 0 &&
      bufCandidate.length === bufExpected.length &&
      crypto.timingSafeEqual(bufCandidate, bufExpected);

    if (!isValid) {
      throw new BadRequestError('Invalid verification code');
    }

    // Success: cleanup active OTP and cooldown
    await this.redis.del(otpKey);
    await this.redis.del(cooldownKey);

    // Issue short-lived verification token (10 minutes)
    const verificationToken = crypto.randomBytes(24).toString('hex');
    const verifiedKey = `otp_verified:${purpose}:${normalizedPhone}`;
    await this.redis.setex(verifiedKey, 600, verificationToken);

    return {
      valid: true,
      verificationToken,
      phone: normalizedPhone,
    };
  }

  /**
   * Checks whether a phone number currently has a valid verified token.
   */
  async isPhoneVerified(phone: string, purpose = 'join', token?: string): Promise<boolean> {
    try {
      const normalizedPhone = normalizeEgyptianPhone(phone);
      const verifiedKey = `otp_verified:${purpose}:${normalizedPhone}`;
      const storedToken = await this.redis.get(verifiedKey);

      if (!storedToken) {
        return false;
      }

      if (token) {
        return storedToken === token;
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Consumes the verified token so it cannot be used again (replay protection).
   */
  async consumeVerification(phone: string, purpose = 'join', token?: string): Promise<boolean> {
    try {
      const normalizedPhone = normalizeEgyptianPhone(phone);
      const verifiedKey = `otp_verified:${purpose}:${normalizedPhone}`;
      const deleted = await this.redis.eval(CONSUME_VERIFICATION_LUA, 1, verifiedKey, token ?? '');
      return Number(deleted) > 0;
    } catch {
      return false;
    }
  }
}

export const otpService = new OtpService();
