import { describe, it, expect } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { errorHandler } from '@/middleware/error-handler.js';
import { notFoundHandler } from '@/middleware/not-found.js';
import { BadRequestError } from '@/platform/errors.js';

function createTestApp() {
  const app = express();
  app.use(express.json());

  app.get('/test-app-error', (_req: Request, _res: Response) => {
    throw new BadRequestError('Invalid input field', { field: 'email' });
  });

  app.get('/test-unhandled-error', (_req: Request, _res: Response) => {
    throw new Error('Database connection failed unexpectedly');
  });

  app.post('/test-json-body', (req: Request, res: Response) => {
    res.json({ received: req.body });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

describe('Middleware / Error Handler & 404', () => {
  const app = createTestApp();

  it('formats AppError correctly with status code and details', async () => {
    const res = await request(app).get('/test-app-error');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'BAD_REQUEST',
        message: 'Invalid input field',
        details: { field: 'email' },
      },
    });
  });

  it('handles unknown routes with 404 NOT_FOUND', async () => {
    const res = await request(app).get('/non-existent-route');

    expect(res.status).toBe(404);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toContain('Route not found');
  });

  it('handles malformed JSON body with 400 INVALID_JSON', async () => {
    const res = await request(app)
      .post('/test-json-body')
      .set('Content-Type', 'application/json')
      .send('{"invalid json: true');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload in request body',
      },
    });
  });

  it('handles unexpected errors with 500 INTERNAL_SERVER_ERROR', async () => {
    const res = await request(app).get('/test-unhandled-error');

    expect(res.status).toBe(500);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
  });
});
