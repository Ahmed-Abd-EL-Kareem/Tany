import { type Request, type Response, type NextFunction } from 'express';
import { publicJoinService as defaultService, type PublicJoinService } from './service.js';
import { publicJoinParamSchema } from './schemas.js';

export function createGetPublicJoinProgramHandler(service: PublicJoinService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { programSlug } = publicJoinParamSchema.parse(req.params);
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
      const { programSlug } = publicJoinParamSchema.parse(req.params);
      const result = await service.joinProgram(programSlug, req.body);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getPublicJoinProgramHandler = createGetPublicJoinProgramHandler();
export const publicJoinHandler = createPublicJoinHandler();
