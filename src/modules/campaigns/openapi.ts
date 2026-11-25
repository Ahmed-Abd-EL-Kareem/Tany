import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  campaignIdParamSchema,
  listCampaignsQuerySchema,
  listCampaignSendsQuerySchema,
  campaignPreviewQuerySchema,
  createCampaignSchema,
  updateCampaignSchema,
  scheduleCampaignSchema,
  campaignResponseSchema,
  listCampaignsResponseSchema,
  campaignPreviewResponseSchema,
  listCampaignSendsResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Campaign not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/campaigns',
  summary: 'List Campaigns',
  description:
    'Retrieves a paginated list of marketing campaigns for the active shop, optionally filtered by status.',
  tags: ['Campaigns'],
  request: {
    query: listCampaignsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of campaigns',
      content: {
        'application/json': {
          schema: listCampaignsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may view campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/campaigns',
  summary: 'Create Campaign',
  description:
    'Creates a new marketing campaign in draft status with target channel and audience segment configuration.',
  tags: ['Campaigns'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: createCampaignSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Campaign created successfully in draft status',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or invalid segment configuration',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may create campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/campaigns/{id}',
  summary: 'Get Campaign Details',
  description: 'Retrieves details for a specific campaign owned by the active shop.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
  },
  responses: {
    200: {
      description: 'Campaign details',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may access campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/campaigns/{id}',
  summary: 'Update Draft Campaign',
  description: 'Updates a campaign while it is still in draft status.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateCampaignSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Campaign updated successfully',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or campaign is no longer in draft status',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may update campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'delete',
  path: '/api/v1/campaigns/{id}',
  summary: 'Delete Campaign',
  description: 'Deletes a campaign if it is in draft or cancelled status.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
  },
  responses: {
    204: {
      description: 'Campaign deleted successfully',
    },
    400: {
      description: 'Cannot delete a sending or completed campaign',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may delete campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/campaigns/{id}/schedule',
  summary: 'Schedule Campaign',
  description:
    'Schedules a draft or scheduled campaign for future execution at the specified ISO 8601 datetime.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: scheduleCampaignSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Campaign scheduled successfully',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid timestamp (must be in the future) or invalid state transition',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may schedule campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/campaigns/{id}/cancel',
  summary: 'Cancel Campaign',
  description: 'Cancels a draft or scheduled campaign.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
  },
  responses: {
    200: {
      description: 'Campaign cancelled successfully',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    400: {
      description: 'Campaign cannot be cancelled in its current status',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may cancel campaigns',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/campaigns/{id}/preview',
  summary: 'Preview Campaign Audience',
  description:
    'Evaluates the campaign segment criteria against consenting, non-deleted shop customers and returns the eligible audience count and sample.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
    query: campaignPreviewQuerySchema,
  },
  responses: {
    200: {
      description: 'Audience count and sample recipients',
      content: {
        'application/json': {
          schema: campaignPreviewResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may preview campaign audiences',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/campaigns/{id}/send',
  summary: 'Send Campaign Immediately',
  description:
    'Validates monthly plan message quota, resolves eligible consenting recipients, creates idempotent send records, and enqueues asynchronous campaign dispatch.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
  },
  responses: {
    202: {
      description: 'Campaign queued for background dispatch',
      content: {
        'application/json': {
          schema: campaignResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid campaign state or zero eligible recipients',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: insufficient role permissions or monthly message quota exceeded',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/campaigns/{id}/sends',
  summary: 'List Campaign Delivery Log',
  description:
    'Retrieves the paginated per-recipient delivery log (pending, sent, failed) for a specific campaign.',
  tags: ['Campaigns'],
  request: {
    params: campaignIdParamSchema,
    query: listCampaignSendsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated delivery log entries',
      content: {
        'application/json': {
          schema: listCampaignSendsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may view campaign delivery logs',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Campaign not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
