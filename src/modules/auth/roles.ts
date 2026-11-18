import { z } from 'zod';

export const SHOP_ROLES = ['owner', 'manager', 'employee'] as const;
export type ShopRole = (typeof SHOP_ROLES)[number];

export const shopRoleSchema = z.enum(SHOP_ROLES);

export const SHOP_PERMISSIONS = [
  'manageShop',
  'manageBilling',
  'manageStaff',
  'managePrograms',
  'stampCards',
  'redeemRewards',
  'viewAnalytics',
] as const;

export type ShopPermission = (typeof SHOP_PERMISSIONS)[number];

export const shopPermissionSchema = z.enum(SHOP_PERMISSIONS);

export const ROLE_PERMISSION_MATRIX: Record<
  ShopRole,
  Record<ShopPermission, boolean>
> = {
  owner: {
    manageShop: true,
    manageBilling: true,
    manageStaff: true,
    managePrograms: true,
    stampCards: true,
    redeemRewards: true,
    viewAnalytics: true,
  },
  manager: {
    manageShop: false,
    manageBilling: false,
    manageStaff: true,
    managePrograms: true,
    stampCards: true,
    redeemRewards: true,
    viewAnalytics: true,
  },
  employee: {
    manageShop: false,
    manageBilling: false,
    manageStaff: false,
    managePrograms: false,
    stampCards: true,
    redeemRewards: true,
    viewAnalytics: false,
  },
};

export function isShopRole(role: unknown): role is ShopRole {
  return typeof role === 'string' && SHOP_ROLES.includes(role as ShopRole);
}

export function hasPermission(
  role: string | null | undefined,
  permission: ShopPermission,
): boolean {
  if (!role || !isShopRole(role)) {
    return false;
  }
  return ROLE_PERMISSION_MATRIX[role][permission] ?? false;
}

export function getRolePermissions(
  role: string | null | undefined,
): Record<ShopPermission, boolean> {
  if (!role || !isShopRole(role)) {
    return {
      manageShop: false,
      manageBilling: false,
      manageStaff: false,
      managePrograms: false,
      stampCards: false,
      redeemRewards: false,
      viewAnalytics: false,
    };
  }
  return { ...ROLE_PERMISSION_MATRIX[role] };
}
