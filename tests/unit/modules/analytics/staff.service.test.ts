import { describe, it, expect, vi } from 'vitest';
import {
  detectStaffAnomalies,
  AnalyticsService,
} from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';
import type { StaffPerformanceMetrics } from '@/modules/analytics/types.js';

describe('Staff Performance Analytics Service Unit Tests', () => {
  describe('detectStaffAnomalies', () => {
    const baseMetrics: StaffPerformanceMetrics = {
      stampTransactions: 10,
      stampsIssued: 15,
      stampsVoided: 0,
      netStamps: 15,
      redemptions: 2,
      voidTransactions: 0,
    };

    it('returns empty anomalies for normal spaced transactions', () => {
      // 5 transactions spread over 50 minutes (10 minutes apart)
      const baseTime = new Date('2026-11-20T10:00:00.000Z').getTime();
      const transactions = Array.from({ length: 5 }, (_, i) => ({
        type: 'stamp',
        qty: 1,
        createdAt: new Date(baseTime + i * 10 * 60 * 1000),
      }));

      const anomalies = detectStaffAnomalies(transactions, baseMetrics);
      expect(anomalies).toHaveLength(0);
    });

    it('detects rapid stamping burst (5+ stamp transactions within 5 minutes)', () => {
      // 5 transactions within 3 minutes
      const baseTime = new Date('2026-11-20T10:00:00.000Z').getTime();
      const transactions = Array.from({ length: 5 }, (_, i) => ({
        type: 'stamp',
        qty: 1,
        createdAt: new Date(baseTime + i * 30 * 1000), // every 30s = 2 mins total
      }));

      const anomalies = detectStaffAnomalies(transactions, baseMetrics);
      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].type).toBe('rapid_stamping');
      expect(anomalies[0].severity).toBe('high');
      expect(anomalies[0].description).toContain('burst of 5+ stamp transactions');
    });

    it('does not trigger rapid stamping when 5 transactions take more than 5 minutes', () => {
      // 5 transactions taking 6 minutes
      const baseTime = new Date('2026-11-20T10:00:00.000Z').getTime();
      const transactions = Array.from({ length: 5 }, (_, i) => ({
        type: 'stamp',
        qty: 1,
        createdAt: new Date(baseTime + i * 90 * 1000), // 4 * 90s = 6 mins
      }));

      const anomalies = detectStaffAnomalies(transactions, baseMetrics);
      expect(anomalies.filter((a) => a.type === 'rapid_stamping')).toHaveLength(0);
    });

    it('detects high void rate (>15% voids with minimum 5 stamp transactions)', () => {
      const highVoidMetrics: StaffPerformanceMetrics = {
        stampTransactions: 10,
        stampsIssued: 15,
        stampsVoided: 3,
        netStamps: 12,
        redemptions: 1,
        voidTransactions: 2, // 2 / 10 = 20% > 15%
      };

      const anomalies = detectStaffAnomalies([], highVoidMetrics);
      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].type).toBe('high_void_rate');
      expect(anomalies[0].severity).toBe('medium');
      expect(anomalies[0].description).toContain('20% of stamp transactions were voided');
    });

    it('does not trigger high void rate when void percentage is acceptable (<=15%)', () => {
      const normalVoidMetrics: StaffPerformanceMetrics = {
        stampTransactions: 20,
        stampsIssued: 30,
        stampsVoided: 2,
        netStamps: 28,
        redemptions: 2,
        voidTransactions: 2, // 2 / 20 = 10% <= 15%
      };

      const anomalies = detectStaffAnomalies([], normalVoidMetrics);
      expect(anomalies.filter((a) => a.type === 'high_void_rate')).toHaveLength(0);
    });

    it('does not trigger high void rate when total stamp transactions < 5 (small sample)', () => {
      const smallSampleMetrics: StaffPerformanceMetrics = {
        stampTransactions: 2,
        stampsIssued: 3,
        stampsVoided: 1,
        netStamps: 2,
        redemptions: 0,
        voidTransactions: 1, // 1 / 2 = 50%, but only 2 stamp transactions
      };

      const anomalies = detectStaffAnomalies([], smallSampleMetrics);
      expect(anomalies).toHaveLength(0);
    });
  });

  describe('getStaffPerformance', () => {
    it('aggregates per-staff performance and applies anomaly detection', async () => {
      const baseTime = new Date('2026-11-20T10:00:00.000Z');
      const mockRepo: Partial<AnalyticsRepository> = {
        getStaffPerformanceData: vi.fn().mockResolvedValue([
          {
            staffId: 'usr_staff_1',
            name: 'Hassan Employee',
            email: 'hassan@cafe.eg',
            role: 'employee',
            branchIds: ['br_main'],
            isActive: true,
            transactions: [
              { type: 'stamp', qty: 2, createdAt: new Date(baseTime.getTime() + 1000) },
              { type: 'stamp', qty: 1, createdAt: new Date(baseTime.getTime() + 2000) },
              { type: 'stamp', qty: 1, createdAt: new Date(baseTime.getTime() + 3000) },
              { type: 'stamp', qty: 2, createdAt: new Date(baseTime.getTime() + 4000) },
              { type: 'stamp', qty: 1, createdAt: new Date(baseTime.getTime() + 5000) }, // 5 within 5s => rapid stamping!
              { type: 'void', qty: 1, createdAt: new Date(baseTime.getTime() + 6000) },
              { type: 'redeem', qty: 3, createdAt: new Date(baseTime.getTime() + 7000) },
            ],
          },
          {
            staffId: 'usr_staff_2',
            name: 'Mona Cashier',
            email: 'mona@cafe.eg',
            role: 'employee',
            branchIds: ['br_main'],
            isActive: true,
            transactions: [], // Inactive staff member
          },
        ]),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      const result = await service.getStaffPerformance({
        businessId: 'biz_1',
        period: '30d',
      });

      expect(result.staff).toHaveLength(2);

      // Staff 1
      const staff1 = result.staff[0];
      expect(staff1.staffId).toBe('usr_staff_1');
      expect(staff1.metrics.stampTransactions).toBe(5);
      expect(staff1.metrics.stampsIssued).toBe(7);
      expect(staff1.metrics.stampsVoided).toBe(1);
      expect(staff1.metrics.netStamps).toBe(6);
      expect(staff1.metrics.redemptions).toBe(3);
      expect(staff1.metrics.voidTransactions).toBe(1);
      expect(staff1.anomalies.some((a) => a.type === 'rapid_stamping')).toBe(true);

      // Staff 2 (zero transactions)
      const staff2 = result.staff[1];
      expect(staff2.staffId).toBe('usr_staff_2');
      expect(staff2.metrics.stampTransactions).toBe(0);
      expect(staff2.metrics.netStamps).toBe(0);
      expect(staff2.anomalies).toHaveLength(0);
    });

    it('forwards branch filtering correctly to the repository', async () => {
      const mockRepo: Partial<AnalyticsRepository> = {
        getStaffPerformanceData: vi.fn().mockResolvedValue([]),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      await service.getStaffPerformance({
        businessId: 'biz_1',
        branchId: 'br_branch_1',
        allowedBranchIds: ['br_branch_1'],
      });

      expect(mockRepo.getStaffPerformanceData).toHaveBeenCalledWith(
        'biz_1',
        expect.anything(),
        ['br_branch_1'],
      );
    });
  });
});
