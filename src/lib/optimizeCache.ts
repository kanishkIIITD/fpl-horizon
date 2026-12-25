import { createHash } from 'node:crypto';
import type { OptimizerRequest, OptimizerResponse } from '@/types/fpl';

const SOLVE_CACHE_MAX = 200;
const SOLVE_CACHE_TTL_MS = 15 * 60 * 1000;

interface SolveCacheEntry {
  data: OptimizerResponse;
  expiresAt: number;
}

const globalOptCacheHost = globalThis as typeof globalThis & {
  __fplOptSolveCache?: Map<string, SolveCacheEntry>;
};

const solveCache =
  globalOptCacheHost.__fplOptSolveCache ??
  (globalOptCacheHost.__fplOptSolveCache = new Map<string, SolveCacheEntry>());

export function clearOptimizeSolveCache(): void {
  solveCache.clear();
}

export function getOptimizeCacheEntry(key: string): OptimizerResponse | null {
  const entry = solveCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    solveCache.delete(key);
    return null;
  }
  solveCache.delete(key);
  solveCache.set(key, entry);
  return entry.data;
}

export function setOptimizeCacheEntry(key: string, data: OptimizerResponse): void {
  if (solveCache.has(key)) solveCache.delete(key);
  solveCache.set(key, { data, expiresAt: Date.now() + SOLVE_CACHE_TTL_MS });
  while (solveCache.size > SOLVE_CACHE_MAX) {
    const oldestKey = solveCache.keys().next().value;
    if (oldestKey === undefined) break;
    solveCache.delete(oldestKey);
  }
}

export function computeOptimizeCacheKey(
  req: Partial<OptimizerRequest>,
  projectionsSignature: string
): string {
  const eoEntries = req.eoByPlayerId
    ? Object.entries(req.eoByPlayerId)
        .sort(([a], [b]) => Number(a) - Number(b))
        .slice(0, 60)
    : [];
  const normalized = {
    mode: req.mode,
    gw: req.constraints?.targetGw ?? req.baseline?.nextGw,
    allGws: Boolean(req.constraints?.allGws),
    horizon: req.horizonLength === 8 ? 8 : 5,
    squad: req.baseline
      ? [...req.baseline.startingIds, ...req.baseline.benchIds]
      : [],
    captain: req.baseline?.captainId,
    bank: req.overrides?.bankTenths ?? req.baseline?.bankTenths,
    ft: req.overrides?.freeTransfers ?? req.baseline?.freeTransfers,
    sellOverrides: req.overrides?.sellingPriceByPlayerId ?? {},
    priceDeltas: req.overrides?.futurePriceDeltasByPlayerId ?? {},
    usedChips: req.baseline?.usedChips ?? [],
    mutationsByGw: req.mutationsByGw ?? {},
    constraints: {
      locked: [...(req.constraints?.lockedPlayerIds ?? [])].sort((a, b) => a - b),
      excluded: [...(req.constraints?.excludedPlayerIds ?? [])].sort((a, b) => a - b),
      mins: req.constraints?.minutesOverrides ?? {},
      riskMode: req.constraints?.riskMode ?? 'balanced',
      ftRollValue: req.constraints?.ftRollValue ?? 1.5,
      horizonDecay: req.constraints?.horizonDecay ?? 0.92,
      benchWeights: req.constraints?.benchWeights ?? [0.05, 0.15, 0.05, 0.02],
      playingBenchCover: Boolean(req.constraints?.playingBenchCover),
    },
    eoHash: createHash('sha256').update(JSON.stringify(eoEntries)).digest('hex').slice(0, 12),
    projectionsSignature,
  };
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}
