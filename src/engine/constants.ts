import type {
  ChipAvailabilityStatus,
  ChipHalf,
  ChipName,
  PositionId,
  PositionShort,
} from '@/types/fpl';

export const TOTAL_GAMEWEEKS = 38;
export const HALF_1_END_GW = 19;
export const HALF_2_START_GW = 20;

export const SQUAD_SIZE = 15;
export const STARTING_XI_SIZE = 11;
export const BENCH_SIZE = 4;
export const MAX_PLAYERS_PER_CLUB = 3;
export const DEFAULT_BUDGET_TENTHS = 1000; // £100.0m

export const MAX_FREE_TRANSFERS = 5;
export const HIT_COST_PER_TRANSFER = 4;
export const MAX_TRANSFERS_PER_GW = 20;

export const DEFAULT_HORIZON_LENGTH = 5;
export const EXPANDED_HORIZON_LENGTH = 8;

export const POSITION_SHORT: Record<PositionId, PositionShort> = {
  1: 'GKP',
  2: 'DEF',
  3: 'MID',
  4: 'FWD',
};

export const POSITION_IDS: readonly PositionId[] = [1, 2, 3, 4];

export const SQUAD_POSITION_COUNTS: Record<PositionId, number> = {
  1: 2,
  2: 5,
  3: 5,
  4: 3,
};

export const STARTING_FORMATION_LIMITS: Record<
  PositionId,
  { min: number; max: number }
> = {
  1: { min: 1, max: 1 },
  2: { min: 3, max: 5 },
  3: { min: 2, max: 5 },
  4: { min: 1, max: 3 },
};

export const CHIP_NAMES: readonly ChipName[] = [
  'wildcard',
  'freehit',
  'bboost',
  '3xc',
];

export const CHIP_LABELS: Record<ChipName, { short: string; full: string }> = {
  wildcard: { short: 'WC', full: 'Wildcard' },
  freehit: { short: 'FH', full: 'Free Hit' },
  bboost: { short: 'BB', full: 'Bench Boost' },
  '3xc': { short: 'TC', full: 'Triple Captain' },
};

export const CHIP_WINDOWS: Record<
  ChipName,
  Record<ChipHalf, { start: number; end: number }>
> = {
  wildcard: {
    1: { start: 2, end: 19 },
    2: { start: 20, end: 38 },
  },
  freehit: {
    1: { start: 2, end: 19 },
    2: { start: 20, end: 38 },
  },
  bboost: {
    1: { start: 1, end: 19 },
    2: { start: 20, end: 38 },
  },
  '3xc': {
    1: { start: 1, end: 19 },
    2: { start: 20, end: 38 },
  },
};

export function getChipHalf(gw: number): ChipHalf {
  return gw <= HALF_1_END_GW ? 1 : 2;
}

export const FDR_MULTIPLIERS: Record<number, number> = {
  1: 1.25,
  2: 1.12,
  3: 1.0,
  4: 0.85,
  5: 0.72,
};

export function formatMoney(tenths: number): string {
  const abs = Math.abs(tenths);
  const pounds = Math.floor(abs / 10);
  const rem = abs % 10;
  return `${tenths < 0 ? '-' : ''}£${pounds}.${rem}m`;
}

/**
 * Formats internal ChipAvailabilityStatus enum codes into clean human-readable UI strings.
 * Ensures zero raw snake_case enum strings ever render in the UI.
 */
export function formatChipReason(
  status: ChipAvailabilityStatus,
  usedEvent?: number,
  half?: ChipHalf
): string {
  switch (status) {
    case 'active':
      return usedEvent ? `Active in GW${usedEvent}` : 'Active';
    case 'available':
      return half ? `Available (Half ${half})` : 'Available';
    case 'used_history':
      return usedEvent
        ? `Used in GW${usedEvent}`
        : half
          ? `Already used in Half ${half}`
          : 'Already used';
    case 'used_plan':
      return usedEvent ? `Planned in GW${usedEvent}` : 'Planned in another GW';
    case 'consecutive_freehit':
      return usedEvent
        ? `Blocked: Free Hit used in GW${usedEvent}`
        : 'Blocked: Free Hit used in previous GW';
    case 'not_started':
      return 'Available from GW2';
    case 'expired':
      return 'Expired after GW19';
  }
}
