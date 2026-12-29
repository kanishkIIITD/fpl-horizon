import { describe, expect, it } from 'vitest';
import { buildDixonColesMatrix } from '@/engine/odds';
import {
  buildClubMatchProjections,
  buildHorizonProjections,
  computePlayerProjection,
  poissonTailProbability,
} from '@/engine/projections';
import type { FplElement, FplFixture, FplTeam, PositionId } from '@/types/fpl';

function makeTeam(id: number, short: string, oh = 3, oa = 3): FplTeam {
  return {
    id,
    code: id,
    name: `Team ${short}`,
    short_name: short,
    strength: null,
    strength_overall_home: oh,
    strength_overall_away: oa,
    position: id,
    strength_attack_home: 0,
    strength_attack_away: 0,
    strength_defence_home: 0,
    strength_defence_away: 0,
  };
}

function makeEl(
  id: number,
  team: number,
  pos: PositionId,
  overrides: Partial<FplElement> = {}
): FplElement {
  return {
    id,
    code: id,
    web_name: `P${id}`,
    first_name: `F${id}`,
    second_name: `L${id}`,
    team,
    team_code: team,
    element_type: pos,
    now_cost: 60,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 60,
    event_points: 5,
    points_per_game: '4.0',
    form: '4.0',
    ep_next: '4.0',
    ep_this: '4.0',
    selected_by_percent: '15.0',
    expected_goals: '3.00',
    expected_assists: '1.50',
    expected_goal_involvements: '4.50',
    expected_goals_conceded: '12.00',
    expected_goals_per_90: 0.3,
    expected_assists_per_90: 0.15,
    expected_goal_involvements_per_90: 0.45,
    expected_goals_conceded_per_90: 1.2,
    bps: 200,
    defensive_contribution: 90,
    defensive_contribution_per_90: 9.0,
    clearances_blocks_interceptions: 60,
    tackles: 20,
    recoveries: 30,
    penalties_order: null,
    corners_and_indirect_freekicks_order: null,
    direct_freekicks_order: null,
    minutes: 900,
    starts: 10,
    goals_scored: 3,
    assists: 2,
    clean_sheets: 3,
    status: 'a',
    news: '',
    news_added: null,
    chance_of_playing_next_round: 100,
    chance_of_playing_this_round: 100,
    transfers_in_event: 0,
    transfers_out_event: 0,
    can_select: true,
    can_transact: true,
    removed: false,
    ...overrides,
  };
}

describe('poissonTailProbability', () => {
  it('computes accurate P(X >= threshold) tail probabilities', () => {
    expect(poissonTailProbability(0, 10)).toBe(0);
    expect(poissonTailProbability(10, 10)).toBeGreaterThan(0.5);
    expect(poissonTailProbability(10, 10)).toBeLessThan(0.6);
    expect(poissonTailProbability(15, 10)).toBeGreaterThan(0.9);
    expect(poissonTailProbability(3, 12)).toBeLessThan(0.01);
  });
});

describe('buildClubMatchProjections', () => {
  const teams: FplTeam[] = [
    makeTeam(1, 'ARS', 5, 5), // Strong team
    makeTeam(2, 'SHU', 2, 2), // Weak team
  ];
  const elements: FplElement[] = [
    makeEl(1, 1, 2, { expected_goals: '2.0', expected_goals_conceded: '6.0', minutes: 900, starts: 10 }),
    makeEl(2, 1, 4, { expected_goals: '18.0', expected_goals_conceded: '6.0', minutes: 900, starts: 10 }),
    makeEl(3, 2, 2, { expected_goals: '1.0', expected_goals_conceded: '22.0', minutes: 900, starts: 10 }),
    makeEl(4, 2, 4, { expected_goals: '7.0', expected_goals_conceded: '22.0', minutes: 900, starts: 10 }),
  ];
  const fixtures: FplFixture[] = [
    { id: 10, event: 17, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
    // Finished historical matches to count matches played
    ...Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i,
      event: i + 1,
      team_h: 1,
      team_a: 2,
      team_h_difficulty: 2,
      team_a_difficulty: 5,
      kickoff_time: null,
      finished: true,
    })),
  ];

  it('produces bounded Poisson CS probabilities even when attack/defence strength fields are zero', () => {
    const res = buildClubMatchProjections(teams, elements, fixtures, 17, 21);
    const arsGw17 = res.byTeamGw.get(1)?.get(17)?.[0];
    const shuGw17 = res.byTeamGw.get(2)?.get(17)?.[0];

    expect(arsGw17).toBeDefined();
    expect(shuGw17).toBeDefined();
    expect(arsGw17!.projectedGoalsFor).toBeGreaterThan(shuGw17!.projectedGoalsFor);
    expect(arsGw17!.cleanSheetProb).toBeGreaterThan(shuGw17!.cleanSheetProb);
    expect(arsGw17!.cleanSheetProb).toBeGreaterThanOrEqual(0.03);
    expect(arsGw17!.cleanSheetProb).toBeLessThanOrEqual(0.72);
    expect(shuGw17!.cleanSheetProb).toBeGreaterThanOrEqual(0.03);
    expect(shuGw17!.cleanSheetProb).toBeLessThanOrEqual(0.72);
  });

  it('uses Dixon-Coles matrix consistently for xG-only cleanSheetProb with oddsBlended=false', () => {
    const res = buildClubMatchProjections(teams, elements, fixtures, 17, 17);
    const arsGw17 = res.byTeamGw.get(1)!.get(17)![0];
    const shuGw17 = res.byTeamGw.get(2)!.get(17)![0];
    const expected = buildDixonColesMatrix(
      arsGw17.projectedGoalsFor,
      shuGw17.projectedGoalsFor
    );
    const expectedHomeCs = Math.round(Math.max(0.03, Math.min(0.72, expected.homeCs)) * 100) / 100;
    const expectedAwayCs = Math.round(Math.max(0.03, Math.min(0.72, expected.awayCs)) * 100) / 100;

    expect(arsGw17.oddsBlended).toBe(false);
    expect(shuGw17.oddsBlended).toBe(false);
    expect(arsGw17.cleanSheetProb).toBeCloseTo(expectedHomeCs, 2);
    expect(shuGw17.cleanSheetProb).toBeCloseTo(expectedAwayCs, 2);
  });
  it('blends market odds with time-decaying weights (0.75 / 0.45 / 0.25) and falls back cleanly without odds', () => {
    const multiGwFixtures: FplFixture[] = [
      { id: 201, event: 17, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
      { id: 202, event: 18, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
      { id: 203, event: 19, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
    ];
    const xgOnly = buildClubMatchProjections(teams, elements, multiGwFixtures, 17, 19);
    const xg17 = xgOnly.byTeamGw.get(1)!.get(17)![0];
    expect(xg17.oddsBlended).toBe(false);

    // Market sharply higher on home goals (3.0) and lower on away goals (0.4)
    const odds = {
      201: { fixtureId: 201, gw: 17, homeLambda: 3.0, awayLambda: 0.4, homeCleanSheetProb: 0.65, awayCleanSheetProb: 0.05, fairHomeProb: 0.85, fairDrawProb: 0.1, fairAwayProb: 0.05, fairOver25Prob: 0.65, bookmakerCount: 5, source: 'the-odds-api', updatedAt: 1 },
      202: { fixtureId: 202, gw: 18, homeLambda: 3.0, awayLambda: 0.4, homeCleanSheetProb: 0.65, awayCleanSheetProb: 0.05, fairHomeProb: 0.85, fairDrawProb: 0.1, fairAwayProb: 0.05, fairOver25Prob: 0.65, bookmakerCount: 5, source: 'the-odds-api', updatedAt: 1 },
      203: { fixtureId: 203, gw: 19, homeLambda: 3.0, awayLambda: 0.4, homeCleanSheetProb: 0.65, awayCleanSheetProb: 0.05, fairHomeProb: 0.85, fairDrawProb: 0.1, fairAwayProb: 0.05, fairOver25Prob: 0.65, bookmakerCount: 5, source: 'the-odds-api', updatedAt: 1 },
    };
    const blended = buildClubMatchProjections(teams, elements, multiGwFixtures, 17, 19, odds);
    const b17 = blended.byTeamGw.get(1)!.get(17)![0];
    const b18 = blended.byTeamGw.get(1)!.get(18)![0];
    const b19 = blended.byTeamGw.get(1)!.get(19)![0];

    expect(b17.oddsBlended).toBe(true);
    expect(b18.oddsBlended).toBe(true);
    expect(b19.oddsBlended).toBe(true);
    // Closer GW carries strictly higher market weight (0.75 > 0.45 > 0.25)
    expect(b17.projectedGoalsFor).toBeGreaterThan(b18.projectedGoalsFor);
    expect(b18.projectedGoalsFor).toBeGreaterThan(b19.projectedGoalsFor);
    expect(b19.projectedGoalsFor).toBeGreaterThan(xg17.projectedGoalsFor);
    expect(b17.cleanSheetProb).toBeGreaterThan(b18.cleanSheetProb);
    expect(b18.cleanSheetProb).toBeGreaterThan(b19.cleanSheetProb);
    // Exact 0.75 / 0.45 / 0.25 blend math check against xG baseline
    expect(b17.projectedGoalsFor).toBeCloseTo(0.75 * 3.0 + 0.25 * xg17.projectedGoalsFor, 1);
    expect(b18.projectedGoalsFor).toBeCloseTo(0.45 * 3.0 + 0.55 * xg17.projectedGoalsFor, 1);
    expect(b19.projectedGoalsFor).toBeCloseTo(0.25 * 3.0 + 0.75 * xg17.projectedGoalsFor, 1);
  });
});

describe('computePlayerProjection', () => {
  const teams = [makeTeam(1, 'ARS', 5, 5), makeTeam(2, 'SHU', 2, 2)];
  const fixtures: FplFixture[] = [
    { id: 1, event: 17, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
    // DGW for team 1 in GW18
    { id: 2, event: 18, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: null, finished: false },
    { id: 3, event: 18, team_h: 2, team_a: 1, team_h_difficulty: 4, team_a_difficulty: 2, kickoff_time: null, finished: false },
    // Team 2 BGW in GW19 (only team 1 vs team 1 dummy won't happen, just omit team 2)
  ];
  const def = makeEl(1, 1, 2, { defensive_contribution_per_90: 11.0, expected_goals_per_90: 0.12, expected_assists_per_90: 0.05 });
  const injured = makeEl(2, 1, 3, { status: 'i', chance_of_playing_next_round: 0 });
  const noDefconMid = makeEl(3, 1, 3, { defensive_contribution_per_90: undefined, expected_goals_per_90: 0.4, expected_assists_per_90: 0.3 });
  const bgwPlayer = makeEl(4, 2, 4);

  it('scores BGW = 0, DGW = sum of fixtures, flagged = 0, and sums components transparently', () => {
    const clubProj = buildClubMatchProjections(teams, [def, injured, noDefconMid, bgwPlayer], fixtures, 17, 20);

    const def17 = computePlayerProjection(def, 17, clubProj, {});
    const def18 = computePlayerProjection(def, 18, clubProj, {});
    const bgw19 = computePlayerProjection(bgwPlayer, 19, clubProj, {});
    const inj17 = computePlayerProjection(injured, 17, clubProj, {});
    const mid17 = computePlayerProjection(noDefconMid, 17, clubProj, {});

    expect(bgw19.totalXPts).toBe(0);
    expect(bgw19.fixtureCount).toBe(0);
    expect(inj17.xMins).toBe(0);
    expect(inj17.totalXPts).toBe(0);

    // DGW strictly greater than single GW
    expect(def18.fixtureCount).toBe(2);
    expect(def18.totalXPts).toBeGreaterThan(def17.totalXPts * 1.5);

    // DefCon points positive for DEF averaging 11/90 against threshold 10
    // (moderately scaled down vs weak SHU attack by opponent-threat DefCon scaling)
    expect(def17.defConPts).toBeGreaterThan(0.7);
    expect(def17.defConPts).toBeLessThan(1.5);
    // Gracefully 0 when field absent
    expect(mid17.defConPts).toBe(0);

    // Component sum equals totalXPts
    const sum =
      def17.appearancePts +
      def17.attackPts +
      def17.cleanSheetPts +
      def17.goalsConcededPenalty +
      def17.savePts +
      def17.defConPts +
      def17.bonusPts +
      def17.cardPenalty;
    expect(def17.totalXPts).toBeCloseTo(sum, 2);
    expect(def17.savePts).toBe(0);
    expect(def17.cardPenalty).toBeLessThanOrEqual(0);
  });

  it('adds GKP save points scaling with opponent threat and leaves outfield savePts at 0', () => {
    const gk = makeEl(10, 1, 1, {
      saves_per_90: 3.5,
      expected_goals_per_90: 0,
      expected_assists_per_90: 0,
      defensive_contribution_per_90: 0,
    });
    const out = makeEl(11, 1, 2, { saves_per_90: 0 });
    const baseClubProj = buildClubMatchProjections(teams, [gk, out], fixtures, 17, 20);

    const lowThreatProj = {
      ...baseClubProj,
      leagueAvgGoals: 1.4,
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 1,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'SHU',
                  isHome: true,
                  difficulty: 2,
                  projectedGoalsFor: 2.0,
                  projectedGoalsAgainst: 0.7,
                  cleanSheetProb: 0.5,
                  attackFdr: 2,
                  defenseFdr: 1,
                },
              ],
            ],
          ]),
        ],
      ]),
    };
    const highThreatProj = {
      ...baseClubProj,
      leagueAvgGoals: 1.4,
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 1,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'MCI',
                  isHome: false,
                  difficulty: 5,
                  projectedGoalsFor: 0.8,
                  projectedGoalsAgainst: 2.2,
                  cleanSheetProb: 0.11,
                  attackFdr: 5,
                  defenseFdr: 5,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    const gkLow = computePlayerProjection(gk, 17, lowThreatProj, {});
    const gkHigh = computePlayerProjection(gk, 17, highThreatProj, {});
    const outRes = computePlayerProjection(out, 17, highThreatProj, {});

    expect(gkLow.savePts).toBeGreaterThan(0);
    expect(gkHigh.savePts).toBeGreaterThan(gkLow.savePts);
    expect(outRes.savePts).toBe(0);
    expect(gkHigh.totalXPts).toBeCloseTo(
      gkHigh.appearancePts +
        gkHigh.attackPts +
        gkHigh.cleanSheetPts +
        gkHigh.goalsConcededPenalty +
        gkHigh.savePts +
        gkHigh.defConPts +
        gkHigh.bonusPts +
        gkHigh.cardPenalty,
      2
    );
  });

  it('uses exact Poisson E[-floor(G/2)] penalty (~ -0.28 at lambda=1.0) and adds GKP/DEF CS bonus', () => {
    const pureDef = makeEl(20, 1, 2, {
      expected_goals_per_90: 0,
      expected_assists_per_90: 0,
      bps: 0,
      defensive_contribution_per_90: 0,
    });
    const customClubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 99,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'OPP',
                  isHome: true,
                  difficulty: 3,
                  projectedGoalsFor: 1.4,
                  projectedGoalsAgainst: 1.0,
                  cleanSheetProb: Math.exp(-1.0),
                  attackFdr: 3,
                  defenseFdr: 1,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    const br = computePlayerProjection(pureDef, 17, customClubProj, { [pureDef.id]: 90 });
    expect(br.goalsConcededPenalty).toBeCloseTo(-0.28, 2);
    expect(br.goalsConcededPenalty).toBeGreaterThan(-0.35);
    // Clean-sheet bonus component for DEF (0.22) on top of position-aware attacking bonus (0.06)
    expect(br.bonusPts).toBeCloseTo(Math.exp(-1.0) * 0.22 + br.attackPts * 0.06, 2);
  });

  it('does not double-count penalties at >= 900 minutes and attenuates below 900', () => {
    const baseClubProj = buildClubMatchProjections(teams, [def], fixtures, 17, 20);
    const highPen = makeEl(30, 1, 4, { minutes: 900, penalties_order: 1 });
    const highNoPen = makeEl(31, 1, 4, { minutes: 900, penalties_order: null });
    const lowPen = makeEl(32, 1, 4, { minutes: 180, penalties_order: 1 });
    const lowNoPen = makeEl(33, 1, 4, { minutes: 180, penalties_order: null });

    const rHighPen = computePlayerProjection(highPen, 17, baseClubProj, { [highPen.id]: 90 });
    const rHighNoPen = computePlayerProjection(highNoPen, 17, baseClubProj, { [highNoPen.id]: 90 });
    const rLowPen = computePlayerProjection(lowPen, 17, baseClubProj, { [lowPen.id]: 90 });
    const rLowNoPen = computePlayerProjection(lowNoPen, 17, baseClubProj, { [lowNoPen.id]: 90 });

    expect(rHighPen.attackPts).toBeCloseTo(rHighNoPen.attackPts, 2);
    expect(rLowPen.attackPts).toBeGreaterThan(rLowNoPen.attackPts);
    expect(rLowPen.attackPts - rLowNoPen.attackPts).toBeLessThan(0.2);
  });

  it('shrinks low-minute cameo per-90 rates toward positional priors', () => {
    const clubProj = buildClubMatchProjections(teams, [def], fixtures, 17, 20);
    const cameo = makeEl(40, 1, 4, {
      minutes: 20,
      starts: 0,
      expected_goals_per_90: 3.0,
      expected_assists_per_90: 1.5,
      defensive_contribution_per_90: 20.0,
    });
    const established = makeEl(41, 1, 4, {
      minutes: 900,
      starts: 10,
      expected_goals_per_90: 3.0,
      expected_assists_per_90: 1.5,
      defensive_contribution_per_90: 20.0,
    });

    const cameoRes = computePlayerProjection(cameo, 17, clubProj, { [cameo.id]: 90 });
    const estRes = computePlayerProjection(established, 17, clubProj, { [established.id]: 90 });

    expect(cameoRes.attackPts).toBeLessThan(estRes.attackPts * 0.35);
    expect(cameoRes.defConPts).toBeLessThan(estRes.defConPts * 0.35);
  });

  it('blends per-start minutes smoothly for returning starters and blocks 1-start low-form spikes', () => {
    const clubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      byTeamGw: buildClubMatchProjections(teams, [def], fixtures, 17, 20).byTeamGw,
    };
    const returning = makeEl(50, 1, 3, {
      status: 'a',
      starts: 3,
      minutes: 270,
      form: '5.5',
      chance_of_playing_next_round: 100,
    });
    const flukeStarter = makeEl(51, 1, 3, {
      status: 'a',
      starts: 1,
      minutes: 90,
      form: '0.5',
      chance_of_playing_next_round: 100,
    });
    const doubtfulReturning = makeEl(52, 1, 3, {
      status: 'd',
      starts: 3,
      minutes: 270,
      form: '5.5',
      chance_of_playing_next_round: 50,
    });

    // starts=3 -> blendWeight=0.75*0.65=0.4875 -> 0.5125*27 + 0.4875*90 = 57.7 -> 58
    expect(computePlayerProjection(returning, 17, clubProj, {}).xMins).toBe(58);
    // 1 fluke start + low form stays at per-match average (9 mins)
    expect(computePlayerProjection(flukeStarter, 17, clubProj, {}).xMins).toBe(9);
    // Doubtful player does not blend
    expect(computePlayerProjection(doubtfulReturning, 17, clubProj, {}).xMins).toBe(14);
  });

  it('uses club-relative attack/defense ratios (no double-count), GKP goal=10, on-pitch GC, bps90 shrinkage, and short-term recovery', () => {
    // 1. Club-relative normalization: top club playing average opp gets ~1.0x venue mult (not ~1.7x)
    const clubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      baselineGoalsForByTeam: new Map([[1, 2.24]]), // Strong attacking club (1.6x)
      baselineGoalsAgainstByTeam: new Map([[1, 2.24]]), // Weak defensive club (1.6x)
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 10,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'AVG',
                  isHome: true,
                  difficulty: 3,
                  projectedGoalsFor: 2.24, // exact club baseline -> fixtureAttRel = 1.0
                  projectedGoalsAgainst: 2.24, // exact club baseline -> fixtureDefRel = 1.0
                  cleanSheetProb: Math.exp(-2.24),
                  attackFdr: 1,
                  defenseFdr: 5,
                },
              ],
            ],
            [
              18,
              [
                {
                  fixtureId: 11,
                  gw: 18,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'AVG',
                  isHome: true,
                  difficulty: 3,
                  projectedGoalsFor: 2.24,
                  projectedGoalsAgainst: 2.24,
                  cleanSheetProb: Math.exp(-2.24),
                  attackFdr: 1,
                  defenseFdr: 5,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    // GKP with GOAL_POINTS[1] = 10 and 0 assists/penalties
    const gkpScorer = makeEl(60, 1, 1, {
      minutes: 900,
      expected_goals_per_90: 0.1,
      expected_assists_per_90: 0,
      saves_per_90: 3.0,
      bps: 200,
    });
    const gkRes = computePlayerProjection(gkpScorer, 17, clubProj, { [gkpScorer.id]: 90 });
    // Shrunk xg90 = (0.1*900 + 0*220)/1120 = 0.08036; at fixtureAttRel=1.0 -> 0.80
    expect(gkRes.attackPts).toBeCloseTo((0.1 * 900) / 1120 * 10, 2);

    // Sub-60' DEF still gets non-zero exact on-pitch GC penalty (-floor(G/2) at lambda=2.24*0.5=1.12)
    const sub60Def = makeEl(61, 1, 2, { minutes: 900, expected_goals_per_90: 0, expected_assists_per_90: 0 });
    const sub60Res = computePlayerProjection(sub60Def, 17, clubProj, { [sub60Def.id]: 45 });
    const lamOnPitch = 2.24 * 0.5;
    const expectedGc = -0.5 * (lamOnPitch - (1 - Math.exp(-2 * lamOnPitch)) / 2);
    expect(sub60Res.goalsConcededPenalty).toBeCloseTo(expectedGc, 2);
    expect(sub60Res.goalsConcededPenalty).toBeLessThan(0);

    // Short-sample bps90 shrinkage (removes minutes >= 90 cliff without runaway spike)
    const cameoBps = makeEl(62, 1, 3, {
      minutes: 30,
      bps: 60, // rawBps90 = 180!
      expected_goals_per_90: 0,
      expected_assists_per_90: 0,
      defensive_contribution_per_90: 0,
    });
    const cameoBpsRes = computePlayerProjection(cameoBps, 17, clubProj, { [cameoBps.id]: 90 });
    expect(cameoBpsRes.bonusPts).toBeLessThan(0.8);

    // Short-term suspension zeroes GW17 (startGw) only, recovers in GW18
    const suspended = makeEl(63, 1, 3, { status: 's', chance_of_playing_next_round: 0, starts: 8, minutes: 720 });
    const injured = makeEl(64, 1, 3, { status: 'i', chance_of_playing_next_round: 0, starts: 8, minutes: 720 });
    expect(computePlayerProjection(suspended, 17, clubProj, {}, 17).xMins).toBe(0);
    expect(computePlayerProjection(suspended, 18, clubProj, {}, 17).xMins).toBeGreaterThan(60);
    expect(computePlayerProjection(injured, 17, clubProj, {}, 17).xMins).toBe(0);
    expect(computePlayerProjection(injured, 18, clubProj, {}, 17).xMins).toBe(0);
  });

  it('applies user minutesOverrides with top priority even for doubtful/injured players', () => {
    const clubProj = buildClubMatchProjections(teams, [injured, def], fixtures, 17, 20);
    const overridden0 = computePlayerProjection(def, 17, clubProj, { [def.id]: 0 });
    const overridden90 = computePlayerProjection(injured, 17, clubProj, { [injured.id]: 90 });

    expect(overridden0.xMins).toBe(0);
    expect(overridden0.totalXPts).toBe(0);
    expect(overridden90.xMins).toBe(90);
    expect(overridden90.totalXPts).toBeGreaterThan(2);
  });

  it('builds horizon projections map across requested GW window', () => {
    const map = buildHorizonProjections([def, bgwPlayer], teams, fixtures, 17, 21, {});
    expect(map.playerBreakdowns.get(def.id)?.size).toBe(5);
    expect(map.playerXPts.get(def.id)?.get(17)).toBeGreaterThan(0);
    expect(map.playerXPts.get(bgwPlayer.id)?.get(19)).toBe(0);
  });

  it('ramps appearancePts and cleanSheetPts smoothly and monotonically with no 59->60 cliff', () => {
    const defPlayer = makeEl(70, 1, 2, {
      minutes: 900,
      expected_goals_per_90: 0,
      expected_assists_per_90: 0,
      bps: 0,
      defensive_contribution_per_90: 0,
    });
    const clubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 77,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'OPP',
                  isHome: true,
                  difficulty: 2,
                  projectedGoalsFor: 1.8,
                  projectedGoalsAgainst: 0.9,
                  cleanSheetProb: Math.exp(-0.9),
                  attackFdr: 2,
                  defenseFdr: 1,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    const samples = [10, 30, 58, 59, 60, 75, 90].map((mins) => ({
      mins,
      br: computePlayerProjection(defPlayer, 17, clubProj, { [defPlayer.id]: mins }),
    }));

    // Strict monotonicity on appearancePts and non-decreasing cleanSheetPts
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].br.appearancePts).toBeGreaterThan(samples[i - 1].br.appearancePts);
      expect(samples[i].br.cleanSheetPts).toBeGreaterThanOrEqual(samples[i - 1].br.cleanSheetPts);
    }

    // Cameo at 10 mins is well below a guaranteed 1.0 appearance point
    expect(samples[0].br.appearancePts).toBeLessThan(0.3);
    // Full 90 reaches 2.0 appearance points
    expect(samples[samples.length - 1].br.appearancePts).toBe(2);

    // No step cliff between 59 and 60 minutes
    const s59 = samples.find((s) => s.mins === 59)!.br;
    const s60 = samples.find((s) => s.mins === 60)!.br;
    expect(s60.appearancePts - s59.appearancePts).toBeLessThan(0.08);
    expect(s60.cleanSheetPts - s59.cleanSheetPts).toBeLessThan(0.15);
  });

  it('blends recency ewmMins for dropped and emerging starters and falls back cleanly without recentForm', () => {
    const clubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      byTeamGw: buildClubMatchProjections(teams, [def], fixtures, 17, 20).byTeamGw,
    };

    const droppedStarter = makeEl(80, 1, 3, {
      minutes: 810, // season avg 81
      starts: 9,
      recentForm: {
        gwsIncluded: 5,
        ewmMins: 18,
        ewmStartsRate: 0.1,
        recentMinutes: 90,
        xg90: 0.1,
        xa90: 0.05,
        defcon90: 5,
        saves90: 0,
        bps90: 10,
      },
    });
    const emergingStarter = makeEl(81, 1, 3, {
      minutes: 270, // season avg 27
      starts: 3,
      form: '4.5',
      recentForm: {
        gwsIncluded: 4,
        ewmMins: 88,
        ewmStartsRate: 1.0,
        recentMinutes: 352,
        xg90: 0.4,
        xa90: 0.25,
        defcon90: 7,
        saves90: 0,
        bps90: 22,
      },
    });
    const noFormStarter = makeEl(82, 1, 3, {
      minutes: 810,
      starts: 9,
      recentForm: undefined,
    });

    const droppedRes = computePlayerProjection(droppedStarter, 17, clubProj, {});
    const emergingRes = computePlayerProjection(emergingStarter, 17, clubProj, {});
    const noFormRes = computePlayerProjection(noFormStarter, 17, clubProj, {});

    // Dropped starter falls sharply below season returning avg (87)
    expect(droppedRes.xMins).toBeLessThan(55);
    // Emerging starter rises well above season returning avg (58)
    expect(emergingRes.xMins).toBeGreaterThanOrEqual(74);
    // Omitted recentForm falls back cleanly to season returning-starter blend
    // (0.35 * 81 + 0.65 * 90 = 86.85 -> 87)
    expect(noFormRes.xMins).toBe(87);
  });

  it('computes expected cardPenalty, position-aware attacking bonus, and opponent-scaled DefCon', () => {
    const cleanDef = makeEl(90, 1, 2, {
      minutes: 900,
      yellow_cards: 0,
      red_cards: 0,
      bps: 0,
      expected_goals_per_90: 0.4,
      expected_assists_per_90: 0,
      defensive_contribution_per_90: 9.0,
    });
    const cardMagnetDef = makeEl(91, 1, 2, {
      minutes: 900,
      yellow_cards: 6,
      red_cards: 1,
      bps: 0,
      expected_goals_per_90: 0.4,
      expected_assists_per_90: 0,
      defensive_contribution_per_90: 9.0,
    });
    const attackingFwd = makeEl(92, 1, 4, {
      minutes: 900,
      yellow_cards: 0,
      red_cards: 0,
      bps: 0,
      // Give FWD identical fxAtt potential as DEF (6/4 = 1.5x higher raw xG90 so attPts ~= same)
      expected_goals_per_90: 0.6,
      expected_assists_per_90: 0,
      defensive_contribution_per_90: 0,
    });

    const easyAttackProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      baselineGoalsForByTeam: new Map([[1, 1.4]]),
      baselineGoalsAgainstByTeam: new Map([[1, 1.4]]),
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 901,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'LOW',
                  isHome: true,
                  difficulty: 2,
                  projectedGoalsFor: 1.4,
                  projectedGoalsAgainst: 0.8,
                  cleanSheetProb: 0,
                  attackFdr: 3,
                  defenseFdr: 1,
                },
              ],
            ],
          ]),
        ],
      ]),
    };
    const toughAttackProj = {
      ...easyAttackProj,
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 902,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'MCI',
                  isHome: false,
                  difficulty: 5,
                  projectedGoalsFor: 1.4,
                  projectedGoalsAgainst: 2.3,
                  cleanSheetProb: 0,
                  attackFdr: 3,
                  defenseFdr: 5,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    const cleanRes = computePlayerProjection(cleanDef, 17, easyAttackProj, { [cleanDef.id]: 90 });
    const cardRes = computePlayerProjection(cardMagnetDef, 17, easyAttackProj, { [cardMagnetDef.id]: 90 });
    const fwdRes = computePlayerProjection(attackingFwd, 17, easyAttackProj, { [attackingFwd.id]: 90 });
    const dcToughRes = computePlayerProjection(cleanDef, 17, toughAttackProj, { [cleanDef.id]: 90 });

    // Card penalty is negative and noticeably harsher for card-prone player
    expect(cleanRes.cardPenalty).toBeLessThan(0);
    expect(cardRes.cardPenalty).toBeLessThan(cleanRes.cardPenalty - 0.35);

    // Sum parity with cardPenalty included
    expect(cardRes.totalXPts).toBeCloseTo(
      cardRes.appearancePts +
        cardRes.attackPts +
        cardRes.cleanSheetPts +
        cardRes.goalsConcededPenalty +
        cardRes.savePts +
        cardRes.defConPts +
        cardRes.bonusPts +
        cardRes.cardPenalty,
      2
    );

    // Position-aware attacking bonus: FWD multiplier (0.17) > DEF multiplier (0.06)
    expect(fwdRes.bonusPts).toBeGreaterThan(cleanRes.bonusPts * 2.2);

    // Opponent-scaled DefCon rises against tougher attacking opponent
    expect(dcToughRes.defConPts).toBeGreaterThan(cleanRes.defConPts);
  });

  it('eliminates Jensens Inequality by evaluating nonlinear thresholds conditionally on playing', () => {
    const clubProj = {
      leagueAvgGoals: 1.4,
      matchesPlayedByTeam: new Map([[1, 10]]),
      baselineGoalsForByTeam: new Map([[1, 1.4]]),
      baselineGoalsAgainstByTeam: new Map([[1, 1.4]]),
      byTeamGw: new Map([
        [
          1,
          new Map([
            [
              17,
              [
                {
                  fixtureId: 950,
                  gw: 17,
                  teamId: 1,
                  opponentId: 2,
                  opponentShort: 'AVG',
                  isHome: true,
                  difficulty: 3,
                  projectedGoalsFor: 1.4,
                  projectedGoalsAgainst: 1.4,
                  cleanSheetProb: Math.exp(-1.4),
                  attackFdr: 3,
                  defenseFdr: 3,
                },
              ],
            ],
          ]),
        ],
      ]),
    };

    // Nailed 90-min starter appearing ~60% recently (unconditional xMins = 62)
    const fullMatchRotation = makeEl(95, 1, 2, {
      minutes: 360,
      starts: 4,
      defensive_contribution_per_90: 10.0,
      expected_goals_per_90: 0.05,
      expected_assists_per_90: 0.05,
      recentForm: {
        gwsIncluded: 6,
        ewmMins: 54,
        ewmStartsRate: 0.6,
        ewmPlayRate: 0.6,
        ewmMinsWhenPlayed: 90,
        recentMinutes: 360,
        xg90: 0.05,
        xa90: 0.05,
        defcon90: 10.0,
        saves90: 0,
        bps90: 18,
      },
    });

    // Subbed off around 62 mins every match (identical unconditional xMins = 62)
    const alwaysSubbed62 = makeEl(96, 1, 2, {
      minutes: 620,
      starts: 10,
      defensive_contribution_per_90: 10.0,
      expected_goals_per_90: 0.05,
      expected_assists_per_90: 0.05,
      recentForm: {
        gwsIncluded: 6,
        ewmMins: 62,
        ewmStartsRate: 1.0,
        ewmPlayRate: 1.0,
        ewmMinsWhenPlayed: 62,
        recentMinutes: 372,
        xg90: 0.05,
        xa90: 0.05,
        defcon90: 10.0,
        saves90: 0,
        bps90: 18,
      },
    });

    const rotRes = computePlayerProjection(fullMatchRotation, 17, clubProj, {});
    const subRes = computePlayerProjection(alwaysSubbed62, 17, clubProj, {});

    // Identical unconditional xMins (62 vs 62)
    expect(rotRes.xMins).toBe(subRes.xMins);
    // Conditional evaluation gives substantially higher DefCon and CS points to the 90-min starter
    expect(rotRes.defConPts).toBeGreaterThan(subRes.defConPts + 0.15);
    expect(rotRes.cleanSheetPts).toBeGreaterThan(subRes.cleanSheetPts + 0.05);
  });
});

describe('Phase 4: active xG share renormalization & dynamic penalty promotion', () => {
  const clubTeams: FplTeam[] = [makeTeam(1, 'ARS', 4, 4), makeTeam(2, 'OPP', 3, 3)];
  const clubFixtures: FplFixture[] = [
    { id: 500, event: 17, team_h: 1, team_a: 2, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: false },
  ];
  const sampleOdds = {
    500: {
      fixtureId: 500,
      gw: 17,
      homeLambda: 1.8,
      awayLambda: 1.0,
      homeCleanSheetProb: 0.38,
      awayCleanSheetProb: 0.16,
      fairHomeProb: 0.58,
      fairDrawProb: 0.24,
      fairAwayProb: 0.18,
      fairOver25Prob: 0.52,
      bookmakerCount: 5,
      source: 'the-odds-api',
      updatedAt: 1,
    },
  };

  function makeClubSquad(primaryOverrides: Partial<FplElement> = {}) {
    return [
      makeEl(101, 1, 1, { minutes: 900, starts: 10, expected_goals_per_90: 0, expected_assists_per_90: 0 }),
      makeEl(102, 1, 2, { minutes: 900, starts: 10, expected_goals_per_90: 0.1, expected_assists_per_90: 0.1 }),
      makeEl(103, 1, 3, { minutes: 1200, starts: 13, expected_goals_per_90: 0.35, expected_assists_per_90: 0.25, penalties_order: 2 }),
      makeEl(104, 1, 4, { minutes: 900, starts: 10, expected_goals_per_90: 0.35, expected_assists_per_90: 0.1 }),
      makeEl(105, 1, 4, { minutes: 900, starts: 10, expected_goals_per_90: 0.75, expected_assists_per_90: 0.15, penalties_order: 1, ...primaryOverrides }),
      // Bench striker with low season minutes who can be manually promoted to 90 mins
      makeEl(106, 1, 4, { minutes: 90, starts: 1, expected_goals_per_90: 0.35, expected_assists_per_90: 0.1 }),
      // Opponent players for club projection baseline
      makeEl(201, 2, 4, { minutes: 900, starts: 10, expected_goals_per_90: 0.45, expected_assists_per_90: 0.15 }),
    ];
  }

  it('keeps xgShareMult === 1.0 and no promotion on healthy clubs with no overrides', () => {
    const squad = makeClubSquad();
    const res = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, {});
    for (const id of [101, 102, 103, 104, 105]) {
      const br = res.playerBreakdowns.get(id)!.get(17)!;
      expect(br.xgShareMult).toBe(1);
      expect(br.promotedPenaltyTaker).toBeFalsy();
    }
  });

  it('redistributes missing striker xG hierarchically (FWD > MID > DEF, GKP=1) and absorbs more with odds', () => {
    const injuredSquad = makeClubSquad({ status: 'i', chance_of_playing_next_round: 0 });
    const healthySquad = makeClubSquad();

    const noOdds = buildHorizonProjections(injuredSquad, clubTeams, clubFixtures, 17, 17, {});
    const withOdds = buildHorizonProjections(injuredSquad, clubTeams, clubFixtures, 17, 17, {}, sampleOdds);
    const overridden = buildHorizonProjections(healthySquad, clubTeams, clubFixtures, 17, 17, { 105: 0 });

    const gkpNo = noOdds.playerBreakdowns.get(101)!.get(17)!;
    const defNo = noOdds.playerBreakdowns.get(102)!.get(17)!;
    const midNo = noOdds.playerBreakdowns.get(103)!.get(17)!;
    const fwdNo = noOdds.playerBreakdowns.get(104)!.get(17)!;

    expect(gkpNo.xgShareMult).toBe(1);
    expect(defNo.xgShareMult!).toBeGreaterThan(1);
    expect(midNo.xgShareMult!).toBeGreaterThan(defNo.xgShareMult!);
    expect(fwdNo.xgShareMult!).toBeGreaterThan(midNo.xgShareMult!);

    expect(defNo.xgShareMult!).toBeLessThanOrEqual(1.04);
    expect(midNo.xgShareMult!).toBeLessThanOrEqual(1.18);
    expect(fwdNo.xgShareMult!).toBeLessThanOrEqual(1.22);

    // Odds-blended fixture absorbs a larger share (0.70 vs 0.55)
    expect(withOdds.playerBreakdowns.get(104)!.get(17)!.xgShareMult!).toBeGreaterThanOrEqual(
      fwdNo.xgShareMult!
    );
    expect(withOdds.playerBreakdowns.get(103)!.get(17)!.xgShareMult!).toBeGreaterThanOrEqual(
      midNo.xgShareMult!
    );

    // Manual override to 0 triggers the same redistribution
    expect(overridden.playerBreakdowns.get(104)!.get(17)!.xgShareMult).toBe(fwdNo.xgShareMult);
  });

  it('nets backup striker replacement when promoted to 90 mins alongside zeroing the starter', () => {
    const squad = makeClubSquad();
    const zeroOnly = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, { 105: 0 });
    const withBackup = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, { 105: 0, 106: 90 });

    const midZeroOnly = zeroOnly.playerBreakdowns.get(103)!.get(17)!.xgShareMult!;
    const midWithBackup = withBackup.playerBreakdowns.get(103)!.get(17)!.xgShareMult!;
    expect(midWithBackup).toBeLessThan(midZeroOnly);
    expect(midWithBackup).toBeGreaterThanOrEqual(1);
  });

  it('dynamically promotes penalties_order === 2 when taker #1 is out or doubtful', () => {
    const squad = makeClubSquad();
    const healthy = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, {});
    const fullOut = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, { 105: 0 });
    const partial = buildHorizonProjections(squad, clubTeams, clubFixtures, 17, 17, { 105: 30 });

    const bHealthy = healthy.playerBreakdowns.get(103)!.get(17)!;
    const bFull = fullOut.playerBreakdowns.get(103)!.get(17)!;
    const bPart = partial.playerBreakdowns.get(103)!.get(17)!;

    expect(bHealthy.promotedPenaltyTaker).toBeFalsy();
    expect(bFull.promotedPenaltyTaker).toBe(true);
    expect(bPart.promotedPenaltyTaker).toBe(true);

    // Full promotion gives noticeably higher attackPts than partial (50%) and healthy
    expect(bFull.attackPts).toBeGreaterThan(bPart.attackPts);
    expect(bPart.attackPts).toBeGreaterThan(bHealthy.attackPts);

    // Component sum parity holds for promoted penalty taker
    const sum =
      bFull.appearancePts +
      bFull.attackPts +
      bFull.cleanSheetPts +
      bFull.goalsConcededPenalty +
      bFull.savePts +
      bFull.defConPts +
      bFull.bonusPts +
      bFull.cardPenalty;
    expect(bFull.totalXPts).toBeCloseTo(sum, 2);

    // Isolate exact pure penalty boost by making taker #1 a GKP (elasticity 0, PRIOR_XG90=0 -> deltaXg=0, xgShareMult=1)
    const isolatedSquad = makeClubSquad().map((el) =>
      el.id === 105 ? { ...el, element_type: 1 as PositionId, expected_goals_per_90: 0 } : el
    );
    const isoHealthy = buildHorizonProjections(isolatedSquad, clubTeams, clubFixtures, 17, 17, {});
    const isoOut = buildHorizonProjections(isolatedSquad, clubTeams, clubFixtures, 17, 17, { 105: 0 });
    expect(isoOut.playerBreakdowns.get(103)!.get(17)!.xgShareMult).toBe(1);
    const penDelta =
      isoOut.playerBreakdowns.get(103)!.get(17)!.attackPts -
      isoHealthy.playerBreakdowns.get(103)!.get(17)!.attackPts;
    expect(penDelta).toBeGreaterThan(0.25);
    expect(penDelta).toBeLessThan(0.45);
  });
});
