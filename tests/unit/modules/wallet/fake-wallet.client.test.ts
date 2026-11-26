import { describe, it, expect, beforeEach } from 'vitest';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import { NotFoundError, AppError } from '@/platform/errors.js';
import type { WalletClassPayload, WalletObjectPayload } from '@/modules/wallet/types.js';

describe('FakeWalletClient', () => {
  let client: FakeWalletClient;

  beforeEach(() => {
    client = new FakeWalletClient();
  });

  const sampleClass: WalletClassPayload = {
    id: '33880000000222.tany_biz1_prog1',
    issuerName: 'Acme Cafe',
    programName: 'Coffee Rewards',
    hexBackgroundColor: '#3b82f6',
    logoUrl: 'https://example.com/logo.png',
  };

  const sampleObject: WalletObjectPayload = {
    id: '33880000000222.tany_card123',
    classId: '33880000000222.tany_biz1_prog1',
    state: 'ACTIVE',
    barcodeValue: 'card_tok_xyz123',
    barcodeAltText: 'CARD-123',
    customerName: 'Ahmed Ayman',
    loyaltyPoints: {
      balance: 4,
      label: 'Stamps',
    },
    secondaryLoyaltyPoints: {
      balance: 1,
      label: 'Rewards',
    },
  };

  describe('Classes', () => {
    it('creates and retrieves a class', async () => {
      const created = await client.createOrUpdateClass(sampleClass);
      expect(created).toEqual(sampleClass);

      const retrieved = await client.getClass(sampleClass.id);
      expect(retrieved).toEqual(sampleClass);
    });

    it('returns null for nonexistent class', async () => {
      const retrieved = await client.getClass('nonexistent');
      expect(retrieved).toBeNull();
    });

    it('updates class on subsequent createOrUpdateClass call', async () => {
      await client.createOrUpdateClass(sampleClass);
      const updated = await client.createOrUpdateClass({
        ...sampleClass,
        programName: 'VIP Coffee Club',
        hexBackgroundColor: '#000000',
      });

      expect(updated.programName).toBe('VIP Coffee Club');
      const retrieved = await client.getClass(sampleClass.id);
      expect(retrieved?.programName).toBe('VIP Coffee Club');
      expect(retrieved?.hexBackgroundColor).toBe('#000000');
    });
  });

  describe('Objects', () => {
    it('creates and retrieves an object', async () => {
      const created = await client.createOrUpdateObject(sampleObject);
      expect(created).toEqual(sampleObject);

      const retrieved = await client.getObject(sampleObject.id);
      expect(retrieved).toEqual(sampleObject);
    });

    it('returns null for nonexistent object', async () => {
      const retrieved = await client.getObject('nonexistent');
      expect(retrieved).toBeNull();
    });

    it('patches an existing object successfully', async () => {
      await client.createOrUpdateObject(sampleObject);

      const patched = await client.patchObject(sampleObject.id, {
        loyaltyPoints: { balance: 5, label: 'Stamps' },
        state: 'ACTIVE',
      });

      expect(patched.loyaltyPoints.balance).toBe(5);
      expect(patched.secondaryLoyaltyPoints?.balance).toBe(1);

      const retrieved = await client.getObject(sampleObject.id);
      expect(retrieved?.loyaltyPoints.balance).toBe(5);
    });

    it('throws NotFoundError when patching a nonexistent object', async () => {
      await expect(
        client.patchObject('nonexistent', {
          loyaltyPoints: { balance: 5, label: 'Stamps' },
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('Save Link Generation', () => {
    it('generates a formatted save link containing class and object ids', async () => {
      const link = await client.generateSaveLink({
        loyaltyClasses: [sampleClass],
        loyaltyObjects: [sampleObject],
      });

      expect(link).toContain('https://pay.google.com/gp/v/save/fake-jwt-');
      expect(link).toContain(encodeURIComponent(`${sampleClass.id}:${sampleObject.id}`));
    });
  });

  describe('Failure Simulation and Utilities', () => {
    it('throws error when simulateFailure is enabled', async () => {
      client.simulateFailure(true);

      await expect(client.createOrUpdateClass(sampleClass)).rejects.toThrow(AppError);
      await expect(client.getObject(sampleObject.id)).rejects.toThrow(AppError);
      await expect(client.generateSaveLink({})).rejects.toThrow(AppError);
    });

    it('resets state when clear is called', async () => {
      await client.createOrUpdateClass(sampleClass);
      await client.createOrUpdateObject(sampleObject);

      expect(client.getAllClasses()).toHaveLength(1);
      expect(client.getAllObjects()).toHaveLength(1);

      client.clear();

      expect(client.getAllClasses()).toHaveLength(0);
      expect(client.getAllObjects()).toHaveLength(0);
      expect(await client.getClass(sampleClass.id)).toBeNull();
    });
  });
});
