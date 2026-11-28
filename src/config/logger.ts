import pino, { type Logger, type LoggerOptions } from 'pino';

export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'password',
  'token',
  'secret',
  'card_token',
  'cardToken',
  'phone',
  'email',
  'otpCode',
  'verificationToken',
  'apiKey',
  '*.password',
  '*.token',
  '*.secret',
  '*.card_token',
  '*.cardToken',
  '*.phone',
  '*.email',
  '*.otpCode',
  '*.verificationToken',
  '*.apiKey',
];

export function createLogger(
  env: string = process.env.NODE_ENV ?? 'development',
  options: LoggerOptions = {},
): Logger {
  const isDev = env === 'development';
  const isTest = env === 'test';

  const defaultLevel = isTest ? 'silent' : isDev ? 'debug' : 'info';

  const baseConfig: LoggerOptions = {
    level: options.level ?? defaultLevel,
    redact: {
      paths: REDACTED_PATHS,
      censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...options,
  };

  if (isDev && !isTest) {
    try {
      return pino({
        ...baseConfig,
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        },
      });
    } catch {
      return pino(baseConfig);
    }
  }

  return pino(baseConfig);
}

export const logger = createLogger();
