export interface MessageSendOptions {
  to: string;
  template: string;
  vars?: Record<string, string | number>;
  channel?: 'whatsapp' | 'sms';
}

export interface MessageSendResult {
  success: boolean;
  messageId: string;
  provider: string;
  recipient: string;
  renderedBody?: string;
  waMeUrl?: string;
  externalId?: string;
  error?: string;
}

export interface MessagingProvider {
  readonly name: string;
  send(options: MessageSendOptions): Promise<MessageSendResult>;
}

export interface MessagingFactoryOptions {
  env?: string;
  provider?: 'console' | 'baileys' | 'cloudapi' | 'manual' | 'memory';
  whatsappCloudApiToken?: string;
  whatsappPhoneNumberId?: string;
  wahaBaseUrl?: string;
  wahaApiKey?: string;
}
