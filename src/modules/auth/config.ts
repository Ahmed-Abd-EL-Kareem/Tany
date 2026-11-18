import type { BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { organization, admin } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements, adminAc, userAc } from 'better-auth/plugins/admin/access';
import { dash } from '@better-auth/infra';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';
import type { Env } from '@/config/env.js';

export interface AuthConfigDependencies {
  db: PostgresJsDatabase<typeof schema>;
}

const accessControl = createAccessControl(defaultStatements);

export function buildBetterAuthConfig(
  env: Pick<
    Env,
    'BETTER_AUTH_SECRET' | 'BETTER_AUTH_URL' | 'NODE_ENV' | 'BETTER_AUTH_API_KEY'
  >,
  deps: AuthConfigDependencies,
): BetterAuthOptions {
  const isProduction = env.NODE_ENV === 'production';

  return {
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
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
