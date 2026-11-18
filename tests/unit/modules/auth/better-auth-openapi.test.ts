import { describe, it, expect, beforeAll } from 'vitest';
import { buildOpenApiDocument } from '@/platform/openapi.js';

describe('Auth Module / Better Auth OpenAPI Documentation', () => {
  beforeAll(async () => {
    // Ensure all auth OpenAPI routes are loaded
    await import('@/modules/auth/openapi.js');
  });

  it('documents all essential Better Auth endpoints in the OpenAPI spec', () => {
    const doc = buildOpenApiDocument();
    const paths = doc.paths;

    // 1. Health check
    expect(paths['/api/auth/ok']).toBeDefined();
    expect(paths['/api/auth/ok']?.get).toBeDefined();
    expect(paths['/api/auth/ok']?.get?.summary).toBe('Better Auth Health Verification');

    // 2. Sign in with email
    expect(paths['/api/auth/sign-in/email']).toBeDefined();
    expect(paths['/api/auth/sign-in/email']?.post).toBeDefined();
    expect(paths['/api/auth/sign-in/email']?.post?.tags).toContain('Better Auth');

    // 3. Sign out
    expect(paths['/api/auth/sign-out']).toBeDefined();
    expect(paths['/api/auth/sign-out']?.post).toBeDefined();

    // 4. Get session
    expect(paths['/api/auth/get-session']).toBeDefined();
    expect(paths['/api/auth/get-session']?.get).toBeDefined();

    // 5. Password reset request
    expect(paths['/api/auth/request-password-reset']).toBeDefined();
    expect(paths['/api/auth/request-password-reset']?.post).toBeDefined();

    // 6. Reset password execution
    expect(paths['/api/auth/reset-password']).toBeDefined();
    expect(paths['/api/auth/reset-password']?.post).toBeDefined();

    // 7. Verify email
    expect(paths['/api/auth/verify-email']).toBeDefined();
    expect(paths['/api/auth/verify-email']?.post).toBeDefined();

    // 8. Set active organization
    expect(paths['/api/auth/organization/set-active']).toBeDefined();
    expect(paths['/api/auth/organization/set-active']?.post).toBeDefined();

    // 9. List user organizations
    expect(paths['/api/auth/organization/list']).toBeDefined();
    expect(paths['/api/auth/organization/list']?.get).toBeDefined();
  });
});
