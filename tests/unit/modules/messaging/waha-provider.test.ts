import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  WahaMessagingProvider,
  BaileysMessagingProvider,
} from '@/modules/messaging/providers/waha.js';
import { ForbiddenError } from '@/platform/errors.js';

describe('WAHA Messaging Provider & Production Guard (TNY-014 - Gate G4.3)', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    vi.restoreAllMocks();
  });

  it('throws ForbiddenError when instantiated with env: production option', () => {
    expect(() => {
      new WahaMessagingProvider({ env: 'production' });
    }).toThrowError(ForbiddenError);
  });

  it('throws ForbiddenError when NODE_ENV is production', () => {
    process.env.NODE_ENV = 'production';
    expect(() => {
      new WahaMessagingProvider();
    }).toThrowError(/strictly prohibited in production/);
  });

  it('throws ForbiddenError during send() if environment becomes production', async () => {
    const provider = new WahaMessagingProvider({ env: 'development' });
    process.env.NODE_ENV = 'production';

    await expect(provider.send({ to: '+201012345678', template: 'Hello' })).rejects.toThrowError(
      ForbiddenError,
    );
  });

  it('dispatches simulated dev message with simulated: true when no baseUrl configured', async () => {
    const provider = new WahaMessagingProvider({ env: 'development' });
    const result = await provider.send({
      to: '+201012345678',
      template: 'Hello {{user}}',
      vars: { user: 'Dev' },
    });

    expect(result.success).toBe(true);
    expect(result.simulated).toBe(true);
    expect(result.provider).toBe('waha');
    expect(result.externalId).toMatch(/^sim_msg_waha_/);
  });

  it('forwards message to WAHA endpoint with simulated: false when baseUrl is configured', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'waha_msg_abc' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const provider = new WahaMessagingProvider({
      env: 'development',
      baseUrl: 'http://localhost:3000',
      apiKey: 'test_key',
    });

    const result = await provider.send({
      to: '01012345678',
      template: 'Hi {{name}}',
      vars: { name: 'Customer' },
    });

    expect(result.success).toBe(true);
    expect(result.simulated).toBe(false);
    expect(result.externalId).toBe('waha_msg_abc');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/sendText',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Api-Key': 'test_key' }),
      }),
    );
  });

  it('maintains backwards-compatible alias BaileysMessagingProvider', () => {
    expect(new BaileysMessagingProvider()).toBeInstanceOf(WahaMessagingProvider);
  });
});
