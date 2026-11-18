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
    expect(doc.paths['/api/v1/test-sample']).toBeDefined();
    expect(doc.paths['/api/v1/test-sample']?.get?.summary).toBe('Sample test route');
  });
});
