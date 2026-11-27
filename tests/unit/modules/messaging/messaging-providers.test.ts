import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  interpolateTemplate,
  ConsoleMessagingProvider,
  MemoryMessagingProvider,
  BaileysMessagingProvider,
  ManualWaMeMessagingProvider,
  WhatsAppCloudApiMessagingProvider,
  createMessagingProvider,
} from '@/modules/messaging/index.js';
import { ForbiddenError } from '@/platform/errors.js';

describe('Messaging Module - Providers & Factory', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    vi.restoreAllMocks();
  });

  describe('Template Interpolation', () => {
    it('substitutes single and multiple variables correctly', () => {
      const template = 'Hello {{name}}, you have {{count}} stamps left!';
      const result = interpolateTemplate(template, { name: 'Karim', count: 3 });
      expect(result).toBe('Hello Karim, you have 3 stamps left!');
    });

    it('handles variables with internal whitespace in brackets', () => {
      const template = 'Welcome {{ name }} to {{ shop_name }}!';
      const result = interpolateTemplate(template, { name: 'Sara', shop_name: 'Café Tany' });
      expect(result).toBe('Welcome Sara to Café Tany!');
    });

    it('safely replaces missing variables with empty string', () => {
      const template = 'Dear {{name}}, your reward is {{reward}}. Code: {{code}}';
      const result = interpolateTemplate(template, { name: 'Omar' });
      expect(result).toBe('Dear Omar, your reward is . Code: ');
    });

    it('returns original string when no placeholders exist', () => {
      const template = 'Fixed message without any placeholders';
      expect(interpolateTemplate(template)).toBe(template);
    });
  });

  describe('ConsoleMessagingProvider', () => {
    let provider: ConsoleMessagingProvider;

    beforeEach(() => {
      provider = new ConsoleMessagingProvider();
    });

    it('sends message and records in internal memory list', async () => {
      const result = await provider.send({
        to: '+201012345678',
        template: 'Test {{code}}',
        vars: { code: '1234' },
      });

      expect(result.success).toBe(true);
      expect(result.provider).toBe('console');
      expect(result.recipient).toBe('+201012345678');
      expect(result.renderedBody).toBe('Test 1234');
      expect(result.messageId).toMatch(/^msg_console_/);
      expect(provider.sentMessages).toHaveLength(1);
    });

    it('clears sent messages on clear()', async () => {
      await provider.send({ to: '+201012345678', template: 'Msg 1' });
      expect(provider.sentMessages).toHaveLength(1);

      provider.clear();
      expect(provider.sentMessages).toHaveLength(0);
    });
  });

  describe('MemoryMessagingProvider', () => {
    let provider: MemoryMessagingProvider;

    beforeEach(() => {
      provider = new MemoryMessagingProvider();
    });

    it('records sent messages accurately', async () => {
      const result = await provider.send({
        to: '+201123456789',
        template: 'Your code is {{otp}}',
        vars: { otp: '9988' },
      });

      expect(result.success).toBe(true);
      expect(result.provider).toBe('memory');
      expect(result.renderedBody).toBe('Your code is 9988');
      expect(provider.sentMessages[0].recipient).toBe('+201123456789');
    });

    it('clears messages on clear()', async () => {
      await provider.send({ to: '+201123456789', template: 'Test' });
      provider.clear();
      expect(provider.sentMessages).toEqual([]);
    });
  });

  describe('BaileysMessagingProvider', () => {
    it('throws ForbiddenError when instantiated with production env option', () => {
      expect(() => {
        new BaileysMessagingProvider({ env: 'production' });
      }).toThrowError(ForbiddenError);
    });

    it('throws ForbiddenError when NODE_ENV is production', () => {
      process.env.NODE_ENV = 'production';
      expect(() => {
        new BaileysMessagingProvider();
      }).toThrowError(/strictly prohibited in production/);
    });

    it('throws ForbiddenError during send() if environment becomes production', async () => {
      const provider = new BaileysMessagingProvider({ env: 'development' });
      process.env.NODE_ENV = 'production';

      await expect(provider.send({ to: '+201012345678', template: 'Hello' })).rejects.toThrowError(
        ForbiddenError,
      );
    });

    it('dispatches simulated dev message when no WAHA baseUrl is configured', async () => {
      const provider = new BaileysMessagingProvider({ env: 'development' });
      const result = await provider.send({
        to: '+201012345678',
        template: 'Hello {{user}}',
        vars: { user: 'Dev' },
      });

      expect(result.success).toBe(true);
      expect(result.provider).toBe('baileys');
      expect(result.externalId).toMatch(/^sim_msg_baileys_/);
    });

    it('forwards message to WAHA endpoint when baseUrl is configured', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'waha_msg_123' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const provider = new BaileysMessagingProvider({
        env: 'development',
        baseUrl: 'http://localhost:3000',
        apiKey: 'secret-key',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Welcome {{name}}',
        vars: { name: 'Customer' },
      });

      expect(result.success).toBe(true);
      expect(result.externalId).toBe('waha_msg_123');
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3000/api/sendText',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'X-Api-Key': 'secret-key' }),
          body: JSON.stringify({
            chatId: '01012345678@c.us',
            text: 'Welcome Customer',
            session: 'default',
          }),
        }),
      );
    });

    it('handles WAHA HTTP error response gracefully', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal session error',
      });
      vi.stubGlobal('fetch', fetchMock);

      const provider = new BaileysMessagingProvider({
        env: 'development',
        baseUrl: 'http://localhost:3000',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Hello',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('WAHA bridge returned status 500');
    });

    it('handles WAHA network exceptions', async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('Connection refused'));
      vi.stubGlobal('fetch', fetchMock);

      const provider = new BaileysMessagingProvider({
        env: 'development',
        baseUrl: 'http://localhost:3000',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Hello',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Connection refused');
    });
  });

  describe('ManualWaMeMessagingProvider', () => {
    let provider: ManualWaMeMessagingProvider;

    beforeEach(() => {
      provider = new ManualWaMeMessagingProvider();
    });

    it('generates a valid wa.me URL with standard 20 prefix for Egyptian numbers', async () => {
      const result = await provider.send({
        to: '01012345678',
        template: 'Hello {{name}}, you have a new stamp!',
        vars: { name: 'Mostafa' },
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('awaiting_manual_action');
      expect(result.provider).toBe('manual');
      expect(result.waMeUrl).toBe(
        'https://wa.me/201012345678?text=Hello%20Mostafa%2C%20you%20have%20a%20new%20stamp!',
      );
    });

    it('preserves already prefixed E.164 numbers', async () => {
      const result = await provider.send({
        to: '+201298765432',
        template: 'شكراً لزيارتك {{shop}}',
        vars: { shop: 'مقهى تاني' },
      });

      expect(result.success).toBe(true);
      expect(result.waMeUrl).toContain('https://wa.me/201298765432?text=');
      // Verify Arabic text encoding
      expect(result.waMeUrl).toContain(encodeURIComponent('شكراً لزيارتك مقهى تاني'));
    });
  });

  describe('WhatsAppCloudApiMessagingProvider', () => {
    it('returns error when credentials are not configured', async () => {
      const provider = new WhatsAppCloudApiMessagingProvider();
      const result = await provider.send({
        to: '01012345678',
        template: 'Test',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('credentials (token or phoneNumberId) are missing');
    });

    it('formats Meta Cloud API request and parses message ID on success', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          messages: [{ id: 'wamid.HBgLMjAxMDEy...' }],
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const provider = new WhatsAppCloudApiMessagingProvider({
        token: 'test-meta-token',
        phoneNumberId: '1234567890',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Your stamp balance is {{balance}}',
        vars: { balance: 7 },
      });

      expect(result.success).toBe(true);
      expect(result.externalId).toBe('wamid.HBgLMjAxMDEy...');
      expect(fetchMock).toHaveBeenCalledWith(
        'https://graph.facebook.com/v21.0/1234567890/messages',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-meta-token',
          }),
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: '201012345678',
            type: 'text',
            text: {
              preview_url: false,
              body: 'Your stamp balance is 7',
            },
          }),
        }),
      );
    });

    it('handles Meta Cloud API error responses', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: { message: 'Invalid recipient' } }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const provider = new WhatsAppCloudApiMessagingProvider({
        token: 'test-token',
        phoneNumberId: '1234567890',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Hello',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Meta API returned HTTP 400');
    });

    it('handles network failure during Cloud API call', async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('Network timeout'));
      vi.stubGlobal('fetch', fetchMock);

      const provider = new WhatsAppCloudApiMessagingProvider({
        token: 'test-token',
        phoneNumberId: '1234567890',
      });

      const result = await provider.send({
        to: '01012345678',
        template: 'Hello',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Network timeout');
    });
  });

  describe('Factory createMessagingProvider', () => {
    it('defaults to memory provider in test environment when provider is unset', () => {
      const provider = createMessagingProvider({ env: 'test' });
      expect(provider.name).toBe('memory');
    });

    it('creates console provider when explicitly requested', () => {
      const provider = createMessagingProvider({ provider: 'console' });
      expect(provider.name).toBe('console');
    });

    it('creates manual wa.me provider when requested', () => {
      const provider = createMessagingProvider({ provider: 'manual' });
      expect(provider.name).toBe('manual');
    });

    it('creates cloudapi provider when requested', () => {
      const provider = createMessagingProvider({
        provider: 'cloudapi',
        whatsappCloudApiToken: 'token',
        whatsappPhoneNumberId: '123',
      });
      expect(provider.name).toBe('cloudapi');
    });

    it('creates baileys provider when requested in development', () => {
      const provider = createMessagingProvider({
        env: 'development',
        provider: 'baileys',
      });
      expect(provider.name).toBe('baileys');
    });
  });
});
