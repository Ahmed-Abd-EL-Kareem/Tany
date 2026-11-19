import { describe, it, expect } from 'vitest';
import {
  calculateRewardThreshold,
  type CalculateThresholdInput,
  type ThresholdResult,
} from '@/modules/stamps/threshold.js';

describe('Reward Threshold Logic (Step 4.3)', () => {
  interface TestCase {
    name: string;
    input: CalculateThresholdInput;
    expected: ThresholdResult;
  }

  const testCases: TestCase[] = [
    {
      name: 'Below threshold: 3 + 1 on threshold 5 -> 4 stamps, 0 rewards earned',
      input: { currentStamps: 3, currentRewards: 0, stampsRequired: 5, qtyToAdd: 1 },
      expected: { newStamps: 4, newRewards: 0, rewardsEarned: 0 },
    },
    {
      name: 'Exact threshold: 4 + 1 on threshold 5 -> 0 stamps, 1 reward earned',
      input: { currentStamps: 4, currentRewards: 0, stampsRequired: 5, qtyToAdd: 1 },
      expected: { newStamps: 0, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Exact threshold starting from 0: 0 + 5 on threshold 5 -> 0 stamps, 1 reward earned',
      input: { currentStamps: 0, currentRewards: 0, stampsRequired: 5, qtyToAdd: 5 },
      expected: { newStamps: 0, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Over threshold with default carry-over: 4 + 2 on threshold 5 -> 1 stamp, 1 reward earned',
      input: { currentStamps: 4, currentRewards: 0, stampsRequired: 5, qtyToAdd: 2 },
      expected: { newStamps: 1, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Over threshold with explicit carryOver: true: 3 + 4 on threshold 5 -> 2 stamps, 1 reward earned',
      input: {
        currentStamps: 3,
        currentRewards: 0,
        stampsRequired: 5,
        qtyToAdd: 4,
        carryOver: true,
      },
      expected: { newStamps: 2, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Over threshold with carryOver: false: 4 + 2 on threshold 5 -> 0 stamps, 1 reward earned',
      input: {
        currentStamps: 4,
        currentRewards: 0,
        stampsRequired: 5,
        qtyToAdd: 2,
        carryOver: false,
      },
      expected: { newStamps: 0, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Over threshold with carryOver: false: 3 + 4 on threshold 5 -> 0 stamps, 1 reward earned',
      input: {
        currentStamps: 3,
        currentRewards: 0,
        stampsRequired: 5,
        qtyToAdd: 4,
        carryOver: false,
      },
      expected: { newStamps: 0, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Multi-reward jump exact: 0 + 15 on threshold 5 -> 0 stamps, 3 rewards earned',
      input: { currentStamps: 0, currentRewards: 0, stampsRequired: 5, qtyToAdd: 15 },
      expected: { newStamps: 0, newRewards: 3, rewardsEarned: 3 },
    },
    {
      name: 'Multi-reward jump with carry-over: 3 + 14 on threshold 5 -> 2 stamps, 3 rewards earned',
      input: {
        currentStamps: 3,
        currentRewards: 0,
        stampsRequired: 5,
        qtyToAdd: 14,
        carryOver: true,
      },
      expected: { newStamps: 2, newRewards: 3, rewardsEarned: 3 },
    },
    {
      name: 'Multi-reward jump without carry-over: 3 + 14 on threshold 5 -> 0 stamps, 3 rewards earned',
      input: {
        currentStamps: 3,
        currentRewards: 0,
        stampsRequired: 5,
        qtyToAdd: 14,
        carryOver: false,
      },
      expected: { newStamps: 0, newRewards: 3, rewardsEarned: 3 },
    },
    {
      name: 'Preserves existing rewards: card with 2 rewards earns 1 more -> 3 rewards available',
      input: { currentStamps: 4, currentRewards: 2, stampsRequired: 5, qtyToAdd: 2 },
      expected: { newStamps: 1, newRewards: 3, rewardsEarned: 1 },
    },
    {
      name: 'Small threshold = 2: 0 + 1 -> 1 stamp, 0 rewards',
      input: { currentStamps: 0, currentRewards: 0, stampsRequired: 2, qtyToAdd: 1 },
      expected: { newStamps: 1, newRewards: 0, rewardsEarned: 0 },
    },
    {
      name: 'Small threshold = 2: 1 + 1 -> 0 stamps, 1 reward',
      input: { currentStamps: 1, currentRewards: 0, stampsRequired: 2, qtyToAdd: 1 },
      expected: { newStamps: 0, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Standard coffee shop threshold = 10: 8 + 5 on threshold 10 -> 3 stamps, 1 reward',
      input: { currentStamps: 8, currentRewards: 0, stampsRequired: 10, qtyToAdd: 5 },
      expected: { newStamps: 3, newRewards: 1, rewardsEarned: 1 },
    },
    {
      name: 'Higher threshold = 8 with large qty: 7 + 19 = 26 -> 2 stamps, 3 rewards',
      input: { currentStamps: 7, currentRewards: 1, stampsRequired: 8, qtyToAdd: 19 },
      expected: { newStamps: 2, newRewards: 4, rewardsEarned: 3 },
    },
    {
      name: 'Boundary zero qtyToAdd: 3 + 0 on threshold 5 -> 3 stamps, 0 rewards',
      input: { currentStamps: 3, currentRewards: 1, stampsRequired: 5, qtyToAdd: 0 },
      expected: { newStamps: 3, newRewards: 1, rewardsEarned: 0 },
    },
  ];

  describe('Table-driven threshold calculations', () => {
    testCases.forEach(({ name, input, expected }) => {
      it(name, () => {
        const result = calculateRewardThreshold(input);
        expect(result).toEqual(expected);
      });
    });
  });

  describe('Input validation & boundary defenses', () => {
    it('throws error if stampsRequired <= 0', () => {
      expect(() =>
        calculateRewardThreshold({
          currentStamps: 0,
          currentRewards: 0,
          stampsRequired: 0,
          qtyToAdd: 1,
        }),
      ).toThrow('stampsRequired must be a positive integer');

      expect(() =>
        calculateRewardThreshold({
          currentStamps: 0,
          currentRewards: 0,
          stampsRequired: -5,
          qtyToAdd: 1,
        }),
      ).toThrow('stampsRequired must be a positive integer');
    });

    it('throws error if stampsRequired is not an integer', () => {
      expect(() =>
        calculateRewardThreshold({
          currentStamps: 0,
          currentRewards: 0,
          stampsRequired: 5.5,
          qtyToAdd: 1,
        }),
      ).toThrow('stampsRequired must be a positive integer');
    });

    it('throws error if qtyToAdd is negative', () => {
      expect(() =>
        calculateRewardThreshold({
          currentStamps: 2,
          currentRewards: 0,
          stampsRequired: 5,
          qtyToAdd: -1,
        }),
      ).toThrow('qtyToAdd must be a non-negative integer');
    });

    it('throws error if current balances are negative', () => {
      expect(() =>
        calculateRewardThreshold({
          currentStamps: -1,
          currentRewards: 0,
          stampsRequired: 5,
          qtyToAdd: 1,
        }),
      ).toThrow('currentStamps cannot be negative');

      expect(() =>
        calculateRewardThreshold({
          currentStamps: 0,
          currentRewards: -1,
          stampsRequired: 5,
          qtyToAdd: 1,
        }),
      ).toThrow('currentRewards cannot be negative');
    });
  });
});
