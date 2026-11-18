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
import './openapi.js';
