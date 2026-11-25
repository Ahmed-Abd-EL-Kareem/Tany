export { campaignsRouter } from './routes.js';
export {
  CampaignsRepository,
  campaignsRepository,
  type CampaignsRepositoryDependencies,
  type ListCampaignsFilter,
} from './repository.js';
export {
  SegmentResolver,
  segmentResolver,
  type SegmentResolverDependencies,
} from './segments.js';
export {
  CampaignsService,
  campaignsService,
  type CampaignsServiceDependencies,
} from './service.js';
export {
  createListCampaignsHandler,
  createGetCampaignHandler,
  createCreateCampaignHandler,
  createUpdateCampaignHandler,
  createDeleteCampaignHandler,
  createScheduleCampaignHandler,
  createCancelCampaignHandler,
  createPreviewCampaignHandler,
  listCampaignsHandler,
  getCampaignHandler,
  createCampaignHandler,
  updateCampaignHandler,
  deleteCampaignHandler,
  scheduleCampaignHandler,
  cancelCampaignHandler,
  previewCampaignHandler,
} from './controller.js';
export {
  campaignChannelSchema,
  campaignSegmentTypeSchema,
  campaignStatusSchema,
  campaignSegmentConfigSchema,
  campaignSchema,
  createCampaignSchema,
  updateCampaignSchema,
  scheduleCampaignSchema,
  campaignIdParamSchema,
  listCampaignsQuerySchema,
  campaignPreviewQuerySchema,
  campaignResponseSchema,
  listCampaignsResponseSchema,
  campaignPreviewRecipientSchema,
  campaignPreviewResponseSchema,
  type CampaignDto,
  type CreateCampaignInput,
  type UpdateCampaignInput,
  type ScheduleCampaignInput,
  type ListCampaignsQuery,
  type CampaignPreviewQuery,
} from './schemas.js';
export type { SegmentRecipient, CampaignAudiencePreviewResult } from './types.js';

import './openapi.js';
