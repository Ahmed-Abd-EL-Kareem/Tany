import { config } from '@/config/env.js';
import type { MessagingFactoryOptions, MessagingProvider } from './types.js';
import { ConsoleMessagingProvider } from './providers/console.js';
import { MemoryMessagingProvider } from './providers/memory.js';
import { BaileysMessagingProvider } from './providers/baileys.js';
import { WhatsAppCloudApiMessagingProvider } from './providers/cloudapi.js';
import { ManualWaMeMessagingProvider } from './providers/manual.js';

export function createMessagingProvider(options: MessagingFactoryOptions = {}): MessagingProvider {
  const env = options.env ?? config.NODE_ENV;
  const provider = options.provider ?? config.MESSAGING_PROVIDER ?? 'console';

  // In test environment, default to MemoryMessagingProvider unless explicitly requested otherwise
  if (provider === 'memory' || (env === 'test' && !options.provider)) {
    return new MemoryMessagingProvider();
  }

  if (provider === 'baileys') {
    return new BaileysMessagingProvider({
      env,
      baseUrl: options.wahaBaseUrl ?? config.WAHA_BASE_URL,
      apiKey: options.wahaApiKey ?? config.WAHA_API_KEY,
    });
  }

  if (provider === 'cloudapi') {
    return new WhatsAppCloudApiMessagingProvider({
      token: options.whatsappCloudApiToken ?? config.WHATSAPP_CLOUD_API_TOKEN,
      phoneNumberId: options.whatsappPhoneNumberId ?? config.WHATSAPP_PHONE_NUMBER_ID,
    });
  }

  if (provider === 'manual') {
    return new ManualWaMeMessagingProvider();
  }

  return new ConsoleMessagingProvider();
}

export const messagingProvider = createMessagingProvider();
