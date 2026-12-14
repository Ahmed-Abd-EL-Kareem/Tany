export interface WhatsAppTemplateParameter {
  type: 'text' | 'currency' | 'date_time' | 'image' | 'document' | 'video';
  text?: string;
  [key: string]: unknown;
}

export interface WhatsAppTemplateComponent {
  type: 'header' | 'body' | 'button';
  sub_type?: 'quick_reply' | 'url';
  index?: string | number;
  parameters: WhatsAppTemplateParameter[];
}

export interface WhatsAppTemplatePayload {
  name: string;
  language: { code: string };
  components?: WhatsAppTemplateComponent[];
}

export interface MessageSendOptions {
  to: string;
  template: string;
  vars?: Record<string, string | number>;
  channel?: 'whatsapp' | 'sms';
  templateMessage?: WhatsAppTemplatePayload;
  signal?: AbortSignal;
}

export interface MessageSendResult {
  success: boolean;
  messageId: string;
  provider: string;
  recipient: string;
  status?: 'sent' | 'awaiting_manual_action' | 'failed';
  simulated?: boolean;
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
  provider?: 'console' | 'waha' | 'baileys' | 'openwa' | 'cloudapi' | 'manual' | 'memory';
  whatsappCloudApiToken?: string;
  whatsappPhoneNumberId?: string;
  apiVersion?: string;
  wahaBaseUrl?: string;
  wahaApiKey?: string;
  openwaBaseUrl?: string;
  openwaApiKey?: string;
  openwaSessionId?: string;
}
