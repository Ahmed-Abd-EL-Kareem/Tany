import { describe, it, expect, afterEach, vi } from 'vitest';
import { OpenWaMessagingProvider } from '@/modules/messaging/providers/openwa.js';
import { createMessagingProvider } from '@/modules/messaging/factory.js';
import { ForbiddenError } from '@/platform/errors.js';

describe('OpenWA Messaging Provider & Production Guard', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    vi.restoreAllMocks();
  });

  it('throws ForbiddenError when instantiated with env: production', () => {
    expect(() => {
      new OpenWaMessagingProvider({ env: 'production' });
    }).toThrowError(ForbiddenError);
  });

  it('throws ForbiddenError when NODE_ENV is production', () => {
    process.env.NODE_ENV = 'production';
    expect(() => {
      new OpenWaMessagingProvider();
    }).toThrowError(/strictly prohibited in production/);
  });

  it('throws ForbiddenError during send() if environment becomes production', async () => {
    const provider = new OpenWaMessagingProvider({
      env: 'development',
      baseUrl: 'http://localhost:2785',
    });
    process.env.NODE_ENV = 'production';

    await expect(provider.send({ to: '+201012345678', template: 'Hello' })).rejects.toThrowError(
      ForbiddenError,
    );
  });

  it('fails honestly without faking success when baseUrl is not configured', async () => {
    const provider = new OpenWaMessagingProvider({ env: 'development' });
    const result = await provider.send({
      to: '+201012345678',
      template: 'Hello {{name}}',
      vars: { name: 'Dev' },
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.simulated).toBe(false);
    expect(result.error).toContain('OPENWA_BASE_URL');
  });

  it('fails validation when recipient phone contains no digits', async () => {
    const provider = new OpenWaMessagingProvider({
      env: 'development',
      baseUrl: 'http://localhost:2785',
    });

    const result = await provider.send({
      to: '---',
      template: 'Hello',
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.error).toContain('Invalid recipient phone number');
  });

  it('sends text via OpenWA REST endpoint with X-API-Key and returns messageId', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messageId: '3EB0D5EF1DCD4FB4C9E0E6', timestamp: 1784050369 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const provider = new OpenWaMessagingProvider({
      env: 'development',
      baseUrl: 'http://localhost:2785/',
      apiKey: 'openwa_secret_key',
      sessionId: 'my-session',
    });

    const result = await provider.send({
      to: '+201012345678',
      template: 'Hi {{name}}',
      vars: { name: 'Ahmed' },
    });

    expect(result).toMatchObject({
      success: true,
      status: 'sent',
      simulated: false,
      provider: 'openwa',
      recipient: '+201012345678',
      renderedBody: 'Hi Ahmed',
      externalId: '3EB0D5EF1DCD4FB4C9E0E6',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:2785/api/sessions/my-session/messages/send-text',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'X-API-Key': 'openwa_secret_key',
        }),
        body: JSON.stringify({
          chatId: '201012345678@c.us',
          text: 'Hi Ahmed',
        }),
      }),
    );
  });

  it('returns failed result on non-2xx HTTP status or network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => 'Session disconnected',
      }),
    );

    const provider = new OpenWaMessagingProvider({
      env: 'development',
      baseUrl: 'http://localhost:2785',
    });

    const httpFail = await provider.send({ to: '201012345678', template: 'Test' });
    expect(httpFail.success).toBe(false);
    expect(httpFail.status).toBe('failed');
    expect(httpFail.error).toContain('503');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const netFail = await provider.send({ to: '201012345678', template: 'Test' });
    expect(netFail.success).toBe(false);
    expect(netFail.status).toBe('failed');
    expect(netFail.error).toContain('ECONNREFUSED');
  });

  it('instantiates OpenWaMessagingProvider via createMessagingProvider factory', () => {
    const provider = createMessagingProvider({
      env: 'development',
      provider: 'openwa',
      openwaBaseUrl: 'http://localhost:2785',
      openwaSessionId: 'shop-1',
    });

    expect(provider).toBeInstanceOf(OpenWaMessagingProvider);
    expect(provider.name).toBe('openwa');
  });
});
