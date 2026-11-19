export interface CalculateThresholdInput {
  currentStamps: number;
  currentRewards: number;
  stampsRequired: number;
  qtyToAdd: number;
  carryOver?: boolean;
}

export interface ThresholdResult {
  newStamps: number;
  newRewards: number;
  rewardsEarned: number;
}

/**
 * Pure calculation function for reward threshold evaluation.
 *
 * Computes the updated stamps balance, rewards available, and rewards earned
 * when adding stamps to a loyalty card. Supports multiple rewards when qty
 * spans multiple thresholds, and configurable carry-over of excess stamps.
 */
export function calculateRewardThreshold(input: CalculateThresholdInput): ThresholdResult {
  const { currentStamps, currentRewards, stampsRequired, qtyToAdd, carryOver = true } = input;

  if (!Number.isInteger(stampsRequired) || stampsRequired <= 0) {
    throw new Error('stampsRequired must be a positive integer');
  }
  if (!Number.isInteger(qtyToAdd) || qtyToAdd < 0) {
    throw new Error('qtyToAdd must be a non-negative integer');
  }
  if (currentStamps < 0) {
    throw new Error('currentStamps cannot be negative');
  }
  if (currentRewards < 0) {
    throw new Error('currentRewards cannot be negative');
  }

  const totalStamps = currentStamps + qtyToAdd;
  const rewardsEarned = Math.floor(totalStamps / stampsRequired);
  const newRewards = currentRewards + rewardsEarned;

  let newStamps: number;
  if (rewardsEarned > 0) {
    newStamps = carryOver ? totalStamps % stampsRequired : 0;
  } else {
    newStamps = totalStamps;
  }

  return {
    newStamps,
    newRewards,
    rewardsEarned,
  };
}
