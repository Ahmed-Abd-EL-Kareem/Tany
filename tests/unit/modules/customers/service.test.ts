import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CustomersService } from '@/modules/customers/service.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import type { Customer } from '@/db/schema/customers.js';
import type { CustomersRepository } from '@/modules/customers/repository.js';

describe('CustomersService', () => {
  const mockCustomer1: Customer = {
    id: 'cst_1',
    businessId: 'biz_cafe_1',
    name: 'أحمد محمود',
    phone: '+201012345678',
    notes: 'عميل دائم',
    marketingConsent: true,
    consentAt: new Date('2026-11-19T10:00:00.000Z'),
    consentSource: 'public_join',
    privacyPolicyVersion: null,
    consentTextVersion: null,
    deletedAt: null,
    createdAt: new Date('2026-11-19T09:00:00.000Z'),
    updatedAt: new Date('2026-11-19T09:00:00.000Z'),
  };

  let mockRepo: {
    findByBusinessAndPhone: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    listAllForExport: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    anonymize: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRepo = {
      findByBusinessAndPhone: vi.fn(),
      findById: vi.fn(),
      list: vi.fn(),
      listAllForExport: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      anonymize: vi.fn(),
    };
  });

  describe('listCustomers', () => {
    it('returns paginated customers list and metadata', async () => {
      mockRepo.list.mockResolvedValue({ items: [mockCustomer1], total: 1 });

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      const result = await service.listCustomers('biz_cafe_1', {
        page: 1,
        limit: 20,
        search: 'أحمد',
      });

      expect(result.items).toEqual([mockCustomer1]);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(20);
      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        page: 1,
        limit: 20,
        search: 'أحمد',
      });
    });
  });

  describe('getCustomer', () => {
    it('returns customer when found', async () => {
      mockRepo.findById.mockResolvedValue(mockCustomer1);

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      const result = await service.getCustomer('biz_cafe_1', 'cst_1');
      expect(result).toEqual(mockCustomer1);
      expect(mockRepo.findById).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');
    });

    it('throws NotFoundError when customer is not found or belongs to another tenant', async () => {
      mockRepo.findById.mockResolvedValue(null);

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      await expect(service.getCustomer('biz_cafe_1', 'cst_nonexistent')).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('updateCustomer', () => {
    it('updates customer notes and name successfully', async () => {
      mockRepo.findById.mockResolvedValue(mockCustomer1);

      const updatedCustomer: Customer = {
        ...mockCustomer1,
        name: 'أحمد محمود المعدل',
        notes: 'ملاحظة جديدة',
      };
      mockRepo.update.mockResolvedValue(updatedCustomer);

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      const result = await service.updateCustomer('biz_cafe_1', 'cst_1', {
        name: 'أحمد محمود المعدل',
        notes: 'ملاحظة جديدة',
      });

      expect(result.name).toBe('أحمد محمود المعدل');
      expect(result.notes).toBe('ملاحظة جديدة');
      expect(mockRepo.update).toHaveBeenCalledWith('biz_cafe_1', 'cst_1', {
        name: 'أحمد محمود المعدل',
        notes: 'ملاحظة جديدة',
      });
    });

    it('throws NotFoundError when updating non-existent customer', async () => {
      mockRepo.findById.mockResolvedValue(null);

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      await expect(
        service.updateCustomer('biz_cafe_1', 'cst_1', { notes: 'test' }),
      ).rejects.toThrow(NotFoundError);
      expect(mockRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('exportCustomersCsv', () => {
    it('fetches all customers for tenant and formats as CSV', async () => {
      mockRepo.listAllForExport.mockResolvedValue([mockCustomer1]);

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      const csv = await service.exportCustomersCsv('biz_cafe_1');

      expect(mockRepo.listAllForExport).toHaveBeenCalledWith('biz_cafe_1');
      expect(csv).toContain('ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At');
      expect(csv).toContain('cst_1');
      expect(csv).toContain('أحمد محمود');
    });
  });

  describe('anonymizeCustomer', () => {
    it('anonymizes customer with an irreversible random anon_ phone placeholder', async () => {
      mockRepo.findById.mockResolvedValue(mockCustomer1);
      mockRepo.anonymize.mockImplementation(async (_biz, _id, anonPhone) => ({
        ...mockCustomer1,
        name: 'Deleted Customer',
        phone: anonPhone,
        notes: null,
        marketingConsent: false,
        consentAt: null,
        consentSource: null,
        deletedAt: new Date(),
      }));

      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      const first = await service.anonymizeCustomer('biz_cafe_1', 'cst_1');
      const second = await service.anonymizeCustomer('biz_cafe_1', 'cst_1');

      expect(first.name).toBe('Deleted Customer');
      expect(first.phone).toMatch(/^anon_[0-9a-f]{32}$/);
      expect(second.phone).toMatch(/^anon_[0-9a-f]{32}$/);
      expect(first.phone).not.toBe(second.phone);
      expect(first.deletedAt).toBeInstanceOf(Date);
    });

    it('throws NotFoundError when customer does not exist and ConflictError when already deleted', async () => {
      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      mockRepo.findById.mockResolvedValue(null);
      await expect(service.anonymizeCustomer('biz_cafe_1', 'cst_missing')).rejects.toThrow(
        NotFoundError,
      );

      mockRepo.findById.mockResolvedValue({ ...mockCustomer1, deletedAt: new Date() });
      await expect(service.anonymizeCustomer('biz_cafe_1', 'cst_1')).rejects.toThrow(ConflictError);
    });

    it('rejects deleted customers in getCustomer and updateCustomer', async () => {
      mockRepo.findById.mockResolvedValue({ ...mockCustomer1, deletedAt: new Date() });
      const service = new CustomersService({
        repository: mockRepo as unknown as CustomersRepository,
      });

      await expect(service.getCustomer('biz_cafe_1', 'cst_1')).rejects.toThrow(NotFoundError);
      await expect(service.updateCustomer('biz_cafe_1', 'cst_1', { name: 'New' })).rejects.toThrow(
        NotFoundError,
      );
    });
  });
});
