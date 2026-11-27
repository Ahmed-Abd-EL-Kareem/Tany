import { AppError } from '@/platform/errors.js';
import type {
  WalletClient,
  WalletClassPayload,
  WalletObjectPayload,
  WalletJwtPayload,
  WalletMessagePayload,
} from '../types.js';

/**
 * UnavailableWalletClient soft-disables Google Wallet in production
 * when credentials are not configured or invalid, returning 503 Service Unavailable.
 */
export class UnavailableWalletClient implements WalletClient {
  private unavailableError(): AppError {
    return new AppError(
      503,
      'WALLET_UNAVAILABLE',
      'Google Wallet integration is not configured in this environment',
    );
  }

  async createOrUpdateClass(_payload: WalletClassPayload): Promise<WalletClassPayload> {
    throw this.unavailableError();
  }

  async getClass(_classId: string): Promise<WalletClassPayload | null> {
    throw this.unavailableError();
  }

  async createOrUpdateObject(_payload: WalletObjectPayload): Promise<WalletObjectPayload> {
    throw this.unavailableError();
  }

  async getObject(_objectId: string): Promise<WalletObjectPayload | null> {
    throw this.unavailableError();
  }

  async patchObject(
    _objectId: string,
    _patch: Partial<WalletObjectPayload>,
  ): Promise<WalletObjectPayload> {
    throw this.unavailableError();
  }

  async addMessage(_objectId: string, _message: WalletMessagePayload): Promise<void> {
    throw this.unavailableError();
  }

  async generateSaveLink(_payload: WalletJwtPayload): Promise<string> {
    throw this.unavailableError();
  }
}
