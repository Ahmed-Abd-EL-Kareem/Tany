import { z } from 'zod';
import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { config } from '@/config/env.js';

// Extend Zod with OpenAPI methods (.openapi())
extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

export function registerRoute(routeConfig: RouteConfig): void {
  registry.registerPath(routeConfig);
}

export function buildOpenApiDocument() {
  const generator = new OpenApiGeneratorV3(registry.definitions);

  return generator.generateDocument({
    openapi: '3.0.0',
    info: {
      title: 'Tany API',
      version: '0.1.0',
      description:
        'REST API for Tany (تاني) - Digital loyalty stamp platform for Egyptian businesses',
    },
    servers: [
      {
        url: config.API_BASE_URL,
        description: 'Current API server',
      },
    ],
  });
}
