import express, { type Express, type Request } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { config, type Env } from '@/config/env.js';
import { requestIdMiddleware } from '@/middleware/request-id.js';
import { notFoundHandler } from '@/middleware/not-found.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { authRateLimiter } from '@/middleware/rate-limit.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import {
  createCorsOptions,
  createDocsHelmetMiddleware,
  createHelmetMiddleware,
  isApiDocsEnabled,
} from '@/platform/security.js';
import { apiRouter } from '@/routes/index.js';
import { toNodeHandler } from 'better-auth/node';
import { auth } from '@/modules/auth/index.js';

export type AppEnvConfig = Pick<
  Env,
  'NODE_ENV' | 'CORS_ORIGINS' | 'TRUST_PROXY' | 'ENABLE_API_DOCS'
>;

export function createApp(envConfig: AppEnvConfig = config): Express {
  const app = express();
  const isProduction = envConfig.NODE_ENV === 'production';

  // 0. Hide Express signature & configure trusted reverse-proxy hops for req.ip
  app.disable('x-powered-by');
  app.set('trust proxy', envConfig.TRUST_PROXY);

  // 1. Strict security headers (API CSP by default)
  app.use(createHelmetMiddleware(isProduction));

  // 2. CORS configuration (wildcard blocked in production; unknown origins return 403)
  app.use(cors(createCorsOptions(envConfig.CORS_ORIGINS, isProduction)));

  // 3. Request correlation ID
  app.use(requestIdMiddleware);

  // 4. OpenAPI / Swagger Documentation (disabled by default in production)
  if (isApiDocsEnabled(envConfig)) {
    const openApiDoc = buildOpenApiDocument();
    app.get('/openapi.json', (_req, res) => {
      res.json(openApiDoc);
    });
    app.use('/docs', createDocsHelmetMiddleware(), swaggerUi.serve, swaggerUi.setup(openApiDoc));
  }

  // 5. Rate limiting on authentication routes
  app.use('/api/auth', authRateLimiter);
  app.use('/api/v1/auth', authRateLimiter);

  // 6. Better Auth handler (Mounted strictly BEFORE express.json to preserve request stream)
  app.all('/api/auth/*splat', toNodeHandler(auth));

  // 7. Body parsing (preserve rawBody for QStash webhook signature verification)
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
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
