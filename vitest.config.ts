import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL || 'postgres://app_test:app_test@localhost:5433/tany_test',
      REDIS_URL: process.env.TEST_REDIS_URL || 'redis://localhost:6380',
      BETTER_AUTH_SECRET: 'test_better_auth_secret_at_least_16_chars_long',
      CARD_TOKEN_SECRET: 'test_card_token_secret_at_least_16_chars_long',
      RESEND_API_KEY: '',
    },
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
