import { randomUUID } from 'node:crypto';
import { logger } from '@/config/logger.js';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export class ConsoleMessagingProvider implements MessagingProvider {
  readonly name = 'console';
  public sentMessages: MessageSendResult[] = [];

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_console_${randomUUID()}`;

    logger.info(
      {
        provider: this.name,
        messageId,
        to: options.to,
        template: options.template,
        vars: options.vars,
        renderedBody,
      },
      'MessagingProvider: message sent via ConsoleMessagingProvider',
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
