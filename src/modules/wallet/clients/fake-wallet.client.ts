import { NotFoundError, AppError } from '@/platform/errors.js';
import type {
  WalletClient,
  WalletClassPayload,
  WalletObjectPayload,
  WalletJwtPayload,
  WalletMessagePayload,
} from '../types.js';

export interface RecordedWalletMessage {
  objectId: string;
  message: WalletMessagePayload;
  sentAt: Date;
}

export class FakeWalletClient implements WalletClient {
  private classes = new Map<string, WalletClassPayload>();
  private objects = new Map<string, WalletObjectPayload>();
  private messages: RecordedWalletMessage[] = [];
  private shouldFail = false;
  private failureError: Error | null = null;

  simulateFailure(shouldFail: boolean, customError?: Error): void {
    this.shouldFail = shouldFail;
    this.failureError =
      customError || new AppError(503, 'WALLET_UNAVAILABLE', 'Simulated wallet service failure');
  }

  private checkFailure(): void {
    if (this.shouldFail) {
      throw (
        this.failureError ||
        new AppError(503, 'WALLET_UNAVAILABLE', 'Simulated wallet service failure')
      );
    }
  }

  async createOrUpdateClass(payload: WalletClassPayload): Promise<WalletClassPayload> {
    this.checkFailure();
    this.classes.set(payload.id, { ...payload });
    return { ...payload };
  }

  async getClass(classId: string): Promise<WalletClassPayload | null> {
    this.checkFailure();
    const found = this.classes.get(classId);
    return found ? { ...found } : null;
  }

  async createOrUpdateObject(payload: WalletObjectPayload): Promise<WalletObjectPayload> {
    this.checkFailure();
    this.objects.set(payload.id, { ...payload });
    return { ...payload };
  }

  async getObject(objectId: string): Promise<WalletObjectPayload | null> {
    this.checkFailure();
    const found = this.objects.get(objectId);
    return found ? { ...found } : null;
  }

  async patchObject(
    objectId: string,
    patch: Partial<WalletObjectPayload>,
  ): Promise<WalletObjectPayload> {
    this.checkFailure();
    const existing = this.objects.get(objectId);
    if (!existing) {
      throw new NotFoundError(`Wallet object with id '${objectId}' not found`);
    }

    const updated: WalletObjectPayload = {
      ...existing,
      ...patch,
      loyaltyPoints: patch.loyaltyPoints ? { ...patch.loyaltyPoints } : existing.loyaltyPoints,
      secondaryLoyaltyPoints: patch.secondaryLoyaltyPoints
        ? { ...patch.secondaryLoyaltyPoints }
        : existing.secondaryLoyaltyPoints,
    };

    this.objects.set(objectId, updated);
    return { ...updated };
  }

  async addMessage(objectId: string, message: WalletMessagePayload): Promise<void> {
    this.checkFailure();
    this.messages.push({
      objectId,
      message: {
        ...message,
        messageType: message.messageType ?? 'TEXT_AND_NOTIFY',
      },
      sentAt: new Date(),
    });
  }

  async generateSaveLink(payload: WalletJwtPayload): Promise<string> {
    this.checkFailure();
    if (payload.loyaltyClasses) {
      for (const cls of payload.loyaltyClasses) {
        this.classes.set(cls.id, { ...cls });
      }
    }
    if (payload.loyaltyObjects) {
      for (const obj of payload.loyaltyObjects) {
        this.objects.set(obj.id, { ...obj });
      }
    }
    const classId = payload.loyaltyClasses?.[0]?.id || 'unknown-class';
    const objectId = payload.loyaltyObjects?.[0]?.id || 'unknown-object';
    return `https://pay.google.com/gp/v/save/fake-jwt-${encodeURIComponent(`${classId}:${objectId}`)}`;
  }

  clear(): void {
    this.classes.clear();
    this.objects.clear();
    this.messages = [];
    this.shouldFail = false;
    this.failureError = null;
  }

  getMessagesForObject(objectId: string): RecordedWalletMessage[] {
    return this.messages
      .filter((m) => m.objectId === objectId)
      .map((m) => ({ ...m, message: { ...m.message } }));
  }

  getAllMessages(): RecordedWalletMessage[] {
    return this.messages.map((m) => ({ ...m, message: { ...m.message } }));
  }

  getAllClasses(): WalletClassPayload[] {
    return Array.from(this.classes.values()).map((c) => ({ ...c }));
  }

  getAllObjects(): WalletObjectPayload[] {
    return Array.from(this.objects.values()).map((o) => ({ ...o }));
  }
}
