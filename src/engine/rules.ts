import {
  CHIP_LABELS,
  CHIP_NAMES,
  CHIP_WINDOWS,
  getChipHalf,
  HIT_COST_PER_TRANSFER,
  MAX_FREE_TRANSFERS,
  MAX_PLAYERS_PER_CLUB,
  SQUAD_POSITION_COUNTS,
  SQUAD_SIZE,
  STARTING_FORMATION_LIMITS,
  STARTING_XI_SIZE,
  POSITION_SHORT,
} from '@/engine/constants';
import type {
  ChipAvailability,
  ChipName,
  FplElement,
  FplFixture,
  FplTeam,
  PlayerFixturePill,
  PositionId,
  UsedChipRecord,
  ValidationError,
} from '@/types/fpl';

/**
 * FPL Selling Price rule (integer tenths of £1m):
 * Half of any profit rounded down; full loss on price drops.
 */
export function calculateSellingPrice(
  purchasePriceTenths: number,
  currentPriceTenths: number
): number {
  if (currentPriceTenths > purchasePriceTenths) {
    return (
      purchasePriceTenths +
      Math.floor((currentPriceTenths - purchasePriceTenths) / 2)
    );
  }
  return currentPriceTenths;
}

/**
 * Hit cost in points (positive integer: 0, 4, 8, ...).
 * Wildcard and Free Hit incur 0 hit cost.
 */
export function calculateHitCost(
  transfersCount: number,
  currentFreeTransfers: number,
  activeChip: ChipName | null
): number {
  if (activeChip === 'wildcard' || activeChip === 'freehit') {
    return 0;
  }
  return Math.max(0, transfersCount - currentFreeTransfers) * HIT_COST_PER_TRANSFER;
}

/**
 * Next Gameweek's available Free Transfers.
 * Standard GW: min(5, max(0, currentFT - transfersCount) + 1)
 * Wildcard / Free Hit: retain exact saved FT count (no deduction, no +1 gain).
 */
export function calculateNextFreeTransfers(
  currentFreeTransfers: number,
  transfersCount: number,
  activeChip: ChipName | null
): number {
  if (activeChip === 'wildcard' || activeChip === 'freehit') {
    return Math.min(MAX_FREE_TRANSFERS, Math.max(0, currentFreeTransfers));
  }
  return Math.min(
    MAX_FREE_TRANSFERS,
    Math.max(0, currentFreeTransfers - transfersCount) + 1
  );
}

/**
 * 2026/27 Two-Set Chip Availability for a given Gameweek.
 * - Half 1: GW 1-19 (WC & FH valid 2-19; BB & TC valid 1-19)
 * - Half 2: GW 20-38 (all 4 refresh at GW 20)
 * - Free Hit cannot be played in consecutive GWs (including GW19 -> GW20).
 */
export function getChipAvailabilityMap(
  gw: number,
  usedChips: UsedChipRecord[],
  plannedChipsByGw: Record<number, ChipName | null | undefined>,
  activeChipInGw: ChipName | null,
  lastFreeHitEvent: number | null
): Record<ChipName, ChipAvailability> {
  const half = getChipHalf(gw);

  // Determine whether a Free Hit occurred in gw - 1 from any source
  const fhPlayedPrevGw =
    lastFreeHitEvent === gw - 1 ||
    usedChips.some((c) => c.name === 'freehit' && c.event === gw - 1) ||
    plannedChipsByGw[gw - 1] === 'freehit';

  const result = {} as Record<ChipName, ChipAvailability>;

  for (const chip of CHIP_NAMES) {
    const window = CHIP_WINDOWS[chip][half];
    const base: Omit<ChipAvailability, 'available' | 'status' | 'usedEvent'> = {
      chip,
      half,
      label: CHIP_LABELS[chip].full,
    };

    if (gw < window.start) {
      result[chip] = {
        ...base,
        available: false,
        status: 'not_started',
      };
      continue;
    }

    if (gw > window.end) {
      result[chip] = {
        ...base,
        available: false,
        status: 'expired',
      };
      continue;
    }

    if (activeChipInGw === chip) {
      result[chip] = {
        ...base,
        available: true,
        status: 'active',
        usedEvent: gw,
      };
      continue;
    }

    // Check consecutive Free Hit rule (takes priority, crosses GW19 -> GW20 boundary)
    if (chip === 'freehit' && fhPlayedPrevGw) {
      result[chip] = {
        ...base,
        available: false,
        status: 'consecutive_freehit',
        usedEvent: gw - 1,
      };
      continue;
    }

    // Check API history in the same half
    const historyMatch = usedChips.find(
      (c) => c.name === chip && c.event >= window.start && c.event <= window.end
    );
    if (historyMatch) {
      result[chip] = {
        ...base,
        available: false,
        status: 'used_history',
        usedEvent: historyMatch.event,
      };
      continue;
    }

    // Check planned chip in another GW of the same half
    let plannedEvent: number | undefined;
    for (const [evStr, plannedChip] of Object.entries(plannedChipsByGw)) {
      const ev = Number(evStr);
      if (
        ev !== gw &&
        plannedChip === chip &&
        ev >= window.start &&
        ev <= window.end
      ) {
        plannedEvent = ev;
        break;
      }
    }

    if (plannedEvent !== undefined) {
      result[chip] = {
        ...base,
        available: false,
        status: 'used_plan',
        usedEvent: plannedEvent,
      };
      continue;
    }

    result[chip] = {
      ...base,
      available: true,
      status: 'available',
    };
  }

  return result;
}

export function validateSquadComposition(
  squadIds: number[],
  elements: Map<number, FplElement>
): ValidationError[] {
  const errors: ValidationError[] = [];
  if (squadIds.length !== SQUAD_SIZE) {
    errors.push({
      code: 'invalid_squad_size',
      message: `Squad has ${squadIds.length} players (must be ${SQUAD_SIZE}).`,
    });
    return errors;
  }

  const unique = new Set(squadIds);
  if (unique.size !== SQUAD_SIZE) {
    errors.push({
      code: 'invalid_squad_size',
      message: 'Squad contains duplicate players.',
    });
  }

  const counts: Record<PositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const id of squadIds) {
    const el = elements.get(id);
    if (!el) {
      errors.push({
        code: 'invalid_squad_size',
        message: `Unknown player ID ${id} in squad.`,
      });
      continue;
    }
    counts[el.element_type] += 1;
  }

  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    if (counts[pos] !== SQUAD_POSITION_COUNTS[pos]) {
      errors.push({
        code: 'invalid_squad_size',
        message: `Invalid ${POSITION_SHORT[pos]} count: ${counts[pos]} (must be ${SQUAD_POSITION_COUNTS[pos]}).`,
      });
    }
  }

  return errors;
}

export function validateClubLimit(
  squadIds: number[],
  elements: Map<number, FplElement>,
  teamsById?: Map<number, FplTeam>
): ValidationError[] {
  const counts = new Map<number, number>();
  for (const id of squadIds) {
    const el = elements.get(id);
    if (!el) continue;
    counts.set(el.team, (counts.get(el.team) ?? 0) + 1);
  }

  const errors: ValidationError[] = [];
  for (const [teamId, count] of counts.entries()) {
    if (count > MAX_PLAYERS_PER_CLUB) {
      const teamLabel = teamsById?.get(teamId)?.name ?? `Club #${teamId}`;
      errors.push({
        code: 'club_limit',
        teamId,
        message: `Too many players from ${teamLabel} (${count}/${MAX_PLAYERS_PER_CLUB}).`,
      });
    }
  }
  return errors;
}

export function validateFormation(
  startingIds: number[],
  elements: Map<number, FplElement>
): ValidationError[] {
  if (startingIds.length !== STARTING_XI_SIZE) {
    return [
      {
        code: 'invalid_formation',
        message: `Starting XI has ${startingIds.length} players (must be ${STARTING_XI_SIZE}).`,
      },
    ];
  }

  const counts: Record<PositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const id of startingIds) {
    const el = elements.get(id);
    if (!el) {
      return [
        {
          code: 'invalid_formation',
          message: `Unknown player ID ${id} in starting XI.`,
        },
      ];
    }
    counts[el.element_type] += 1;
  }

  const errors: ValidationError[] = [];
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const { min, max } = STARTING_FORMATION_LIMITS[pos];
    if (counts[pos] < min || counts[pos] > max) {
      errors.push({
        code: 'invalid_formation',
        message: `Invalid starting formation: ${counts[pos]} ${POSITION_SHORT[pos]} (allowed ${min}–${max}).`,
      });
    }
  }
  return errors;
}

/**
 * Checks whether swapping player idA and player idB keeps a valid Starting XI formation.
 * Works regardless of argument order (starter/bench or bench/starter).
 * Goalkeepers can only swap with goalkeepers.
 */
export function canSwapPlayers(
  idA: number,
  idB: number,
  startingIds: number[],
  elements: Map<number, FplElement>
): boolean {
  if (idA === idB) return false;
  const aStarting = startingIds.includes(idA);
  const bStarting = startingIds.includes(idB);
  if (aStarting === bStarting) return false;

  const elA = elements.get(idA);
  const elB = elements.get(idB);
  if (!elA || !elB) return false;

  if ((elA.element_type === 1) !== (elB.element_type === 1)) {
    return false;
  }

  const nextStarting = startingIds.map((id) => {
    if (id === idA) return idB;
    if (id === idB) return idA;
    return id;
  });

  return validateFormation(nextStarting, elements).length === 0;
}

function getPriceSortValue(
  playerId: number,
  elements: Map<number, FplElement>,
  priceById?: Record<number, number>
): number {
  return priceById?.[playerId] ?? elements.get(playerId)?.now_cost ?? 0;
}

function pickBestRemainingStarter(
  startingIds: number[],
  excludeId: number | null,
  elements: Map<number, FplElement>,
  priceById?: Record<number, number>
): number {
  const candidates = startingIds.filter((id) => id !== excludeId);
  if (candidates.length === 0) {
    return startingIds[0] ?? 0;
  }
  candidates.sort((a, b) => {
    const diff =
      getPriceSortValue(b, elements, priceById) -
      getPriceSortValue(a, elements, priceById);
    return diff !== 0 ? diff : a - b;
  });
  return candidates[0];
}

/**
 * Guarantees Captain and Vice-Captain are two distinct players in startingIds.
 * If C leaves startingIds: promote VC if still starting, then assign highest-priced remaining starter as VC.
 * If VC leaves startingIds or equals C: assign highest-priced remaining starter as VC.
 */
export function normalizeCaptaincy(
  startingIds: number[],
  captainId: number | null | undefined,
  viceCaptainId: number | null | undefined,
  elements: Map<number, FplElement>,
  priceById?: Record<number, number>
): { captainId: number; viceCaptainId: number } {
  const startingSet = new Set(startingIds);
  let nextC = captainId && startingSet.has(captainId) ? captainId : null;
  let nextVC =
    viceCaptainId && startingSet.has(viceCaptainId) ? viceCaptainId : null;

  if (nextC === null) {
    if (nextVC !== null) {
      nextC = nextVC;
      nextVC = null;
    } else {
      nextC = pickBestRemainingStarter(startingIds, null, elements, priceById);
    }
  }

  if (nextVC === null || nextVC === nextC) {
    nextVC = pickBestRemainingStarter(startingIds, nextC, elements, priceById);
  }

  return { captainId: nextC, viceCaptainId: nextVC };
}

/**
 * Indexes fixtures by teamId -> gw -> PlayerFixturePill[] (handles BGW and DGW cleanly).
 */
export function indexTeamFixtures(
  fixtures: FplFixture[],
  teamsById: Map<number, FplTeam>
): Map<number, Map<number, PlayerFixturePill[]>> {
  const map = new Map<number, Map<number, PlayerFixturePill[]>>();

  const add = (teamId: number, gw: number, pill: PlayerFixturePill) => {
    let byGw = map.get(teamId);
    if (!byGw) {
      byGw = new Map<number, PlayerFixturePill[]>();
      map.set(teamId, byGw);
    }
    const existing = byGw.get(gw);
    if (existing) {
      existing.push(pill);
    } else {
      byGw.set(gw, [pill]);
    }
  };

  for (const fx of fixtures) {
    if (fx.event === null) continue;
    const homeTeam = teamsById.get(fx.team_h);
    const awayTeam = teamsById.get(fx.team_a);
    add(fx.team_h, fx.event, {
      fixtureId: fx.id,
      gw: fx.event,
      opponentId: fx.team_a,
      opponentShort: awayTeam?.short_name ?? `T${fx.team_a}`,
      isHome: true,
      difficulty: fx.team_h_difficulty,
      kickoffTime: fx.kickoff_time,
    });
    add(fx.team_a, fx.event, {
      fixtureId: fx.id,
      gw: fx.event,
      opponentId: fx.team_h,
      opponentShort: homeTeam?.short_name ?? `T${fx.team_h}`,
      isHome: false,
      difficulty: fx.team_a_difficulty,
      kickoffTime: fx.kickoff_time,
    });
  }

  return map;
}

/**
 * Average FDR for a club across a GW window (lower is easier).
 * Returns 99 when club has zero fixtures across the entire window.
 */
export function getAverageDifficulty(
  teamId: number,
  startGw: number,
  endGw: number,
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>
): number {
  const byGw = fixtureIndex.get(teamId);
  if (!byGw) return 99;
  let sum = 0;
  let count = 0;
  for (let gw = startGw; gw <= endGw; gw++) {
    const pills = byGw.get(gw);
    if (!pills) continue;
    for (const p of pills) {
      sum += p.difficulty;
      count += 1;
    }
  }
  return count === 0 ? 99 : sum / count;
}
