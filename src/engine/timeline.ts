import {
  FDR_MULTIPLIERS,
  formatMoney,
  MAX_TRANSFERS_PER_GW,
  TOTAL_GAMEWEEKS,
} from '@/engine/constants';
import {
  calculateHitCost,
  calculateNextFreeTransfers,
  calculateSellingPrice,
  getChipAvailabilityMap,
  normalizeCaptaincy,
  validateClubLimit,
  validateFormation,
  validateSquadComposition,
} from '@/engine/rules';
import type {
  BaselineState,
  ChipName,
  FplElement,
  FplFixture,
  FplTeam,
  GameweekMutations,
  ManualOverrides,
  PlanConflict,
  ResolvedGameweek,
  ResolvedSquadPlayer,
  ResolvedTransferDetail,
  ValidationError,
} from '@/types/fpl';

interface WorkingSquadState {
  startingIds: number[];
  benchIds: number[];
  captainId: number;
  viceCaptainId: number;
  bankTenths: number;
  purchasePriceByPlayerId: Record<number, number>;
  baselineOwnedIds: Set<number>;
  priceEstimatedByPlayerId: Record<number, boolean>;
}

function cloneWorkingState(s: WorkingSquadState): WorkingSquadState {
  return {
    startingIds: [...s.startingIds],
    benchIds: [...s.benchIds],
    captainId: s.captainId,
    viceCaptainId: s.viceCaptainId,
    bankTenths: s.bankTenths,
    purchasePriceByPlayerId: { ...s.purchasePriceByPlayerId },
    baselineOwnedIds: new Set(s.baselineOwnedIds),
    priceEstimatedByPlayerId: { ...s.priceEstimatedByPlayerId },
  };
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Lightweight, transparent projected points heuristic for a single player in a GW.
 * Handles Blank Gameweeks (0.0) and Double Gameweeks (sum across fixtures).
 */
export function estimatePlayerPoints(
  element: FplElement,
  teamFixturesInGw: FplFixture[],
  gw: number,
  nextGw: number
): number {
  if (teamFixturesInGw.length === 0) return 0;

  // Availability multiplier
  let availability = 1;
  if (
    element.status === 'i' ||
    element.status === 's' ||
    element.status === 'u' ||
    element.status === 'n'
  ) {
    availability = (element.chance_of_playing_next_round ?? 0) / 100;
  } else if (element.status === 'd') {
    availability = (element.chance_of_playing_next_round ?? 50) / 100;
  }
  if (availability <= 0) return 0;

  const form = Number.parseFloat(element.form) || 0;
  const ppg = Number.parseFloat(element.points_per_game) || 0;
  const epNext =
    element.ep_next !== null ? Number.parseFloat(element.ep_next) : Number.NaN;

  const blended = 0.55 * form + 0.45 * ppg;
  const rawBase =
    gw === nextGw && Number.isFinite(epNext)
      ? Math.max(0, 0.5 * epNext + 0.5 * blended)
      : Math.max(0, blended);

  let total = 0;
  for (const fx of teamFixturesInGw) {
    const isHome = fx.team_h === element.team;
    const difficulty = isHome ? fx.team_h_difficulty : fx.team_a_difficulty;
    const fdrMult = FDR_MULTIPLIERS[difficulty] ?? 1.0;
    const venueMult = isHome ? 1.05 : 0.97;
    total += rawBase * fdrMult * venueMult;
  }

  return round1(total * availability);
}

function getEffectiveCurrentPrice(
  playerId: number,
  elements: Map<number, FplElement>,
  overrides: ManualOverrides
): number {
  const base = elements.get(playerId)?.now_cost ?? 0;
  const delta = overrides.futurePriceDeltasByPlayerId[playerId] ?? 0;
  return Math.max(10, base + delta);
}

function getSellingPriceForOwnedPlayer(
  playerId: number,
  state: WorkingSquadState,
  elements: Map<number, FplElement>,
  overrides: ManualOverrides
): { sellingPrice: number; overridden: boolean } {
  if (
    state.baselineOwnedIds.has(playerId) &&
    overrides.sellingPriceByPlayerId[playerId] !== undefined
  ) {
    return {
      sellingPrice: overrides.sellingPriceByPlayerId[playerId],
      overridden: true,
    };
  }
  const current = getEffectiveCurrentPrice(playerId, elements, overrides);
  const purchase = state.purchasePriceByPlayerId[playerId] ?? current;
  return {
    sellingPrice: calculateSellingPrice(purchase, current),
    overridden: false,
  };
}

export interface ResolveTimelineInput {
  baseline: BaselineState;
  overrides: ManualOverrides;
  mutationsByGw: Record<number, GameweekMutations | undefined>;
  elements: Map<number, FplElement>;
  fixtures: FplFixture[];
  teamsById?: Map<number, FplTeam>;
  horizonLength: 5 | 8;
  playerXPts?: Map<number, Map<number, number>>;
}

/**
 * Pure event-sourced multi-GW replay engine.
 * Replays from baseline.nextGw through Math.min(38, nextGw + horizonLength - 1).
 */
export function resolveTimeline(input: ResolveTimelineInput): ResolvedGameweek[] {
  const {
    baseline,
    overrides,
    mutationsByGw,
    elements,
    fixtures,
    teamsById,
    horizonLength,
    playerXPts,
  } = input;

  const startGw = baseline.nextGw;
  const endGw = Math.min(TOTAL_GAMEWEEKS, startGw + horizonLength - 1);

  // Pre-index fixtures by teamId -> gw -> FplFixture[]
  const fixturesByTeamGw = new Map<number, Map<number, FplFixture[]>>();
  for (const fx of fixtures) {
    if (fx.event === null) continue;
    const add = (teamId: number) => {
      let byGw = fixturesByTeamGw.get(teamId);
      if (!byGw) {
        byGw = new Map<number, FplFixture[]>();
        fixturesByTeamGw.set(teamId, byGw);
      }
      const list = byGw.get(fx.event!);
      if (list) list.push(fx);
      else byGw.set(fx.event!, [fx]);
    };
    add(fx.team_h);
    add(fx.team_a);
  }

  // Gather planned chips map across horizon for chip availability lookahead
  const plannedChipsByGw: Record<number, ChipName | null | undefined> = {};
  for (let gw = startGw; gw <= endGw; gw++) {
    plannedChipsByGw[gw] = mutationsByGw[gw]?.chip ?? null;
  }

  // Initialize working state from baseline + manual overrides
  const initialPurchase: Record<number, number> = {};
  const initialEstimated: Record<number, boolean> = {};
  const initialOwnedIds = [...baseline.startingIds, ...baseline.benchIds];
  for (const id of initialOwnedIds) {
    const info = baseline.pricesByPlayerId[id];
    initialPurchase[id] =
      info?.purchasePriceTenths ?? elements.get(id)?.now_cost ?? 0;
    initialEstimated[id] = info?.priceEstimated ?? false;
  }

  let state: WorkingSquadState = {
    startingIds: [...baseline.startingIds],
    benchIds: [...baseline.benchIds],
    captainId: baseline.captainId,
    viceCaptainId: baseline.viceCaptainId,
    bankTenths:
      overrides.bankTenths !== undefined
        ? overrides.bankTenths
        : baseline.bankTenths,
    purchasePriceByPlayerId: initialPurchase,
    baselineOwnedIds: new Set(initialOwnedIds),
    priceEstimatedByPlayerId: initialEstimated,
  };

  let currentFreeTransfers =
    overrides.freeTransfers !== undefined
      ? overrides.freeTransfers
      : baseline.freeTransfers;

  // Track last Free Hit event from API history (e.g., if FH played in currentGw)
  let lastFreeHitEvent: number | null = null;
  for (const c of baseline.usedChips) {
    if (c.name === 'freehit' && (lastFreeHitEvent === null || c.event > lastFreeHitEvent)) {
      lastFreeHitEvent = c.event;
    }
  }
  if (baseline.activeChipInCurrentGw === 'freehit') {
    lastFreeHitEvent = Math.max(lastFreeHitEvent ?? 0, baseline.currentGw);
  }

  let revertedNext = false;
  const resolved: ResolvedGameweek[] = [];

  for (let gw = startGw; gw <= endGw; gw++) {
    const mutations = mutationsByGw[gw];
    const validationErrors: ValidationError[] = [];
    const conflicts: PlanConflict[] = [];
    const appliedTransfers: ResolvedTransferDetail[] = [];

    const preGwChipAvailability = getChipAvailabilityMap(
      gw,
      baseline.usedChips,
      plannedChipsByGw,
      null,
      lastFreeHitEvent
    );

    // Resolve requested chip
    const requestedChip = mutations?.chip ?? null;
    let activeChip: ChipName | null = null;
    if (requestedChip) {
      const avail = preGwChipAvailability[requestedChip];
      if (avail && avail.available) {
        activeChip = requestedChip;
      } else {
        validationErrors.push({
          code: 'invalid_chip',
          chip: requestedChip,
          message: `Chip "${requestedChip}" is not available in GW ${gw}.`,
        });
        // Prevent invalid chip from blocking other valid GWs in display map
        plannedChipsByGw[gw] = null;
      }
    }

    const chipAvailability = getChipAvailabilityMap(
      gw,
      baseline.usedChips,
      plannedChipsByGw,
      activeChip,
      lastFreeHitEvent
    );

    const isFreeHitActive = activeChip === 'freehit';
    const preFreeHitState = isFreeHitActive ? cloneWorkingState(state) : null;
    const revertedFromFreeHit = revertedNext;
    revertedNext = false;

    // 1. Apply planned transfers in order with conflict detection
    for (const transfer of mutations?.transfers ?? []) {
      const outEl = elements.get(transfer.outPlayerId);
      const inEl = elements.get(transfer.inPlayerId);
      const owned = new Set([...state.startingIds, ...state.benchIds]);

      if (!outEl || !inEl) {
        conflicts.push({
          transferId: transfer.id,
          gw,
          outPlayerId: transfer.outPlayerId,
          inPlayerId: transfer.inPlayerId,
          reason: 'invalid_player',
          message: `Transfer references an unknown player ID in GW ${gw}.`,
        });
        continue;
      }

      if (!owned.has(transfer.outPlayerId)) {
        conflicts.push({
          transferId: transfer.id,
          gw,
          outPlayerId: transfer.outPlayerId,
          inPlayerId: transfer.inPlayerId,
          reason: 'out_not_owned',
          message: `${outEl.web_name} is no longer in your squad entering GW ${gw}.`,
        });
        continue;
      }

      if (owned.has(transfer.inPlayerId)) {
        conflicts.push({
          transferId: transfer.id,
          gw,
          outPlayerId: transfer.outPlayerId,
          inPlayerId: transfer.inPlayerId,
          reason: 'in_already_owned',
          message: `${inEl.web_name} is already in your squad in GW ${gw}.`,
        });
        continue;
      }

      if (outEl.element_type !== inEl.element_type) {
        conflicts.push({
          transferId: transfer.id,
          gw,
          outPlayerId: transfer.outPlayerId,
          inPlayerId: transfer.inPlayerId,
          reason: 'position_mismatch',
          message: `Cannot swap ${outEl.web_name} for ${inEl.web_name} (different positions).`,
        });
        continue;
      }

      const { sellingPrice: outSellingPrice } = getSellingPriceForOwnedPlayer(
        transfer.outPlayerId,
        state,
        elements,
        overrides
      );
      const inPrice = getEffectiveCurrentPrice(
        transfer.inPlayerId,
        elements,
        overrides
      );

      state.bankTenths = state.bankTenths + outSellingPrice - inPrice;

      // Replace in exact slot (starter stays starter, bench stays bench)
      const startIdx = state.startingIds.indexOf(transfer.outPlayerId);
      if (startIdx >= 0) {
        state.startingIds[startIdx] = transfer.inPlayerId;
        if (state.captainId === transfer.outPlayerId) {
          state.captainId = transfer.inPlayerId;
        }
        if (state.viceCaptainId === transfer.outPlayerId) {
          state.viceCaptainId = transfer.inPlayerId;
        }
      } else {
        const benchIdx = state.benchIds.indexOf(transfer.outPlayerId);
        if (benchIdx >= 0) {
          state.benchIds[benchIdx] = transfer.inPlayerId;
        }
      }

      delete state.purchasePriceByPlayerId[transfer.outPlayerId];
      delete state.priceEstimatedByPlayerId[transfer.outPlayerId];
      state.baselineOwnedIds.delete(transfer.outPlayerId);

      state.purchasePriceByPlayerId[transfer.inPlayerId] = inPrice;
      state.priceEstimatedByPlayerId[transfer.inPlayerId] = false;

      appliedTransfers.push({
        id: transfer.id,
        outPlayerId: transfer.outPlayerId,
        inPlayerId: transfer.inPlayerId,
        outSellingPriceTenths: outSellingPrice,
        inPriceTenths: inPrice,
        bankAfterTenths: state.bankTenths,
      });
    }

    // 2. Apply lineup swaps (starter <-> bench)
    for (const swap of mutations?.swaps ?? []) {
      let sIdx = state.startingIds.indexOf(swap.starterId);
      let bIdx = state.benchIds.indexOf(swap.benchId);

      // Handle reversed order defensively
      if (sIdx === -1 && bIdx === -1) {
        sIdx = state.startingIds.indexOf(swap.benchId);
        bIdx = state.benchIds.indexOf(swap.starterId);
      }

      if (sIdx === -1 || bIdx === -1) continue;

      const sEl = elements.get(state.startingIds[sIdx]);
      const bEl = elements.get(state.benchIds[bIdx]);
      if (!sEl || !bEl) continue;
      if ((sEl.element_type === 1) !== (bEl.element_type === 1)) continue;

      const nextStarting = [...state.startingIds];
      const nextBench = [...state.benchIds];
      const tmp = nextStarting[sIdx];
      nextStarting[sIdx] = nextBench[bIdx];
      nextBench[bIdx] = tmp;

      if (validateFormation(nextStarting, elements).length === 0) {
        state.startingIds = nextStarting;
        state.benchIds = nextBench;
      }
    }

    // 3. Apply bench outfield ordering (slots 1..3; slot 0 stays reserve GKP)
    if (mutations?.benchOutfieldOrder && state.benchIds.length === 4) {
      const reserveGkp = state.benchIds[0];
      const currentOutfield = state.benchIds.slice(1);
      const currentSet = new Set(currentOutfield);
      const nextOutfield: number[] = [];

      for (const id of mutations.benchOutfieldOrder) {
        if (currentSet.has(id) && !nextOutfield.includes(id)) {
          nextOutfield.push(id);
        }
      }
      for (const id of currentOutfield) {
        if (!nextOutfield.includes(id)) {
          nextOutfield.push(id);
        }
      }
      state.benchIds = [reserveGkp, ...nextOutfield];
    }

    // 4. Normalize captaincy & apply explicit captaincy picks
    const priceMapForCap: Record<number, number> = {};
    for (const id of state.startingIds) {
      priceMapForCap[id] = getEffectiveCurrentPrice(id, elements, overrides);
    }

    if (mutations?.captainId !== undefined && mutations.captainId !== null) {
      if (state.startingIds.includes(mutations.captainId)) {
        if (mutations.captainId === state.viceCaptainId) {
          state.viceCaptainId = state.captainId;
        }
        state.captainId = mutations.captainId;
      }
    }
    if (
      mutations?.viceCaptainId !== undefined &&
      mutations.viceCaptainId !== null
    ) {
      if (state.startingIds.includes(mutations.viceCaptainId)) {
        if (mutations.viceCaptainId === state.captainId) {
          state.captainId = state.viceCaptainId;
        }
        state.viceCaptainId = mutations.viceCaptainId;
      }
    }

    const normalizedCap = normalizeCaptaincy(
      state.startingIds,
      state.captainId,
      state.viceCaptainId,
      elements,
      priceMapForCap
    );
    state.captainId = normalizedCap.captainId;
    state.viceCaptainId = normalizedCap.viceCaptainId;

    // 5. Build player details & projected points
    const squadIds = [...state.startingIds, ...state.benchIds];
    const players: Record<number, ResolvedSquadPlayer> = {};
    let squadValueTenths = 0;
    let sellingSquadValueTenths = 0;
    let projectedPointsRaw = 0;

    for (let i = 0; i < state.startingIds.length; i++) {
      const id = state.startingIds[i];
      const el = elements.get(id);
      const currentPrice = getEffectiveCurrentPrice(id, elements, overrides);
      const { sellingPrice, overridden } = getSellingPriceForOwnedPlayer(
        id,
        state,
        elements,
        overrides
      );
      const teamFx = el ? fixturesByTeamGw.get(el.team)?.get(gw) ?? [] : [];
      const fromMap = el ? playerXPts?.get(el.id)?.get(gw) : undefined;
      const proj =
        fromMap !== undefined
          ? fromMap
          : el
            ? estimatePlayerPoints(el, teamFx, gw, baseline.nextGw)
            : 0;
      const isCaptain = id === state.captainId;
      const isViceCaptain = id === state.viceCaptainId;

      squadValueTenths += currentPrice;
      sellingSquadValueTenths += sellingPrice;

      const mult = isCaptain ? (activeChip === '3xc' ? 3 : 2) : 1;
      projectedPointsRaw += proj * mult;

      players[id] = {
        playerId: id,
        isStarter: true,
        benchIndex: null,
        isCaptain,
        isViceCaptain,
        purchasePriceTenths: state.purchasePriceByPlayerId[id] ?? currentPrice,
        currentPriceTenths: currentPrice,
        sellingPriceTenths: sellingPrice,
        priceEstimated: state.priceEstimatedByPlayerId[id] ?? false,
        priceOverridden: overridden,
        projectedPoints: proj,
      };
    }

    for (let b = 0; b < state.benchIds.length; b++) {
      const id = state.benchIds[b];
      const el = elements.get(id);
      const currentPrice = getEffectiveCurrentPrice(id, elements, overrides);
      const { sellingPrice, overridden } = getSellingPriceForOwnedPlayer(
        id,
        state,
        elements,
        overrides
      );
      const teamFx = el ? fixturesByTeamGw.get(el.team)?.get(gw) ?? [] : [];
      const fromMap = el ? playerXPts?.get(el.id)?.get(gw) : undefined;
      const proj =
        fromMap !== undefined
          ? fromMap
          : el
            ? estimatePlayerPoints(el, teamFx, gw, baseline.nextGw)
            : 0;

      squadValueTenths += currentPrice;
      sellingSquadValueTenths += sellingPrice;
      if (activeChip === 'bboost') {
        projectedPointsRaw += proj;
      }

      players[id] = {
        playerId: id,
        isStarter: false,
        benchIndex: b,
        isCaptain: false,
        isViceCaptain: false,
        purchasePriceTenths: state.purchasePriceByPlayerId[id] ?? currentPrice,
        currentPriceTenths: currentPrice,
        sellingPriceTenths: sellingPrice,
        priceEstimated: state.priceEstimatedByPlayerId[id] ?? false,
        priceOverridden: overridden,
        projectedPoints: proj,
      };
    }

    // 6. Validate final GW state
    validationErrors.push(
      ...validateSquadComposition(squadIds, elements),
      ...validateClubLimit(squadIds, elements, teamsById),
      ...validateFormation(state.startingIds, elements)
    );

    if (state.bankTenths < 0) {
      validationErrors.push({
        code: 'negative_bank',
        message: `Insufficient funds in GW ${gw} (${formatMoney(Math.abs(state.bankTenths))} short).`,
      });
    }

    const transfersUsed = appliedTransfers.length;
    if (
      activeChip !== 'wildcard' &&
      activeChip !== 'freehit' &&
      transfersUsed > MAX_TRANSFERS_PER_GW
    ) {
      validationErrors.push({
        code: 'transfer_cap',
        message: `Exceeded maximum of ${MAX_TRANSFERS_PER_GW} transfers in a non-chip Gameweek.`,
      });
    }

    const hitPoints = calculateHitCost(
      transfersUsed,
      currentFreeTransfers,
      activeChip
    );
    const freeTransfersNextGw = calculateNextFreeTransfers(
      currentFreeTransfers,
      transfersUsed,
      activeChip
    );

    projectedPointsRaw = round1(projectedPointsRaw);
    const projectedPointsNet = round1(projectedPointsRaw - hitPoints);

    resolved.push({
      gw,
      startingIds: [...state.startingIds],
      benchIds: [...state.benchIds],
      squadIds,
      players,
      captainId: state.captainId,
      viceCaptainId: state.viceCaptainId,
      bankTenths: state.bankTenths,
      squadValueTenths,
      sellingSquadValueTenths,
      freeTransfers: currentFreeTransfers,
      freeTransfersNextGw,
      transfersUsed,
      appliedTransfers,
      hitPoints,
      activeChip,
      isFreeHitActive,
      revertedFromFreeHit,
      chipAvailability,
      projectedPointsRaw,
      projectedPointsNet,
      validationErrors,
      conflicts,
    });

    // 7. Transition to next GW
    if (isFreeHitActive && preFreeHitState) {
      state = preFreeHitState;
      lastFreeHitEvent = gw;
      revertedNext = true;
    } else {
      state = cloneWorkingState(state);
    }
    currentFreeTransfers = freeTransfersNextGw;
  }

  return resolved;
}
