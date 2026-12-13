import { describe, it, expect, vi, afterEach } from 'vitest';
import { WhatsAppCloudApiMessagingProvider } from '@/modules/messaging/providers/cloudapi.js';

describe('WhatsAppCloudApiMessagingProvider (OTP-01, SEC-06)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('dispatches template payload with AbortSignal timeout for WhatsApp Authentication OTPs', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'wamid.auth_123' }] }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new WhatsAppCloudApiMessagingProvider({
      token: 'EAAG_token_test',
      phoneNumberId: '1234567890',
      apiVersion: 'v22.0',
      timeoutMs: 5000,
    });

    const result = await provider.send({
      to: '01012345678',
      template: 'otp',
      vars: { code: '654321' },
      channel: 'whatsapp',
      templateMessage: {
        name: 'tany_otp_auth',
        language: { code: 'ar' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: '654321' }] },
          {
            type: 'button',
            sub_type: 'url',
            index: 0,
            parameters: [{ type: 'text', text: '654321' }],
          },
        ],
      },
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe('sent');
    expect(result.externalId).toBe('wamid.auth_123');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v22.0/1234567890/messages');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const payload = JSON.parse(String(init.body));
    expect(payload).toMatchObject({
      messaging_product: 'whatsapp',
      to: '201012345678',
      type: 'template',
      template: {
        name: 'tany_otp_auth',
        language: { code: 'ar' },
      },
    });
  });

  it('returns failed result when Meta API times out or returns non-OK HTTP status', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException('The operation was aborted', 'TimeoutError'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new WhatsAppCloudApiMessagingProvider({
      token: 'EAAG_token_test',
      phoneNumberId: '1234567890',
      timeoutMs: 100,
    });

    const res = await provider.send({
      to: '+201012345678',
      template: 'otp',
      vars: { code: '112233' },
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('aborted');
  });
});
