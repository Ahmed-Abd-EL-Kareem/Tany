import { describe, it, expect, vi } from 'vitest';
import { registerAuditSubscribers } from '@/modules/audit/subscribers.js';
import { TypedEventBus } from '@/platform/events.js';
import type { AuditService } from '@/modules/audit/service.js';

describe('Audit Subscribers (Step 4.6)', () => {
  it('subscribes to stamp.voided and records an audit log', async () => {
    const bus = new TypedEventBus();
    const mockAudit = {
      record: vi.fn().mockResolvedValue({}),
    } as unknown as AuditService;

    const cleanup = registerAuditSubscribers(bus, mockAudit);

    await bus.emit('stamp.voided', {
      voidTransactionId: 'tx_void_1',
      originalTransactionId: 'tx_orig_1',
      businessId: 'biz_cafe_1',
      branchId: 'brn_1',
      cardId: 'crd_1',
      staffId: 'usr_mgr_1',
      reason: 'Double stamped at checkout',
      reversedStamps: 2,
      reversedRewards: 0,
      cardStamps: 3,
      cardRewardsAvailable: 1,
    });

    expect(mockAudit.record).toHaveBeenCalledWith({
      action: 'stamp.voided',
      target: 'tx_orig_1',
      actorId: 'usr_mgr_1',
      businessId: 'biz_cafe_1',
      metadata: {
        voidTransactionId: 'tx_void_1',
        originalTransactionId: 'tx_orig_1',
        branchId: 'brn_1',
        cardId: 'crd_1',
        reason: 'Double stamped at checkout',
        reversedStamps: 2,
        reversedRewards: 0,
        cardStamps: 3,
        cardRewardsAvailable: 1,
      },
    });

    cleanup();
  });

  it('subscribes to staff.limit_breached and records an audit log', async () => {
    const bus = new TypedEventBus();
    const mockAudit = {
      record: vi.fn().mockResolvedValue({}),
    } as unknown as AuditService;

    const cleanup = registerAuditSubscribers(bus, mockAudit);

    await bus.emit('staff.limit_breached', {
      businessId: 'biz_cafe_1',
      staffId: 'usr_emp_1',
      branchId: 'brn_1',
      cardId: 'crd_1',
      attemptedQty: 2,
      dailyLimit: 50,
      countToday: 50,
    });

    expect(mockAudit.record).toHaveBeenCalledWith({
      action: 'staff.limit_breached',
      target: 'usr_emp_1',
      actorId: 'usr_emp_1',
      businessId: 'biz_cafe_1',
      metadata: {
        staffId: 'usr_emp_1',
        branchId: 'brn_1',
        cardId: 'crd_1',
        attemptedQty: 2,
        dailyLimit: 50,
        countToday: 50,
      },
    });

    cleanup();
  });

  it('stops receiving events after cleanup is called', async () => {
    const bus = new TypedEventBus();
    const mockAudit = {
      record: vi.fn().mockResolvedValue({}),
    } as unknown as AuditService;

    const cleanup = registerAuditSubscribers(bus, mockAudit);
    cleanup();

    await bus.emit('stamp.voided', {
      voidTransactionId: 'tx_void_1',
      originalTransactionId: 'tx_orig_1',
      businessId: 'biz_cafe_1',
      branchId: 'brn_1',
      cardId: 'crd_1',
      staffId: 'usr_mgr_1',
      reason: 'Double stamped at checkout',
      reversedStamps: 2,
      reversedRewards: 0,
      cardStamps: 3,
      cardRewardsAvailable: 1,
    });

    expect(mockAudit.record).not.toHaveBeenCalled();
  });

  it('subscribes to customer.deleted and records a PII-free audit log', async () => {
    const bus = new TypedEventBus();
    const mockAudit = {
      record: vi.fn().mockResolvedValue({}),
    } as unknown as AuditService;

    const cleanup = registerAuditSubscribers(bus, mockAudit);

    await bus.emit('customer.deleted', {
      businessId: 'biz_cafe_1',
      customerId: 'cst_1',
      cardIds: ['crd_1'],
      requestId: 'prv_1',
      actorId: 'usr_owner_1',
      deletedAt: '2026-11-25T15:00:00.000Z',
    });

    expect(mockAudit.record).toHaveBeenCalledWith({
      action: 'customer.deleted',
      target: 'cst_1',
      actorId: 'usr_owner_1',
      businessId: 'biz_cafe_1',
      metadata: {
        cardIds: ['crd_1'],
        requestId: 'prv_1',
        deletedAt: '2026-11-25T15:00:00.000Z',
      },
    });

    cleanup();
  });
});
