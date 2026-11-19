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
  createRedemptionsHandler,
  redemptionsHandler,
  createVoidStampHandler,
  voidStampHandler,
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
  createRedemptionBodySchema,
  redemptionResultDataSchema,
  redemptionResponseSchema,
  voidStampParamsSchema,
  voidStampBodySchema,
  voidResultDataSchema,
  voidResponseSchema,
  type CreateStampInput,
  type StampResultData,
  type StampResponseDto,
  type CreateRedemptionInput,
  type RedemptionResultData,
  type RedemptionResponseDto,
  type VoidStampParams,
  type VoidStampInput,
  type VoidResultData,
  type VoidResponseDto,
} from './schemas.js';

import './openapi.js';
