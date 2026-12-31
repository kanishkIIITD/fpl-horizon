import {
  computeLiveTeamScore,
  computeProvisionalBonus,
  type LivePicksInput,
} from '@/engine/liveMatchday';
import type {
  ChipName,
  FplElement,
  FplEvent,
  FplFixture,
  FplHistoryCurrentRow,
  FplPick,
  FplTransferRecord,
  LiveElementStats,
  PositionId,
  ReviewGwBundle,
  UsedChipRecord,
} from '@/types/fpl';

const GOAL_POINTS: Record<number, number> = {
  1: 10, // GKP
  2: 6, // DEF
  3: 5, // MID
  4: 4, // FWD
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function picksToLiveInput(
  picks: FplPick[],
  elementsById: Map<number, FplElement>
): LivePicksInput {
  const sorted = [...picks].sort((a, b) => a.position - b.position);
  const startingIds = sorted
    .filter((p) => p.position <= 11)
    .map((p) => p.element);
  const benchPicks = sorted.filter((p) => p.position > 11);
  const reserveGkp = benchPicks.find(
    (p) => (elementsById.get(p.element)?.element_type ?? p.element_type) === 1
  );
  const outfieldBench = benchPicks.filter(
    (p) => p.element !== reserveGkp?.element
  );
  const benchIds = reserveGkp
    ? [reserveGkp.element, ...outfieldBench.map((p) => p.element)]
    : benchPicks.map((p) => p.element);

  const captainId =
    sorted.find((p) => p.is_captain)?.element ?? startingIds[0] ?? 0;
  const viceCaptainId =
    sorted.find((p) => p.is_vice_captain)?.element ??
    startingIds.find((id) => id !== captainId) ??
    captainId;

  return { startingIds, benchIds, captainId, viceCaptainId };
}

export interface RealizedXPtsResult {
  actualPts: number;
  expectedPts: number;
  luckDelta: number;
}

/**
 * Isolates goal, assist, clean-sheet, and goals-conceded variance from realized
 * underlying stats (xG, xA, xGC) while keeping non-finishing events (saves,
 * DefCon, bonus, cards, penalties, own goals) at realized actual values.
 */
export function computeRealizedPlayerXPts(
  stats: LiveElementStats,
  elementType: PositionId | number
): RealizedXPtsResult {
  const appPts = stats.minutes >= 60 ? 2 : stats.minutes > 0 ? 1 : 0;
  const goalWeight = GOAL_POINTS[elementType] ?? 4;
  const xg = Number.parseFloat(stats.expected_goals || '0') || 0;
  const xa = Number.parseFloat(stats.expected_assists || '0') || 0;
  const xgc = Number.parseFloat(stats.expected_goals_conceded || '0') || 0;

  const attXPts = xg * goalWeight + xa * 3;
  const csXPts =
    stats.minutes >= 60
      ? Math.exp(-xgc) * (elementType <= 2 ? 4 : elementType === 3 ? 1 : 0)
      : 0;
  const gcXPts =
    elementType <= 2 && stats.minutes > 0
      ? -0.5 * (xgc - (1 - Math.exp(-2 * xgc)) / 2)
      : 0;

  const savePts = elementType === 1 ? Math.floor(stats.saves / 3) : 0;
  const defConPts =
    elementType !== 1 &&
    stats.defensive_contribution >= (elementType === 2 ? 10 : 12)
      ? 2
      : 0;
  const bonusPts = stats.bonus;
  const cardAndMiscPts =
    -(
      stats.yellow_cards * 1 +
      stats.red_cards * 3 +
      stats.own_goals * 2 +
      stats.penalties_missed * 2
    ) +
    stats.penalties_saved * 5;

  const expectedPts = round2(
    appPts + attXPts + csXPts + gcXPts + savePts + defConPts + bonusPts + cardAndMiscPts
  );
  const actualPts = stats.total_points;
  const luckDelta = round2(actualPts - expectedPts);

  return { actualPts, expectedPts, luckDelta };
}

export interface ReviewTransferAudit {
  event: number;
  outPlayerId: number;
  inPlayerId: number;
  gain1Gw: number;
  gain3Gw: number;
  horizonGws: number;
  excludedChip: 'wildcard' | 'freehit' | null;
}

export interface ReviewGwRow {
  gw: number;
  points: number;
  transferCost: number;
  netPoints: number;
  overallRank: number | null;
  rankArrow: 'up' | 'down' | 'same';
  overallAvg: number;
  top10kAvg: number | null;
  chipUsed: ChipName | null;
  captainId: number;
  actualCaptainPts: number;
  optimalCaptainId: number;
  optimalCaptainPts: number;
  captainPtsMissed: number;
  benchPointsLeft: number;
  actualPts: number;
  expectedPts: number;
  luckDelta: number;
  transfers: ReviewTransferAudit[];
  transferRoi1Gw: number;
  transferRoi3Gw: number;
}

export interface SeasonReviewSummary {
  gwsLoaded: number;
  totalPoints: number;
  totalNetPoints: number;
  actualCaptainPts: number;
  optimalCaptainPts: number;
  captainPtsMissed: number;
  captainEfficiencyPct: number;
  totalBenchPointsLeft: number;
  regularTransferCount: number;
  transferRoi1Gw: number;
  transferRoi3Gw: number;
  hitPayback: {
    hitGwCount: number;
    totalHitCost: number;
    hitGwTransferGain1Gw: number;
    hitGwTransferGain3Gw: number;
    netHitPayback1Gw: number;
    netHitPayback3Gw: number;
  };
  totalActualPts: number;
  totalExpectedPts: number;
  seasonLuckDelta: number;
  biggestLuckyGw: { gw: number; delta: number } | null;
  biggestUnluckyGw: { gw: number; delta: number } | null;
}

export interface SeasonReviewResult {
  rows: ReviewGwRow[];
  transfers: ReviewTransferAudit[];
  summary: SeasonReviewSummary;
}

export interface BuildSeasonReviewInput {
  historyCurrent: FplHistoryCurrentRow[];
  chipsUsed: UsedChipRecord[];
  transfers: FplTransferRecord[];
  gwBundles: ReviewGwBundle[];
  events: FplEvent[];
  fixtures: FplFixture[];
  elementsById: Map<number, FplElement>;
  top10kAvgByGw?: Record<number, number>;
}

export function buildSeasonReview(
  input: BuildSeasonReviewInput
): SeasonReviewResult {
  const {
    historyCurrent,
    chipsUsed,
    transfers,
    gwBundles,
    events,
    fixtures,
    elementsById,
    top10kAvgByGw,
  } = input;

  const sortedBundles = [...gwBundles].sort((a, b) => a.gw - b.gw);
  const eventsById = new Map(events.map((e) => [e.id, e]));
  const historyByGw = new Map(historyCurrent.map((r) => [r.event, r]));
  const chipByEvent = new Map<number, ChipName>();
  for (const c of chipsUsed) {
    chipByEvent.set(c.event, c.name);
  }
  for (const b of sortedBundles) {
    if (b.activeChip) chipByEvent.set(b.gw, b.activeChip);
  }

  // Precompute live player points (including provisional bonus for active GWs) per loaded GW
  const livePtsByGw = new Map<number, Record<number, number>>();
  const provBonusByGw = new Map<number, Record<number, number>>();
  for (const bundle of sortedBundles) {
    const gwFixtures = fixtures.filter((f) => f.event === bundle.gw);
    const provBonus = computeProvisionalBonus(bundle.live, gwFixtures);
    provBonusByGw.set(bundle.gw, provBonus);

    const ptsMap: Record<number, number> = {};
    for (const [idStr, stats] of Object.entries(bundle.live)) {
      const id = Number(idStr);
      ptsMap[id] = stats.total_points + (provBonus[id] ?? 0);
    }
    livePtsByGw.set(bundle.gw, ptsMap);
  }

  const maxLoadedGw =
    sortedBundles.length > 0 ? sortedBundles[sortedBundles.length - 1].gw : 0;
  const loadedGwSet = new Set(sortedBundles.map((b) => b.gw));

  // Audit all transfers whose GW is loaded
  const transferAudits: ReviewTransferAudit[] = [];
  const auditsByGw = new Map<number, ReviewTransferAudit[]>();

  for (const tr of transfers) {
    if (!loadedGwSet.has(tr.event)) continue;
    const chip = chipByEvent.get(tr.event);
    const excludedChip =
      chip === 'wildcard' || chip === 'freehit' ? chip : null;

    const ptsIn1 = livePtsByGw.get(tr.event)?.[tr.element_in] ?? 0;
    const ptsOut1 = livePtsByGw.get(tr.event)?.[tr.element_out] ?? 0;
    const gain1Gw = ptsIn1 - ptsOut1;

    let gain3Gw = 0;
    let horizonGws = 0;
    const endGw = Math.min(maxLoadedGw, tr.event + 2);
    for (let k = tr.event; k <= endGw; k++) {
      const map = livePtsByGw.get(k);
      if (!map) continue;
      gain3Gw += (map[tr.element_in] ?? 0) - (map[tr.element_out] ?? 0);
      horizonGws += 1;
    }

    const audit: ReviewTransferAudit = {
      event: tr.event,
      outPlayerId: tr.element_out,
      inPlayerId: tr.element_in,
      gain1Gw,
      gain3Gw,
      horizonGws,
      excludedChip,
    };
    transferAudits.push(audit);
    const list = auditsByGw.get(tr.event) ?? [];
    list.push(audit);
    auditsByGw.set(tr.event, list);
  }

  const rows: ReviewGwRow[] = [];
  let prevRank: number | null = null;

  let totalPoints = 0;
  let totalNetPoints = 0;
  let sumActualCap = 0;
  let sumOptimalCap = 0;
  let sumBenchLeft = 0;
  let sumActualPts = 0;
  let sumExpectedPts = 0;
  let totalHitCost = 0;
  let hitGwCount = 0;
  let hitGwTransferGain1Gw = 0;
  let hitGwTransferGain3Gw = 0;

  let biggestLuckyGw: { gw: number; delta: number } | null = null;
  let biggestUnluckyGw: { gw: number; delta: number } | null = null;

  for (const bundle of sortedBundles) {
    const gw = bundle.gw;
    const gwFixtures = fixtures.filter((f) => f.event === gw);
    const provBonus = provBonusByGw.get(gw) ?? {};
    const chipUsed = bundle.activeChip ?? chipByEvent.get(gw) ?? null;
    const histRow = historyByGw.get(gw);
    const transferCost =
      bundle.entryHistory?.event_transfers_cost ??
      histRow?.event_transfers_cost ??
      0;

    const picksInput = picksToLiveInput(bundle.picks, elementsById);
    const liveScore = computeLiveTeamScore(
      picksInput,
      chipUsed,
      bundle.live,
      gwFixtures,
      elementsById,
      provBonus
    );

    const points = liveScore.totalLivePts;
    const netPoints = points - transferCost;
    const overallRank =
      bundle.entryHistory?.overall_rank ?? histRow?.overall_rank ?? null;

    let rankArrow: 'up' | 'down' | 'same' = 'same';
    if (prevRank !== null && overallRank !== null) {
      if (overallRank < prevRank) rankArrow = 'up';
      else if (overallRank > prevRank) rankArrow = 'down';
    }
    if (overallRank !== null) prevRank = overallRank;

    // Effective captain (respects VC promotion & TC 3x)
    const capMult = chipUsed === '3xc' ? 3 : 2;
    let effectiveCapId = picksInput.captainId;
    for (const [idStr, mult] of Object.entries(liveScore.effectiveMultipliers)) {
      if (mult >= 2) {
        effectiveCapId = Number(idStr);
        break;
      }
    }
    const actualCaptainPts =
      (liveScore.breakdownByPlayer[effectiveCapId]?.livePts ?? 0) * capMult;

    // Optimal effective starter captain
    let optimalCaptainId = effectiveCapId;
    let bestStarterLive = -Infinity;
    for (const [idStr, mult] of Object.entries(liveScore.effectiveMultipliers)) {
      if (mult <= 0) continue;
      const id = Number(idStr);
      const pts = liveScore.breakdownByPlayer[id]?.livePts ?? 0;
      if (pts > bestStarterLive || (pts === bestStarterLive && id < optimalCaptainId)) {
        bestStarterLive = pts;
        optimalCaptainId = id;
      }
    }
    const optimalCaptainPts =
      bestStarterLive > -Infinity ? bestStarterLive * capMult : actualCaptainPts;
    const captainPtsMissed = Math.max(0, optimalCaptainPts - actualCaptainPts);

    // Bench points left behind (0 on bboost; excludes auto-subs ON)
    let benchPointsLeft = 0;
    if (chipUsed !== 'bboost') {
      for (const [idStr, br] of Object.entries(liveScore.breakdownByPlayer)) {
        const id = Number(idStr);
        if ((liveScore.effectiveMultipliers[id] ?? 0) === 0) {
          benchPointsLeft += br.livePts;
        }
      }
    }

    // Lucky vs. Unlucky (multiplier-weighted realized xPts)
    let gwActualPts = 0;
    let gwExpectedPts = 0;
    for (const [idStr, mult] of Object.entries(liveScore.effectiveMultipliers)) {
      if (mult <= 0) continue;
      const id = Number(idStr);
      const stats = bundle.live[id];
      const elType =
        elementsById.get(id)?.element_type ??
        bundle.picks.find((p) => p.element === id)?.element_type ??
        3;
      if (!stats) continue;
      const pBonus = provBonus[id] ?? 0;
      const realized = computeRealizedPlayerXPts(stats, elType);
      gwActualPts += (realized.actualPts + pBonus) * mult;
      gwExpectedPts += (realized.expectedPts + pBonus) * mult;
    }
    const gwActualRounded = round2(gwActualPts);
    const gwExpectedRounded = round2(gwExpectedPts);
    const gwLuckDelta = round2(gwActualRounded - gwExpectedRounded);

    if (!biggestLuckyGw || gwLuckDelta > biggestLuckyGw.delta) {
      biggestLuckyGw = { gw, delta: gwLuckDelta };
    }
    if (!biggestUnluckyGw || gwLuckDelta < biggestUnluckyGw.delta) {
      biggestUnluckyGw = { gw, delta: gwLuckDelta };
    }

    const gwAudits = auditsByGw.get(gw) ?? [];
    const regularGwAudits = gwAudits.filter((a) => a.excludedChip === null);
    const transferRoi1Gw = regularGwAudits.reduce((s, a) => s + a.gain1Gw, 0);
    const transferRoi3Gw = regularGwAudits.reduce((s, a) => s + a.gain3Gw, 0);

    if (transferCost > 0 && chipUsed !== 'wildcard' && chipUsed !== 'freehit') {
      hitGwCount += 1;
      totalHitCost += transferCost;
      hitGwTransferGain1Gw += transferRoi1Gw;
      hitGwTransferGain3Gw += transferRoi3Gw;
    }

    totalPoints += points;
    totalNetPoints += netPoints;
    sumActualCap += actualCaptainPts;
    sumOptimalCap += optimalCaptainPts;
    sumBenchLeft += benchPointsLeft;
    sumActualPts += gwActualRounded;
    sumExpectedPts += gwExpectedRounded;

    rows.push({
      gw,
      points,
      transferCost,
      netPoints,
      overallRank,
      rankArrow,
      overallAvg: eventsById.get(gw)?.average_entry_score ?? 0,
      top10kAvg: top10kAvgByGw?.[gw] ?? null,
      chipUsed,
      captainId: effectiveCapId,
      actualCaptainPts,
      optimalCaptainId,
      optimalCaptainPts,
      captainPtsMissed,
      benchPointsLeft,
      actualPts: gwActualRounded,
      expectedPts: gwExpectedRounded,
      luckDelta: gwLuckDelta,
      transfers: gwAudits,
      transferRoi1Gw,
      transferRoi3Gw,
    });
  }

  const regularTransfers = transferAudits.filter((a) => a.excludedChip === null);
  const seasonTransferRoi1Gw = regularTransfers.reduce(
    (s, a) => s + a.gain1Gw,
    0
  );
  const seasonTransferRoi3Gw = regularTransfers.reduce(
    (s, a) => s + a.gain3Gw,
    0
  );
  const seasonTotalActual = round2(sumActualPts);
  const seasonTotalExpected = round2(sumExpectedPts);

  return {
    rows,
    transfers: transferAudits,
    summary: {
      gwsLoaded: rows.length,
      totalPoints,
      totalNetPoints,
      actualCaptainPts: sumActualCap,
      optimalCaptainPts: sumOptimalCap,
      captainPtsMissed: Math.max(0, sumOptimalCap - sumActualCap),
      captainEfficiencyPct:
        sumOptimalCap > 0 ? round1((sumActualCap / sumOptimalCap) * 100) : 100,
      totalBenchPointsLeft: sumBenchLeft,
      regularTransferCount: regularTransfers.length,
      transferRoi1Gw: seasonTransferRoi1Gw,
      transferRoi3Gw: seasonTransferRoi3Gw,
      hitPayback: {
        hitGwCount,
        totalHitCost,
        hitGwTransferGain1Gw,
        hitGwTransferGain3Gw,
        netHitPayback1Gw: hitGwTransferGain1Gw - totalHitCost,
        netHitPayback3Gw: hitGwTransferGain3Gw - totalHitCost,
      },
      totalActualPts: seasonTotalActual,
      totalExpectedPts: seasonTotalExpected,
      seasonLuckDelta: round2(seasonTotalActual - seasonTotalExpected),
      biggestLuckyGw,
      biggestUnluckyGw,
    },
  };
}
