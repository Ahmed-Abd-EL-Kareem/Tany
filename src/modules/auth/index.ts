export { auth, type Auth } from './auth.js';
export {
  buildBetterAuthConfig,
  type AuthConfigDependencies,
} from './config.js';
export {
  SHOP_ROLES,
  type ShopRole,
  shopRoleSchema,
  SHOP_PERMISSIONS,
  type ShopPermission,
  shopPermissionSchema,
  ROLE_PERMISSION_MATRIX,
  isShopRole,
  hasPermission,
  getRolePermissions,
} from './roles.js';
export {
  seedSuperadmin,
  validateSuperadminPassword,
  type SeedSuperadminOptions,
  type SeedSuperadminResult,
} from './superadmin.js';
export {
  registerBusiness,
  type RegisterBusinessDependencies,
} from './register-business.js';
export {
  generateSlug,
  normalizeSlug,
  type SlugExistsCheck,
} from './slug.js';
export {
  registerBusinessSchema,
  registerBusinessResponseSchema,
  getMeResponseSchema,
  type RegisterBusinessInput,
  type RegisterBusinessResponse,
  type GetMeResponse,
} from './schemas.js';
export {
  registerBusinessHandler,
  getMeHandler,
  createGetMeHandler,
  type GetMeHandlerDependencies,
} from './controller.js';
export { authRouter } from './routes.js';
import './openapi.js';


