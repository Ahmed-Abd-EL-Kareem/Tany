import type { BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { organization, admin } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements, adminAc, userAc } from 'better-auth/plugins/admin/access';
import { dash } from '@better-auth/infra';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';
import type { Env } from '@/config/env.js';
import { emailSender as defaultEmailSender, type EmailSender } from '@/platform/email.js';
import { buildTrustedOrigins, escapeHtml } from '@/platform/security.js';

export interface AuthConfigDependencies {
  db: PostgresJsDatabase<typeof schema>;
  emailSender?: EmailSender;
}

const accessControl = createAccessControl(defaultStatements);

export function buildBetterAuthConfig(
  env: Pick<Env, 'BETTER_AUTH_SECRET' | 'BETTER_AUTH_URL' | 'NODE_ENV' | 'BETTER_AUTH_API_KEY'> &
    Partial<Pick<Env, 'CORS_ORIGINS' | 'APP_BASE_URL'>>,
  deps: AuthConfigDependencies,
): BetterAuthOptions {
  const isProduction = env.NODE_ENV === 'production';
  const mailer = deps.emailSender ?? defaultEmailSender;
  const trustedOrigins = buildTrustedOrigins({
    betterAuthUrl: env.BETTER_AUTH_URL,
    appBaseUrl: env.APP_BASE_URL,
    corsOrigins: env.CORS_ORIGINS,
  });

  return {
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins,
    database: drizzleAdapter(deps.db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    emailAndPassword: {
      enabled: true,
      sendResetPassword: async ({ user, url, token }) => {
        const resetUrl = url || `${env.BETTER_AUTH_URL}/reset-password?token=${token}`;
        const safeUrl = escapeHtml(resetUrl);
        const safeToken = escapeHtml(token);
        void mailer.send({
          to: user.email,
          subject: 'تاني - إعادة تعيين كلمة المرور | Reset your password',
          text: `Please click the link below to reset your password:\n${resetUrl}\nToken: ${token}`,
          html: `<p>Please click the link below to reset your password:</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>Token: ${safeToken}</p>`,
        });
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url, token }) => {
        const verifyUrl = url || `${env.BETTER_AUTH_URL}/verify-email?token=${token}`;
        const safeUrl = escapeHtml(verifyUrl);
        const safeToken = escapeHtml(token);
        void mailer.send({
          to: user.email,
          subject: 'تاني - تأكيد البريد الإلكتروني | Verify your email',
          text: `Please click the link below to verify your email address:\n${verifyUrl}\nToken: ${token}`,
          html: `<p>Please click the link below to verify your email address:</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>Token: ${safeToken}</p>`,
        });
      },
    },
    plugins: [
      organization({
        creatorRole: 'owner',
      }),
      admin({
        ac: accessControl,
        roles: {
          user: userAc,
          admin: adminAc,
          superadmin: adminAc,
        },
        defaultRole: 'user',
      }),
      dash({
        apiKey: env.BETTER_AUTH_API_KEY,
      }),
    ],
    advanced: {
      cookiePrefix: 'tany',
      useSecureCookies: isProduction,
      cookies: {
        session_token: {
          attributes: {
            httpOnly: true,
            secure: isProduction,
            sameSite: 'lax',
          },
        },
      },
    },
  };
}
