import { randomUUID } from 'node:crypto';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export class ConsoleMessagingProvider implements MessagingProvider {
  readonly name = 'console';
  public sentMessages: MessageSendResult[] = [];

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    if (config.NODE_ENV === 'production') {
      throw new Error('ConsoleMessagingProvider is strictly prohibited in production');
    }

    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_console_${randomUUID()}`;

    const maskedRecipient =
      options.to.length > 5 ? `${options.to.slice(0, 4)}***${options.to.slice(-2)}` : '***';

    logger.info(
      {
        provider: this.name,
        messageId,
        recipient: maskedRecipient,
        template: options.template,
      },
      'MessagingProvider: message logged via ConsoleMessagingProvider (development/test)',
    );

    const result: MessageSendResult = {
      success: true,
      messageId,
      provider: this.name,
      recipient: options.to,
      renderedBody,
    };

    this.sentMessages.push(result);
    return result;
  }

  clear(): void {
    this.sentMessages = [];
  }
}
