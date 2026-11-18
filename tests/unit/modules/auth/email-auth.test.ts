import { describe, it, expect } from 'vitest';
import { buildBetterAuthConfig } from '@/modules/auth/config.js';
import { MemoryEmailSender } from '@/platform/email.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';

describe('Auth Module / Email Verification and Password Reset Hooks', () => {
  const dummyDb = {} as PostgresJsDatabase<typeof schema>;

  it('configures sendResetPassword to dispatch email via injected emailSender', async () => {
    const memoryMailer = new MemoryEmailSender();

    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'test_secret_1234567890123456',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'test',
      },
      {
        db: dummyDb,
        emailSender: memoryMailer,
      },
    );

    expect(config.emailAndPassword?.sendResetPassword).toBeDefined();

    // Trigger the hook as Better Auth would
    await config.emailAndPassword?.sendResetPassword?.(
      {
        user: {
          id: 'usr_reset_1',
          email: 'merchant@store.eg',
          name: 'Merchant Name',
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        url: 'http://localhost:4000/reset-password?token=token_abc123',
        token: 'token_abc123',
      },
      undefined,
    );

    expect(memoryMailer.sentEmails.length).toBe(1);
    const sent = memoryMailer.sentEmails[0];
    expect(sent.to).toBe('merchant@store.eg');
    expect(sent.subject).toContain('إعادة تعيين كلمة المرور');
    expect(sent.text).toContain('token_abc123');
    expect(sent.html).toContain('token_abc123');
  });

  it('configures sendVerificationEmail to dispatch email via injected emailSender', async () => {
    const memoryMailer = new MemoryEmailSender();

    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'test_secret_1234567890123456',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'test',
      },
      {
        db: dummyDb,
        emailSender: memoryMailer,
      },
    );

    expect(config.emailVerification?.sendVerificationEmail).toBeDefined();

    // Trigger the verification email hook
    await config.emailVerification?.sendVerificationEmail?.(
      {
        user: {
          id: 'usr_verify_1',
          email: 'newuser@tany.eg',
          name: 'New User',
          emailVerified: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        url: 'http://localhost:4000/verify-email?token=verify_xyz789',
        token: 'verify_xyz789',
      },
      undefined,
    );

    expect(memoryMailer.sentEmails.length).toBe(1);
    const sent = memoryMailer.sentEmails[0];
    expect(sent.to).toBe('newuser@tany.eg');
    expect(sent.subject).toContain('تأكيد البريد الإلكتروني');
    expect(sent.text).toContain('verify_xyz789');
    expect(sent.html).toContain('verify_xyz789');
  });
});
