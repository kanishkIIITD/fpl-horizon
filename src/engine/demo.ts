import {
  DEFAULT_BUDGET_TENTHS,
  MAX_PLAYERS_PER_CLUB,
  SQUAD_POSITION_COUNTS,
} from '@/engine/constants';
import { normalizeCaptaincy } from '@/engine/rules';
import type {
  BaselineState,
  FplBootstrapPayload,
  FplElement,
  PositionId,
  ReconstructedPlayerPrice,
} from '@/types/fpl';

function ownership(el: FplElement): number {
  return Number.parseFloat(el.selected_by_percent) || 0;
}

/**
 * Builds a legal, realistic 15-man demo squad directly from live bootstrap data:
 * - Picks high-ownership players across all 4 positions (2/5/5/3)
 * - Respects max 3 players per club
 * - Stays under £100.0m (1000 tenths)
 * - Picks a legal starting XI and deterministic C/VC
 */
export function buildDemoBaseline(
  bootstrap: FplBootstrapPayload
): BaselineState {
  const selectable = bootstrap.elements.filter(
    (el) => !el.removed && el.can_select && el.status !== 'u' && el.now_cost > 0
  );

  const byPosPopular: Record<PositionId, FplElement[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };
  const byPosCheap: Record<PositionId, FplElement[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  for (const el of selectable) {
    byPosPopular[el.element_type].push(el);
    byPosCheap[el.element_type].push(el);
  }

  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    byPosPopular[pos].sort((a, b) => {
      const diff = ownership(b) - ownership(a);
      if (diff !== 0) return diff;
      const ptsDiff = b.total_points - a.total_points;
      return ptsDiff !== 0 ? ptsDiff : a.id - b.id;
    });
    byPosCheap[pos].sort((a, b) => {
      if (a.now_cost !== b.now_cost) return a.now_cost - b.now_cost;
      const diff = ownership(b) - ownership(a);
      return diff !== 0 ? diff : a.id - b.id;
    });
  }

  const chosen: FplElement[] = [];
  const chosenIds = new Set<number>();
  const clubCounts = new Map<number, number>();

  // Step 1: pick most-owned players per position
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const needed = SQUAD_POSITION_COUNTS[pos];
    let picked = 0;
    for (const el of byPosPopular[pos]) {
      if (picked >= needed) break;
      if (chosenIds.has(el.id)) continue;
      if ((clubCounts.get(el.team) ?? 0) >= MAX_PLAYERS_PER_CLUB) continue;
      chosen.push(el);
      chosenIds.add(el.id);
      clubCounts.set(el.team, (clubCounts.get(el.team) ?? 0) + 1);
      picked += 1;
    }
  }

  // Step 2: iteratively downgrade until total <= 1000 tenths (£100.0m)
  let totalCost = chosen.reduce((sum, el) => sum + el.now_cost, 0);
  let guard = 0;
  while (totalCost > DEFAULT_BUDGET_TENTHS && guard < 60) {
    guard += 1;
    let bestSwap: {
      outIdx: number;
      inEl: FplElement;
      score: number;
      saving: number;
    } | null = null;

    for (let i = 0; i < chosen.length; i++) {
      const outEl = chosen[i];
      // Look for the highest-ownership strictly cheaper legal replacement
      for (const candidate of byPosPopular[outEl.element_type]) {
        if (candidate.now_cost >= outEl.now_cost) continue;
        if (chosenIds.has(candidate.id)) continue;
        const candidateClubCount =
          (clubCounts.get(candidate.team) ?? 0) -
          (candidate.team === outEl.team ? 1 : 0);
        if (candidateClubCount >= MAX_PLAYERS_PER_CLUB) continue;

        const saving = outEl.now_cost - candidate.now_cost;
        // Favor keeping high-ownership stars while cutting cost efficiently
        const ownershipLoss = Math.max(0, ownership(outEl) - ownership(candidate));
        const score = saving * 2 - ownershipLoss;
        if (!bestSwap || score > bestSwap.score) {
          bestSwap = { outIdx: i, inEl: candidate, score, saving };
        }
      }
    }

    if (!bestSwap) {
      // Fallback: swap the most expensive pick for its cheapest legal replacement
      let fallback: { outIdx: number; inEl: FplElement; saving: number } | null =
        null;
      const order = chosen
        .map((el, idx) => ({ el, idx }))
        .sort((a, b) => b.el.now_cost - a.el.now_cost);
      for (const { el: outEl, idx } of order) {
        const cheaper = byPosCheap[outEl.element_type].find((c) => {
          if (c.now_cost >= outEl.now_cost || chosenIds.has(c.id)) return false;
          const cnt =
            (clubCounts.get(c.team) ?? 0) - (c.team === outEl.team ? 1 : 0);
          return cnt < MAX_PLAYERS_PER_CLUB;
        });
        if (cheaper) {
          fallback = {
            outIdx: idx,
            inEl: cheaper,
            saving: outEl.now_cost - cheaper.now_cost,
          };
          break;
        }
      }
      if (!fallback) break;
      bestSwap = { ...fallback, score: 0 };
    }

    const oldEl = chosen[bestSwap.outIdx];
    const newEl = bestSwap.inEl;
    chosenIds.delete(oldEl.id);
    clubCounts.set(oldEl.team, (clubCounts.get(oldEl.team) ?? 1) - 1);
    chosen[bestSwap.outIdx] = newEl;
    chosenIds.add(newEl.id);
    clubCounts.set(newEl.team, (clubCounts.get(newEl.team) ?? 0) + 1);
    totalCost -= bestSwap.saving;
  }

  // Step 3: build valid Starting XI + Bench ([reserveGkp, out1, out2, out3])
  const scoreStarter = (el: FplElement) =>
    el.now_cost * 2 + ownership(el) + (el.total_points || 0) * 0.5;

  const gkps = chosen
    .filter((e) => e.element_type === 1)
    .sort((a, b) => scoreStarter(b) - scoreStarter(a));
  const defs = chosen
    .filter((e) => e.element_type === 2)
    .sort((a, b) => scoreStarter(b) - scoreStarter(a));
  const mids = chosen
    .filter((e) => e.element_type === 3)
    .sort((a, b) => scoreStarter(b) - scoreStarter(a));
  const fwds = chosen
    .filter((e) => e.element_type === 4)
    .sort((a, b) => scoreStarter(b) - scoreStarter(a));

  const starters: FplElement[] = [
    gkps[0],
    ...defs.slice(0, 3),
    ...mids.slice(0, 2),
    fwds[0],
  ].filter(Boolean);

  const starterIdSet = new Set(starters.map((e) => e.id));
  const remainingOutfield = chosen
    .filter((e) => e.element_type !== 1 && !starterIdSet.has(e.id))
    .sort((a, b) => scoreStarter(b) - scoreStarter(a));

  starters.push(...remainingOutfield.slice(0, 4));
  const benchOutfield = remainingOutfield.slice(4, 7);

  const startingIds = starters.map((e) => e.id);
  const benchIds = [gkps[1]?.id, ...benchOutfield.map((e) => e.id)].filter(
    (id): id is number => id !== undefined
  );

  const elMap = new Map(chosen.map((e) => [e.id, e]));
  const { captainId, viceCaptainId } = normalizeCaptaincy(
    startingIds,
    undefined,
    undefined,
    elMap
  );

  const pricesByPlayerId: Record<number, ReconstructedPlayerPrice> = {};
  for (const el of chosen) {
    pricesByPlayerId[el.id] = {
      playerId: el.id,
      purchasePriceTenths: el.now_cost,
      currentPriceTenths: el.now_cost,
      sellingPriceTenths: el.now_cost,
      priceEstimated: false,
    };
  }

  return {
    entryId: 0,
    teamName: 'Demo Template XI',
    managerName: 'Live FPL Template',
    overallPoints: chosen.reduce((s, e) => s + e.total_points, 0),
    overallRank: null,
    currentGw: bootstrap.currentGw,
    nextGw: bootstrap.nextGw,
    startedEvent: 1,
    bankTenths: Math.max(0, DEFAULT_BUDGET_TENTHS - totalCost),
    squadValueTenths: totalCost,
    freeTransfers: 2,
    startingIds,
    benchIds,
    captainId,
    viceCaptainId,
    pricesByPlayerId,
    usedChips: [],
    activeChipInCurrentGw: null,
    isDemo: true,
    fetchedAt: Date.now(),
  };
}
