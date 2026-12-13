import { config } from '@/config/env.js';
import type { MessagingFactoryOptions, MessagingProvider } from './types.js';
import { ConsoleMessagingProvider } from './providers/console.js';
import { MemoryMessagingProvider } from './providers/memory.js';
import { WahaMessagingProvider } from './providers/waha.js';
import { OpenWaMessagingProvider } from './providers/openwa.js';
import { WhatsAppCloudApiMessagingProvider } from './providers/cloudapi.js';
import { ManualWaMeMessagingProvider } from './providers/manual.js';

export function createMessagingProvider(options: MessagingFactoryOptions = {}): MessagingProvider {
  const env = options.env ?? config.NODE_ENV;
  const provider = options.provider ?? config.MESSAGING_PROVIDER ?? 'console';

  // In test environment, default to MemoryMessagingProvider unless explicitly requested otherwise
  if (provider === 'memory' || (env === 'test' && !options.provider)) {
    return new MemoryMessagingProvider();
  }

  if (env === 'production' && provider === 'console') {
    throw new Error('Console messaging provider is strictly prohibited in production');
  }

  if (provider === 'waha' || provider === 'baileys') {
    return new WahaMessagingProvider({
      env,
      name: provider,
      baseUrl: options.wahaBaseUrl ?? config.WAHA_BASE_URL,
      apiKey: options.wahaApiKey ?? config.WAHA_API_KEY,
    });
  }

  if (provider === 'openwa') {
    return new OpenWaMessagingProvider({
      env,
      baseUrl: options.openwaBaseUrl ?? config.OPENWA_BASE_URL,
      apiKey: options.openwaApiKey ?? config.OPENWA_API_KEY,
      sessionId: options.openwaSessionId ?? config.OPENWA_SESSION_ID,
    });
  }

  if (provider === 'cloudapi') {
    return new WhatsAppCloudApiMessagingProvider({
      token: options.whatsappCloudApiToken ?? config.WHATSAPP_CLOUD_API_TOKEN,
      phoneNumberId: options.whatsappPhoneNumberId ?? config.WHATSAPP_PHONE_NUMBER_ID,
      apiVersion: options.apiVersion ?? config.WHATSAPP_GRAPH_API_VERSION,
    });
  }

  if (provider === 'manual') {
    return new ManualWaMeMessagingProvider();
  }

  return new ConsoleMessagingProvider();
}

export const messagingProvider = createMessagingProvider();
