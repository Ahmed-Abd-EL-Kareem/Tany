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

export class EmailDeliveryError extends Error {
  public readonly provider: string;
  public readonly statusCode?: number;

  constructor(message: string, provider: string, statusCode?: number) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

/**
 * Development & fallback email sender that outputs message details to logs.
 */
export class ConsoleEmailSender implements EmailSender {
  async send(options: SendEmailOptions): Promise<void> {
    if (config.NODE_ENV === 'production') {
      throw new EmailDeliveryError('ConsoleEmailSender cannot be used in production', 'console');
    }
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
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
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
    } catch (error) {
      logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
          to: options.to,
        },
        'Network error during Resend email delivery',
      );
      throw new EmailDeliveryError(
        error instanceof Error ? error.message : 'Network error during Resend email delivery',
        'resend',
      );
    }

    if (!response.ok) {
      logger.error(
        {
          status: response.status,
          to: options.to,
        },
        'Failed to send email via Resend API',
      );
      throw new EmailDeliveryError(
        `Resend API returned non-2xx status code (${response.status})`,
        'resend',
        response.status,
      );
    }
  }
}

export interface BrevoSenderOptions {
  apiKey: string;
  from?: string;
}

/**
 * Production email sender backed by Brevo (https://brevo.com)
 */
export class BrevoEmailSender implements EmailSender {
  private apiKey: string;
  private from: string;

  constructor(options: BrevoSenderOptions) {
    this.apiKey = options.apiKey;
    this.from = options.from ?? config.EMAIL_FROM;
  }

  async send(options: SendEmailOptions): Promise<void> {
    let response: Response;
    try {
      const fromStr = options.from ?? this.from;
      const match = fromStr.match(/^(?:([^<]+)\s*<)?([^>]+)>?$/);
      const senderName = match?.[1]?.trim() || 'Tany';
      const senderEmail = match?.[2]?.trim() || fromStr;

      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: options.to }],
          subject: options.subject,
          textContent: options.text,
          htmlContent: options.html ?? (options.text ? `<p>${options.text}</p>` : undefined),
        }),
      });
    } catch (error) {
      logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
          to: options.to,
        },
        'Network error during Brevo email delivery',
      );
      throw new EmailDeliveryError(
        error instanceof Error ? error.message : 'Network error during Brevo email delivery',
        'brevo',
      );
    }

    if (!response.ok) {
      logger.error(
        {
          status: response.status,
          to: options.to,
        },
        'Failed to send email via Brevo API',
      );
      throw new EmailDeliveryError(
        `Brevo API returned non-2xx status code (${response.status})`,
        'brevo',
        response.status,
      );
    }
  }
}

export interface EmailSenderFactoryOptions {
  env?: string;
  provider?: 'resend' | 'brevo' | 'console';
  resendApiKey?: string;
  brevoApiKey?: string;
  from?: string;
}

/**
 * Selects and instantiates the appropriate email sender by environment and configuration.
 */
export function createEmailSender(options: EmailSenderFactoryOptions = {}): EmailSender {
  const env = options.env ?? config.NODE_ENV;
  const provider = options.provider ?? config.EMAIL_PROVIDER ?? 'resend';
  const resendApiKey =
    options.resendApiKey !== undefined ? options.resendApiKey : config.RESEND_API_KEY;
  const brevoApiKey =
    options.brevoApiKey !== undefined
      ? options.brevoApiKey
      : (config.BREVO_API_KEY ?? config.BREVO_SMTP_KEY);
  const from = options.from ?? config.EMAIL_FROM;

  // In test environment, default to MemoryEmailSender to avoid sending live emails
  if (env === 'test' && !options.resendApiKey && !options.brevoApiKey) {
    return new MemoryEmailSender();
  }

  // If explicitly configured for Brevo
  if (provider === 'brevo') {
    if (brevoApiKey && brevoApiKey.trim().length > 0) {
      return new BrevoEmailSender({ apiKey: brevoApiKey, from });
    }
    if (env === 'production') {
      throw new Error('Production email configuration missing Brevo API key');
    }
  }

  // If provider is resend (or default) and API key is provided
  if (provider === 'resend') {
    if (resendApiKey && resendApiKey.trim().length > 0) {
      return new ResendEmailSender({ apiKey: resendApiKey, from });
    }
    if (env === 'production') {
      throw new Error('Production email configuration missing Resend API key');
    }
  }

  if (env === 'production') {
    throw new Error(
      `Production email provider "${provider}" is not permitted without valid credentials`,
    );
  }

  if (env === 'test') {
    return new MemoryEmailSender();
  }

  return new ConsoleEmailSender();
}

export const emailSender = createEmailSender();
