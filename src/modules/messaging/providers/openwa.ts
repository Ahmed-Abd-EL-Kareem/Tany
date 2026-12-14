import { randomUUID } from 'node:crypto';
import { logger } from '@/config/logger.js';
import { ForbiddenError } from '@/platform/errors.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export interface OpenWaProviderOptions {
  env?: string;
  baseUrl?: string;
  apiKey?: string;
  sessionId?: string;
  timeoutMs?: number;
}

/**
 * OpenWaMessagingProvider dispatches development WhatsApp messages through a self-hosted
 * rmyndharis/OpenWA REST gateway (`POST /api/sessions/{sessionId}/messages/send-text`).
 * Unofficial WhatsApp automation is strictly prohibited in production to prevent Meta bans.
 */
export class OpenWaMessagingProvider implements MessagingProvider {
  readonly name = 'openwa';
  private baseUrl?: string;
  private apiKey?: string;
  private sessionId: string;
  private timeoutMs: number;

  constructor(options: OpenWaProviderOptions = {}) {
    const currentEnv = options.env ?? process.env.NODE_ENV;
    if (currentEnv === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (OpenWA) is strictly prohibited in production environment to avoid Meta account bans',
      );
    }

    const trimmedBase = options.baseUrl?.trim();
    this.baseUrl = trimmedBase ? trimmedBase.replace(/\/+$/, '') : undefined;
    this.apiKey = options.apiKey?.trim() || undefined;
    this.sessionId = options.sessionId?.trim() || 'default';
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenError(
        'Unofficial WhatsApp automation (OpenWA) is strictly prohibited in production environment',
      );
    }

    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_openwa_${randomUUID()}`;

    if (!this.baseUrl) {
      logger.warn({ provider: this.name }, 'OPENWA_BASE_URL is not configured; cannot send');
      return {
        success: false,
        status: 'failed',
        simulated: false,
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        error: 'OPENWA_BASE_URL is not configured',
      };
    }

    const digits = options.to.replace(/[^\d]/g, '');
    if (!digits) {
      return {
        success: false,
        status: 'failed',
        simulated: false,
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        error: 'Invalid recipient phone number',
      };
    }

    const endpoint = `${this.baseUrl}/api/sessions/${encodeURIComponent(this.sessionId)}/messages/send-text`;

    try {
      const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
      const signal = options.signal
        ? AbortSignal.any([timeoutSignal, options.signal])
        : timeoutSignal;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
        },
        body: JSON.stringify({
          chatId: `${digits}@c.us`,
          text: renderedBody,
        }),
        signal,
      });

      if (!response.ok) {
        const errText = await response.text();
        logger.warn({ status: response.status, to: options.to }, 'OpenWA gateway delivery error');
        return {
          success: false,
          status: 'failed',
          simulated: false,
          messageId,
          provider: this.name,
          recipient: options.to,
          renderedBody,
          error: `OpenWA gateway returned status ${response.status}: ${errText}`,
        };
      }

      const data = (await response.json()) as {
        messageId?: string;
        id?: string;
        timestamp?: number;
      };

      return {
        success: true,
        status: 'sent',
        simulated: false,
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        externalId: data?.messageId ?? data?.id,
      };
    } catch (err) {
      logger.error({ err, to: options.to }, 'Network error communicating with OpenWA gateway');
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
}
