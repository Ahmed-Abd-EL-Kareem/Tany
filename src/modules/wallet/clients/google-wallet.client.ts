import crypto from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import { AppError, NotFoundError } from '@/platform/errors.js';
import { logger } from '@/config/logger.js';
import type { WalletConfig } from '../config.js';
import type {
  WalletClient,
  WalletClassPayload,
  WalletObjectPayload,
  WalletJwtPayload,
  WalletMessagePayload,
} from '../types.js';

const GOOGLE_WALLET_BASE_URL = 'https://walletobjects.googleapis.com/walletobjects/v1';
const GOOGLE_WALLET_SCOPES = ['https://www.googleapis.com/auth/wallet_object.issuer'];

interface GoogleLoyaltyClassResponse {
  id?: string;
  issuerName?: string;
  programName?: string;
  hexBackgroundColor?: string;
  reviewStatus?: string;
  [key: string]: unknown;
}

interface GoogleLoyaltyObjectResponse {
  id?: string;
  classId?: string;
  state?: 'ACTIVE' | 'COMPLETED' | 'EXPIRED' | 'INACTIVE';
  barcode?: {
    value?: string;
    alternateText?: string;
  };
  accountName?: string;
  loyaltyPoints?: {
    balance?: { string?: string };
    label?: string;
  };
  secondaryLoyaltyPoints?: {
    balance?: { string?: string };
    label?: string;
  };
  [key: string]: unknown;
}

export class GoogleWalletClient implements WalletClient {
  private auth: GoogleAuth;
  private config: WalletConfig;
  private timeoutMs: number;

  constructor(config: WalletConfig, customAuth?: GoogleAuth, options: { timeoutMs?: number } = {}) {
    this.config = config;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.auth =
      customAuth ||
      new GoogleAuth({
        credentials: {
          client_email: config.serviceAccountEmail,
          private_key: config.privateKey,
        },
        scopes: GOOGLE_WALLET_SCOPES,
      });
  }

  private async getAccessToken(): Promise<string> {
    try {
      const client = await this.auth.getClient();
      const tokenResponse = await client.getAccessToken();
      if (!tokenResponse.token) {
        throw new AppError(
          500,
          'WALLET_AUTH_ERROR',
          'Failed to obtain Google access token: empty token returned',
        );
      }
      return tokenResponse.token;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error({ err }, 'Google Wallet authentication error');
      throw new AppError(500, 'WALLET_AUTH_ERROR', 'Failed to authenticate with Google Wallet API');
    }
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const token = await this.getAccessToken();
    const url = `${GOOGLE_WALLET_BASE_URL}${endpoint}`;
    const method = options.method || 'GET';
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([timeoutSignal, options.signal])
      : timeoutSignal;

    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal,
      });

      if (!res.ok) {
        const status = res.status;
        const text = await res.text();
        let errorData: { error?: { message?: string; code?: number } } | null = null;
        try {
          errorData = JSON.parse(text);
        } catch {
          // ignore parsing error
        }

        const message = errorData?.error?.message || text || `Google Wallet HTTP ${status}`;

        if (status === 404) {
          throw new NotFoundError(`Google Wallet resource not found: ${endpoint}`);
        }

        throw new AppError(
          status >= 500 ? 502 : 400,
          'GOOGLE_WALLET_API_ERROR',
          `Google Wallet API error (${status}): ${message}`,
          { status, endpoint },
        );
      }

      if (res.status === 204) {
        return null as unknown as T;
      }

      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error({ err, endpoint, method }, 'Google Wallet network or request failure');
      throw new AppError(
        502,
        'GOOGLE_WALLET_UNAVAILABLE',
        'Unable to communicate with Google Wallet API',
      );
    }
  }

  mapClassToGoogle(payload: WalletClassPayload): Record<string, unknown> {
    return {
      id: payload.id,
      issuerName: payload.issuerName,
      programName: payload.programName,
      reviewStatus: payload.reviewStatus || 'UNDER_REVIEW',
      hexBackgroundColor: payload.hexBackgroundColor,
      ...(payload.logoUrl
        ? {
            programLogo: {
              sourceUri: { uri: payload.logoUrl },
              contentDescription: {
                defaultValue: {
                  language: 'en',
                  value: payload.programName,
                },
              },
            },
          }
        : {}),
      ...(payload.homepageUrl
        ? {
            homepageUri: {
              uri: payload.homepageUrl,
              description: payload.issuerName,
            },
          }
        : {}),
    };
  }

  mapObjectToGoogle(payload: WalletObjectPayload): Record<string, unknown> {
    return {
      id: payload.id,
      classId: payload.classId,
      state: payload.state,
      barcode: {
        type: 'QR_CODE',
        value: payload.barcodeValue,
        alternateText: payload.barcodeAltText || payload.barcodeValue,
      },
      accountId: payload.id,
      accountName: payload.customerName || 'Loyalty Card',
      loyaltyPoints: {
        balance: { string: String(payload.loyaltyPoints.balance) },
        label: payload.loyaltyPoints.label,
      },
      ...(payload.secondaryLoyaltyPoints
        ? {
            secondaryLoyaltyPoints: {
              balance: { string: String(payload.secondaryLoyaltyPoints.balance) },
              label: payload.secondaryLoyaltyPoints.label,
            },
          }
        : {}),
    };
  }

  async createOrUpdateClass(payload: WalletClassPayload): Promise<WalletClassPayload> {
    const googleClass = this.mapClassToGoogle(payload);
    try {
      await this.request('/loyaltyClass', {
        method: 'POST',
        body: googleClass,
      });
    } catch (err) {
      // If already exists, update via PUT
      if (
        err instanceof AppError &&
        err.code === 'GOOGLE_WALLET_API_ERROR' &&
        err.statusCode === 400
      ) {
        await this.request(`/loyaltyClass/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          body: googleClass,
        });
      } else {
        throw err;
      }
    }
    return payload;
  }

  async getClass(classId: string): Promise<WalletClassPayload | null> {
    try {
      const data = await this.request<GoogleLoyaltyClassResponse>(
        `/loyaltyClass/${encodeURIComponent(classId)}`,
      );
      return {
        id: String(data.id),
        issuerName: String(data.issuerName || ''),
        programName: String(data.programName || ''),
        hexBackgroundColor: String(data.hexBackgroundColor || '#000000'),
        reviewStatus: (data.reviewStatus as WalletClassPayload['reviewStatus']) || 'UNDER_REVIEW',
      };
    } catch (err) {
      if (err instanceof NotFoundError) {
        return null;
      }
      throw err;
    }
  }

  async createOrUpdateObject(payload: WalletObjectPayload): Promise<WalletObjectPayload> {
    const googleObject = this.mapObjectToGoogle(payload);
    try {
      await this.request('/loyaltyObject', {
        method: 'POST',
        body: googleObject,
      });
    } catch (err) {
      if (
        err instanceof AppError &&
        err.code === 'GOOGLE_WALLET_API_ERROR' &&
        err.statusCode === 400
      ) {
        await this.request(`/loyaltyObject/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          body: googleObject,
        });
      } else {
        throw err;
      }
    }
    return payload;
  }

  async getObject(objectId: string): Promise<WalletObjectPayload | null> {
    try {
      const data = await this.request<GoogleLoyaltyObjectResponse>(
        `/loyaltyObject/${encodeURIComponent(objectId)}`,
      );
      return {
        id: String(data.id),
        classId: String(data.classId),
        state: data.state || 'ACTIVE',
        barcodeValue: data.barcode?.value || '',
        barcodeAltText: data.barcode?.alternateText,
        customerName: data.accountName,
        loyaltyPoints: {
          balance: Number(data.loyaltyPoints?.balance?.string || 0),
          label: data.loyaltyPoints?.label || 'Stamps',
        },
        secondaryLoyaltyPoints: data.secondaryLoyaltyPoints
          ? {
              balance: Number(data.secondaryLoyaltyPoints?.balance?.string || 0),
              label: data.secondaryLoyaltyPoints?.label || 'Rewards',
            }
          : undefined,
      };
    } catch (err) {
      if (err instanceof NotFoundError) {
        return null;
      }
      throw err;
    }
  }

  async patchObject(
    objectId: string,
    patch: Partial<WalletObjectPayload>,
  ): Promise<WalletObjectPayload> {
    const patchBody: Record<string, unknown> = {};

    if (patch.state) {
      patchBody.state = patch.state;
    }
    if (patch.loyaltyPoints) {
      patchBody.loyaltyPoints = {
        balance: { string: String(patch.loyaltyPoints.balance) },
        label: patch.loyaltyPoints.label,
      };
    }
    if (patch.secondaryLoyaltyPoints) {
      patchBody.secondaryLoyaltyPoints = {
        balance: { string: String(patch.secondaryLoyaltyPoints.balance) },
        label: patch.secondaryLoyaltyPoints.label,
      };
    }

    await this.request(`/loyaltyObject/${encodeURIComponent(objectId)}`, {
      method: 'PATCH',
      body: patchBody,
    });

    const refreshed = await this.getObject(objectId);
    if (!refreshed) {
      throw new NotFoundError(`Wallet object with id '${objectId}' not found after patch`);
    }
    return refreshed;
  }

  async addMessage(
    objectId: string,
    message: WalletMessagePayload,
    options?: { signal?: AbortSignal },
  ): Promise<void> {
    await this.request(`/loyaltyObject/${encodeURIComponent(objectId)}/addMessage`, {
      method: 'POST',
      signal: options?.signal,
      body: {
        message: {
          ...(message.id ? { id: message.id } : {}),
          header: message.header,
          body: message.body,
          messageType: message.messageType ?? 'TEXT_AND_NOTIFY',
        },
      },
    });
  }

  async generateSaveLink(payload: WalletJwtPayload): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const googlePayload: Record<string, unknown> = {};

    if (payload.loyaltyClasses && payload.loyaltyClasses.length > 0) {
      googlePayload.loyaltyClasses = payload.loyaltyClasses.map((c) => this.mapClassToGoogle(c));
    }
    if (payload.loyaltyObjects && payload.loyaltyObjects.length > 0) {
      googlePayload.loyaltyObjects = payload.loyaltyObjects.map((o) => this.mapObjectToGoogle(o));
    }

    const claims = {
      iss: this.config.serviceAccountEmail,
      aud: 'google',
      typ: 'savetowallet',
      iat: now,
      payload: googlePayload,
    };

    const jwt = this.signJwt(claims, this.config.privateKey);
    return `https://pay.google.com/gp/v/save/${jwt}`;
  }

  private signJwt(claims: Record<string, unknown>, privateKey: string): string {
    const header = {
      alg: 'RS256',
      typ: 'JWT',
    };

    const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(dataToSign);
    const signature = signer.sign(privateKey, 'base64url');

    return `${dataToSign}.${signature}`;
  }
}
