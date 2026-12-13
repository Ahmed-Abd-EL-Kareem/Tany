import { describe, it, expect } from 'vitest';
import { buildOpenApiDocument, registerRoute } from '@/platform/openapi.js';
import { z } from 'zod';

describe('Platform / OpenAPI Registry', () => {
  it('generates a valid OpenAPI 3.0 document with server and metadata', () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe('3.0.0');
    expect(doc.info.title).toBe('Tany API');
    expect(doc.info.version).toBe('0.1.0');
    expect(doc.servers).toBeDefined();
    expect(doc.servers?.length).toBeGreaterThan(0);
  });

  it('allows deterministic serverUrl override for OpenAPI export', () => {
    const doc = buildOpenApiDocument({ serverUrl: 'http://localhost:4000' });

    expect(doc.servers?.[0]?.url).toBe('http://localhost:4000');
  });

  it('contains registered routes in the document paths', () => {
    registerRoute({
      method: 'get',
      path: '/api/v1/test-sample',
      summary: 'Sample test route',
      responses: {
        200: {
          description: 'OK',
          content: {
            'application/json': {
              schema: z.object({ success: z.boolean() }),
            },
          },
        },
      },
    });

    const doc = buildOpenApiDocument();
    expect(doc.paths?.['/api/v1/test-sample']).toBeDefined();
    expect(doc.paths?.['/api/v1/test-sample']?.get?.summary).toBe('Sample test route');
  });

  it('includes /api/v1/auth/register-business in generated OpenAPI document', async () => {
    // Ensure auth module schemas are loaded
    await import('@/modules/auth/schemas.js');

    const doc = buildOpenApiDocument();
    expect(doc.paths?.['/api/v1/auth/register-business']).toBeDefined();
    expect(doc.paths?.['/api/v1/auth/register-business']?.post).toBeDefined();
    expect(doc.paths?.['/api/v1/auth/register-business']?.post?.summary).toBe(
      'Register Business & Owner',
    );
  });

  it('provides an example body JSON for all POST and PATCH requests across the API', async () => {
    // Load full API routing tree
    await import('@/routes/index.js');

    const doc = buildOpenApiDocument();
    const missingExamples: Array<{ path: string; method: string }> = [];

    for (const [pathStr, pathItem] of Object.entries(doc.paths ?? {})) {
      for (const [method, op] of Object.entries(pathItem || {})) {
        if (!['post', 'patch'].includes(method)) continue;

        const bodyContent = op.requestBody?.content;
        const jsonContent = bodyContent?.['application/json'];
        const example = jsonContent?.example ?? bodyContent?.['multipart/form-data']?.example;

        if (example === undefined || example === null) {
          missingExamples.push({ path: pathStr, method: method.toUpperCase() });
        }
      }
    }

    expect(missingExamples).toEqual([]);
  }, 60000);

  it('includes all environment variables in info.description, x-environment-variables, and components', async () => {
    const doc = buildOpenApiDocument();

    expect(doc['x-environment-variables']).toBeDefined();
    const envSchema = doc.components?.schemas?.EnvironmentVariables as
      { properties?: Record<string, unknown> } | undefined;
    expect(envSchema).toBeDefined();

    const expectedKeys = [
      'NODE_ENV',
      'PORT',
      'API_BASE_URL',
      'DATABASE_URL',
      'REDIS_URL',
      'BETTER_AUTH_SECRET',
      'WHATSAPP_CLOUD_API_TOKEN',
      'GOOGLE_WALLET_ISSUER_ID',
      'CLOUDINARY_CLOUD_NAME',
      'EMAIL_PROVIDER',
      'SENTRY_DSN',
      'JOB_RUNNER_BACKEND',
      'QSTASH_TOKEN',
    ];

    for (const key of expectedKeys) {
      expect(doc['x-environment-variables']?.[key]).toBeDefined();
      expect(envSchema?.properties?.[key]).toBeDefined();
      expect(doc.info.description).toContain(`\`${key}\``);
    }
  });

  it('includes required headers, correlation ID, and attributes on all requests', async () => {
    await import('@/routes/index.js');

    const doc = buildOpenApiDocument();

    for (const [pathStr, pathItem] of Object.entries(doc.paths ?? {})) {
      for (const [method, op] of Object.entries(pathItem || {})) {
        if (!['get', 'post', 'patch', 'delete', 'put'].includes(method)) continue;

        const params = op.parameters || [];
        const headerNames = params
          .filter((p) => p.in === 'header')
          .map((p) => (p.name ?? '').toLowerCase());

        // Every endpoint must document x-request-id
        expect(headerNames).toContain('x-request-id');

        // Path parameters in URL must be documented
        const pathVarMatches = pathStr.match(/{([^}]+)}/g) || [];
        for (const rawVar of pathVarMatches) {
          const varName = rawVar.replace(/[{}]/g, '');
          const pathParam = params.find((p) => p.in === 'path' && p.name === varName);
          expect(pathParam).toBeDefined();
          expect(pathParam?.required).toBe(true);
          expect(pathParam?.schema?.example).toBeDefined();
        }
      }
    }
  });
});
