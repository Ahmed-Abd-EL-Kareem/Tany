import { type Request, type Response, type NextFunction, type ErrorRequestHandler } from 'express';
import { AppError } from '@/platform/errors.js';
import { logger } from '@/config/logger.js';

export interface StandardErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const isProduction = process.env.NODE_ENV === 'production';
  const requestId = req.id ?? 'unknown';

  // 1. Known domain/application errors
  if (err instanceof AppError) {
    logger.warn(
      {
        requestId,
        errName: err.name,
        code: err.code,
        message: err.message,
        statusCode: err.statusCode,
      },
      'Application error occurred',
    );

    const response: StandardErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };

    res.status(err.statusCode).json(response);
    return;
  }

  // 2. Body-parser JSON syntax error
  if (err instanceof SyntaxError && 'status' in err && err.status === 400 && 'body' in err) {
    logger.warn({ requestId, err }, 'Malformed JSON body received');

    const response: StandardErrorResponse = {
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload in request body',
      },
    };

    res.status(400).json(response);
    return;
  }

  // 3. Unhandled exceptions
  logger.error({ requestId, err }, 'Unhandled internal server error');

  const response: StandardErrorResponse = {
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProduction
        ? 'An unexpected error occurred'
        : err instanceof Error
          ? err.message
          : 'Unknown error',
      ...(!isProduction && err instanceof Error && err.stack
        ? { details: { stack: err.stack } }
        : {}),
    },
  };

  res.status(500).json(response);
};
