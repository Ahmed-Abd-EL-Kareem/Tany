import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CardsService } from '@/modules/cards/service.js';
import { hashCardToken } from '@/modules/cards/tokens.js';
import { NotFoundError } from '@/platform/errors.js';
import type { Card } from '@/db/schema/cards.js';
import type { CardsRepository } from '@/modules/cards/repository.js';
import { TypedEventBus } from '@/platform/events.js';

describe('CardsService', () => {
  const mockCard: Card = {
    id: 'crd_uuid_1',
    businessId: 'biz_cafe_1',
    programId: 'prg_1',
    customerId: 'cust_1',
    publicId: 'crd_0123456789abcdef0123456789abcdef0123',
    cardTokenHash: hashCardToken('tok_111122223333444455556666777788889999aaaabbbbcccc'),
    stamps: 3,
    rewardsAvailable: 0,
    lastVisitAt: null,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  let mockRepo: {
    findByProgramAndCustomer: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findByPublicId: ReturnType<typeof vi.fn>;
    findByTokenHash: ReturnType<typeof vi.fn>;
    updateTokenHash: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };

  let eventBus: TypedEventBus;

  beforeEach(() => {
    mockRepo = {
      findByProgramAndCustomer: vi.fn(),
      findById: vi.fn(),
      findByPublicId: vi.fn(),
      findByTokenHash: vi.fn(),
      updateTokenHash: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    };
    eventBus = new TypedEventBus();
  });

  describe('issueOrGetCard', () => {
    it('returns existing card without plainToken and does not re-emit event if card already exists', async () => {
      mockRepo.findByProgramAndCustomer.mockResolvedValue(mockCard);
      const emitSpy = vi.spyOn(eventBus, 'emit');

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
        eventBus,
      });

      const result = await service.issueOrGetCard({
        businessId: 'biz_cafe_1',
        programId: 'prg_1',
        customerId: 'cust_1',
      });

      expect(result.card).toEqual(mockCard);
      expect(result.isNew).toBe(false);
      expect(result.plainToken).toBeNull();
      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('creates a new card with cryptographic publicId and cardToken, emits card.created event', async () => {
      mockRepo.findByProgramAndCustomer.mockResolvedValue(null);

      const generatedCard: Card = {
        ...mockCard,
        id: 'new_uuid_123',
        publicId: 'crd_generated_public_id',
        cardTokenHash: hashCardToken('tok_generated_token_123'),
        stamps: 0,
      };
      mockRepo.create.mockResolvedValue(generatedCard);

      const emitSpy = vi.spyOn(eventBus, 'emit');

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
        idGenerator: () => 'new_uuid_123',
        publicIdGenerator: () => 'crd_generated_public_id',
        tokenGenerator: () => 'tok_generated_token_123',
        eventBus,
      });

      const result = await service.issueOrGetCard({
        businessId: 'biz_cafe_1',
        programId: 'prg_1',
        customerId: 'cust_1',
      });

      expect(result.isNew).toBe(true);
      expect(result.plainToken).toBe('tok_generated_token_123');
      expect(result.card.id).toBe('new_uuid_123');
      expect(mockRepo.create).toHaveBeenCalledWith({
        id: 'new_uuid_123',
        businessId: 'biz_cafe_1',
        programId: 'prg_1',
        customerId: 'cust_1',
        publicId: 'crd_generated_public_id',
        cardTokenHash: hashCardToken('tok_generated_token_123'),
        stamps: 0,
        rewardsAvailable: 0,
      });
      expect(emitSpy).toHaveBeenCalledWith('card.created', {
        businessId: 'biz_cafe_1',
        programId: 'prg_1',
        customerId: 'cust_1',
        cardId: 'new_uuid_123',
        publicId: 'crd_generated_public_id',
      });
    });
  });

  describe('getCardByPublicId', () => {
    it('returns card when found by public ID', async () => {
      mockRepo.findByPublicId.mockResolvedValue(mockCard);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      const result = await service.getCardByPublicId(mockCard.publicId);
      expect(result).toEqual(mockCard);
      expect(mockRepo.findByPublicId).toHaveBeenCalledWith(mockCard.publicId);
    });

    it('returns null when card not found', async () => {
      mockRepo.findByPublicId.mockResolvedValue(null);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      const result = await service.getCardByPublicId('crd_non_existent');
      expect(result).toBeNull();
    });
  });

  describe('getCardByToken', () => {
    const plainToken = 'tok_111122223333444455556666777788889999aaaabbbbcccc';

    it('returns null when plainToken is empty or invalid type', async () => {
      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      expect(await service.getCardByToken('biz_cafe_1', '')).toBeNull();
      expect(await service.getCardByToken('biz_cafe_1', null as unknown as string)).toBeNull();
      expect(mockRepo.findByTokenHash).not.toHaveBeenCalled();
    });

    it('returns null when token hash is not found in database', async () => {
      mockRepo.findByTokenHash.mockResolvedValue(null);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      const result = await service.getCardByToken('biz_cafe_1', plainToken);
      expect(result).toBeNull();
      expect(mockRepo.findByTokenHash).toHaveBeenCalledWith(hashCardToken(plainToken));
    });

    it('enforces tenant isolation and returns null if card belongs to different business', async () => {
      mockRepo.findByTokenHash.mockResolvedValue({
        ...mockCard,
        businessId: 'biz_other_tenant',
      });

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      const result = await service.getCardByToken('biz_cafe_1', plainToken);
      expect(result).toBeNull();
    });

    it('returns card when token hash matches and businessId matches', async () => {
      mockRepo.findByTokenHash.mockResolvedValue(mockCard);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      const result = await service.getCardByToken('biz_cafe_1', plainToken);
      expect(result).toEqual(mockCard);
    });
  });

  describe('rotateCardToken', () => {
    it('throws NotFoundError if card does not exist', async () => {
      mockRepo.findById.mockResolvedValue(null);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      await expect(service.rotateCardToken('biz_cafe_1', 'crd_uuid_1')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('enforces tenant boundary and throws NotFoundError if card belongs to different business', async () => {
      mockRepo.findById.mockResolvedValue({
        ...mockCard,
        businessId: 'biz_foreign_tenant',
      });

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
      });

      await expect(service.rotateCardToken('biz_cafe_1', 'crd_uuid_1')).rejects.toThrow(
        NotFoundError,
      );
      expect(mockRepo.updateTokenHash).not.toHaveBeenCalled();
    });

    it('generates new token, updates hash in DB, and returns updated card with new plainToken', async () => {
      mockRepo.findById.mockResolvedValue(mockCard);

      const newPlainToken = 'tok_new_rotated_token_9999';
      const newHash = hashCardToken(newPlainToken);
      const updatedCard: Card = {
        ...mockCard,
        cardTokenHash: newHash,
      };

      mockRepo.updateTokenHash.mockResolvedValue(updatedCard);

      const service = new CardsService({
        repository: mockRepo as unknown as CardsRepository,
        tokenGenerator: () => newPlainToken,
      });

      const result = await service.rotateCardToken('biz_cafe_1', 'crd_uuid_1');

      expect(result.newPlainToken).toBe(newPlainToken);
      expect(result.card.cardTokenHash).toBe(newHash);
      expect(mockRepo.updateTokenHash).toHaveBeenCalledWith('crd_uuid_1', newHash);
    });
  });
});
