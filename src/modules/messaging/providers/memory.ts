import { randomUUID } from 'node:crypto';
import { interpolateTemplate } from '../template.js';
import type { MessagingProvider, MessageSendOptions, MessageSendResult } from '../types.js';

export class MemoryMessagingProvider implements MessagingProvider {
  readonly name = 'memory';
  public sentMessages: MessageSendResult[] = [];

  async send(options: MessageSendOptions): Promise<MessageSendResult> {
    const renderedBody = interpolateTemplate(options.template, options.vars);
    const messageId = `msg_mem_${randomUUID()}`;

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
