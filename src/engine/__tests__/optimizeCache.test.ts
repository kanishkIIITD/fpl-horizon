import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearOptimizeSolveCache,
  computeOptimizeCacheKey,
  getOptimizeCacheEntry,
  setOptimizeCacheEntry,
} from '@/lib/optimizeCache';
import type { OptimizerResponse } from '@/types/fpl';

const sampleResponse: OptimizerResponse = {
  mode: 'multi_gw_path',
  status: 'Optimal',
  solveTimeMs: 412,
  poolSize: 48,
  options: [],
};

describe('Optimizer SHA-256 server solve cache', () => {
  beforeEach(() => {
    clearOptimizeSolveCache();
  });

  it('produces identical keys for equivalent normalized requests and hits cache', () => {
    const reqA = {
      mode: 'multi_gw_path' as const,
      horizonLength: 5 as const,
      constraints: {
        lockedPlayerIds: [10, 5],
        excludedPlayerIds: [2],
        minutesOverrides: {},
        riskMode: 'balanced' as const,
        ftRollValue: 1.5,
        horizonDecay: 0.92,
        benchWeights: [0.05, 0.15, 0.05, 0.02] as [number, number, number, number],
        targetGw: 17,
      },
    };
    const reqB = {
      ...reqA,
      constraints: {
        ...reqA.constraints,
        lockedPlayerIds: [5, 10], // order-independent
      },
    };
    const keyA = computeOptimizeCacheKey(reqA, 'sig-v1');
    const keyB = computeOptimizeCacheKey(reqB, 'sig-v1');
    expect(keyA).toBe(keyB);
    expect(keyA).toHaveLength(64); // SHA-256 hex

    expect(getOptimizeCacheEntry(keyA)).toBeNull();
    setOptimizeCacheEntry(keyA, sampleResponse);
    expect(getOptimizeCacheEntry(keyB)).toEqual(sampleResponse);

    // Changing projection signature produces a new cache key
    const keyC = computeOptimizeCacheKey(reqA, 'sig-v2');
    expect(keyC).not.toBe(keyA);
    expect(getOptimizeCacheEntry(keyC)).toBeNull();
  });
});
