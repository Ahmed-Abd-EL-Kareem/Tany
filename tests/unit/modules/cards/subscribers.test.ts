import { describe, it, expect, vi } from 'vitest';
import { registerCardsSubscribers } from '@/modules/cards/subscribers.js';
import { TypedEventBus } from '@/platform/events.js';
import type { CardsService } from '@/modules/cards/service.js';

describe('Cards Subscribers (Step 9.1)', () => {
  it('subscribes to customer.deleted and revokes all customer card tokens', async () => {
    const bus = new TypedEventBus();
    const mockCardsService = {
      revokeCustomerCards: vi.fn().mockResolvedValue(2),
    } as unknown as CardsService;

    const cleanup = registerCardsSubscribers(bus, mockCardsService);

    await bus.emit('customer.deleted', {
      businessId: 'biz_1',
      customerId: 'cst_1',
      cardIds: ['crd_1', 'crd_2'],
      requestId: 'prv_1',
      deletedAt: '2026-11-25T15:00:00.000Z',
    });

    expect(mockCardsService.revokeCustomerCards).toHaveBeenCalledWith('biz_1', 'cst_1');
    cleanup();
  });

  it('does not throw if revokeCustomerCards fails and stops receiving after cleanup', async () => {
    const bus = new TypedEventBus();
    const mockCardsService = {
      revokeCustomerCards: vi.fn().mockRejectedValue(new Error('DB failure')),
    } as unknown as CardsService;

    const cleanup = registerCardsSubscribers(bus, mockCardsService);

    await expect(
      bus.emit('customer.deleted', {
        businessId: 'biz_1',
        customerId: 'cst_1',
        cardIds: ['crd_1'],
        deletedAt: '2026-11-25T15:00:00.000Z',
      }),
    ).resolves.toBeUndefined();

    cleanup();
    (mockCardsService.revokeCustomerCards as ReturnType<typeof vi.fn>).mockClear();

    await bus.emit('customer.deleted', {
      businessId: 'biz_1',
      customerId: 'cst_1',
      cardIds: ['crd_1'],
      deletedAt: '2026-11-25T15:00:00.000Z',
    });

    expect(mockCardsService.revokeCustomerCards).not.toHaveBeenCalled();
  });
});
