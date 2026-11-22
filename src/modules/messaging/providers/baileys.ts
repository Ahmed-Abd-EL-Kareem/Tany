import { randomUUID } from 'node:crypto';
import { logger } from '@/config/logger.js';
import { ForbiddenError } from '@/platform/errors.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export interface BaileysProviderOptions {
  env?: string;
  baseUrl?: string;
  apiKey?: string;
}

export class BaileysMessagingProvider implements MessagingProvider {
  readonly name = 'baileys';
  private baseUrl?: string;
  private apiKey?: string;

  constructor(options: BaileysProviderOptions = {}) {
    const currentEnv = options.env ?? process.env.NODE_ENV;
    if (currentEnv === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (Baileys/WAHA) is strictly prohibited in production environment to avoid Meta account bans',
      );
    }
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
  }

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (Baileys/WAHA) is strictly prohibited in production environment',
      );
    }

    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_baileys_${randomUUID()}`;

    // If a WAHA endpoint is configured in development, forward the request
    if (this.baseUrl) {
      try {
        const response = await fetch(`${this.baseUrl}/api/sendText`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.apiKey ? { 'X-Api-Key': this.apiKey } : {}),
          },
          body: JSON.stringify({
            chatId: `${options.to.replace(/[^\d]/g, '')}@c.us`,
            text: renderedBody,
            session: 'default',
          }),
        });

        if (!response.ok) {
          const errText = await response.text();
          logger.warn({ errText, to: options.to }, 'WAHA bridge delivery error');
          return {
            success: false,
            messageId,
            provider: this.name,
            recipient: options.to,
            renderedBody,
            error: `WAHA bridge returned status ${response.status}: ${errText}`,
          };
        }

        const data = (await response.json()) as { id?: string };
        return {
          success: true,
          messageId,
          provider: this.name,
          recipient: options.to,
          renderedBody,
          externalId: data?.id,
        };
      } catch (err) {
        logger.error({ err, to: options.to }, 'Network error communicating with WAHA bridge');
        return {
          success: false,
          messageId,
          provider: this.name,
          recipient: options.to,
          renderedBody,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // In dev without a live WAHA server, simulate dev delivery
    logger.info(
      {
        provider: this.name,
        messageId,
        to: options.to,
        renderedBody,
      },
      'BaileysMessagingProvider: dispatched dev message (simulated)',
    );

    return {
      success: true,
      messageId,
      provider: this.name,
      recipient: options.to,
      renderedBody,
      externalId: `sim_${messageId}`,
    };
  }
}
