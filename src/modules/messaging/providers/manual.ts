import { randomUUID } from 'node:crypto';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export class ManualWaMeMessagingProvider implements MessagingProvider {
  readonly name = 'manual';

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_manual_${randomUUID()}`;

    // Clean recipient phone to pure digits
    let cleanPhone = options.to.replace(/[^\d]/g, '');
    if (cleanPhone.startsWith('01') && cleanPhone.length === 11) {
      cleanPhone = `20${cleanPhone.slice(1)}`;
    }

    const waMeUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(renderedBody)}`;

    return {
      success: true,
      status: 'awaiting_manual_action',
      messageId,
      provider: this.name,
      recipient: options.to,
      renderedBody,
      waMeUrl,
    };
  }
}
