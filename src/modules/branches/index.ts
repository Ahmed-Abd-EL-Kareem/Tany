export { branchesRouter } from './routes.js';
export { BranchesService, branchesService, type BranchesServiceDependencies } from './service.js';
export {
  BranchesRepository,
  branchesRepository,
  type BranchesRepositoryDependencies,
  type ListBranchesFilter,
} from './repository.js';
export {
  type BranchPlanLimitChecker,
  branchPlanLimitChecker,
  PermissiveBranchPlanLimitChecker,
  setBranchPlanLimitChecker,
} from './limits.js';
export {
  createBranchHandler,
  createDeactivateBranchHandler,
  createGetBranchHandler,
  createListBranchesHandler,
  createUpdateBranchHandler,
  listBranchesHandler,
  getBranchHandler,
  updateBranchHandler,
  deactivateBranchHandler,
} from './controller.js';
export {
  branchSchema,
  createBranchSchema,
  updateBranchSchema,
  branchIdParamSchema,
  listBranchesQuerySchema,
  branchResponseSchema,
  listBranchesResponseSchema,
  type BranchDto,
  type CreateBranchInput,
  type UpdateBranchInput,
  type ListBranchesQuery,
} from './schemas.js';

import './openapi.js';
