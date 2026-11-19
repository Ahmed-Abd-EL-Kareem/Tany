export { stampsRouter } from './routes.js';
export {
  StampsRepository,
  stampsRepository,
  type StampsRepositoryDependencies,
} from './repository.js';
export {
  StampsService,
  stampsService,
  type StampsServiceDependencies,
} from './service.js';
export {
  createStampsHandler,
  stampsHandler,
} from './controller.js';
export {
  calculateRewardThreshold,
  type CalculateThresholdInput,
  type ThresholdResult,
} from './threshold.js';
export {
  createStampBodySchema,
  transactionSchema,
  stampCardSummarySchema,
  stampResultDataSchema,
  stampResponseSchema,
  type CreateStampInput,
  type StampResultData,
  type StampResponseDto,
} from './schemas.js';

import './openapi.js';
