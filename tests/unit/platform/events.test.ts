import { describe, it, expect, vi } from 'vitest';
import { TypedEventBus } from '@/platform/events.js';

describe('Platform / TypedEventBus', () => {
  it('delivers emitted events to registered subscribers', async () => {
    const bus = new TypedEventBus();
    const handler = vi.fn();

    bus.on('business.registered', handler);

    await bus.emit('business.registered', {
      businessId: 'biz_1',
      ownerId: 'usr_1',
      name: 'Shop 1',
      slug: 'shop-1',
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({
      businessId: 'biz_1',
      ownerId: 'usr_1',
      name: 'Shop 1',
      slug: 'shop-1',
    });
  });

  it('unsubscribes handler via returned unsubscribe function', async () => {
    const bus = new TypedEventBus();
    const handler = vi.fn();

    const unsubscribe = bus.on('business.registered', handler);
    unsubscribe();

    await bus.emit('business.registered', {
      businessId: 'biz_1',
      ownerId: 'usr_1',
      name: 'Shop 1',
      slug: 'shop-1',
    });

    expect(handler).not.toHaveBeenCalled();
  });

  it('unsubscribes handler via off method', async () => {
    const bus = new TypedEventBus();
    const handler = vi.fn();

    bus.on('business.registered', handler);
    bus.off('business.registered', handler);

    await bus.emit('business.registered', {
      businessId: 'biz_1',
      ownerId: 'usr_1',
      name: 'Shop 1',
      slug: 'shop-1',
    });

    expect(handler).not.toHaveBeenCalled();
  });

  it('isolates handler errors so other handlers and the caller proceed uninterrupted', async () => {
    const bus = new TypedEventBus();
    const failingHandler = vi.fn().mockImplementation(() => {
      throw new Error('Handler blew up');
    });
    const succeedingHandler = vi.fn();

    bus.on('business.registered', failingHandler);
    bus.on('business.registered', succeedingHandler);

    await expect(
      bus.emit('business.registered', {
        businessId: 'biz_1',
        ownerId: 'usr_1',
        name: 'Shop 1',
        slug: 'shop-1',
      }),
    ).resolves.not.toThrow();

    expect(failingHandler).toHaveBeenCalledTimes(1);
    expect(succeedingHandler).toHaveBeenCalledTimes(1);
  });

  it('clears all listeners when clear is called', async () => {
    const bus = new TypedEventBus();
    const handler1 = vi.fn();
    const handler2 = vi.fn();

    bus.on('business.registered', handler1);
    bus.on('other.event', handler2);

    bus.clear();

    await bus.emit('business.registered', {
      businessId: 'biz_1',
      ownerId: 'usr_1',
      name: 'Shop 1',
      slug: 'shop-1',
    });
    await bus.emit('other.event', {});

    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).not.toHaveBeenCalled();
  });
});
