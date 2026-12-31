import { MAX_FREE_TRANSFERS } from '@/engine/constants';
import { calculateSellingPrice, normalizeCaptaincy } from '@/engine/rules';
import type {
  BaselineState,
  FplElement,
  FplEntryHistory,
  FplEntryInfo,
  FplHistoryCurrentRow,
  FplPick,
  FplPicksResponse,
  FplTransferRecord,
  ReconstructedPlayerPrice,
  UsedChipRecord,
} from '@/types/fpl';

/**
 * Reconstructs the manager's banked Free Transfers entering (currentGw + 1).
 * Walks history.current chronologically from firstGw:
 * - At firstGw, unlimited transfers applied; entering firstGw + 1, ft = 1.
 * - For each subsequent GW g <= currentGw:
 *   - If wildcard or freehit was played at g, ft stays unchanged entering g + 1.
 *   - Otherwise ft = min(5, max(0, ft - event_transfers) + 1).
 */
export function reconstructFreeTransfers(
  historyCurrent: FplHistoryCurrentRow[],
  chips: UsedChipRecord[],
  currentGw: number
): number {
  if (historyCurrent.length === 0) {
    return 1;
  }

  const sorted = [...historyCurrent]
    .filter((row) => row.event <= currentGw)
    .sort((a, b) => a.event - b.event);

  if (sorted.length === 0) {
    return 1;
  }

  const retainedChipEvents = new Set<number>();
  for (const chip of chips) {
    if (chip.name === 'wildcard' || chip.name === 'freehit') {
      retainedChipEvents.add(chip.event);
    }
  }

  const firstGw = sorted[0].event;
  let ft = 1; // Entering firstGw + 1

  for (const row of sorted) {
    if (row.event === firstGw) {
      ft = 1;
      continue;
    }
    if (retainedChipEvents.has(row.event)) {
      // Wildcard and Free Hit retain exact saved FT count without +1 gain
      continue;
    }
    ft = Math.min(MAX_FREE_TRANSFERS, Math.max(0, ft - row.event_transfers) + 1);
  }

  return ft;
}

/**
 * Reconstructs purchase and selling prices for each player in picks.
 * - Sorts transfers chronologically ascending by time (ignoring Free Hit GWs, which revert).
 * - Uses latest transfer where element_in === playerId.
 * - Else if firstGw === 1, derives exact GW1 price via now_cost - cost_change_start.
 * - Else falls back to now_cost with priceEstimated = true.
 */
export function reconstructPlayerPrices(
  picks: FplPick[],
  transfers: FplTransferRecord[],
  elements: Map<number, FplElement>,
  firstGw: number,
  chips: UsedChipRecord[] = []
): Record<number, ReconstructedPlayerPrice> {
  const freeHitEvents = new Set<number>();
  for (const chip of chips) {
    if (chip.name === 'freehit') {
      freeHitEvents.add(chip.event);
    }
  }

  const sortedTransfers = [...transfers]
    .filter((t) => !freeHitEvents.has(t.event))
    .sort((a, b) => {
      const timeDiff = Date.parse(a.time) - Date.parse(b.time);
      if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
        return timeDiff;
      }
      return a.event - b.event;
    });

  const latestInByPlayerId = new Map<number, FplTransferRecord>();
  for (const t of sortedTransfers) {
    latestInByPlayerId.set(t.element_in, t);
  }

  const result: Record<number, ReconstructedPlayerPrice> = {};
  for (const pick of picks) {
    const el = elements.get(pick.element);
    if (!el) continue;

    const currentPriceTenths = el.now_cost;
    const latestIn = latestInByPlayerId.get(pick.element);

    let purchasePriceTenths: number;
    let priceEstimated = false;

    if (latestIn) {
      purchasePriceTenths = latestIn.element_in_cost;
    } else if (firstGw === 1) {
      purchasePriceTenths = el.now_cost - el.cost_change_start;
    } else {
      purchasePriceTenths = el.now_cost;
      priceEstimated = true;
    }

    result[pick.element] = {
      playerId: pick.element,
      purchasePriceTenths,
      currentPriceTenths,
      sellingPriceTenths: calculateSellingPrice(
        purchasePriceTenths,
        currentPriceTenths
      ),
      priceEstimated,
    };
  }

  return result;
}

export function buildBaselineState(params: {
  entry: FplEntryInfo;
  history: FplEntryHistory;
  transfers: FplTransferRecord[];
  picksResponse: FplPicksResponse;
  revertedPicksResponse?: FplPicksResponse;
  elements: Map<number, FplElement>;
  currentGw: number;
  nextGw: number;
  fetchedAt?: number;
}): BaselineState {
  const {
    entry,
    history,
    transfers,
    picksResponse,
    revertedPicksResponse,
    elements,
    currentGw,
    nextGw,
    fetchedAt = Date.now(),
  } = params;

  // When currentGw is an active Free Hit and prior permanent picks are provided,
  // revert the baseline squad & bank to pre-FH state while keeping activeChipInCurrentGw='freehit'.
  const effectivePicksResponse =
    picksResponse.active_chip === 'freehit' &&
    revertedPicksResponse?.picks &&
    revertedPicksResponse.picks.length > 0
      ? revertedPicksResponse
      : picksResponse;

  const sortedPicks = [...effectivePicksResponse.picks].sort(
    (a, b) => a.position - b.position
  );
  const startingIds = sortedPicks
    .filter((p) => p.position <= 11)
    .map((p) => p.element);
  const benchPicks = sortedPicks.filter((p) => p.position > 11);

  // Ensure bench index 0 is always the reserve GKP
  const reserveGkp = benchPicks.find(
    (p) => elements.get(p.element)?.element_type === 1
  );
  const outfieldBench = benchPicks.filter(
    (p) => p.element !== reserveGkp?.element
  );
  const benchIds = reserveGkp
    ? [reserveGkp.element, ...outfieldBench.map((p) => p.element)]
    : benchPicks.map((p) => p.element);

  const rawC = sortedPicks.find((p) => p.is_captain)?.element;
  const rawVC = sortedPicks.find((p) => p.is_vice_captain)?.element;
  const { captainId, viceCaptainId } = normalizeCaptaincy(
    startingIds,
    rawC,
    rawVC,
    elements
  );

  const firstGw =
    history.current.length > 0
      ? Math.min(...history.current.map((r) => r.event))
      : entry.started_event || 1;

  const freeTransfers = reconstructFreeTransfers(
    history.current,
    history.chips,
    currentGw
  );

  const pricesByPlayerId = reconstructPlayerPrices(
    sortedPicks,
    transfers,
    elements,
    firstGw,
    history.chips
  );

  const bankTenths =
    effectivePicksResponse.entry_history?.bank ?? entry.last_deadline_bank ?? 0;
  const squadValueTenths = sortedPicks.reduce(
    (sum, p) => sum + (elements.get(p.element)?.now_cost ?? 0),
    0
  );

  const priorRows = (history.current ?? [])
    .filter((row) => row.event < currentGw)
    .sort((a, b) => a.event - b.event);
  const prevTotalPoints =
    currentGw <= 1 || priorRows.length === 0
      ? 0
      : Number(priorRows[priorRows.length - 1].total_points ?? 0);

  return {
    entryId: entry.id,
    teamName: entry.name || 'My FPL Team',
    managerName:
      `${entry.player_first_name ?? ''} ${entry.player_last_name ?? ''}`.trim() ||
      'Manager',
    overallPoints: entry.summary_overall_points ?? 0,
    overallRank: entry.summary_overall_rank ?? null,
    currentGw,
    nextGw,
    startedEvent: firstGw,
    bankTenths,
    squadValueTenths,
    freeTransfers,
    startingIds,
    benchIds,
    captainId,
    viceCaptainId,
    pricesByPlayerId,
    usedChips: history.chips ?? [],
    activeChipInCurrentGw: picksResponse.active_chip ?? null,
    ...(entry.leagues?.classic
      ? {
          classicLeagues: entry.leagues.classic.map((lg) => ({
            id: Number(lg.id),
            name: String(lg.name ?? ''),
            leagueType: String(lg.league_type ?? 'x'),
            entryRank: Number(lg.entry_rank ?? 0),
            entryLastRank: Number(lg.entry_last_rank ?? 0),
            rankCount:
              lg.rank_count === null || lg.rank_count === undefined
                ? null
                : Number(lg.rank_count),
          })),
        }
      : {}),
    liveSelfSnapshot: {
      entryId: entry.id,
      gw: currentGw,
      picks: picksResponse.picks ?? [],
      activeChip: picksResponse.active_chip ?? null,
      eventTransfersCost: Number(
        picksResponse.entry_history?.event_transfers_cost ?? 0
      ),
      prevTotalPoints,
      chipsUsed: (history.chips ?? []).map((c) => ({
        name: String(c.name),
        event: Number(c.event),
      })),
    },
    fetchedAt,
  };
}
