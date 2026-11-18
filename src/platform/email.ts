import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';

export interface SendEmailOptions {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  from?: string;
}

export interface EmailSender {
  send(options: SendEmailOptions): Promise<void>;
}

/**
 * Development & fallback email sender that outputs message details to logs.
 */
export class ConsoleEmailSender implements EmailSender {
  async send(options: SendEmailOptions): Promise<void> {
    logger.info(
      {
        to: options.to,
        from: options.from ?? config.EMAIL_FROM,
        subject: options.subject,
        textPreview: options.text?.slice(0, 100),
      },
      'Email sent via ConsoleEmailSender',
    );
  }
}

/**
 * In-memory email sender that collects sent messages. Used in tests.
 */
export class MemoryEmailSender implements EmailSender {
  public sentEmails: SendEmailOptions[] = [];

  async send(options: SendEmailOptions): Promise<void> {
    this.sentEmails.push({
      ...options,
      from: options.from ?? config.EMAIL_FROM,
    });
  }

  clear(): void {
    this.sentEmails = [];
  }
}

export interface ResendSenderOptions {
  apiKey: string;
  from?: string;
}

/**
 * Production email sender backed by Resend (https://resend.com)
 */
export class ResendEmailSender implements EmailSender {
  private apiKey: string;
  private from: string;

  constructor(options: ResendSenderOptions) {
    this.apiKey = options.apiKey;
    this.from = options.from ?? config.EMAIL_FROM;
  }

  async send(options: SendEmailOptions): Promise<void> {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from ?? this.from,
          to: [options.to],
          subject: options.subject,
          text: options.text,
          html: options.html ?? (options.text ? `<p>${options.text}</p>` : undefined),
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.error(
          {
            status: response.status,
            error: errorText,
            to: options.to,
          },
          'Failed to send email via Resend API',
        );
      }
    } catch (error) {
      logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
          to: options.to,
        },
        'Network error during Resend email delivery',
      );
    }
  }
}

export interface EmailSenderFactoryOptions {
  env?: string;
  resendApiKey?: string;
  brevoApiKey?: string;
  from?: string;
}

/**
 * Selects and instantiates the appropriate email sender by environment and configuration.
 */
export function createEmailSender(
  options: EmailSenderFactoryOptions = {},
): EmailSender {
  const env = options.env ?? config.NODE_ENV;
  const resendApiKey = options.resendApiKey ?? config.RESEND_API_KEY;
  const from = options.from ?? config.EMAIL_FROM;

  // In test environment, default to MemoryEmailSender to avoid sending live emails
  if (env === 'test' && !options.resendApiKey) {
    return new MemoryEmailSender();
  }

  // Use Resend if API key is provided
  if (resendApiKey && resendApiKey.trim().length > 0) {
    return new ResendEmailSender({ apiKey: resendApiKey, from });
  }

  if (env === 'test') {
    return new MemoryEmailSender();
  }

  return new ConsoleEmailSender();
}

export const emailSender = createEmailSender();
