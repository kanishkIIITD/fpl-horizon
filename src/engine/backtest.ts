import { POSITION_SHORT } from '@/engine/constants';
import { buildHorizonProjections } from '@/engine/projections';
import { computeRecentFormFromLiveGws } from '@/lib/formSnapshot';
import type {
  FixtureMarketOdds,
  FplElement,
  FplFixture,
  FplTeam,
  PositionId,
  PositionShort,
  ProjectionBreakdown,
} from '@/types/fpl';

export interface LiveGwExplainStat {
  identifier: string;
  points: number;
  value: number;
  points_modification?: number;
}

export interface LiveGwExplainFixture {
  fixture: number;
  stats: LiveGwExplainStat[];
}

export interface LiveGwElementStats {
  minutes: number;
  starts?: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  goals_conceded: number;
  own_goals: number;
  penalties_saved: number;
  penalties_missed: number;
  yellow_cards: number;
  red_cards: number;
  saves: number;
  bonus: number;
  bps: number;
  defensive_contribution?: number;
  clearances_blocks_interceptions?: number;
  tackles?: number;
  recoveries?: number;
  expected_goals: string | number;
  expected_assists: string | number;
  expected_goal_involvements?: string | number;
  expected_goals_conceded: string | number;
  total_points: number;
}

export interface LiveGwElement {
  id: number;
  stats: LiveGwElementStats;
  explain?: LiveGwExplainFixture[];
}

export interface LiveGwPayload {
  elements: LiveGwElement[];
}

export interface BacktestFixture extends FplFixture {
  team_h_score?: number | null;
  team_a_score?: number | null;
}

export interface ActualBreakdown {
  minutes: number;
  appearancePts: number;
  attackPts: number;
  cleanSheetPts: number;
  goalsConcededPenalty: number;
  savePts: number;
  defConPts: number;
  bonusPts: number;
  cardPenalty: number;
  miscPts: number;
  totalPts: number;
}

export interface CohortMetrics {
  count: number;
  meanPredicted: number;
  meanActual: number;
  meanBias: number; // pred - actual
  mae: number;
  rmse: number;
  spearmanRho: number;
  xMinsMae: number;
  xMinsBias: number; // pred - actual
}

export interface ComponentMeanBias {
  appearance: number;
  attack: number;
  cleanSheet: number;
  goalsConceded: number;
  saves: number;
  defCon: number;
  bonus: number;
  cards: number;
  unmodeledMisc: number; // 0 - actual.miscPts (since unmodeled)
}

export interface PositionalMetrics {
  position: PositionShort;
  count: number;
  meanBias: number;
  mae: number;
  rmse: number;
  componentBias: ComponentMeanBias;
}

export interface CsReliabilityBucket {
  label: string;
  min: number;
  max: number;
  count: number;
  meanPredicted: number;
  actualCsRate: number;
}

export interface CsCalibrationMetrics {
  count: number;
  actualCsRate: number;
  brierScore: number;
  climatologyBrier: number;
  brierSkillScore: number;
  buckets: CsReliabilityBucket[];
}

export interface CaptaincyMetrics {
  gwsEvaluated: number;
  modelTop1Actual: number;
  modelTop3AvgActual: number;
  formTop1Actual: number;
  oracleMaxActual: number;
  regretVsOracle: number;
  advantageOverForm: number;
}

export interface BacktestSample {
  gw: number;
  playerId: number;
  position: PositionId;
  pred: ProjectionBreakdown;
  actual: ActualBreakdown;
  ppgBaselinePred: number;
  formScore: number;
}

export interface BacktestReport {
  generatedAt: string;
  startGw: number;
  endGw: number;
  gwsEvaluated: number;
  limitations: string[];
  cohorts: {
    allActive: CohortMetrics;
    played: CohortMetrics;
    played60Plus: CohortMetrics;
  };
  ppgBaseline: {
    allActive: Pick<CohortMetrics, 'count' | 'meanPredicted' | 'meanActual' | 'meanBias' | 'mae' | 'rmse' | 'spearmanRho'>;
    played: Pick<CohortMetrics, 'count' | 'meanPredicted' | 'meanActual' | 'meanBias' | 'mae' | 'rmse' | 'spearmanRho'>;
    played60Plus: Pick<CohortMetrics, 'count' | 'meanPredicted' | 'meanActual' | 'meanBias' | 'mae' | 'rmse' | 'spearmanRho'>;
  };
  byPosition: {
    allActive: Record<PositionShort, PositionalMetrics>;
    played60Plus: Record<PositionShort, PositionalMetrics>;
  };
  cleanSheetCalibration: CsCalibrationMetrics;
  captaincy: CaptaincyMetrics;
  oddsCoverage?: { matched: number; total: number; marketWeightGw0: number };
}

const GOAL_POINTS: Record<PositionId, number> = { 1: 10, 2: 6, 3: 5, 4: 4 };
const CS_POINTS: Record<PositionId, number> = { 1: 4, 2: 4, 3: 1, 4: 0 };

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function num(v: string | number | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const p = Number.parseFloat(v);
    return Number.isFinite(p) ? p : 0;
  }
  return 0;
}

/**
 * Reconstructs every player's pre-GW-`targetGw` FplElement strictly from
 * live GW payloads `1 <= k < targetGw`, and masks fixtures `event >= targetGw`
 * as unfinished so zero lookahead data enters `buildHorizonProjections`.
 */
export function buildHistoricalStateForGw(params: {
  elements: FplElement[];
  fixtures: BacktestFixture[];
  liveByGw: Record<number, LiveGwPayload | undefined>;
  targetGw: number;
}): { histElements: FplElement[]; histFixtures: BacktestFixture[] } {
  const { elements, fixtures, liveByGw, targetGw } = params;

  const liveMaps = new Map<number, Map<number, LiveGwElementStats>>();
  for (let k = 1; k < targetGw; k++) {
    const payload = liveByGw[k];
    if (!payload?.elements) continue;
    const m = new Map<number, LiveGwElementStats>();
    for (const el of payload.elements) {
      m.set(el.id, el.stats);
    }
    liveMaps.set(k, m);
  }

  const formStart = Math.max(1, targetGw - 4);
  const formWindowLen = Math.max(0, targetGw - formStart);

  const histElements: FplElement[] = elements.map((base) => {
    let minutes = 0;
    let starts = 0;
    let goalsScored = 0;
    let assists = 0;
    let cleanSheets = 0;
    let bps = 0;
    let saves = 0;
    let yellowCards = 0;
    let redCards = 0;
    let defensiveContribution = 0;
    let cbi = 0;
    let tackles = 0;
    let recoveries = 0;
    let xg = 0;
    let xa = 0;
    let xgc = 0;
    let totalPoints = 0;
    let gwsPlayed = 0;
    let formPointsSum = 0;
    let hasDefConField = false;

    for (let k = 1; k < targetGw; k++) {
      const st = liveMaps.get(k)?.get(base.id);
      if (!st) continue;
      const mins = st.minutes ?? 0;
      minutes += mins;
      starts += st.starts !== undefined ? st.starts : mins >= 60 ? 1 : 0;
      if (mins > 0) gwsPlayed += 1;
      goalsScored += st.goals_scored ?? 0;
      assists += st.assists ?? 0;
      cleanSheets += st.clean_sheets ?? 0;
      bps += st.bps ?? 0;
      saves += st.saves ?? 0;
      yellowCards += st.yellow_cards ?? 0;
      redCards += st.red_cards ?? 0;
      if (st.defensive_contribution !== undefined) {
        hasDefConField = true;
        defensiveContribution += st.defensive_contribution;
      }
      cbi += st.clearances_blocks_interceptions ?? 0;
      tackles += st.tackles ?? 0;
      recoveries += st.recoveries ?? 0;
      xg += num(st.expected_goals);
      xa += num(st.expected_assists);
      xgc += num(st.expected_goals_conceded);
      const pts = st.total_points ?? 0;
      totalPoints += pts;
      if (k >= formStart && k < targetGw) {
        formPointsSum += pts;
      }
    }

    const factor = minutes > 0 ? 90 / minutes : 0;
    const xgi = xg + xa;
    const formAvg = formWindowLen > 0 ? formPointsSum / formWindowLen : 0;
    const ppg = gwsPlayed > 0 ? totalPoints / gwsPlayed : 0;

    return {
      ...base,
      minutes,
      starts,
      goals_scored: goalsScored,
      assists,
      clean_sheets: cleanSheets,
      bps,
      yellow_cards: yellowCards,
      red_cards: redCards,
      defensive_contribution: hasDefConField ? defensiveContribution : undefined,
      defensive_contribution_per_90: hasDefConField
        ? round4(defensiveContribution * factor)
        : undefined,
      clearances_blocks_interceptions: cbi,
      tackles,
      recoveries,
      saves_per_90: round4(saves * factor),
      expected_goals: xg.toFixed(2),
      expected_assists: xa.toFixed(2),
      expected_goal_involvements: xgi.toFixed(2),
      expected_goals_conceded: xgc.toFixed(2),
      expected_goals_per_90: round4(xg * factor),
      expected_assists_per_90: round4(xa * factor),
      expected_goal_involvements_per_90: round4(xgi * factor),
      expected_goals_conceded_per_90: round4(xgc * factor),
      total_points: totalPoints,
      form: formAvg.toFixed(1),
      points_per_game: ppg.toFixed(1),
      // Prevent current injury-flag lookahead leakage
      status: 'a',
      chance_of_playing_next_round: 100,
      chance_of_playing_this_round: 100,
      news: '',
    };
  });

  const histFixtures: BacktestFixture[] = fixtures.map((fx) => ({
    ...fx,
    finished: fx.event !== null && fx.event < targetGw ? fx.finished : false,
  }));

  // Strictly walk-forward rolling 6-GW exponentially weighted form (only GWs < targetGw)
  const recentFormByPlayer = computeRecentFormFromLiveGws(
    histElements,
    histFixtures,
    liveByGw,
    targetGw,
    6,
    0.85
  );
  for (const el of histElements) {
    el.recentForm = recentFormByPlayer[el.id];
  }

  return { histElements, histFixtures };
}

/**
 * Extracts actual GW component breakdown from `explain` (summing across fixtures for DGWs),
 * falling back to `stats` when `explain` is absent or empty.
 */
export function extractActualBreakdown(
  el: LiveGwElement,
  position: PositionId
): ActualBreakdown {
  const st = el.stats;
  const totalPts = st.total_points ?? 0;
  const minutes = st.minutes ?? 0;

  let appearancePts = 0;
  let attackPts = 0;
  let cleanSheetPts = 0;
  let goalsConcededPenalty = 0;
  let savePts = 0;
  let defConPts = 0;
  let bonusPts = 0;
  let cardPenalty = 0;

  const hasExplain = Array.isArray(el.explain) && el.explain.some((f) => f.stats?.length > 0);
  if (hasExplain && el.explain) {
    for (const fx of el.explain) {
      for (const item of fx.stats ?? []) {
        switch (item.identifier) {
          case 'minutes':
            appearancePts += item.points;
            break;
          case 'goals_scored':
          case 'assists':
            attackPts += item.points;
            break;
          case 'clean_sheets':
            cleanSheetPts += item.points;
            break;
          case 'goals_conceded':
            goalsConcededPenalty += item.points;
            break;
          case 'saves':
            savePts += item.points;
            break;
          case 'defensive_contribution':
            defConPts += item.points;
            break;
          case 'bonus':
            bonusPts += item.points;
            break;
          case 'yellow_cards':
          case 'red_cards':
            cardPenalty += item.points;
            break;
          default:
            break;
        }
      }
    }
  } else {
    appearancePts = minutes >= 60 ? 2 : minutes > 0 ? 1 : 0;
    attackPts = (st.goals_scored ?? 0) * GOAL_POINTS[position] + (st.assists ?? 0) * 3;
    cleanSheetPts = (st.clean_sheets ?? 0) * CS_POINTS[position];
    goalsConcededPenalty =
      position === 1 || position === 2 ? -Math.floor((st.goals_conceded ?? 0) / 2) : 0;
    savePts = position === 1 ? Math.floor((st.saves ?? 0) / 3) : 0;
    const defConVal = st.defensive_contribution ?? 0;
    defConPts =
      position === 2
        ? defConVal >= 10
          ? 2
          : 0
        : position === 3 || position === 4
          ? defConVal >= 12
            ? 2
            : 0
          : 0;
    bonusPts = st.bonus ?? 0;
    cardPenalty = -((st.yellow_cards ?? 0) * 1 + (st.red_cards ?? 0) * 3);
  }

  const modeledSum =
    appearancePts +
    attackPts +
    cleanSheetPts +
    goalsConcededPenalty +
    savePts +
    defConPts +
    bonusPts +
    cardPenalty;
  const miscPts = round3(totalPts - modeledSum);

  return {
    minutes,
    appearancePts,
    attackPts,
    cleanSheetPts,
    goalsConcededPenalty,
    savePts,
    defConPts,
    bonusPts,
    cardPenalty,
    miscPts,
    totalPts,
  };
}

function assignAverageRanks(values: number[]): number[] {
  const indexed = values.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j += 1;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].idx] = avgRank;
    i = j + 1;
  }
  return ranks;
}

export function computeSpearmanRho(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2 || n !== ys.length) return 0;
  const rx = assignAverageRanks(xs);
  const ry = assignAverageRanks(ys);
  const meanX = (n + 1) / 2;
  const meanY = (n + 1) / 2;
  let numSum = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - meanX;
    const dy = ry[i] - meanY;
    numSum += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return 0;
  return round4(numSum / Math.sqrt(denX * denY));
}

export function computeBasicMetrics(
  preds: number[],
  actuals: number[]
): Pick<CohortMetrics, 'count' | 'meanPredicted' | 'meanActual' | 'meanBias' | 'mae' | 'rmse' | 'spearmanRho'> {
  const n = preds.length;
  if (n === 0) {
    return {
      count: 0,
      meanPredicted: 0,
      meanActual: 0,
      meanBias: 0,
      mae: 0,
      rmse: 0,
      spearmanRho: 0,
    };
  }
  let pSum = 0;
  let aSum = 0;
  let absSum = 0;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const err = preds[i] - actuals[i];
    pSum += preds[i];
    aSum += actuals[i];
    absSum += Math.abs(err);
    sqSum += err * err;
  }
  return {
    count: n,
    meanPredicted: round3(pSum / n),
    meanActual: round3(aSum / n),
    meanBias: round3((pSum - aSum) / n),
    mae: round3(absSum / n),
    rmse: round3(Math.sqrt(sqSum / n)),
    spearmanRho: computeSpearmanRho(preds, actuals),
  };
}

export function computeCohortMetrics(samples: BacktestSample[]): CohortMetrics {
  const base = computeBasicMetrics(
    samples.map((s) => s.pred.totalXPts),
    samples.map((s) => s.actual.totalPts)
  );
  if (samples.length === 0) {
    return { ...base, xMinsMae: 0, xMinsBias: 0 };
  }
  let mAbs = 0;
  let mErr = 0;
  for (const s of samples) {
    const e = s.pred.xMins - Math.min(90, s.actual.minutes);
    mAbs += Math.abs(e);
    mErr += e;
  }
  return {
    ...base,
    xMinsMae: round3(mAbs / samples.length),
    xMinsBias: round3(mErr / samples.length),
  };
}

function computePositionalBreakdown(samples: BacktestSample[]): Record<PositionShort, PositionalMetrics> {
  const result = {} as Record<PositionShort, PositionalMetrics>;
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const key = POSITION_SHORT[pos];
    const subset = samples.filter((s) => s.position === pos);
    const n = subset.length;
    if (n === 0) {
      result[key] = {
        position: key,
        count: 0,
        meanBias: 0,
        mae: 0,
        rmse: 0,
        componentBias: {
          appearance: 0,
          attack: 0,
          cleanSheet: 0,
          goalsConceded: 0,
          saves: 0,
          defCon: 0,
          bonus: 0,
          cards: 0,
          unmodeledMisc: 0,
        },
      };
      continue;
    }

    const basic = computeBasicMetrics(
      subset.map((s) => s.pred.totalXPts),
      subset.map((s) => s.actual.totalPts)
    );
    let app = 0;
    let att = 0;
    let cs = 0;
    let gc = 0;
    let sav = 0;
    let dc = 0;
    let bon = 0;
    let cards = 0;
    let misc = 0;
    for (const s of subset) {
      app += s.pred.appearancePts - s.actual.appearancePts;
      att += s.pred.attackPts - s.actual.attackPts;
      cs += s.pred.cleanSheetPts - s.actual.cleanSheetPts;
      gc += s.pred.goalsConcededPenalty - s.actual.goalsConcededPenalty;
      sav += s.pred.savePts - s.actual.savePts;
      dc += s.pred.defConPts - s.actual.defConPts;
      bon += s.pred.bonusPts - s.actual.bonusPts;
      cards += s.pred.cardPenalty - s.actual.cardPenalty;
      misc += 0 - s.actual.miscPts;
    }
    result[key] = {
      position: key,
      count: n,
      meanBias: basic.meanBias,
      mae: basic.mae,
      rmse: basic.rmse,
      componentBias: {
        appearance: round3(app / n),
        attack: round3(att / n),
        cleanSheet: round3(cs / n),
        goalsConceded: round3(gc / n),
        saves: round3(sav / n),
        defCon: round3(dc / n),
        bonus: round3(bon / n),
        cards: round3(cards / n),
        unmodeledMisc: round3(misc / n),
      },
    };
  }
  return result;
}

export function computeCsCalibration(
  observations: Array<{ prob: number; actualCs: 0 | 1 }>
): CsCalibrationMetrics {
  const bucketDefs = [
    { label: '<15%', min: 0, max: 0.15 },
    { label: '15–25%', min: 0.15, max: 0.25 },
    { label: '25–35%', min: 0.25, max: 0.35 },
    { label: '35–45%', min: 0.35, max: 0.45 },
    { label: '45%+', min: 0.45, max: 1.01 },
  ];
  const n = observations.length;
  if (n === 0) {
    return {
      count: 0,
      actualCsRate: 0,
      brierScore: 0,
      climatologyBrier: 0,
      brierSkillScore: 0,
      buckets: bucketDefs.map((b) => ({
        ...b,
        count: 0,
        meanPredicted: 0,
        actualCsRate: 0,
      })),
    };
  }

  let actualSum = 0;
  let sqErrSum = 0;
  for (const o of observations) {
    actualSum += o.actualCs;
    sqErrSum += (o.prob - o.actualCs) ** 2;
  }
  const actualRate = actualSum / n;
  const brierScore = sqErrSum / n;
  const climatologyBrier = actualRate * (1 - actualRate);
  const bss = climatologyBrier > 0 ? 1 - brierScore / climatologyBrier : 0;

  const buckets: CsReliabilityBucket[] = bucketDefs.map((def) => {
    const items = observations.filter((o) => o.prob >= def.min && o.prob < def.max);
    if (items.length === 0) {
      return { ...def, count: 0, meanPredicted: 0, actualCsRate: 0 };
    }
    return {
      ...def,
      count: items.length,
      meanPredicted: round3(items.reduce((s, x) => s + x.prob, 0) / items.length),
      actualCsRate: round3(items.reduce((s, x) => s + x.actualCs, 0) / items.length),
    };
  });

  return {
    count: n,
    actualCsRate: round3(actualRate),
    brierScore: round4(brierScore),
    climatologyBrier: round4(climatologyBrier),
    brierSkillScore: round4(bss),
    buckets,
  };
}

export function runWalkForwardBacktest(params: {
  elements: FplElement[];
  teams: FplTeam[];
  fixtures: BacktestFixture[];
  liveByGw: Record<number, LiveGwPayload | undefined>;
  startGw: number;
  endGw: number;
  oddsByFixtureId?: Record<number, FixtureMarketOdds>;
  marketWeightGw0?: number;
}): BacktestReport {
  const {
    elements,
    teams,
    fixtures,
    liveByGw,
    startGw,
    endGw,
    oddsByFixtureId,
    marketWeightGw0 = 0.65,
  } = params;
  const elementsById = new Map(elements.map((e) => [e.id, e]));

  const allActiveSamples: BacktestSample[] = [];
  const playedSamples: BacktestSample[] = [];
  const played60Samples: BacktestSample[] = [];
  const csObservations: Array<{ prob: number; actualCs: 0 | 1 }> = [];

  let capGws = 0;
  let modelTop1Sum = 0;
  let modelTop3Sum = 0;
  let formTop1Sum = 0;
  let oracleMaxSum = 0;
  let oddsMatched = 0;
  let oddsTotal = 0;

  for (let g = startGw; g <= endGw; g++) {
    const live = liveByGw[g];
    if (!live?.elements) continue;

    const { histElements, histFixtures } = buildHistoricalStateForGw({
      elements,
      fixtures,
      liveByGw,
      targetGw: g,
    });
    const histElMap = new Map(histElements.map((e) => [e.id, e]));
    const liveMap = new Map(live.elements.map((e) => [e.id, e]));

    // Strictly pass ONLY GW g's own fixture odds (zero leakage from later GWs)
    let gwOdds: Record<number, FixtureMarketOdds> | undefined;
    if (oddsByFixtureId) {
      gwOdds = {};
      for (const fx of fixtures) {
        if (fx.event !== g || !fx.finished) continue;
        oddsTotal += 1;
        const o = oddsByFixtureId[fx.id];
        if (o) {
          gwOdds[fx.id] = o;
          oddsMatched += 1;
        }
      }
    }

    // Reuse production projection engine directly (zero duplicated math)
    const proj = buildHorizonProjections(
      histElements,
      teams,
      histFixtures,
      g,
      g,
      {},
      gwOdds,
      marketWeightGw0
    );

    // Club-match clean-sheet observations for finished fixtures in GW g
    for (const fx of fixtures) {
      if (fx.event !== g || !fx.finished) continue;
      if (fx.team_h_score == null || fx.team_a_score == null) continue;
      const homeProj = proj.clubProjections.byTeamGw
        .get(fx.team_h)
        ?.get(g)
        ?.find((m) => m.fixtureId === fx.id);
      const awayProj = proj.clubProjections.byTeamGw
        .get(fx.team_a)
        ?.get(g)
        ?.find((m) => m.fixtureId === fx.id);
      if (homeProj) {
        csObservations.push({
          prob: homeProj.cleanSheetProb,
          actualCs: fx.team_a_score === 0 ? 1 : 0,
        });
      }
      if (awayProj) {
        csObservations.push({
          prob: awayProj.cleanSheetProb,
          actualCs: fx.team_h_score === 0 ? 1 : 0,
        });
      }
    }

    const gwSamples: BacktestSample[] = [];
    for (const baseEl of elements) {
      if (baseEl.removed) continue;
      const liveEl = liveMap.get(baseEl.id);
      if (!liveEl) continue;
      const pred = proj.playerBreakdowns.get(baseEl.id)?.get(g);
      if (!pred) continue;

      const histEl = histElMap.get(baseEl.id)!;
      const actual = extractActualBreakdown(liveEl, baseEl.element_type);
      const ppgBaselinePred =
        round3(num(histEl.points_per_game) * pred.fixtureCount);
      const formScore = num(histEl.form);

      const sample: BacktestSample = {
        gw: g,
        playerId: baseEl.id,
        position: baseEl.element_type,
        pred,
        actual,
        ppgBaselinePred,
        formScore,
      };
      gwSamples.push(sample);

      if (pred.xMins >= 30 || actual.minutes >= 1) {
        allActiveSamples.push(sample);
      }
      if (actual.minutes >= 1) {
        playedSamples.push(sample);
      }
      if (actual.minutes >= 60) {
        played60Samples.push(sample);
      }
    }

    // Captaincy evaluation for GW g (eligible = players with fixtures in GW g)
    const eligible = gwSamples.filter((s) => s.pred.fixtureCount > 0);
    if (eligible.length >= 3) {
      const byModel = [...eligible].sort(
        (a, b) => b.pred.totalXPts - a.pred.totalXPts || a.playerId - b.playerId
      );
      const byForm = [...eligible].sort(
        (a, b) => b.formScore - a.formScore || a.playerId - b.playerId
      );
      const byActual = [...eligible].sort(
        (a, b) => b.actual.totalPts - a.actual.totalPts || a.playerId - b.playerId
      );
      capGws += 1;
      modelTop1Sum += byModel[0].actual.totalPts;
      modelTop3Sum +=
        (byModel[0].actual.totalPts +
          byModel[1].actual.totalPts +
          byModel[2].actual.totalPts) /
        3;
      formTop1Sum += byForm[0].actual.totalPts;
      oracleMaxSum += byActual[0].actual.totalPts;
    }
  }

  void elementsById;

  const modelTop1Actual = capGws > 0 ? round3(modelTop1Sum / capGws) : 0;
  const modelTop3AvgActual = capGws > 0 ? round3(modelTop3Sum / capGws) : 0;
  const formTop1Actual = capGws > 0 ? round3(formTop1Sum / capGws) : 0;
  const oracleMaxActual = capGws > 0 ? round3(oracleMaxSum / capGws) : 0;

  return {
    generatedAt: new Date().toISOString(),
    startGw,
    endGw,
    gwsEvaluated: capGws,
    limitations: [
      'Historical pre-deadline injury/suspension flags are unavailable from the public FPL API; status="a" and chance=100% are used for walk-forward replay.',
      'Historical FPL team strength_overall_home/away snapshots are unavailable; current bootstrap team metadata is used alongside strictly walk-forward xG/xGC.',
      'All player per-90 rates, form (4-GW avg), points_per_game, minutes, starts, and finished fixture flags are strictly reconstructed from GWs < targetGw.',
    ],
    cohorts: {
      allActive: computeCohortMetrics(allActiveSamples),
      played: computeCohortMetrics(playedSamples),
      played60Plus: computeCohortMetrics(played60Samples),
    },
    ppgBaseline: {
      allActive: computeBasicMetrics(
        allActiveSamples.map((s) => s.ppgBaselinePred),
        allActiveSamples.map((s) => s.actual.totalPts)
      ),
      played: computeBasicMetrics(
        playedSamples.map((s) => s.ppgBaselinePred),
        playedSamples.map((s) => s.actual.totalPts)
      ),
      played60Plus: computeBasicMetrics(
        played60Samples.map((s) => s.ppgBaselinePred),
        played60Samples.map((s) => s.actual.totalPts)
      ),
    },
    byPosition: {
      allActive: computePositionalBreakdown(allActiveSamples),
      played60Plus: computePositionalBreakdown(played60Samples),
    },
    cleanSheetCalibration: computeCsCalibration(csObservations),
    captaincy: {
      gwsEvaluated: capGws,
      modelTop1Actual,
      modelTop3AvgActual,
      formTop1Actual,
      oracleMaxActual,
      regretVsOracle: round3(oracleMaxActual - modelTop1Actual),
      advantageOverForm: round3(modelTop1Actual - formTop1Actual),
    },
    ...(oddsByFixtureId
      ? {
          oddsCoverage: {
            matched: oddsMatched,
            total: oddsTotal,
            marketWeightGw0,
          },
        }
      : {}),
  };
}
