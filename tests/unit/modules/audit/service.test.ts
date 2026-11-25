import { describe, it, expect, vi } from 'vitest';
import { AuditService } from '@/modules/audit/service.js';
import { registerAuditSubscribers } from '@/modules/audit/subscribers.js';
import type { AuditRepository } from '@/modules/audit/repository.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { TypedEventBus } from '@/platform/events.js';

describe('Audit Module / AuditService', () => {
  const mockTenantContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: ['brn_1'],
  };

  it('records audit entry with actorId and businessId populated from tenant context', async () => {
    const mockRepo = {
      insert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
    } as unknown as AuditRepository;

    const service = new AuditService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
      idGenerator: () => 'aud_123',
    });

    const result = await service.record({
      action: 'staff.created',
      target: 'stf_456',
      metadata: { role: 'employee' },
    });

    expect(result.id).toBe('aud_123');
    expect(result.actorId).toBe('usr_owner_1');
    expect(result.businessId).toBe('biz_cafe_1');
    expect(result.action).toBe('staff.created');
    expect(result.target).toBe('stf_456');
    expect(result.metadata).toEqual({ role: 'employee' });
    expect(mockRepo.insert).toHaveBeenCalledTimes(1);
  });

  it('allows explicit overrides for actorId and businessId', async () => {
    const mockRepo = {
      insert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
    } as unknown as AuditRepository;

    const service = new AuditService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
      idGenerator: () => 'aud_override',
    });

    const result = await service.record({
      action: 'admin.impersonate',
      target: 'biz_cafe_2',
      actorId: 'usr_superadmin',
      businessId: 'biz_cafe_2',
      metadata: { reason: 'Support ticket #1024' },
    });

    expect(result.actorId).toBe('usr_superadmin');
    expect(result.businessId).toBe('biz_cafe_2');
    expect(result.action).toBe('admin.impersonate');
  });

  it('defaults actorId to "system" when called outside tenant context', async () => {
    const mockRepo = {
      insert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
    } as unknown as AuditRepository;

    const service = new AuditService({
      repository: mockRepo,
      getTenantContext: () => null,
      idGenerator: () => 'aud_sys',
    });

    const result = await service.record({
      action: 'system.cron_job',
      target: 'cron_nightly_backup',
    });

    expect(result.actorId).toBe('system');
    expect(result.businessId).toBeNull();
    expect(result.action).toBe('system.cron_job');
  });

  it('preserves explicit actorId: null without falling back to "system"', async () => {
    const mockRepo = {
      insert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
    } as unknown as AuditRepository;

    const service = new AuditService({
      repository: mockRepo,
      getTenantContext: () => null,
      idGenerator: () => 'aud_null_actor',
    });

    const result = await service.record({
      action: 'retention.cleanup_completed',
      target: 'biz_cafe_1',
      actorId: null,
      businessId: 'biz_cafe_1',
    });

    expect(result.actorId).toBeNull();
    expect(result.businessId).toBe('biz_cafe_1');
  });

  describe('registerAuditSubscribers', () => {
    it('records audit log when brand.updated event is emitted', async () => {
      const mockAuditService = {
        record: vi.fn().mockResolvedValue({ id: 'aud_evt' }),
      } as unknown as AuditService;

      // Mock EventBus
      type EventListener = (payload: { businessId: string; version: number }) => Promise<void>;
      const listeners: Record<string, EventListener[]> = {};
      const mockBus = {
        on: vi.fn().mockImplementation((event: string, handler: EventListener) => {
          listeners[event] = listeners[event] || [];
          listeners[event].push(handler);
        }),
        off: vi.fn().mockImplementation((event: string, handler: EventListener) => {
          listeners[event] = (listeners[event] || []).filter((h) => h !== handler);
        }),
      } as unknown as TypedEventBus;

      const unsubscribe = registerAuditSubscribers(mockBus, mockAuditService);

      expect(mockBus.on).toHaveBeenCalledWith('brand.updated', expect.any(Function));

      // Trigger event
      const handler = listeners['brand.updated'][0];
      await handler({ businessId: 'biz_cafe_1', version: 5 });

      expect(mockAuditService.record).toHaveBeenCalledWith({
        action: 'brand.updated',
        target: 'biz_cafe_1',
        businessId: 'biz_cafe_1',
        metadata: { version: 5 },
      });

      // Cleanup
      unsubscribe();
      expect(mockBus.off).toHaveBeenCalledWith('brand.updated', expect.any(Function));
    });
  });
});
