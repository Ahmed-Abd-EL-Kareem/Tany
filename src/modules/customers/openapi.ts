import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  listCustomersQuerySchema,
  customerParamSchema,
  updateCustomerBodySchema,
  customerResponseSchema,
  customersListResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Customer not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/customers',
  summary: 'List Customers',
  description:
    'Retrieves paginated and searchable list of enrolled customers for the active tenant. Accessible to owners and managers.',
  tags: ['Customers'],
  request: {
    query: listCustomersQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of customers',
      content: {
        'application/json': {
          schema: customersListResponseSchema,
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
      description: 'Forbidden: only owners and managers may list customers',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/customers/export',
  summary: 'Export Customers CSV',
  description:
    'Exports all customer records for the active tenant as an RFC 4180 compliant CSV file with formula injection protection. Strictly owner only.',
  tags: ['Customers'],
  responses: {
    200: {
      description: 'CSV file download',
      content: {
        'text/csv': {
          schema: z
            .string()
            .openapi({
              example: 'ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At\n...',
            }),
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description:
        'Forbidden: strictly owner only, or feature not included in current plan (FEATURE_NOT_INCLUDED)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/customers/{id}',
  summary: 'Get Customer Details',
  description:
    'Retrieves detailed customer profile including internal notes. Accessible to owners and managers.',
  tags: ['Customers'],
  request: {
    params: customerParamSchema,
  },
  responses: {
    200: {
      description: 'Customer profile details',
      content: {
        'application/json': {
          schema: customerResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid customer ID',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may view customer details',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/customers/{id}',
  summary: 'Update Customer Notes or Profile',
  description:
    'Updates customer name and internal merchant notes. Accessible to owners and managers.',
  tags: ['Customers'],
  request: {
    params: customerParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateCustomerBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated customer profile',
      content: {
        'application/json': {
          schema: customerResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed (e.g. notes exceeding 2000 characters)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may update customers',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
