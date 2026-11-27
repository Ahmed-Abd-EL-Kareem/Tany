# Decision Record 0003: Role Hierarchy, Organization Membership & Staff Authority Model (TNY-020)

**Date:** 2026-11-27  
**Status:** Approved & Implemented  
**Area:** Authentication, Authorization & Tenant Role Model  

---

## 1. Context

Tany utilizes the Better Auth organization plugin for multi-tenant tenant isolation and membership mapping (`member` table), coexisting with application-specific operational metadata in the `staff_profiles` table. Without documented authority precedence and atomic synchronization, role drifts could occur across tenant endpoints.

## 2. Authoritative Architecture & Precedence

### A. Dual-Layer Role Architecture
1. **Tenant Membership Layer (`member` table):**
   - Managed by Better Auth.
   - Maps user accounts (`userId`) to tenant businesses (`organizationId` / `businessId`).
   - Serves as the authentication gate for tenant context resolution in `authMiddleware`.
2. **Tenant Operational Layer (`staff_profiles` table):**
   - Governs operational permissions (`ShopRole`: `owner`, `manager`, `employee`), branch assignments (`branchIds`), daily stamp limits (`dailyStampLimit`), and account status (`isActive`).

### B. Role Authority & Precedence
- **Business Owners (`role === 'owner'`):**
  - The business creator/owner holds full tenant authority (`manageShop`, `manageBilling`, `manageStaff`, `managePrograms`, `viewAnalytics`).
  - Owners are **exempted** from requiring an explicit `staff_profiles` row to access back-office routes.
  - Owners implicitly have authority over all branches of their business.
- **Managers (`role === 'manager'`) & Employees (`role === 'employee'`):**
  - **Must** have an active `staff_profiles` record with `isActive === true`.
  - Non-owner requests without an active staff profile fail closed with `403 Forbidden` (`MISSING_STAFF_PROFILE` or `STAFF_INACTIVE`).
  - Branch scope is strictly constrained to the member's assigned `branchIds`. An empty branch list grants **zero** branch operations (cannot issue, redeem, or void stamps).

### C. Atomic Synchronization Invariants
1. **Creation:** Staff creation (`staffService.createStaff` / `staffRepository.create`) atomically inserts the user account, Better Auth `member` record (`role = input.role`), and `staff_profiles` record (`role = input.role`) within a single database transaction (`db.transaction`).
2. **Role Updates:** When updating staff roles via `staffService.updateStaff` / `staffRepository.update`, both `member.role` and `staff_profiles.role` are updated atomically inside the same database transaction.
3. **Deactivation & Revocation:** Deactivating a staff member (`isActive = false`) revokes active auth sessions (`staffRepository.revokeSessions`) and immediately invalidates branch actions via `authMiddleware`.
