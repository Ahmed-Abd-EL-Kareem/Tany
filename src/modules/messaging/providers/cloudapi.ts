import { randomUUID } from 'node:crypto';
import { logger } from '@/config/logger.js';
import { config } from '@/config/env.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export interface CloudApiProviderOptions {
  token?: string;
  phoneNumberId?: string;
  apiVersion?: string;
  timeoutMs?: number;
}

export class WhatsAppCloudApiMessagingProvider implements MessagingProvider {
  readonly name = 'cloudapi';
  private token?: string;
  private phoneNumberId?: string;
  private apiVersion: string;
  private timeoutMs: number;

  constructor(options: CloudApiProviderOptions = {}) {
    this.token = options.token;
    this.phoneNumberId = options.phoneNumberId;
    this.apiVersion = options.apiVersion ?? config.WHATSAPP_GRAPH_API_VERSION ?? 'v22.0';
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_cloud_${randomUUID()}`;

    if (!this.token || !this.phoneNumberId) {
      logger.warn(
        { provider: this.name, to: options.to },
        'WhatsApp Cloud API credentials not configured; message could not be sent',
      );
      return {
        success: false,
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        error: 'WhatsApp Cloud API credentials (token or phoneNumberId) are missing',
      };
    }

    let cleanPhone = options.to.replace(/[^\d]/g, '');
    if (cleanPhone.startsWith('01') && cleanPhone.length === 11) {
      cleanPhone = `20${cleanPhone.slice(1)}`;
    }

    try {
      const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
      const requestPayload: Record<string, unknown> = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
      };

      if (options.templateMessage) {
        requestPayload.type = 'template';
        requestPayload.template = options.templateMessage;
      } else {
        requestPayload.type = 'text';
        requestPayload.text = {
          preview_url: false,
          body: renderedBody,
        };
      }

      const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
      const signal = options.signal
        ? AbortSignal.any([timeoutSignal, options.signal])
        : timeoutSignal;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestPayload),
        signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.error(
          { status: response.status, error: errorText, to: options.to },
          'WhatsApp Cloud API delivery failed',
        );
        return {
          success: false,
          status: 'failed',
          messageId,
          provider: this.name,
          recipient: options.to,
          renderedBody,
          error: `Meta API returned HTTP ${response.status}: ${errorText}`,
        };
      }

      const data = (await response.json()) as { messages?: Array<{ id: string }> };
      const externalId = data?.messages?.[0]?.id;

      return {
        success: true,
        status: 'sent',
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        externalId,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error({ err: errMsg, to: options.to }, 'Network error during WhatsApp Cloud API call');
      return {
        success: false,
        messageId,
        provider: this.name,
        recipient: options.to,
        renderedBody,
        error: errMsg,
      };
    }
  }
}
