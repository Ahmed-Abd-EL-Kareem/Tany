import { describe, it, expect } from 'vitest';
import {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  TooManyRequestsError,
  InternalServerError,
} from '@/platform/errors.js';

describe('Platform / Errors', () => {
  it('instantiates base AppError with correct properties', () => {
    const error = new AppError(418, 'TEAPOT', 'I am a teapot', { extra: 'info' });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(418);
    expect(error.code).toBe('TEAPOT');
    expect(error.message).toBe('I am a teapot');
    expect(error.details).toEqual({ extra: 'info' });
    expect(error.isOperational).toBe(true);
  });

  it('correctly initializes standard error subclasses', () => {
    const badRequest = new BadRequestError('Invalid input');
    expect(badRequest.statusCode).toBe(400);
    expect(badRequest.code).toBe('BAD_REQUEST');
    expect(badRequest.message).toBe('Invalid input');

    const unauthorized = new UnauthorizedError();
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.code).toBe('UNAUTHORIZED');

    const forbidden = new ForbiddenError();
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.code).toBe('FORBIDDEN');

    const notFound = new NotFoundError('User not found');
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe('NOT_FOUND');

    const conflict = new ConflictError('Email already exists');
    expect(conflict.statusCode).toBe(409);
    expect(conflict.code).toBe('CONFLICT');

    const tooMany = new TooManyRequestsError();
    expect(tooMany.statusCode).toBe(429);
    expect(tooMany.code).toBe('TOO_MANY_REQUESTS');

    const internal = new InternalServerError();
    expect(internal.statusCode).toBe(500);
    expect(internal.code).toBe('INTERNAL_SERVER_ERROR');
  });
});
