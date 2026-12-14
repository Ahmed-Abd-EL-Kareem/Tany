import { randomUUID } from 'node:crypto';
import { logger } from '@/config/logger.js';
import { ForbiddenError } from '@/platform/errors.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export interface WahaProviderOptions {
  env?: string;
  baseUrl?: string;
  apiKey?: string;
  name?: string;
  timeoutMs?: number;
}

/**
 * WahaMessagingProvider connects to a local/self-hosted WhatsApp HTTP API (WAHA)
 * bridge during development. Unofficial WhatsApp automation is strictly prohibited
 * in production to prevent account bans.
 */
export class WahaMessagingProvider implements MessagingProvider {
  readonly name: string;
  private baseUrl?: string;
  private apiKey?: string;
  private timeoutMs: number;

  constructor(options: WahaProviderOptions = {}) {
    const currentEnv = options.env ?? process.env.NODE_ENV;
    if (currentEnv === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (WAHA/Baileys) is strictly prohibited in production environment to avoid Meta account bans',
      );
    }
    this.name = options.name ?? 'waha';
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (WAHA/Baileys) is strictly prohibited in production environment',
      );
    }

    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_${this.name}_${randomUUID()}`;

    // If a WAHA endpoint is configured in development, forward the request
    if (this.baseUrl) {
      try {
        const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
        const signal = options.signal
          ? AbortSignal.any([timeoutSignal, options.signal])
          : timeoutSignal;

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
          signal,
        });

        if (!response.ok) {
          const errText = await response.text();
          logger.warn({ errText, to: options.to }, 'WAHA bridge delivery error');
          return {
            success: false,
            status: 'failed',
            simulated: false,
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
          status: 'sent',
          simulated: false,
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
          status: 'failed',
          simulated: false,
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
      'WahaMessagingProvider: dispatched dev message (simulated)',
    );

    return {
      success: true,
      status: 'sent',
      simulated: true,
      messageId,
      provider: this.name,
      recipient: options.to,
      renderedBody,
      externalId: `sim_${messageId}`,
    };
  }
}

/** Legacy alias for backwards compatibility */
export class BaileysMessagingProvider extends WahaMessagingProvider {
  constructor(options: WahaProviderOptions = {}) {
    super({ name: 'baileys', ...options });
  }
}
export type BaileysProviderOptions = WahaProviderOptions;
