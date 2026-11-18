import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { config } from '@/config/env.js';
import { requestIdMiddleware } from '@/middleware/request-id.js';
import { notFoundHandler } from '@/middleware/not-found.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { authRateLimiter } from '@/middleware/rate-limit.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { apiRouter } from '@/routes/index.js';
import { toNodeHandler } from 'better-auth/node';
import { auth } from '@/modules/auth/index.js';

export function createApp(): Express {
  const app = express();

  // 1. Basic security headers (configured to allow Swagger UI in development)
  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  // 2. CORS configuration
  const allowedOrigins = config.CORS_ORIGINS.split(',').map((origin) => origin.trim());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
    }),
  );

  // 3. Request correlation ID
  app.use(requestIdMiddleware);

  // 4. OpenAPI / Swagger Documentation
  const openApiDoc = buildOpenApiDocument();
  app.get('/openapi.json', (_req, res) => {
    res.json(openApiDoc);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDoc));

  // 5. Rate limiting on authentication routes
  app.use('/api/auth', authRateLimiter);
  app.use('/api/v1/auth', authRateLimiter);

  // 6. Better Auth handler (Mounted strictly BEFORE express.json to preserve request stream)
  app.all('/api/auth/*splat', toNodeHandler(auth));

  // 7. Body parsing
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // 8. API routes
  app.use('/api/v1', apiRouter);

  // 9. 404 handler for unmatched routes
  app.use(notFoundHandler);

  // 10. Centralized standard error handler
  app.use(errorHandler);

  return app;
}

export const app = createApp();
