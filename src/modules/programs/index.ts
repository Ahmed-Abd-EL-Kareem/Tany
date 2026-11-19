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
} from './limits.js';
export {
  createListProgramsHandler,
  createGetProgramHandler,
  createCreateProgramHandler,
  createUpdateProgramHandler,
  createPublishProgramHandler,
  createArchiveProgramHandler,
  listProgramsHandler,
  getProgramHandler,
  createProgramHandler,
  updateProgramHandler,
  publishProgramHandler,
  archiveProgramHandler,
} from './controller.js';
export {
  programSchema,
  programDesignSchema,
  createProgramSchema,
  updateProgramSchema,
  programIdParamSchema,
  listProgramsQuerySchema,
  programResponseSchema,
  listProgramsResponseSchema,
  type ProgramDto,
  type CreateProgramInput,
  type UpdateProgramInput,
  type ListProgramsQuery,
} from './schemas.js';
export {
  type ProgramCreatedPayload,
  type ProgramPublishedPayload,
  type ProgramArchivedPayload,
} from './events.js';

import './openapi.js';
