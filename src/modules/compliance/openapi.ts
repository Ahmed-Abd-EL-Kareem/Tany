import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  publicCardParamSchema,
  publicDataRequestBodySchema,
  publicDataRequestResponseSchema,
  listPrivacyRequestsQuerySchema,
  listPrivacyRequestsResponseSchema,
  handlePrivacyRequestBodySchema,
  handlePrivacyRequestResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Privacy request not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'post',
  path: '/api/v1/public/cards/{publicId}/data-request',
  summary: 'Submit Public Customer Data Export or Deletion Request',
  description:
    'Public endpoint allowing card holders to submit a PDPL export or deletion request using their unguessable card public ID.',
  tags: ['Public', 'Compliance'],
  request: {
    params: publicCardParamSchema,
    body: {
      content: {
        'application/json': {
          schema: publicDataRequestBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Privacy request submitted successfully',
      content: {
        'application/json': {
          schema: publicDataRequestResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid card public ID or request payload',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'A pending privacy request of the same type already exists',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many data requests from this IP address',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/privacy/requests',
  summary: 'List Privacy Data Requests',
  description:
    'Returns a paginated list of customer privacy export and deletion requests for the active business (owner only).',
  tags: ['Compliance'],
  request: {
    query: listPrivacyRequestsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of privacy requests',
      content: {
        'application/json': {
          schema: listPrivacyRequestsResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only shop owners may view privacy requests',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/privacy/requests',
  summary: 'Handle or Initiate Customer Privacy Request',
  description:
    'Allows the shop owner to approve/reject an existing pending privacy request or directly initiate a customer JSON data export or irreversible deletion/anonymization.',
  tags: ['Compliance'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: handlePrivacyRequestBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Existing privacy request processed successfully',
      content: {
        'application/json': {
          schema: handlePrivacyRequestResponseSchema,
        },
      },
    },
    201: {
      description: 'Direct owner privacy request created and executed',
      content: {
        'application/json': {
          schema: handlePrivacyRequestResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid request payload',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only shop owners may handle privacy requests',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Privacy request or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Privacy request already finalized or customer already deleted',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
