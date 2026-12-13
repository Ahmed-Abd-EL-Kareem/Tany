import { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import { config, type Env } from '@/config/env.js';
import {
  impersonationService as defaultImpersonationService,
  type ImpersonationService,
} from './impersonation.service.js';
import { UnauthorizedError, BadRequestError } from '@/platform/errors.js';

function signCookieValue(value: string, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(value);
  const signature = hmac.digest('base64');
  return `${value}.${signature}`;
}

export function createAdminImpersonateUserHandler(
  service: ImpersonationService = defaultImpersonationService,
  env: Pick<Env, 'NODE_ENV' | 'BETTER_AUTH_SECRET'> = config,
) {
  const isProduction = env.NODE_ENV === 'production';

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const superadminId = req.user?.id;
      if (!superadminId) {
        throw new UnauthorizedError('Authentication required');
      }

      const targetUserId = req.params.userId as string;
      const result = await service.impersonateUser(superadminId, targetUserId, req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      // Set signed cookie for Better Auth session token
      const signedCookie = signCookieValue(result.sessionToken, env.BETTER_AUTH_SECRET);
      res.cookie('tany.session_token', signedCookie, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/',
        expires: new Date(result.expiresAt),
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminStopImpersonatingHandler(
  service: ImpersonationService = defaultImpersonationService,
  env: Pick<Env, 'NODE_ENV'> = config,
) {
  const isProduction = env.NODE_ENV === 'production';

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actorId = req.user?.id;
      if (!actorId) {
        throw new UnauthorizedError('Authentication required');
      }

      const token =
        req.session?.token ||
        (req.headers.authorization?.startsWith('Bearer ')
          ? req.headers.authorization.slice(7)
          : undefined);

      if (!token) {
        throw new BadRequestError('No active session found to stop impersonation');
      }

      const result = await service.stopImpersonating(token, actorId);

      res.clearCookie('tany.session_token', {
        path: '/',
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
      });
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const adminImpersonateUserHandler = createAdminImpersonateUserHandler();
export const adminStopImpersonatingHandler = createAdminStopImpersonatingHandler();
