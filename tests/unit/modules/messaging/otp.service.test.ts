import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OtpService } from '@/modules/messaging/otp.js';
import { createOtpMessagingProvider } from '@/modules/messaging/factory.js';
import type { MessagingProvider, MessageSendOptions } from '@/modules/messaging/types.js';
import {
  BadRequestError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '@/platform/errors.js';
import type { Redis } from 'ioredis';

describe('OtpService (Step 8.3)', () => {
  let mockRedisStorage: Map<string, { value: string; ttl: number }>;
  let mockRedis: Record<string, unknown>;
  let mockProvider: MessagingProvider;
  let sentMessages: MessageSendOptions[];
  let otpService: OtpService;

  beforeEach(() => {
    mockRedisStorage = new Map();
    sentMessages = [];

    mockRedis = {
      get: vi.fn(async (key: string) => {
        const item = mockRedisStorage.get(key);
        return item ? item.value : null;
      }),
      setex: vi.fn(async (key: string, seconds: number, value: string) => {
        mockRedisStorage.set(key, { value, ttl: seconds });
        return 'OK';
      }),
      del: vi.fn(async (...keys: string[]) => {
        let count = 0;
        for (const k of keys) {
          if (mockRedisStorage.delete(k)) count++;
        }
        return count;
      }),
      ttl: vi.fn(async (key: string) => {
        const item = mockRedisStorage.get(key);
        return item ? item.ttl : -2;
      }),
      eval: vi.fn(async (script: string, _numKeys: number, key: string, arg1: string | number) => {
        if (script.includes('attemptsStr')) {
          const item = mockRedisStorage.get(key);
          if (!item) return [-1, ''];
          try {
            const parsed = JSON.parse(item.value) as { hash: string; attempts: number };
            const maxAttempts = Number(arg1);
            if (parsed.attempts >= maxAttempts) {
              mockRedisStorage.delete(key);
              return [-2, ''];
            }
            const nextAttempts = parsed.attempts + 1;
            if (nextAttempts >= maxAttempts) {
              mockRedisStorage.delete(key);
            } else {
              mockRedisStorage.set(key, {
                value: JSON.stringify({ hash: parsed.hash, attempts: nextAttempts }),
                ttl: item.ttl,
              });
            }
            return [1, parsed.hash];
          } catch {
            mockRedisStorage.delete(key);
            return [-1, ''];
          }
        }
        // CONSUME_VERIFICATION_LUA
        const item = mockRedisStorage.get(key);
        if (!item) return 0;
        const expectedToken = String(arg1 ?? '');
        if (expectedToken !== '' && item.value !== expectedToken) return 0;
        return mockRedisStorage.delete(key) ? 1 : 0;
      }),
    };

    mockProvider = {
      name: 'mock',
      send: vi.fn(async (options) => {
        sentMessages.push(options);
        return {
          success: true,
          messageId: 'msg_123',
          provider: 'mock',
          recipient: options.to,
        };
      }),
    };

    otpService = new OtpService({
      redis: mockRedis as unknown as Redis,
      messagingProvider: mockProvider,
      secret: 'test_otp_secret_key_1234567890_abcdef',
      expirySeconds: 300,
      maxAttempts: 3,
      cooldownSeconds: 60,
    });
  });

  describe('Code Generation & Hashing', () => {
    it('generates a 6-digit numeric string', () => {
      for (let i = 0; i < 20; i++) {
        const code = otpService.generateCode();
        expect(code).toMatch(/^\d{6}$/);
        const num = Number.parseInt(code, 10);
        expect(num).toBeGreaterThanOrEqual(100000);
        expect(num).toBeLessThan(1000000);
      }
    });

    it('produces deterministic HMAC-SHA256 hash', () => {
      const hash1 = otpService.hashCode('+201012345678', '123456');
      const hash2 = otpService.hashCode('+201012345678', '123456');
      const hashDiff = otpService.hashCode('+201012345678', '654321');

      expect(hash1).toBe(hash2);
      expect(hash1).not.toBe(hashDiff);
      expect(hash1).toHaveLength(64);
    });

    it('never stores plaintext code in Redis', async () => {
      await otpService.sendOtp('01012345678', 'join');
      expect(sentMessages).toHaveLength(1);

      const generatedCode = String(sentMessages[0]?.vars?.code);
      const stored = mockRedisStorage.get('otp:join:+201012345678');

      expect(stored).toBeDefined();
      expect(stored!.value).not.toContain(generatedCode);
      const parsed = JSON.parse(stored!.value);
      expect(parsed.hash).toBe(otpService.hashCode('+201012345678', generatedCode));
    });
  });

  describe('Sending OTP & Cooldown', () => {
    it('successfully sends OTP and sets keys with appropriate TTLs', async () => {
      const result = await otpService.sendOtp('01012345678', 'join');

      expect(result.success).toBe(true);
      expect(result.phone).toBe('+201012345678');
      expect(result.expiresInSeconds).toBe(300);
      expect(result.cooldownSeconds).toBe(60);

      expect(mockRedis.setex).toHaveBeenCalledWith(
        'otp:join:+201012345678',
        300,
        expect.any(String),
      );
      expect(mockRedis.setex).toHaveBeenCalledWith('otp_cooldown:join:+201012345678', 60, '1');

      expect(sentMessages[0]?.to).toBe('+201012345678');
      expect(sentMessages[0]?.template).toBe('otp');
      expect(sentMessages[0]?.channel).toBe('whatsapp');
      expect(sentMessages[0]?.templateMessage).toEqual({
        name: 'tany_otp_auth',
        language: { code: 'ar' },
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: String(sentMessages[0]?.vars?.code) }],
          },
          {
            type: 'button',
            sub_type: 'url',
            index: 0,
            parameters: [{ type: 'text', text: String(sentMessages[0]?.vars?.code) }],
          },
        ],
      });
    });

    it('rejects consecutive sends within cooldown period', async () => {
      await otpService.sendOtp('01012345678', 'join');

      // Attempt immediate resend while cooldown is active
      await expect(otpService.sendOtp('01012345678', 'join')).rejects.toThrowError(
        TooManyRequestsError,
      );
    });

    it('rolls back OTP and cooldown keys and throws ServiceUnavailableError when delivery fails or requires manual action (OTP-01)', async () => {
      const manualLikeProvider: MessagingProvider = {
        name: 'manual',
        send: vi.fn(async (options) => ({
          success: true,
          status: 'awaiting_manual_action' as const,
          messageId: 'msg_manual_1',
          provider: 'manual',
          recipient: options.to,
          waMeUrl: 'https://wa.me/201012345678?text=123456',
        })),
      };

      const manualOtpService = new OtpService({
        redis: mockRedis as unknown as Redis,
        messagingProvider: manualLikeProvider,
        secret: 'test_otp_secret_key_1234567890_abcdef',
      });

      await expect(manualOtpService.sendOtp('01012345678', 'join')).rejects.toThrowError(
        ServiceUnavailableError,
      );
      expect(mockRedisStorage.has('otp:join:+201012345678')).toBe(false);
      expect(mockRedisStorage.has('otp_cooldown:join:+201012345678')).toBe(false);

      const failingProvider: MessagingProvider = {
        name: 'cloudapi',
        send: vi.fn(async (options) => ({
          success: false,
          status: 'failed' as const,
          messageId: 'msg_cloud_err',
          provider: 'cloudapi',
          recipient: options.to,
          error: 'Meta API timeout',
        })),
      };

      const failedOtpService = new OtpService({
        redis: mockRedis as unknown as Redis,
        messagingProvider: failingProvider,
        secret: 'test_otp_secret_key_1234567890_abcdef',
      });

      await expect(failedOtpService.sendOtp('01012345678', 'join')).rejects.toThrowError(
        ServiceUnavailableError,
      );
      expect(mockRedisStorage.has('otp:join:+201012345678')).toBe(false);
      expect(mockRedisStorage.has('otp_cooldown:join:+201012345678')).toBe(false);
    });

    it('createOtpMessagingProvider rejects manual provider even if requested explicitly', () => {
      expect(() =>
        createOtpMessagingProvider({ env: 'production', provider: 'manual' }),
      ).toThrowError(/Manual messaging provider cannot be used for automated OTP delivery/);
    });
  });

  describe('Verification & Attempt Limits', () => {
    it('verifies correct code and issues a verification token', async () => {
      await otpService.sendOtp('01012345678', 'join');
      const code = String(sentMessages[0]?.vars?.code);

      const verifyResult = await otpService.verifyOtp('01012345678', code, 'join');

      expect(verifyResult.valid).toBe(true);
      expect(verifyResult.phone).toBe('+201012345678');
      expect(verifyResult.verificationToken).toBeDefined();
      expect(verifyResult.verificationToken.length).toBeGreaterThan(16);

      // Verify OTP key and cooldown key are deleted
      expect(mockRedisStorage.has('otp:join:+201012345678')).toBe(false);
      expect(mockRedisStorage.has('otp_cooldown:join:+201012345678')).toBe(false);

      // Verify verified token exists in Redis with 10 min TTL
      expect(mockRedisStorage.has('otp_verified:join:+201012345678')).toBe(true);
      expect(mockRedisStorage.get('otp_verified:join:+201012345678')?.ttl).toBe(600);
    });

    it('rejects invalid code and increments attempts', async () => {
      await otpService.sendOtp('01012345678', 'join');

      await expect(otpService.verifyOtp('01012345678', '000000', 'join')).rejects.toThrowError(
        BadRequestError,
      );

      const stored = mockRedisStorage.get('otp:join:+201012345678');
      expect(stored).toBeDefined();
      const parsed = JSON.parse(stored!.value);
      expect(parsed.attempts).toBe(1);
    });

    it('locks out and invalidates code on 3rd failed attempt', async () => {
      await otpService.sendOtp('01012345678', 'join');
      const realCode = String(sentMessages[0]?.vars?.code);

      // 1st failed attempt
      await expect(otpService.verifyOtp('01012345678', '111111', 'join')).rejects.toThrow(
        /Invalid verification code/,
      );

      // 2nd failed attempt
      await expect(otpService.verifyOtp('01012345678', '222222', 'join')).rejects.toThrow(
        /Invalid verification code/,
      );

      // 3rd failed attempt triggers invalidation
      await expect(otpService.verifyOtp('01012345678', '333333', 'join')).rejects.toThrow(
        /Invalid verification code/,
      );

      // The key was purged from Redis
      expect(mockRedisStorage.has('otp:join:+201012345678')).toBe(false);

      // Subsequent attempt with even the real code fails as expired
      await expect(otpService.verifyOtp('01012345678', realCode, 'join')).rejects.toThrow(
        /Verification code expired or not found/,
      );
    });

    it('rejects verification when code is expired or non-existent', async () => {
      await expect(otpService.verifyOtp('01012345678', '123456', 'join')).rejects.toThrow(
        /Verification code expired or not found/,
      );
    });
  });

  describe('Verification Token Checking & Consumption', () => {
    it('checks active verification status', async () => {
      await otpService.sendOtp('01012345678', 'join');
      const code = String(sentMessages[0]?.vars?.code);
      const { verificationToken } = await otpService.verifyOtp('01012345678', code, 'join');

      expect(await otpService.isPhoneVerified('01012345678', 'join')).toBe(true);
      expect(await otpService.isPhoneVerified('01012345678', 'join', verificationToken)).toBe(true);
      expect(await otpService.isPhoneVerified('01012345678', 'join', 'invalid_token')).toBe(false);
      expect(await otpService.isPhoneVerified('01099999999', 'join')).toBe(false);
    });

    it('consumes verification token to prevent replay attacks', async () => {
      await otpService.sendOtp('01012345678', 'join');
      const code = String(sentMessages[0]?.vars?.code);
      const { verificationToken } = await otpService.verifyOtp('01012345678', code, 'join');

      // First consumption succeeds
      const consumed = await otpService.consumeVerification(
        '01012345678',
        'join',
        verificationToken,
      );
      expect(consumed).toBe(true);

      // Replay attempt fails
      const replay = await otpService.consumeVerification('01012345678', 'join', verificationToken);
      expect(replay).toBe(false);

      // Status is now unverified
      expect(await otpService.isPhoneVerified('01012345678', 'join')).toBe(false);
    });

    it('uses atomic eval for concurrent attempt counting and single-use verification consumption (SEC-05)', async () => {
      await otpService.sendOtp('01012345678', 'join');

      // Fire 5 concurrent verification requests with wrong codes; maxAttempts is 3
      const wrongResults = await Promise.allSettled([
        otpService.verifyOtp('01012345678', '000001', 'join'),
        otpService.verifyOtp('01012345678', '000002', 'join'),
        otpService.verifyOtp('01012345678', '000003', 'join'),
        otpService.verifyOtp('01012345678', '000004', 'join'),
        otpService.verifyOtp('01012345678', '000005', 'join'),
      ]);
      expect(wrongResults.every((r) => r.status === 'rejected')).toBe(true);
      expect(mockRedisStorage.has('otp:join:+201012345678')).toBe(false);

      // Reset cooldown & request fresh OTP for concurrent token replay test
      mockRedisStorage.clear();
      await otpService.sendOtp('01012345678', 'consent');
      const consentCode = String(sentMessages[1]?.vars?.code);
      const { verificationToken } = await otpService.verifyOtp(
        '01012345678',
        consentCode,
        'consent',
      );

      const consumeResults = await Promise.all([
        otpService.consumeVerification('01012345678', 'consent', verificationToken),
        otpService.consumeVerification('01012345678', 'consent', verificationToken),
      ]);
      expect(consumeResults.filter(Boolean)).toHaveLength(1);
    });
  });
});
