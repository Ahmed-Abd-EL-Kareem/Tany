import { type Request, type Response, type NextFunction } from 'express';
import { type ZodSchema } from 'zod';
import { BadRequestError } from '@/platform/errors.js';

/**
 * Express middleware to validate request body against a Zod schema.
 * Replaces req.body with the parsed/stripped data and throws BadRequestError on failure.
 */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      throw new BadRequestError('Validation failed', result.error.flatten());
    }
    req.body = result.data;
    next();
  };
}
