import { type Request, type Response, type NextFunction } from 'express';
import {
  impersonationService as defaultImpersonationService,
  type ImpersonationService,
} from './impersonation.service.js';
import { UnauthorizedError, BadRequestError } from '@/platform/errors.js';

export function createAdminImpersonateUserHandler(
  service: ImpersonationService = defaultImpersonationService,
) {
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

      // Set cookie for session token
      res.cookie('tany.session_token', result.sessionToken, {
        httpOnly: true,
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
) {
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

      res.clearCookie('tany.session_token', { path: '/' });
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const adminImpersonateUserHandler = createAdminImpersonateUserHandler();
export const adminStopImpersonatingHandler = createAdminStopImpersonatingHandler();
