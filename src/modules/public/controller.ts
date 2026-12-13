import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError } from '@/platform/errors.js';
import { publicJoinService as defaultService, type PublicJoinService } from './service.js';
import { publicJoinParamSchema, publicCardParamSchema } from './schemas.js';

export function createGetPublicJoinProgramHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicJoinParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid program slug', parsed.error.flatten());
      }
      const { programSlug } = parsed.data;
      const result = await service.getProgramJoinInfo(programSlug);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export function createPublicJoinHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicJoinParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid program slug', parsed.error.flatten());
      }
      const { programSlug } = parsed.data;
      const result = await service.joinProgram(programSlug, req.body, {
        ipAddress: req.ip || undefined,
        userAgent: req.headers['user-agent'],
      });
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export function createGetPublicCardHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicCardParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid card ID format', parsed.error.flatten());
      }
      const { publicId } = parsed.data;
      const result = await service.getPublicCard(publicId);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getPublicJoinProgramHandler = createGetPublicJoinProgramHandler();
export const publicJoinHandler = createPublicJoinHandler();
export const getPublicCardHandler = createGetPublicCardHandler();

export function createUpdatePublicCardConsentHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicCardParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid card ID format', parsed.error.flatten());
      }
      const { publicId } = parsed.data;
      const result = await service.updateCardConsent(publicId, {
        marketingConsent: req.body.marketingConsent,
        source: req.body.source,
        privacyPolicyVersion: req.body.privacyPolicyVersion,
        consentTextVersion: req.body.consentTextVersion,
        otpCode: req.body.otpCode,
        verificationToken: req.body.verificationToken,
        ipAddress: req.ip || undefined,
        userAgent: req.headers['user-agent'],
      });
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const updatePublicCardConsentHandler = createUpdatePublicCardConsentHandler();

export function createRequestPublicOtpHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await service.sendJoinOtp(req.body);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export function createVerifyPublicOtpHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await service.verifyJoinOtp(req.body);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const requestPublicOtpHandler = createRequestPublicOtpHandler();
export const verifyPublicOtpHandler = createVerifyPublicOtpHandler();
