import { describe, it, expect } from 'vitest';
import {
  SHOP_ROLES,
  SHOP_PERMISSIONS,
  isShopRole,
  hasPermission,
  getRolePermissions,
  shopRoleSchema,
} from '@/modules/auth/roles.js';

describe('Shop Roles and Permissions Matrix', () => {
  it('defines the 3 core shop roles', () => {
    expect(SHOP_ROLES).toEqual(['owner', 'manager', 'employee']);
  });

  describe('owner permissions', () => {
    it('grants all permissions to owner', () => {
      for (const permission of SHOP_PERMISSIONS) {
        expect(hasPermission('owner', permission)).toBe(true);
      }

      const permissions = getRolePermissions('owner');
      expect(permissions.manageShop).toBe(true);
      expect(permissions.manageBilling).toBe(true);
      expect(permissions.manageStaff).toBe(true);
      expect(permissions.managePrograms).toBe(true);
      expect(permissions.stampCards).toBe(true);
      expect(permissions.redeemRewards).toBe(true);
      expect(permissions.viewAnalytics).toBe(true);
    });
  });

  describe('manager permissions', () => {
    it('grants operational permissions to manager but denies shop/billing management', () => {
      expect(hasPermission('manager', 'manageStaff')).toBe(true);
      expect(hasPermission('manager', 'managePrograms')).toBe(true);
      expect(hasPermission('manager', 'stampCards')).toBe(true);
      expect(hasPermission('manager', 'redeemRewards')).toBe(true);
      expect(hasPermission('manager', 'viewAnalytics')).toBe(true);

      expect(hasPermission('manager', 'manageShop')).toBe(false);
      expect(hasPermission('manager', 'manageBilling')).toBe(false);

      const permissions = getRolePermissions('manager');
      expect(permissions.manageShop).toBe(false);
      expect(permissions.manageBilling).toBe(false);
      expect(permissions.manageStaff).toBe(true);
    });
  });

  describe('employee permissions', () => {
    it('grants stamping and redemptions to employee, denies management/billing/analytics', () => {
      expect(hasPermission('employee', 'stampCards')).toBe(true);
      expect(hasPermission('employee', 'redeemRewards')).toBe(true);

      expect(hasPermission('employee', 'manageShop')).toBe(false);
      expect(hasPermission('employee', 'manageBilling')).toBe(false);
      expect(hasPermission('employee', 'manageStaff')).toBe(false);
      expect(hasPermission('employee', 'managePrograms')).toBe(false);
      expect(hasPermission('employee', 'viewAnalytics')).toBe(false);

      const permissions = getRolePermissions('employee');
      expect(permissions.stampCards).toBe(true);
      expect(permissions.redeemRewards).toBe(true);
      expect(permissions.viewAnalytics).toBe(false);
    });
  });

  describe('invalid or missing roles', () => {
    it('evaluates hasPermission to false for invalid role strings', () => {
      expect(hasPermission('superadmin', 'manageShop')).toBe(false);
      expect(hasPermission('admin', 'manageStaff')).toBe(false);
      expect(hasPermission('anonymous', 'stampCards')).toBe(false);
      expect(hasPermission('', 'stampCards')).toBe(false);
      expect(hasPermission(null, 'stampCards')).toBe(false);
      expect(hasPermission(undefined, 'stampCards')).toBe(false);
    });

    it('returns all false permissions for unknown or missing roles', () => {
      const permissions = getRolePermissions('unknown_role');
      for (const permission of SHOP_PERMISSIONS) {
        expect(permissions[permission]).toBe(false);
      }
    });

    it('validates role string using isShopRole guard', () => {
      expect(isShopRole('owner')).toBe(true);
      expect(isShopRole('manager')).toBe(true);
      expect(isShopRole('employee')).toBe(true);
      expect(isShopRole('superadmin')).toBe(false);
      expect(isShopRole(123)).toBe(false);
      expect(isShopRole(null)).toBe(false);
    });

    it('parses role with Zod schema', () => {
      expect(shopRoleSchema.safeParse('owner').success).toBe(true);
      expect(shopRoleSchema.safeParse('manager').success).toBe(true);
      expect(shopRoleSchema.safeParse('employee').success).toBe(true);
      expect(shopRoleSchema.safeParse('superadmin').success).toBe(false);
      expect(shopRoleSchema.safeParse('admin').success).toBe(false);
    });
  });
});
