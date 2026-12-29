import { TOTAL_GAMEWEEKS } from '@/engine/constants';
import { buildDixonColesMatrix } from '@/engine/odds';
import type {
  ClubMatchProjection,
  FixtureMarketOdds,
  FplElement,
  FplFixture,
  FplTeam,
  PositionId,
  ProjectionBreakdown,
} from '@/types/fpl';

const DEFAULT_LEAGUE_AVG_GOALS = 1.38;
const HOME_ATTACK_FACTOR = 1.09;
const AWAY_ATTACK_FACTOR = 0.91;

const GOAL_POINTS: Record<PositionId, number> = {
  1: 10,
  2: 6,
  3: 5,
  4: 4,
};

const CS_POINTS: Record<PositionId, number> = {
  1: 4,
  2: 4,
  3: 1,
  4: 0,
};

const DEFCON_THRESHOLD: Record<PositionId, number | null> = {
  1: null,
  2: 10,
  3: 12,
  4: 12,
};

// Bayesian shrinkage priors (per-90 rates) with signal-variance-tuned pseudo-minutes
const PRIOR_MINS = 220;
const DEFCON_PRIOR_MINS = 180;
const SAVES_PRIOR_MINS = 270;
const BPS_PRIOR_MINS = 270;
const CARD_PRIOR_MINS = 540;

const FANTASY_ASSIST_MULT = 1.2;

const PRIOR_XG90: Record<PositionId, number> = { 1: 0, 2: 0.05, 3: 0.18, 4: 0.4 };
const PRIOR_XA90: Record<PositionId, number> = { 1: 0, 2: 0.07, 3: 0.14, 4: 0.09 };
const PRIOR_DEFCON90: Record<PositionId, number> = { 1: 0, 2: 7.4, 3: 6.8, 4: 3.5 };
const PRIOR_SAVES90: Record<PositionId, number> = { 1: 2.7, 2: 0, 3: 0, 4: 0 };
const PRIOR_BPS90: Record<PositionId, number> = { 1: 18, 2: 17, 3: 15, 4: 15 };
const PRIOR_YC90: Record<PositionId, number> = { 1: 0.04, 2: 0.17, 3: 0.16, 4: 0.10 };
const PRIOR_RC90: Record<PositionId, number> = { 1: 0.003, 2: 0.008, 3: 0.006, 4: 0.005 };

// 2026/27 FPL BPS rules: FWD goal = 24 BPS, MID = 18, DEF = 12; CS bonus tuned for GKP/DEF
const ATT_BONUS_MULT: Record<PositionId, number> = { 1: 0.05, 2: 0.06, 3: 0.13, 4: 0.23 };
const CS_BONUS_MULT: Record<PositionId, number> = { 1: 0.28, 2: 0.22, 3: 0, 4: 0 };

function shrinkPer90(
  rawRate: number,
  minutes: number,
  priorRate: number,
  priorMins = PRIOR_MINS
): number {
  const safeMins = Math.max(0, minutes);
  return (rawRate * safeMins + priorRate * priorMins) / (safeMins + priorMins);
}

/**
 * Exact expectation E[floor(X / k)] for X ~ Poisson(lambda).
 */
export function expectedFloorDivPoisson(lambda: number, k: number): number {
  if (lambda <= 0 || k <= 0) return 0;
  const maxN = Math.ceil(lambda + 6 * Math.sqrt(lambda) + k + 10);
  let term = Math.exp(-lambda);
  let sum = 0;
  for (let n = 1; n <= maxN; n++) {
    term *= lambda / n;
    if (n >= k) {
      sum += Math.floor(n / k) * term;
    }
  }
  return sum;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Exact Poisson tail probability P(X >= threshold) for X ~ Poisson(lambda).
 */
export function poissonTailProbability(lambda: number, threshold: number): number {
  if (lambda <= 0 || threshold <= 0) return threshold <= 0 ? 1 : 0;
  let term = Math.exp(-lambda);
  let cdf = term;
  for (let k = 1; k < threshold; k++) {
    term *= lambda / k;
    cdf += term;
  }
  return clamp(1 - cdf, 0, 1);
}

function scoreToAttackFdr(xgFor: number): number {
  if (xgFor >= 2.05) return 1;
  if (xgFor >= 1.65) return 2;
  if (xgFor >= 1.25) return 3;
  if (xgFor >= 0.95) return 4;
  return 5;
}

function scoreToDefenseFdr(csProb: number): number {
  if (csProb >= 0.39) return 1;
  if (csProb >= 0.3) return 2;
  if (csProb >= 0.22) return 3;
  if (csProb >= 0.15) return 4;
  return 5;
}

export interface ClubProjectionsResult {
  leagueAvgGoals: number;
  matchesPlayedByTeam: Map<number, number>;
  baselineGoalsForByTeam?: Map<number, number>;
  baselineGoalsAgainstByTeam?: Map<number, number>;
  byTeamGw: Map<number, Map<number, ClubMatchProjection[]>>;
}

/**
 * Computes Poisson club match projections (xG For, xG Against, CS%, Attack/Defense FDR).
 * Adapts cleanly when 2026/27 `teams[].strength_attack_*` fields are 0 by deriving
 * team attack/defense ratios from aggregated season player xG/xGC blended with
 * `strength_overall_home/away`.
 */
export function buildClubMatchProjections(
  teams: FplTeam[],
  elements: FplElement[],
  fixtures: FplFixture[],
  startGw: number,
  endGw: number,
  oddsByFixtureId?: Record<number, FixtureMarketOdds>,
  marketWeightGw0 = 0.75
): ClubProjectionsResult {
  const teamsById = new Map<number, FplTeam>(teams.map((t) => [t.id, t]));
  const matchesPlayedByTeam = new Map<number, number>();

  for (const fx of fixtures) {
    if (!fx.finished || fx.event === null) continue;
    matchesPlayedByTeam.set(
      fx.team_h,
      (matchesPlayedByTeam.get(fx.team_h) ?? 0) + 1
    );
    matchesPlayedByTeam.set(
      fx.team_a,
      (matchesPlayedByTeam.get(fx.team_a) ?? 0) + 1
    );
  }

  // Fallback to player max starts if fixture finished flags aren't populated (e.g. minimal tests)
  const maxStartsByTeam = new Map<number, number>();
  const teamXgSum = new Map<number, number>();
  const teamXgcSum = new Map<number, number>();
  const teamMinutesSum = new Map<number, number>();

  for (const el of elements) {
    if (el.removed) continue;
    const prevMax = maxStartsByTeam.get(el.team) ?? 0;
    if (el.starts > prevMax) maxStartsByTeam.set(el.team, el.starts);

    const xg = Number.parseFloat(el.expected_goals) || 0;
    teamXgSum.set(el.team, (teamXgSum.get(el.team) ?? 0) + xg);

    if (el.minutes > 0) {
      const xgc = Number.parseFloat(el.expected_goals_conceded) || 0;
      teamXgcSum.set(el.team, (teamXgcSum.get(el.team) ?? 0) + xgc);
      teamMinutesSum.set(
        el.team,
        (teamMinutesSum.get(el.team) ?? 0) + el.minutes
      );
    }
  }

  for (const t of teams) {
    const mp = matchesPlayedByTeam.get(t.id) ?? 0;
    if (mp === 0) {
      matchesPlayedByTeam.set(t.id, maxStartsByTeam.get(t.id) ?? 0);
    }
  }

  // Team xG/match and normalized xGC/match = sum(player.xGC) / (sum(player.minutes) / 90)
  const rawXgRate = new Map<number, number>();
  const rawXgcRate = new Map<number, number>();
  let xgRateSum = 0;
  let xgRateCount = 0;
  let xgcRateSum = 0;
  let xgcRateCount = 0;

  for (const t of teams) {
    const mp = matchesPlayedByTeam.get(t.id) ?? 0;
    if (mp > 0) {
      const xgRate = (teamXgSum.get(t.id) ?? 0) / mp;
      if (xgRate > 0) {
        rawXgRate.set(t.id, xgRate);
        xgRateSum += xgRate;
        xgRateCount += 1;
      }
      const totalMins = teamMinutesSum.get(t.id) ?? 0;
      const totalXgc = teamXgcSum.get(t.id) ?? 0;
      if (totalMins >= 90 && totalXgc > 0) {
        const xgcRate = totalXgc / (totalMins / 90);
        rawXgcRate.set(t.id, xgcRate);
        xgcRateSum += xgcRate;
        xgcRateCount += 1;
      }
    }
  }

  const avgXg =
    xgRateCount > 0 ? xgRateSum / xgRateCount : DEFAULT_LEAGUE_AVG_GOALS;
  const avgXgc =
    xgcRateCount > 0 ? xgcRateSum / xgcRateCount : DEFAULT_LEAGUE_AVG_GOALS;
  const leagueAvgGoals = clamp(
    (avgXg + avgXgc) / 2,
    1.1,
    1.7
  );

  // Check whether official attack/defence strength fields are populated
  const hasExplicitStrengths = teams.some(
    (t) =>
      (t.strength_attack_home ?? 0) > 0 &&
      (t.strength_defence_home ?? 0) > 0
  );

  const avgAttH = hasExplicitStrengths
    ? teams.reduce((s, t) => s + (t.strength_attack_home ?? 1100), 0) /
      Math.max(1, teams.length)
    : 1;
  const avgAttA = hasExplicitStrengths
    ? teams.reduce((s, t) => s + (t.strength_attack_away ?? 1100), 0) /
      Math.max(1, teams.length)
    : 1;
  const avgDefH = hasExplicitStrengths
    ? teams.reduce((s, t) => s + (t.strength_defence_home ?? 1100), 0) /
      Math.max(1, teams.length)
    : 1;
  const avgDefA = hasExplicitStrengths
    ? teams.reduce((s, t) => s + (t.strength_defence_away ?? 1100), 0) /
      Math.max(1, teams.length)
    : 1;

  const avgOverallH =
    teams.reduce((s, t) => s + (t.strength_overall_home || 3), 0) /
    Math.max(1, teams.length);
  const avgOverallA =
    teams.reduce((s, t) => s + (t.strength_overall_away || 3), 0) /
    Math.max(1, teams.length);

  function getRatios(teamId: number, isHome: boolean): { att: number; def: number } {
    const t = teamsById.get(teamId);
    const mp = matchesPlayedByTeam.get(teamId) ?? 0;
    // Shrink early-season data toward league mean (de-overdispersed from mp/6 -> mp/12)
    const sampleWeight = clamp(mp / 12, 0, 1);

    const xg = rawXgRate.get(teamId);
    const xgc = rawXgcRate.get(teamId);
    const xgRatio =
      xg !== undefined && avgXg > 0
        ? 1 + (clamp(xg / avgXg, 0.55, 1.85) - 1) * sampleWeight
        : 1;
    const xgcRatio =
      xgc !== undefined && avgXgc > 0
        ? 1 + (clamp(xgc / avgXgc, 0.55, 1.85) - 1) * sampleWeight
        : 1;

    let rawAtt: number;
    let rawDef: number;

    if (hasExplicitStrengths && t) {
      const sAtt = isHome
        ? (t.strength_attack_home ?? avgAttH) / avgAttH
        : (t.strength_attack_away ?? avgAttA) / avgAttA;
      // In FPL strength_defence, higher number = stronger defense -> lower conceded
      const sDefRaw = isHome
        ? (t.strength_defence_home ?? avgDefH) / avgDefH
        : (t.strength_defence_away ?? avgDefA) / avgDefA;
      const sDef = sDefRaw > 0 ? 1 / sDefRaw : 1;
      rawAtt = clamp(0.6 * xgRatio + 0.4 * sAtt, 0.55, 1.85);
      rawDef = clamp(0.6 * xgcRatio + 0.4 * sDef, 0.55, 1.85);
    } else {
      // Fallback blend using overall 1-5 strength when attack/defence fields are 0
      const overallRaw = t
        ? (isHome ? t.strength_overall_home || avgOverallH : t.strength_overall_away || avgOverallA) /
          (isHome ? avgOverallH : avgOverallA)
        : 1;
      const overallAtt = clamp(Math.pow(overallRaw, 0.55), 0.72, 1.38);
      const overallDef = clamp(Math.pow(1 / Math.max(0.5, overallRaw), 0.55), 0.72, 1.38);

      const xgWeight = xg !== undefined ? 0.75 : 0;
      const xgcWeight = xgc !== undefined ? 0.75 : 0;

      rawAtt = clamp(xgWeight * xgRatio + (1 - xgWeight) * overallAtt, 0.55, 1.85);
      rawDef = clamp(xgcWeight * xgcRatio + (1 - xgcWeight) * overallDef, 0.55, 1.85);
    }

    // Damp extreme club multipliers toward 1.0 to avoid overdispersed CS% predictions
    return {
      att: clamp(Math.pow(Math.max(0.25, rawAtt), 0.8), 0.65, 1.55),
      def: clamp(Math.pow(Math.max(0.25, rawDef), 0.8), 0.65, 1.55),
    };
  }

  const byTeamGw = new Map<number, Map<number, ClubMatchProjection[]>>();
  const add = (proj: ClubMatchProjection) => {
    let byGw = byTeamGw.get(proj.teamId);
    if (!byGw) {
      byGw = new Map<number, ClubMatchProjection[]>();
      byTeamGw.set(proj.teamId, byGw);
    }
    const existing = byGw.get(proj.gw);
    if (existing) existing.push(proj);
    else byGw.set(proj.gw, [proj]);
  };

  for (const fx of fixtures) {
    if (fx.event === null || fx.event < startGw || fx.event > endGw) continue;

    const home = getRatios(fx.team_h, true);
    const away = getRatios(fx.team_a, false);

    const lambdaHomeXg = clamp(
      leagueAvgGoals * HOME_ATTACK_FACTOR * home.att * away.def,
      0.35,
      3.6
    );
    const lambdaAwayXg = clamp(
      leagueAvgGoals * AWAY_ATTACK_FACTOR * away.att * home.def,
      0.3,
      3.2
    );

    const odds = oddsByFixtureId?.[fx.id];
    let lambdaHome = lambdaHomeXg;
    let lambdaAway = lambdaAwayXg;
    let csHome = clamp(Math.exp(-lambdaAwayXg), 0.03, 0.7);
    let csAway = clamp(Math.exp(-lambdaHomeXg), 0.03, 0.7);
    let oddsBlended = false;

    if (odds) {
      const gwOffset = fx.event - startGw;
      const marketWeight =
        gwOffset <= 0 ? clamp(marketWeightGw0, 0, 1) : gwOffset === 1 ? 0.45 : 0.25;
      lambdaHome = clamp(
        marketWeight * odds.homeLambda + (1 - marketWeight) * lambdaHomeXg,
        0.3,
        3.8
      );
      lambdaAway = clamp(
        marketWeight * odds.awayLambda + (1 - marketWeight) * lambdaAwayXg,
        0.25,
        3.5
      );
      const dc = buildDixonColesMatrix(lambdaHome, lambdaAway);
      csHome = clamp(dc.homeCs, 0.03, 0.72);
      csAway = clamp(dc.awayCs, 0.03, 0.72);
      oddsBlended = true;
    }

    const homeTeam = teamsById.get(fx.team_h);
    const awayTeam = teamsById.get(fx.team_a);

    add({
      fixtureId: fx.id,
      gw: fx.event,
      teamId: fx.team_h,
      opponentId: fx.team_a,
      opponentShort: awayTeam?.short_name ?? `T${fx.team_a}`,
      isHome: true,
      difficulty: fx.team_h_difficulty,
      projectedGoalsFor: round2(lambdaHome),
      projectedGoalsAgainst: round2(lambdaAway),
      cleanSheetProb: round2(csHome),
      attackFdr: scoreToAttackFdr(lambdaHome),
      defenseFdr: scoreToDefenseFdr(csHome),
      oddsBlended,
    });

    add({
      fixtureId: fx.id,
      gw: fx.event,
      teamId: fx.team_a,
      opponentId: fx.team_h,
      opponentShort: homeTeam?.short_name ?? `T${fx.team_h}`,
      isHome: false,
      difficulty: fx.team_a_difficulty,
      projectedGoalsFor: round2(lambdaAway),
      projectedGoalsAgainst: round2(lambdaHome),
      cleanSheetProb: round2(csAway),
      attackFdr: scoreToAttackFdr(lambdaAway),
      defenseFdr: scoreToDefenseFdr(csAway),
      oddsBlended,
    });
  }

  const baselineGoalsForByTeam = new Map<number, number>();
  const baselineGoalsAgainstByTeam = new Map<number, number>();
  for (const t of teams) {
    const h = getRatios(t.id, true);
    const a = getRatios(t.id, false);
    baselineGoalsForByTeam.set(
      t.id,
      round2(clamp(leagueAvgGoals * ((h.att + a.att) / 2), 0.35, 3.6))
    );
    baselineGoalsAgainstByTeam.set(
      t.id,
      round2(clamp(leagueAvgGoals * ((h.def + a.def) / 2), 0.3, 3.2))
    );
  }

  return {
    leagueAvgGoals,
    matchesPlayedByTeam,
    baselineGoalsForByTeam,
    baselineGoalsAgainstByTeam,
    byTeamGw,
  };
}

export interface PlayerMinutesResult {
  xMins: number;
  pPlay: number;
  condMins: number;
  unflaggedXMins: number;
}

export interface ClubGwAttackContext {
  shareMultByPlayerId: Map<number, number>;
  promotedPenShareByPlayerId: Map<number, number>;
}

function computeShrunkXg90(element: FplElement): number {
  const seasonXg90 =
    element.expected_goals_per_90 !== undefined
      ? element.expected_goals_per_90
      : element.minutes > 0
        ? ((Number.parseFloat(element.expected_goals) || 0) / element.minutes) * 90
        : 0;
  const rf = element.recentForm;
  const recentScale =
    rf && rf.recentMinutes > 0 ? clamp(rf.recentMinutes / 360, 0, 1) : 0;
  const attRecentW = 0.12 * recentScale;
  const rawXg90 =
    rf && attRecentW > 0
      ? attRecentW * rf.xg90 + (1 - attRecentW) * seasonXg90
      : seasonXg90;
  return shrinkPer90(
    rawXg90,
    element.minutes,
    PRIOR_XG90[element.element_type],
    PRIOR_MINS
  );
}

/**
 * Pure helper computing both active expected minutes (honoring flags & overrides)
 * and unflagged baseline minutes (ignoring injury/suspension/doubtful flags & overrides).
 */
export function computePlayerMinutes(
  element: FplElement,
  gw: number,
  clubProjections: ClubProjectionsResult,
  minutesOverrides: Record<number, number> = {},
  startGw?: number
): PlayerMinutesResult {
  const overrideMins = minutesOverrides[element.id];
  const isFirstGwOfHorizon = startGw === undefined || gw === startGw;
  const isHardUnavailable =
    element.status === 'i' ||
    element.status === 'u' ||
    element.status === 'n';
  const isShortTermZero =
    element.status === 's' ||
    (element.status === 'd' && element.chance_of_playing_next_round === 0);

  const teamMatches = clubProjections.matchesPlayedByTeam.get(element.team) ?? 0;
  const perStartMins =
    element.starts > 0 ? clamp(element.minutes / element.starts, 0, 90) : 0;
  const perMatchMins =
    teamMatches > 0 ? clamp(element.minutes / teamMatches, 0, 90) : perStartMins;
  const recentFormScore = Number.parseFloat(element.form) || 0;
  const rf = element.recentForm;

  const computeBaseAndUnflagged = (forceHealthy: boolean): {
    xMins: number;
    pPlay: number;
    condMins: number;
  } => {
    const eligibleReturning =
      (forceHealthy ||
        element.status === 'a' ||
        (!isFirstGwOfHorizon && isShortTermZero)) &&
      element.starts > 0 &&
      perStartMins > perMatchMins &&
      (element.starts >= 2 || recentFormScore >= 2.0);
    const blendWeight = eligibleReturning
      ? clamp(element.starts / 4, 0, 1) * 0.65
      : 0;
    const seasonBaseMins =
      blendWeight > 0
        ? (1 - blendWeight) * perMatchMins + blendWeight * perStartMins
        : perMatchMins;

    let availability = 1;
    if (!forceHealthy) {
      if (isShortTermZero && !isFirstGwOfHorizon) {
        availability = element.status === 's' ? 1 : 0.75;
      } else if (element.status === 'd') {
        availability = (element.chance_of_playing_next_round ?? 50) / 100;
      } else if (
        element.chance_of_playing_next_round !== null &&
        element.chance_of_playing_next_round < 100
      ) {
        availability = element.chance_of_playing_next_round / 100;
      }
    }

    if (rf && rf.gwsIncluded >= 2) {
      const recentWeight = clamp(rf.gwsIncluded / 4, 0, 1) * 0.55;
      if (rf.ewmPlayRate !== undefined && rf.ewmMinsWhenPlayed !== undefined) {
        const seasonMinsWhenPlayed =
          element.starts > 0
            ? clamp(element.minutes / element.starts, 0, 90)
            : seasonBaseMins;
        const seasonPlayRate =
          seasonMinsWhenPlayed > 0
            ? clamp(seasonBaseMins / Math.max(30, seasonMinsWhenPlayed), 0, 1)
            : 0;
        const pPlayRaw =
          (1 - recentWeight) * seasonPlayRate + recentWeight * rf.ewmPlayRate;
        const minsWhenPlayedWeight =
          rf.ewmPlayRate > 0
            ? recentWeight * clamp(rf.ewmPlayRate / 0.5, 0, 1)
            : 0;
        const minsGivenPlayed =
          rf.ewmPlayRate > 0
            ? (1 - minsWhenPlayedWeight) * seasonMinsWhenPlayed +
              minsWhenPlayedWeight * rf.ewmMinsWhenPlayed
            : seasonMinsWhenPlayed;
        const pPlay = clamp(pPlayRaw * availability, 0, 1);
        const condMins = clamp(minsGivenPlayed, 0, 90);
        return {
          xMins: Math.round(clamp(pPlay * condMins, 0, 90)),
          pPlay,
          condMins,
        };
      }
      const baseMins = recentWeight * rf.ewmMins + (1 - recentWeight) * seasonBaseMins;
      const xMins = Math.round(clamp(baseMins * availability, 0, 90));
      return { xMins, pPlay: 1, condMins: xMins };
    }

    const xMins = Math.round(clamp(seasonBaseMins * availability, 0, 90));
    return { xMins, pPlay: 1, condMins: xMins };
  };

  const unflaggedXMins = computeBaseAndUnflagged(true).xMins;

  if (overrideMins !== undefined) {
    const xMins = Math.round(clamp(overrideMins, 0, 90));
    return { xMins, pPlay: 1, condMins: xMins, unflaggedXMins };
  }
  if (
    isHardUnavailable ||
    (isShortTermZero && isFirstGwOfHorizon) ||
    (!isShortTermZero &&
      element.chance_of_playing_next_round === 0 &&
      isFirstGwOfHorizon)
  ) {
    return { xMins: 0, pPlay: 0, condMins: 0, unflaggedXMins };
  }

  const active = computeBaseAndUnflagged(false);
  return { ...active, unflaggedXMins };
}

/**
 * Pre-pass computing per-(club, gw) active xG share renormalization and dynamic
 * backup penalty taker promotion. Healthy clubs with no flags/overrides stay strictly at 1.0.
 */
export function buildClubAttackContexts(
  elements: FplElement[],
  clubProjections: ClubProjectionsResult,
  startGw: number,
  endGw: number,
  minutesOverrides: Record<number, number> = {}
): Map<number, Map<number, ClubGwAttackContext>> {
  const byTeam = new Map<number, FplElement[]>();
  for (const el of elements) {
    if (el.removed) continue;
    const arr = byTeam.get(el.team);
    if (arr) arr.push(el);
    else byTeam.set(el.team, [el]);
  }

  const result = new Map<number, Map<number, ClubGwAttackContext>>();
  const elasticityFor = (pos: PositionId): number =>
    pos === 4 ? 1.0 : pos === 3 ? 0.75 : pos === 2 ? 0.15 : 0;
  const maxBoostFor = (pos: PositionId): number =>
    pos === 4 ? 1.22 : pos === 3 ? 1.18 : pos === 2 ? 1.04 : 1.0;

  for (const [teamId, teamEls] of byTeam.entries()) {
    const gwMap = clubProjections.byTeamGw.get(teamId);
    if (!gwMap) continue;

    const ctxByGw = new Map<number, ClubGwAttackContext>();
    for (let gw = startGw; gw <= endGw; gw++) {
      const matches = gwMap.get(gw);
      if (!matches || matches.length === 0) continue;

      const hasOddsBlended = matches.some((m) => Boolean(m.oddsBlended));
      let healthyTeamXg = 0;
      let activeTeamXg = 0;
      let activeElasticXg = 0;

      const playerInfos: Array<{ el: FplElement; mins: PlayerMinutesResult }> = [];
      for (const el of teamEls) {
        const mins = computePlayerMinutes(el, gw, clubProjections, minutesOverrides, startGw);
        const xg90 = computeShrunkXg90(el);
        const elasticity = elasticityFor(el.element_type);
        healthyTeamXg += xg90 * (mins.unflaggedXMins / 90);
        activeTeamXg += xg90 * (mins.xMins / 90);
        activeElasticXg += xg90 * (mins.xMins / 90) * elasticity;
        playerInfos.push({ el, mins });
      }

      const shareMultByPlayerId = new Map<number, number>();
      const deltaXg = healthyTeamXg - activeTeamXg;

      if (deltaXg > 0.02) {
        const absorbRate = hasOddsBlended ? 0.7 : 0.55;
        const absorbedXg = deltaXg * absorbRate;
        const boostScale = activeElasticXg > 0.15 ? absorbedXg / activeElasticXg : 0;
        for (const { el } of playerInfos) {
          const elasticity = elasticityFor(el.element_type);
          const mult = clamp(
            1 + boostScale * elasticity,
            1.0,
            maxBoostFor(el.element_type)
          );
          shareMultByPlayerId.set(el.id, mult);
        }
      } else if (deltaXg < -0.05) {
        const excessRatio = -deltaXg / Math.max(0.4, activeTeamXg);
        for (const { el } of playerInfos) {
          const elasticity = elasticityFor(el.element_type);
          const mult = clamp(1 - 0.5 * excessRatio * elasticity, 0.88, 1.0);
          shareMultByPlayerId.set(el.id, mult);
        }
      } else {
        for (const { el } of playerInfos) {
          shareMultByPlayerId.set(el.id, 1.0);
        }
      }

      // Dynamic penalty duty promotion (only when a listed penalties_order === 1 exists)
      const promotedPenShareByPlayerId = new Map<number, number>();
      const primaryCandidates = playerInfos
        .filter((p) => p.el.penalties_order === 1)
        .sort(
          (a, b) =>
            b.mins.unflaggedXMins - a.mins.unflaggedXMins || a.el.id - b.el.id
        );
      if (primaryCandidates.length > 0) {
        const primary = primaryCandidates[0];
        const primaryAvail = clamp(primary.mins.xMins / 60, 0, 1);
        if (primaryAvail < 1) {
          const order2 = playerInfos
            .filter((p) => p.el.penalties_order === 2 && p.mins.xMins >= 15)
            .sort((a, b) => b.mins.xMins - a.mins.xMins || a.el.id - b.el.id);
          const order3 = playerInfos
            .filter((p) => p.el.penalties_order === 3 && p.mins.xMins >= 15)
            .sort((a, b) => b.mins.xMins - a.mins.xMins || a.el.id - b.el.id);
          const backup = order2[0] ?? order3[0];
          if (backup) {
            promotedPenShareByPlayerId.set(backup.el.id, 1 - primaryAvail);
          }
        }
      }

      ctxByGw.set(gw, { shareMultByPlayerId, promotedPenShareByPlayerId });
    }

    if (ctxByGw.size > 0) {
      result.set(teamId, ctxByGw);
    }
  }

  return result;
}

/**
 * Computes transparent component-by-component expected points (xPts) for one player in one GW.
 */
export function computePlayerProjection(
  element: FplElement,
  gw: number,
  clubProjections: ClubProjectionsResult,
  minutesOverrides: Record<number, number> = {},
  startGw?: number,
  clubAttackContext?: ClubGwAttackContext
): ProjectionBreakdown {
  const matches = clubProjections.byTeamGw.get(element.team)?.get(gw) ?? [];
  const opponentsLabel =
    matches.length === 0
      ? 'BGW'
      : matches
          .map((m) => `${m.opponentShort}(${m.isHome ? 'H' : 'A'})`)
          .join(' + ');

  if (matches.length === 0) {
    return {
      playerId: element.id,
      gw,
      fixtureCount: 0,
      opponentsLabel,
      xMins: 0,
      appearancePts: 0,
      attackPts: 0,
      cleanSheetPts: 0,
      goalsConcededPenalty: 0,
      savePts: 0,
      defConPts: 0,
      bonusPts: 0,
      cardPenalty: 0,
      totalXPts: 0,
      xgShareMult: 1,
    };
  }

  const overrideMins = minutesOverrides[element.id];
  const { xMins, pPlay, condMins } = computePlayerMinutes(
    element,
    gw,
    clubProjections,
    minutesOverrides,
    startGw
  );

  if (xMins <= 0) {
    return {
      playerId: element.id,
      gw,
      fixtureCount: matches.length,
      opponentsLabel,
      xMins: 0,
      appearancePts: 0,
      attackPts: 0,
      cleanSheetPts: 0,
      goalsConcededPenalty: 0,
      savePts: 0,
      defConPts: 0,
      bonusPts: 0,
      cardPenalty: 0,
      totalXPts: 0,
      xgShareMult: 1,
    };
  }

  const minsRatio = xMins / 90;
  const condMinsRatio = condMins / 90;
  // Evaluate nonlinear/threshold curves conditionally on playing to eliminate Jensen's Inequality
  const pAppear = pPlay * smoothstep(0, 40, condMins);
  const p60 = pPlay * smoothstep(35, 85, condMins);
  const perFixtureApp = pAppear + p60;

  // Underlying per-90 rates with recency blend + Bayesian shrinkage toward positional priors
  const seasonXg90 =
    element.expected_goals_per_90 !== undefined
      ? element.expected_goals_per_90
      : element.minutes > 0
        ? ((Number.parseFloat(element.expected_goals) || 0) / element.minutes) * 90
        : 0;
  const seasonXa90 =
    element.expected_assists_per_90 !== undefined
      ? element.expected_assists_per_90
      : element.minutes > 0
        ? ((Number.parseFloat(element.expected_assists) || 0) / element.minutes) * 90
        : 0;

  const rf = element.recentForm;
  const recentScale =
    rf && rf.recentMinutes > 0 ? clamp(rf.recentMinutes / 360, 0, 1) : 0;
  const attRecentW = 0.12 * recentScale;
  const stableRecentW = 0.35 * recentScale;

  const rawXg90 =
    rf && attRecentW > 0
      ? attRecentW * rf.xg90 + (1 - attRecentW) * seasonXg90
      : seasonXg90;
  const rawXa90 =
    rf && attRecentW > 0
      ? attRecentW * rf.xa90 + (1 - attRecentW) * seasonXa90
      : seasonXa90;

  const xg90 = shrinkPer90(
    rawXg90,
    element.minutes,
    PRIOR_XG90[element.element_type],
    PRIOR_MINS
  );
  const xa90 = shrinkPer90(
    rawXa90,
    element.minutes,
    PRIOR_XA90[element.element_type],
    PRIOR_MINS
  );

  // For flagged players overridden to play despite 0 season minutes, fallback gently to form
  const fallbackRate =
    seasonXg90 === 0 && seasonXa90 === 0 && element.minutes === 0 && overrideMins !== undefined
      ? Math.max(0, (Number.parseFloat(element.form) || 0) * 0.08)
      : 0;

  // Only shrink DefCon/Saves when the official field is present on the element
  const blendedDefcon90 =
    element.defensive_contribution_per_90 !== undefined
      ? rf && stableRecentW > 0
        ? stableRecentW * rf.defcon90 +
          (1 - stableRecentW) * element.defensive_contribution_per_90
        : element.defensive_contribution_per_90
      : undefined;
  const defcon90 =
    blendedDefcon90 !== undefined
      ? shrinkPer90(
          blendedDefcon90,
          element.minutes,
          PRIOR_DEFCON90[element.element_type],
          DEFCON_PRIOR_MINS
        )
      : 0;

  const blendedSaves90 =
    element.element_type === 1 && element.saves_per_90 !== undefined
      ? rf && stableRecentW > 0
        ? stableRecentW * rf.saves90 + (1 - stableRecentW) * element.saves_per_90
        : element.saves_per_90
      : undefined;
  const saves90 =
    blendedSaves90 !== undefined
      ? shrinkPer90(blendedSaves90, element.minutes, PRIOR_SAVES90[1], SAVES_PRIOR_MINS)
      : 0;

  const defconThreshold = DEFCON_THRESHOLD[element.element_type];
  const seasonBps90 =
    element.minutes > 0 && element.bps !== undefined
      ? (element.bps / element.minutes) * 90
      : 0;
  const rawBps90 =
    rf && stableRecentW > 0
      ? stableRecentW * rf.bps90 + (1 - stableRecentW) * seasonBps90
      : seasonBps90;
  const bps90 =
    element.bps !== undefined
      ? shrinkPer90(
          rawBps90,
          element.minutes,
          PRIOR_BPS90[element.element_type],
          BPS_PRIOR_MINS
        )
      : 0;

  // Expected card penalty (heavy shrinkage toward positional priors)
  const rawYc90 =
    element.minutes > 0 ? ((element.yellow_cards ?? 0) / element.minutes) * 90 : 0;
  const rawRc90 =
    element.minutes > 0 ? ((element.red_cards ?? 0) / element.minutes) * 90 : 0;
  const yc90 = shrinkPer90(
    rawYc90,
    element.minutes,
    PRIOR_YC90[element.element_type],
    CARD_PRIOR_MINS
  );
  const rc90 = shrinkPer90(
    rawRc90,
    element.minutes,
    PRIOR_RC90[element.element_type],
    CARD_PRIOR_MINS
  );

  const goalWeight = GOAL_POINTS[element.element_type];
  const csWeight = CS_POINTS[element.element_type];
  // Active xG share renormalization & dynamic backup penalty duty promotion
  const xgShareMult = clubAttackContext?.shareMultByPlayerId.get(element.id) ?? 1;
  const xaShareMult = 1 + 0.6 * (xgShareMult - 1);
  const inheritedPenShare =
    clubAttackContext?.promotedPenShareByPlayerId.get(element.id) ?? 0;
  const promotedPenaltyTaker = inheritedPenShare > 0;
  // FPL expected_goals_per_90 already includes penalties: only apply an attenuated boost
  // on low-sample primary penalty takers, scaling smoothly down to 0 at 900 minutes.
  const primaryPenBoost =
    element.penalties_order === 1 && element.minutes < 900
      ? 0.2 * minsRatio * clamp((900 - element.minutes) / 900, 0, 1)
      : 0;

  // Club neutral-venue baselines prevent double-counting strong-club attack or weak-club GKP saves
  const clubBaseFor = Math.max(
    0.3,
    clubProjections.baselineGoalsForByTeam?.get(element.team) ??
      clubProjections.leagueAvgGoals
  );
  const clubBaseAgainst = Math.max(
    0.3,
    clubProjections.baselineGoalsAgainstByTeam?.get(element.team) ??
      clubProjections.leagueAvgGoals
  );

  let appearancePts = 0;
  let attackPts = 0;
  let cleanSheetPts = 0;
  let goalsConcededPenalty = 0;
  let savePts = 0;
  let defConPts = 0;
  let bonusPts = 0;
  let cardPenalty = 0;

  for (const m of matches) {
    const rawAttMult = clamp(m.projectedGoalsFor / clubBaseFor, 0.45, 2.0);
    const effAttMult = 0.65 * rawAttMult + 0.35;

    const fxApp = perFixtureApp;
    const promotedPenBoost = promotedPenaltyTaker
      ? inheritedPenShare * 0.1 * (0.78 * goalWeight - 0.44) * minsRatio * effAttMult
      : 0;
    const fxAtt =
      ((xg90 * xgShareMult * goalWeight +
        xa90 * xaShareMult * FANTASY_ASSIST_MULT * 3 +
        fallbackRate * goalWeight) *
        minsRatio *
        effAttMult) +
      primaryPenBoost +
      promotedPenBoost;
    const fxCs = m.cleanSheetProb * csWeight * p60;
    // Exact E[-floor(G / 2)] evaluated conditionally on playing: pPlay * E[-floor(G / 2) | condMins]
    const lambdaOnPitch = m.projectedGoalsAgainst * condMinsRatio;
    const fxGc =
      element.element_type === 1 || element.element_type === 2
        ? -0.5 * pPlay * (lambdaOnPitch - (1 - Math.exp(-2 * lambdaOnPitch)) / 2)
        : 0;
    // Goalkeeper save points evaluated conditionally on playing
    const relAgainst = m.projectedGoalsAgainst / clubBaseAgainst;
    const threatMult = clamp(relAgainst, 0.55, 1.75);
    const fxSaves =
      element.element_type === 1 && saves90 > 0
        ? pPlay * expectedFloorDivPoisson(saves90 * condMinsRatio * threatMult, 3)
        : 0;
    // Opponent-threat scaled DefCon evaluated conditionally on playing
    const dcThreatMult = clamp(0.35 * relAgainst + 0.65, 0.8, 1.25);
    const fxDefCon =
      defconThreshold !== null && defcon90 > 0
        ? pPlay *
          2 *
          poissonTailProbability(defcon90 * dcThreatMult * condMinsRatio, defconThreshold)
        : 0;
    const csBonus = m.cleanSheetProb * CS_BONUS_MULT[element.element_type] * p60;
    const fxBonus =
      clamp((bps90 - 12) * 0.032, 0, 1.2) * minsRatio +
      fxAtt * ATT_BONUS_MULT[element.element_type] +
      csBonus;
    const fxCard = -(yc90 * 1 + rc90 * 3) * minsRatio;

    appearancePts += fxApp;
    attackPts += fxAtt;
    cleanSheetPts += fxCs;
    goalsConcededPenalty += fxGc;
    savePts += fxSaves;
    defConPts += fxDefCon;
    bonusPts += fxBonus;
    cardPenalty += fxCard;
  }

  const rApp = round2(appearancePts);
  const rAtt = round2(attackPts);
  const rCs = round2(cleanSheetPts);
  const rGc = round2(goalsConcededPenalty);
  const rSave = round2(savePts);
  const rDefCon = round2(defConPts);
  const rBonus = round2(bonusPts);
  const rCardRaw = round2(cardPenalty);
  const rCard = rCardRaw === 0 ? 0 : rCardRaw;
  const totalXPts = Math.max(
    0,
    round2(rApp + rAtt + rCs + rGc + rSave + rDefCon + rBonus + rCard)
  );

  return {
    playerId: element.id,
    gw,
    fixtureCount: matches.length,
    opponentsLabel,
    xMins,
    appearancePts: rApp,
    attackPts: rAtt,
    cleanSheetPts: rCs,
    goalsConcededPenalty: rGc,
    savePts: rSave,
    defConPts: rDefCon,
    bonusPts: rBonus,
    cardPenalty: rCard,
    totalXPts,
    xgShareMult: round2(xgShareMult),
    ...(promotedPenaltyTaker ? { promotedPenaltyTaker: true } : {}),
  };
}

export interface HorizonProjectionsResult {
  clubProjections: ClubProjectionsResult;
  playerBreakdowns: Map<number, Map<number, ProjectionBreakdown>>;
  playerXPts: Map<number, Map<number, number>>;
}

export function buildHorizonProjections(
  elements: FplElement[],
  teams: FplTeam[],
  fixtures: FplFixture[],
  startGw: number,
  endGw: number,
  minutesOverrides: Record<number, number> = {},
  oddsByFixtureId?: Record<number, FixtureMarketOdds>,
  marketWeightGw0 = 0.75
): HorizonProjectionsResult {
  const safeStart = Math.max(1, startGw);
  const safeEnd = Math.min(TOTAL_GAMEWEEKS, Math.max(safeStart, endGw));
  const clubProjections = buildClubMatchProjections(
    teams,
    elements,
    fixtures,
    safeStart,
    safeEnd,
    oddsByFixtureId,
    marketWeightGw0
  );
  const clubAttackContexts = buildClubAttackContexts(
    elements,
    clubProjections,
    safeStart,
    safeEnd,
    minutesOverrides
  );

  const playerBreakdowns = new Map<number, Map<number, ProjectionBreakdown>>();
  const playerXPts = new Map<number, Map<number, number>>();

  for (const el of elements) {
    if (el.removed) continue;
    const bMap = new Map<number, ProjectionBreakdown>();
    const pMap = new Map<number, number>();
    for (let gw = safeStart; gw <= safeEnd; gw++) {
      const br = computePlayerProjection(
        el,
        gw,
        clubProjections,
        minutesOverrides,
        safeStart,
        clubAttackContexts.get(el.team)?.get(gw)
      );
      bMap.set(gw, br);
      pMap.set(gw, br.totalXPts);
    }
    playerBreakdowns.set(el.id, bMap);
    playerXPts.set(el.id, pMap);
  }

  return { clubProjections, playerBreakdowns, playerXPts };
}
