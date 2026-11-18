import { describe, it, expect, vi } from 'vitest';
import { requestIdMiddleware } from '@/middleware/request-id.js';
import { type Request, type Response, type NextFunction } from 'express';

describe('Middleware / Request ID', () => {
  it('generates a UUID v4 when no x-request-id header is provided', () => {
    const req = { headers: {} } as Request;
    const res = {
      setHeader: vi.fn(),
    } as unknown as Response;
    const next = vi.fn() as NextFunction;

    requestIdMiddleware(req, res, next);

    expect(req.id).toBeDefined();
    expect(typeof req.id).toBe('string');
    expect(req.id?.length).toBeGreaterThan(10);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(next).toHaveBeenCalledOnce();
  });

  it('preserves an existing x-request-id header', () => {
    const customId = 'custom-correlation-id-1234';
    const req = {
      headers: { 'x-request-id': customId },
    } as unknown as Request;
    const res = {
      setHeader: vi.fn(),
    } as unknown as Response;
    const next = vi.fn() as NextFunction;

    requestIdMiddleware(req, res, next);

    expect(req.id).toBe(customId);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', customId);
    expect(next).toHaveBeenCalledOnce();
  });
});
