import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';

export const authOkResponseSchema = z.object({
  ok: z.boolean(),
});

export const betterAuthUserSchema = z.object({
  id: z.string().openapi({ example: 'usr_abc123' }),
  name: z.string().openapi({ example: 'Ahmed Hassan' }),
  email: z.string().email().openapi({ example: 'ahmed@alaseel.eg' }),
  emailVerified: z.boolean().openapi({ example: true }),
  image: z.string().nullable().optional(),
  role: z.string().openapi({ example: 'user' }),
  banned: z.boolean().openapi({ example: false }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const betterAuthSessionSchema = z.object({
  id: z.string().openapi({ example: 'sess_abc123' }),
  userId: z.string().openapi({ example: 'usr_abc123' }),
  token: z.string().openapi({ example: 'token_secret_xyz' }),
  expiresAt: z.string().datetime(),
  activeOrganizationId: z.string().nullable().optional().openapi({ example: 'biz_abc123' }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const signInEmailRequestSchema = z.object({
  email: z.string().email().openapi({ example: 'ahmed@alaseel.eg' }),
  password: z.string().min(8).openapi({ example: 'P@ssw0rd123!' }),
  rememberMe: z.boolean().optional().openapi({ example: true }),
});

export const signInResponseSchema = z.object({
  user: betterAuthUserSchema,
  session: betterAuthSessionSchema,
});

export const signOutResponseSchema = z.object({
  success: z.boolean().openapi({ example: true }),
});

export const getSessionResponseSchema = z
  .object({
    user: betterAuthUserSchema,
    session: betterAuthSessionSchema,
  })
  .nullable();

export const forgetPasswordRequestSchema = z.object({
  email: z.string().email().openapi({ example: 'ahmed@alaseel.eg' }),
  redirectTo: z
    .string()
    .url()
    .optional()
    .openapi({ example: 'http://localhost:3000/reset-password' }),
});

export const resetPasswordRequestSchema = z.object({
  newPassword: z.string().min(8).openapi({ example: 'NewSecret123!' }),
  token: z.string().openapi({ example: 'token_reset_abc123' }),
});

export const verifyEmailRequestSchema = z.object({
  token: z.string().openapi({ example: 'token_verify_xyz789' }),
});

export const statusResponseSchema = z.object({
  status: z.boolean().openapi({ example: true }),
});

export const setActiveOrganizationRequestSchema = z.object({
  organizationId: z.string().openapi({ example: 'biz_abc123' }),
});

export const organizationItemSchema = z.object({
  id: z.string().openapi({ example: 'biz_abc123' }),
  name: z.string().openapi({ example: 'Al-Aseel Cafe' }),
  slug: z.string().openapi({ example: 'al-aseel-cafe' }),
  logo: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
});

// 1. Health check
registerRoute({
  method: 'get',
  path: '/api/auth/ok',
  summary: 'Better Auth Health Verification',
  description: 'Returns ok: true to confirm Better Auth engine is mounted and responsive.',
  tags: ['Better Auth'],
  responses: {
    200: {
      description: 'Better Auth service is running and responsive.',
      content: {
        'application/json': {
          schema: authOkResponseSchema,
        },
      },
    },
  },
});

// 2. Sign in with email
registerRoute({
  method: 'post',
  path: '/api/auth/sign-in/email',
  summary: 'Sign In with Email & Password',
  description: 'Authenticates user credentials and issues session cookie.',
  tags: ['Better Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: signInEmailRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Sign-in successful, returns session and user data.',
      content: {
        'application/json': {
          schema: signInResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid input payload.',
    },
    401: {
      description: 'Invalid email or password.',
    },
  },
});

// 3. Sign out
registerRoute({
  method: 'post',
  path: '/api/auth/sign-out',
  summary: 'Sign Out',
  description: 'Revokes the current session and clears the session cookie.',
  tags: ['Better Auth'],
  responses: {
    200: {
      description: 'Sign-out successful.',
      content: {
        'application/json': {
          schema: signOutResponseSchema,
        },
      },
    },
  },
});

// 4. Get session
registerRoute({
  method: 'get',
  path: '/api/auth/get-session',
  summary: 'Get Session',
  description: 'Retrieves current authenticated session and user or null if guest.',
  tags: ['Better Auth'],
  responses: {
    200: {
      description: 'Current session information.',
      content: {
        'application/json': {
          schema: getSessionResponseSchema,
        },
      },
    },
  },
});

// 5. Request password reset
registerRoute({
  method: 'post',
  path: '/api/auth/request-password-reset',
  summary: 'Request Password Reset',
  description: 'Dispatches password reset email with action token.',
  tags: ['Better Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: forgetPasswordRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Password reset request acknowledged.',
      content: {
        'application/json': {
          schema: statusResponseSchema,
        },
      },
    },
  },
});

// 6. Reset password
registerRoute({
  method: 'post',
  path: '/api/auth/reset-password',
  summary: 'Reset Password with Token',
  description: 'Sets a new user password using the verification token.',
  tags: ['Better Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: resetPasswordRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Password reset successfully.',
      content: {
        'application/json': {
          schema: statusResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid or expired reset token.',
    },
  },
});

// 7. Verify email
registerRoute({
  method: 'post',
  path: '/api/auth/verify-email',
  summary: 'Verify Email Address',
  description: 'Verifies email ownership using the verification token.',
  tags: ['Better Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: verifyEmailRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Email verified successfully.',
      content: {
        'application/json': {
          schema: statusResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid or expired verification token.',
    },
  },
});

// 8. Set active organization
registerRoute({
  method: 'post',
  path: '/api/auth/organization/set-active',
  summary: 'Set Active Organization',
  description: 'Switches the active shop/organization context for the session.',
  tags: ['Better Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: setActiveOrganizationRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Active organization updated successfully.',
      content: {
        'application/json': {
          schema: signInResponseSchema,
        },
      },
    },
    403: {
      description: 'User is not a member of the requested organization.',
    },
  },
});

// 9. List user organizations
registerRoute({
  method: 'get',
  path: '/api/auth/organization/list',
  summary: 'List User Organizations',
  description: 'Returns all organizations/shops the authenticated user belongs to.',
  tags: ['Better Auth'],
  responses: {
    200: {
      description: 'List of member organizations.',
      content: {
        'application/json': {
          schema: z.array(organizationItemSchema),
        },
      },
    },
  },
});
