import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createEmailSender,
  ConsoleEmailSender,
  MemoryEmailSender,
  ResendEmailSender,
} from '@/platform/email.js';

describe('Platform / Email Sender Abstraction', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('createEmailSender factory', () => {
    it('creates ResendEmailSender when resendApiKey is provided', () => {
      const sender = createEmailSender({
        resendApiKey: 're_test_123456789',
        env: 'production',
      });
      expect(sender).toBeInstanceOf(ResendEmailSender);
    });

    it('creates MemoryEmailSender when environment is test and no API key', () => {
      const sender = createEmailSender({
        resendApiKey: '',
        env: 'test',
      });
      expect(sender).toBeInstanceOf(MemoryEmailSender);
    });

    it('creates ConsoleEmailSender when environment is development and no API key', () => {
      const sender = createEmailSender({
        resendApiKey: '',
        env: 'development',
      });
      expect(sender).toBeInstanceOf(ConsoleEmailSender);
    });
  });

  describe('MemoryEmailSender', () => {
    it('stores sent emails in array and clears them on demand', async () => {
      const sender = new MemoryEmailSender();

      await sender.send({
        to: 'customer@example.com',
        subject: 'Welcome to Tany',
        text: 'Your registration is complete',
      });

      expect(sender.sentEmails.length).toBe(1);
      expect(sender.sentEmails[0].to).toBe('customer@example.com');
      expect(sender.sentEmails[0].subject).toBe('Welcome to Tany');
      expect(sender.sentEmails[0].from).toContain('itqan.isroot.in');

      sender.clear();
      expect(sender.sentEmails.length).toBe(0);
    });
  });

  describe('ResendEmailSender', () => {
    it('sends email via Resend v3 REST API with proper authorization header and payload', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'email_resend_123' }),
      });
      global.fetch = mockFetch;

      const sender = new ResendEmailSender({
        apiKey: 're_secret_key_123',
        from: 'Tany <noreply@itqan.isroot.in>',
      });

      await sender.send({
        to: 'merchant@store.eg',
        subject: 'Reset Password',
        text: 'Click here: https://tany.app/reset',
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: {
            Authorization: 'Bearer re_secret_key_123',
            'Content-Type': 'application/json',
          },
        }),
      );

      const requestBody = JSON.parse(mockFetch.mock.calls[0][1].body as string);
      expect(requestBody.from).toBe('Tany <noreply@itqan.isroot.in>');
      expect(requestBody.to).toEqual(['merchant@store.eg']);
      expect(requestBody.subject).toBe('Reset Password');
      expect(requestBody.text).toBe('Click here: https://tany.app/reset');
      expect(requestBody.html).toContain('Click here: https://tany.app/reset');
    });

    it('handles HTTP error responses from Resend gracefully without throwing', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => 'Domain not verified',
      });
      global.fetch = mockFetch;

      const sender = new ResendEmailSender({
        apiKey: 're_invalid_key',
      });

      await expect(
        sender.send({
          to: 'user@example.com',
          subject: 'Test Failure',
          text: 'This should fail gracefully',
        }),
      ).resolves.not.toThrow();
    });

    it('handles network-level fetch rejections gracefully without throwing', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('DNS lookup timeout'));
      global.fetch = mockFetch;

      const sender = new ResendEmailSender({
        apiKey: 're_secret_key',
      });

      await expect(
        sender.send({
          to: 'user@example.com',
          subject: 'Network Failure',
          text: 'Network error test',
        }),
      ).resolves.not.toThrow();
    });
  });

  describe('ConsoleEmailSender', () => {
    it('executes without error', async () => {
      const sender = new ConsoleEmailSender();
      await expect(
        sender.send({
          to: 'console@example.com',
          subject: 'Console log test',
          text: 'Logging preview',
        }),
      ).resolves.not.toThrow();
    });
  });
});
