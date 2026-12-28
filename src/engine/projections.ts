import { TOTAL_GAMEWEEKS } from '@/engine/constants';
import type {
  ClubMatchProjection,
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

// Bayesian shrinkage priors (per-90 rates) anchored with 360 pseudo-minutes
const PRIOR_MINS = 360;
const PRIOR_XG90: Record<PositionId, number> = { 1: 0, 2: 0.05, 3: 0.16, 4: 0.28 };
const PRIOR_XA90: Record<PositionId, number> = { 1: 0, 2: 0.07, 3: 0.14, 4: 0.09 };
const PRIOR_DEFCON90: Record<PositionId, number> = { 1: 0, 2: 6.5, 3: 6.0, 4: 3.5 };
const PRIOR_SAVES90: Record<PositionId, number> = { 1: 2.7, 2: 0, 3: 0, 4: 0 };
const PRIOR_BPS90: Record<PositionId, number> = { 1: 18, 2: 17, 3: 15, 4: 15 };

function shrinkPer90(rawRate: number, minutes: number, priorRate: number): number {
  const safeMins = Math.max(0, minutes);
  return (rawRate * safeMins + priorRate * PRIOR_MINS) / (safeMins + PRIOR_MINS);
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
  endGw: number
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
    // Shrink early-season data toward league mean
    const sampleWeight = clamp(mp / 6, 0, 1);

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

    if (hasExplicitStrengths && t) {
      const sAtt = isHome
        ? (t.strength_attack_home ?? avgAttH) / avgAttH
        : (t.strength_attack_away ?? avgAttA) / avgAttA;
      // In FPL strength_defence, higher number = stronger defense -> lower conceded
      const sDefRaw = isHome
        ? (t.strength_defence_home ?? avgDefH) / avgDefH
        : (t.strength_defence_away ?? avgDefA) / avgDefA;
      const sDef = sDefRaw > 0 ? 1 / sDefRaw : 1;
      return {
        att: clamp(0.6 * xgRatio + 0.4 * sAtt, 0.55, 1.85),
        def: clamp(0.6 * xgcRatio + 0.4 * sDef, 0.55, 1.85),
      };
    }

    // Fallback blend using overall 1-5 strength when attack/defence fields are 0
    const overallRaw = t
      ? (isHome ? t.strength_overall_home || avgOverallH : t.strength_overall_away || avgOverallA) /
        (isHome ? avgOverallH : avgOverallA)
      : 1;
    const overallAtt = clamp(Math.pow(overallRaw, 0.55), 0.72, 1.38);
    const overallDef = clamp(Math.pow(1 / Math.max(0.5, overallRaw), 0.55), 0.72, 1.38);

    const xgWeight = xg !== undefined ? 0.75 : 0;
    const xgcWeight = xgc !== undefined ? 0.75 : 0;

    return {
      att: clamp(xgWeight * xgRatio + (1 - xgWeight) * overallAtt, 0.55, 1.85),
      def: clamp(xgcWeight * xgcRatio + (1 - xgcWeight) * overallDef, 0.55, 1.85),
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

    const lambdaHome = clamp(
      leagueAvgGoals * HOME_ATTACK_FACTOR * home.att * away.def,
      0.35,
      3.6
    );
    const lambdaAway = clamp(
      leagueAvgGoals * AWAY_ATTACK_FACTOR * away.att * home.def,
      0.3,
      3.2
    );

    const csHome = clamp(Math.exp(-lambdaAway), 0.03, 0.7);
    const csAway = clamp(Math.exp(-lambdaHome), 0.03, 0.7);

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

/**
 * Computes transparent component-by-component expected points (xPts) for one player in one GW.
 */
export function computePlayerProjection(
  element: FplElement,
  gw: number,
  clubProjections: ClubProjectionsResult,
  minutesOverrides: Record<number, number> = {},
  startGw?: number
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
      totalXPts: 0,
    };
  }

  // Expected minutes (override takes top priority)
  let xMins = 0;
  const overrideMins = minutesOverrides[element.id];
  const isFirstGwOfHorizon = startGw === undefined || gw === startGw;
  const isHardUnavailable =
    element.status === 'i' ||
    element.status === 'u' ||
    element.status === 'n';
  const isShortTermZero =
    element.status === 's' ||
    (element.status === 'd' && element.chance_of_playing_next_round === 0);

  if (overrideMins !== undefined) {
    xMins = Math.round(clamp(overrideMins, 0, 90));
  } else if (isHardUnavailable) {
    xMins = 0;
  } else if (isShortTermZero && isFirstGwOfHorizon) {
    xMins = 0;
  } else if (
    !isShortTermZero &&
    element.chance_of_playing_next_round === 0 &&
    isFirstGwOfHorizon
  ) {
    xMins = 0;
  } else {
    const teamMatches = clubProjections.matchesPlayedByTeam.get(element.team) ?? 0;
    const perStartMins =
      element.starts > 0 ? clamp(element.minutes / element.starts, 0, 90) : 0;
    const perMatchMins =
      teamMatches > 0
        ? clamp(element.minutes / teamMatches, 0, 90)
        : perStartMins;

    // For available returning starters (avoiding 1-start low-form spikes), ramp the
    // per-start blend weight smoothly with starts.
    const recentForm = Number.parseFloat(element.form) || 0;
    const eligibleReturning =
      (element.status === 'a' || (!isFirstGwOfHorizon && isShortTermZero)) &&
      element.starts > 0 &&
      perStartMins > perMatchMins &&
      (element.starts >= 2 || recentForm >= 2.0);
    const blendWeight = eligibleReturning
      ? clamp(element.starts / 4, 0, 1) * 0.65
      : 0;
    const baseMins =
      blendWeight > 0
        ? (1 - blendWeight) * perMatchMins + blendWeight * perStartMins
        : perMatchMins;

    let availability = 1;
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
    xMins = Math.round(clamp(baseMins * availability, 0, 90));
  }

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
      totalXPts: 0,
    };
  }

  const minsRatio = xMins / 90;
  // Smooth, strictly monotonic curves with no cliff at 60 minutes (0 -> 0, 90 -> 2.0)
  const pPlay = smoothstep(0, 40, xMins);
  const p60 = smoothstep(35, 85, xMins);
  const perFixtureApp = pPlay + p60;

  // Underlying per-90 rates with Bayesian shrinkage toward modest positional priors
  const rawXg90 =
    element.expected_goals_per_90 !== undefined
      ? element.expected_goals_per_90
      : element.minutes > 0
        ? ((Number.parseFloat(element.expected_goals) || 0) / element.minutes) * 90
        : 0;
  const rawXa90 =
    element.expected_assists_per_90 !== undefined
      ? element.expected_assists_per_90
      : element.minutes > 0
        ? ((Number.parseFloat(element.expected_assists) || 0) / element.minutes) * 90
        : 0;

  const xg90 = shrinkPer90(rawXg90, element.minutes, PRIOR_XG90[element.element_type]);
  const xa90 = shrinkPer90(rawXa90, element.minutes, PRIOR_XA90[element.element_type]);

  // For flagged players overridden to play despite 0 season minutes, fallback gently to form
  const fallbackRate =
    rawXg90 === 0 && rawXa90 === 0 && element.minutes === 0 && overrideMins !== undefined
      ? Math.max(0, (Number.parseFloat(element.form) || 0) * 0.08)
      : 0;

  // Only shrink DefCon/Saves when the official field is present on the element
  const defcon90 =
    element.defensive_contribution_per_90 !== undefined
      ? shrinkPer90(
          element.defensive_contribution_per_90,
          element.minutes,
          PRIOR_DEFCON90[element.element_type]
        )
      : 0;
  const saves90 =
    element.element_type === 1 && element.saves_per_90 !== undefined
      ? shrinkPer90(element.saves_per_90, element.minutes, PRIOR_SAVES90[1])
      : 0;

  const defconThreshold = DEFCON_THRESHOLD[element.element_type];
  const rawBps90 =
    element.minutes > 0 && element.bps !== undefined
      ? (element.bps / element.minutes) * 90
      : 0;
  const bps90 =
    element.bps !== undefined
      ? shrinkPer90(rawBps90, element.minutes, PRIOR_BPS90[element.element_type])
      : 0;

  const goalWeight = GOAL_POINTS[element.element_type];
  const csWeight = CS_POINTS[element.element_type];
  // FPL expected_goals_per_90 already includes penalties: only apply an attenuated boost
  // on low-sample penalty takers, scaling smoothly down to 0 at 900 minutes.
  const penBoost =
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

  for (const m of matches) {
    const rawAttMult = clamp(m.projectedGoalsFor / clubBaseFor, 0.45, 2.0);
    const effAttMult = 0.65 * rawAttMult + 0.35;

    const fxApp = perFixtureApp;
    const fxAtt =
      ((xg90 * goalWeight + xa90 * 3 + fallbackRate * goalWeight) *
        minsRatio *
        effAttMult) +
      penBoost;
    const fxCs = m.cleanSheetProb * csWeight * p60;
    // Exact E[-floor(G / 2)] for on-pitch goals conceded G ~ Poisson(lambda * minsRatio)
    const lambdaOnPitch = m.projectedGoalsAgainst * minsRatio;
    const fxGc =
      element.element_type === 1 || element.element_type === 2
        ? -0.5 * (lambdaOnPitch - (1 - Math.exp(-2 * lambdaOnPitch)) / 2)
        : 0;
    // Goalkeeper save points: exact E[floor(S / 3)] scaled by club-relative opponent threat
    const threatMult = clamp(m.projectedGoalsAgainst / clubBaseAgainst, 0.55, 1.75);
    const fxSaves =
      element.element_type === 1 && saves90 > 0
        ? expectedFloorDivPoisson(saves90 * minsRatio * threatMult, 3)
        : 0;
    const fxDefCon =
      defconThreshold !== null && defcon90 > 0
        ? 2 * poissonTailProbability(defcon90 * minsRatio, defconThreshold)
        : 0;
    const csBonus =
      element.element_type === 1 || element.element_type === 2
        ? m.cleanSheetProb * 0.25 * p60
        : 0;
    const fxBonus =
      clamp((bps90 - 12) * 0.032, 0, 1.2) * minsRatio + fxAtt * 0.08 + csBonus;

    appearancePts += fxApp;
    attackPts += fxAtt;
    cleanSheetPts += fxCs;
    goalsConcededPenalty += fxGc;
    savePts += fxSaves;
    defConPts += fxDefCon;
    bonusPts += fxBonus;
  }

  const rApp = round2(appearancePts);
  const rAtt = round2(attackPts);
  const rCs = round2(cleanSheetPts);
  const rGc = round2(goalsConcededPenalty);
  const rSave = round2(savePts);
  const rDefCon = round2(defConPts);
  const rBonus = round2(bonusPts);
  const totalXPts = Math.max(
    0,
    round2(rApp + rAtt + rCs + rGc + rSave + rDefCon + rBonus)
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
    totalXPts,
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
  minutesOverrides: Record<number, number> = {}
): HorizonProjectionsResult {
  const safeStart = Math.max(1, startGw);
  const safeEnd = Math.min(TOTAL_GAMEWEEKS, Math.max(safeStart, endGw));
  const clubProjections = buildClubMatchProjections(
    teams,
    elements,
    fixtures,
    safeStart,
    safeEnd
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
        safeStart
      );
      bMap.set(gw, br);
      pMap.set(gw, br.totalXPts);
    }
    playerBreakdowns.set(el.id, bMap);
    playerXPts.set(el.id, pMap);
  }

  return { clubProjections, playerBreakdowns, playerXPts };
}
