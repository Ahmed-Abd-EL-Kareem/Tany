export { programsRouter } from './routes.js';
export { ProgramsService, programsService, type ProgramsServiceDependencies } from './service.js';
export {
  ProgramsRepository,
  programsRepository,
  type ProgramsRepositoryDependencies,
  type ListProgramsFilter,
} from './repository.js';
export {
  type ProgramPlanLimitChecker,
  programPlanLimitChecker,
  PermissiveProgramPlanLimitChecker,
  setProgramPlanLimitChecker,
} from './limits.js';
export {
  createListProgramsHandler,
  createGetProgramHandler,
  createCreateProgramHandler,
  createUpdateProgramHandler,
  createPublishProgramHandler,
  createArchiveProgramHandler,
  createGetProgramQrHandler,
  listProgramsHandler,
  getProgramHandler,
  createProgramHandler,
  updateProgramHandler,
  publishProgramHandler,
  archiveProgramHandler,
  getProgramQrHandler,
} from './controller.js';
export {
  programSchema,
  programDesignSchema,
  createProgramSchema,
  updateProgramSchema,
  programIdParamSchema,
  listProgramsQuerySchema,
  programQrQuerySchema,
  programResponseSchema,
  listProgramsResponseSchema,
  type ProgramDto,
  type CreateProgramInput,
  type UpdateProgramInput,
  type ListProgramsQuery,
  type ProgramQrQuery,
} from './schemas.js';
export {
  type ProgramCreatedPayload,
  type ProgramPublishedPayload,
  type ProgramArchivedPayload,
} from './events.js';
export {
  buildProgramJoinUrl,
  generateQrCode,
  type GenerateQrOptions,
  type GeneratedQr,
} from './qr.js';

import './openapi.js';
