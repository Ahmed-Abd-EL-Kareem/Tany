export { customersRouter } from './routes.js';
export {
  CustomersRepository,
  customersRepository,
  type CustomersRepositoryDependencies,
  type CustomersDbExecutor,
  type ListCustomersFilter,
} from './repository.js';
export {
  CustomersService,
  customersService,
  type CustomersServiceDependencies,
  type FindOrCreateCustomerInput,
  type UpdateCustomerInput,
  type UpdateConsentInput,
} from './service.js';
export { isCustomerEligibleForMarketing } from './eligibility.js';
export {
  createListCustomersHandler,
  createGetCustomerHandler,
  createUpdateCustomerHandler,
  createExportCustomersHandler,
  listCustomersHandler,
  getCustomerHandler,
  updateCustomerHandler,
  exportCustomersHandler,
} from './controller.js';
export {
  policyVersionSchema,
  listCustomersQuerySchema,
  customerParamSchema,
  updateCustomerBodySchema,
  customerSchema,
  customerResponseSchema,
  customersListResponseSchema,
  type ListCustomersQuery,
  type CustomerParam,
  type UpdateCustomerBody,
  type CustomerDto,
} from './schemas.js';
export { generateCustomersCsv, sanitizeCsvCell } from './csv.js';

import './openapi.js';
