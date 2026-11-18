import { type Request, type Response, type NextFunction } from 'express';
import { registerBusiness } from './register-business.js';
import type { RegisterBusinessInput } from './schemas.js';

export async function registerBusinessHandler(
  req: Request<unknown, unknown, RegisterBusinessInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await registerBusiness(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}
