import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import {
  BusinessService,
  createAdminSuspendBusinessHandler,
  createAdminReactivateBusinessHandler,
} from '@/modules/business/index.js';
import { PublicJoinService } from '@/modules/public/service.js';
import { resolveTenantContext } from '@/middleware/auth.js';
import { NotFoundError, BadRequestError, BusinessSuspendedError } from '@/platform/errors.js';
import type { Business } from '@/db/schema/business.js';
import type * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Auth } from '@/modules/auth/auth.js';
import type { BusinessRepository } from '@/modules/business/repository.js';
import type { ProgramsRepository } from '@/modules/programs/index.js';
import type { BrandService } from '@/modules/brand/index.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { CardsService } from '@/modules/cards/index.js';
import type { TypedEventBus } from '@/platform/events.js';
import type { AuditService } from '@/modules/audit/index.js';

describe('Business Suspend & Reactivate (Step 7.4)', () => {
  const businessId = 'biz_test_456';
  const superadminId = 'user_superadmin_01';

  const createMockBusiness = (overrides: Partial<Business> = {}): Business => ({
    id: businessId,
    name: 'Cairo Roastery',
    slug: 'cairo-roastery',
    status: 'active',
    contactEmail: 'contact@cairo-roastery.eg',
    contactPhone: '+201012345678',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });

  describe('BusinessService Suspension & Reactivation', () => {
    let mockRepo: {
      findById: ReturnType<typeof vi.fn>;
      updateStatus: ReturnType<typeof vi.fn>;
      revokeBusinessSessions: ReturnType<typeof vi.fn>;
    };
    let mockBus: {
      emit: ReturnType<typeof vi.fn>;
    };
    let mockAudit: {
      record: ReturnType<typeof vi.fn>;
    };
    let service: BusinessService;

    beforeEach(() => {
      mockRepo = {
        findById: vi.fn(),
        updateStatus: vi.fn(),
        revokeBusinessSessions: vi.fn(),
      };
      mockBus = {
        emit: vi.fn().mockResolvedValue(undefined),
      };
      mockAudit = {
        record: vi.fn().mockResolvedValue(undefined),
      };

      service = new BusinessService({
        repository: mockRepo as unknown as BusinessRepository,
        eventBus: mockBus as unknown as TypedEventBus,
        auditService: mockAudit as unknown as AuditService,
      });
    });

    describe('suspendBusiness', () => {
      it('successfully suspends an active business, revokes sessions, logs audit entry, and emits event', async () => {
        const activeBiz = createMockBusiness({ status: 'active' });
        const suspendedBiz = createMockBusiness({
          status: 'suspended',
          updatedAt: new Date('2026-11-21T17:00:00Z'),
        });

        mockRepo.findById.mockResolvedValue(activeBiz);
        mockRepo.updateStatus.mockResolvedValue(suspendedBiz);
        mockRepo.revokeBusinessSessions.mockResolvedValue(3);

        const result = await service.suspendBusiness(businessId, superadminId, 'Terms violation');

        expect(result.status).toBe('suspended');
        expect(mockRepo.findById).toHaveBeenCalledWith(businessId);
        expect(mockRepo.updateStatus).toHaveBeenCalledWith(businessId, 'suspended');
        expect(mockRepo.revokeBusinessSessions).toHaveBeenCalledWith(businessId);
        expect(mockAudit.record).toHaveBeenCalledWith({
          action: 'business.suspended',
          target: businessId,
          actorId: superadminId,
          businessId,
          metadata: { reason: 'Terms violation' },
        });
        expect(mockBus.emit).toHaveBeenCalledWith('business.suspended', {
          businessId,
          reason: 'Terms violation',
          suspendedAt: suspendedBiz.updatedAt.toISOString(),
        });
      });

      it('throws NotFoundError if business does not exist', async () => {
        mockRepo.findById.mockResolvedValue(null);

        await expect(service.suspendBusiness(businessId, superadminId)).rejects.toThrow(
          NotFoundError,
        );
        expect(mockRepo.updateStatus).not.toHaveBeenCalled();
        expect(mockRepo.revokeBusinessSessions).not.toHaveBeenCalled();
      });

      it('throws BadRequestError if business is already suspended', async () => {
        mockRepo.findById.mockResolvedValue(createMockBusiness({ status: 'suspended' }));

        await expect(service.suspendBusiness(businessId, superadminId)).rejects.toThrow(
          BadRequestError,
        );
        expect(mockRepo.updateStatus).not.toHaveBeenCalled();
        expect(mockRepo.revokeBusinessSessions).not.toHaveBeenCalled();
      });
    });

    describe('reactivateBusiness', () => {
      it('successfully reactivates a suspended business, logs audit entry, and emits event', async () => {
        const suspendedBiz = createMockBusiness({ status: 'suspended' });
        const reactivatedBiz = createMockBusiness({
          status: 'active',
          updatedAt: new Date('2026-11-21T17:05:00Z'),
        });

        mockRepo.findById.mockResolvedValue(suspendedBiz);
        mockRepo.updateStatus.mockResolvedValue(reactivatedBiz);

        const result = await service.reactivateBusiness(businessId, superadminId);

        expect(result.status).toBe('active');
        expect(mockRepo.findById).toHaveBeenCalledWith(businessId);
        expect(mockRepo.updateStatus).toHaveBeenCalledWith(businessId, 'active');
        expect(mockAudit.record).toHaveBeenCalledWith({
          action: 'business.reactivated',
          target: businessId,
          actorId: superadminId,
          businessId,
        });
        expect(mockBus.emit).toHaveBeenCalledWith('business.reactivated', {
          businessId,
          reactivatedAt: reactivatedBiz.updatedAt.toISOString(),
        });
      });

      it('throws NotFoundError if business does not exist', async () => {
        mockRepo.findById.mockResolvedValue(null);

        await expect(service.reactivateBusiness(businessId, superadminId)).rejects.toThrow(
          NotFoundError,
        );
        expect(mockRepo.updateStatus).not.toHaveBeenCalled();
      });

      it('throws BadRequestError if business is already active', async () => {
        mockRepo.findById.mockResolvedValue(createMockBusiness({ status: 'active' }));

        await expect(service.reactivateBusiness(businessId, superadminId)).rejects.toThrow(
          BadRequestError,
        );
        expect(mockRepo.updateStatus).not.toHaveBeenCalled();
      });
    });
  });

  describe('resolveTenantContext Suspension Gate', () => {
    it('blocks request with BusinessSuspendedError (403) and deletes session if business is suspended', async () => {
      const mockDb = {
        select: vi.fn(),
        delete: vi.fn(),
      };

      const user = { id: 'usr_owner_1', role: 'user', banned: false };
      const session = { id: 'sess_123', userId: user.id, activeOrganizationId: businessId };

      const memberQuery = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ role: 'owner' }]),
      };

      const bizQuery = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ status: 'suspended' }]),
      };

      const deleteWhere = vi.fn().mockResolvedValue(undefined);
      mockDb.delete.mockReturnValue({ where: deleteWhere });

      let callCount = 0;
      mockDb.select.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return memberQuery;
        if (callCount === 2) return bizQuery;
        return {
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue([]),
        };
      });

      const middleware = resolveTenantContext({
        db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
        auth: {
          api: { getSession: vi.fn().mockResolvedValue({ user, session }) },
        } as unknown as Auth,
      });

      const req = {
        headers: { 'x-business-id': businessId },
        user,
        session,
      } as unknown as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.any(BusinessSuspendedError));
      expect(mockDb.delete).toHaveBeenCalled();
      expect(deleteWhere).toHaveBeenCalled();
    });

    it('permits platform superadmin even if business status is suspended', async () => {
      const mockDb = {
        select: vi.fn(),
        delete: vi.fn(),
      };

      const superadminUser = { id: 'usr_super_1', role: 'superadmin', banned: false };
      const session = {
        id: 'sess_super_123',
        userId: superadminUser.id,
        activeOrganizationId: businessId,
      };

      const bizQuery = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ status: 'suspended' }]),
      };

      const branchesQuery = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ id: 'branch_1' }]),
      };

      let callCount = 0;
      mockDb.select.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return bizQuery;
        return branchesQuery;
      });

      const middleware = resolveTenantContext({
        db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
        auth: {
          api: { getSession: vi.fn().mockResolvedValue({ user: superadminUser, session }) },
        } as unknown as Auth,
      });

      const req = {
        headers: { 'x-business-id': businessId },
        user: superadminUser,
        session,
      } as unknown as Request;
      const res = {} as Response;
      const next: NextFunction = vi.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
      expect(mockDb.delete).not.toHaveBeenCalled();
    });
  });

  describe('PublicJoinService Suspension Check', () => {
    let mockProgramsRepo: {
      findBySlug: ReturnType<typeof vi.fn>;
    };
    let mockBizRepo: {
      findById: ReturnType<typeof vi.fn>;
    };
    let publicService: PublicJoinService;

    beforeEach(() => {
      mockProgramsRepo = {
        findBySlug: vi.fn(),
      };
      mockBizRepo = {
        findById: vi.fn(),
      };

      publicService = new PublicJoinService({
        programsRepository: mockProgramsRepo as unknown as ProgramsRepository,
        businessRepository: mockBizRepo as unknown as BusinessRepository,
        brandService: { getBrand: vi.fn() } as unknown as BrandService,
        customersService: { findOrCreateCustomer: vi.fn() } as unknown as CustomersService,
        cardsService: {
          issueOrGetCard: vi.fn(),
          getCardByPublicId: vi.fn(),
        } as unknown as CardsService,
      });
    });

    it('getProgramJoinInfo throws BusinessSuspendedError (403) when business is suspended', async () => {
      mockProgramsRepo.findBySlug.mockResolvedValue({
        id: 'prog_1',
        businessId,
        status: 'published',
      });
      mockBizRepo.findById.mockResolvedValue(createMockBusiness({ status: 'suspended' }));

      await expect(publicService.getProgramJoinInfo('vip-loyalty')).rejects.toThrow(
        BusinessSuspendedError,
      );
    });

    it('joinProgram throws BusinessSuspendedError (403) when business is suspended', async () => {
      mockProgramsRepo.findBySlug.mockResolvedValue({
        id: 'prog_1',
        businessId,
        status: 'published',
      });
      mockBizRepo.findById.mockResolvedValue(createMockBusiness({ status: 'suspended' }));

      await expect(
        publicService.joinProgram('vip-loyalty', {
          name: 'Ahmed',
          phone: '01012345678',
          marketingConsent: true,
        }),
      ).rejects.toThrow(BusinessSuspendedError);
    });
  });

  describe('Admin Controller Handlers', () => {
    it('adminSuspendBusinessHandler calls service.suspendBusiness and returns 200', async () => {
      const mockService = {
        suspendBusiness: vi.fn().mockResolvedValue(createMockBusiness({ status: 'suspended' })),
      };
      const handler = createAdminSuspendBusinessHandler(mockService as unknown as BusinessService);

      const req = {
        params: { id: businessId },
        user: { id: superadminId },
        body: { reason: 'Violation' },
      } as unknown as Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as Response;
      const next: NextFunction = vi.fn();

      await handler(req, res, next);

      expect(mockService.suspendBusiness).toHaveBeenCalledWith(
        businessId,
        superadminId,
        'Violation',
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        data: expect.objectContaining({ status: 'suspended' }),
      });
    });

    it('adminReactivateBusinessHandler calls service.reactivateBusiness and returns 200', async () => {
      const mockService = {
        reactivateBusiness: vi.fn().mockResolvedValue(createMockBusiness({ status: 'active' })),
      };
      const handler = createAdminReactivateBusinessHandler(
        mockService as unknown as BusinessService,
      );

      const req = {
        params: { id: businessId },
        user: { id: superadminId },
      } as unknown as Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as Response;
      const next: NextFunction = vi.fn();

      await handler(req, res, next);

      expect(mockService.reactivateBusiness).toHaveBeenCalledWith(businessId, superadminId);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        data: expect.objectContaining({ status: 'active' }),
      });
    });
  });
});
