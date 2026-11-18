import { betterAuth } from 'better-auth';
import { config } from '@/config/env.js';
import { db } from '@/db/client.js';
import { buildBetterAuthConfig } from './config.js';

export const auth = betterAuth(
  buildBetterAuthConfig(config, {
    db,
  }),
);

export type Auth = typeof auth;
