import { describe, expect, it } from 'vitest';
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
    expect(arsGw17!.cleanSheetProb).toBeLessThanOrEqual(0.7);
    expect(shuGw17!.cleanSheetProb).toBeGreaterThanOrEqual(0.03);
    expect(shuGw17!.cleanSheetProb).toBeLessThanOrEqual(0.7);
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
    expect(def17.defConPts).toBeGreaterThan(1.0);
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
      def17.bonusPts;
    expect(def17.totalXPts).toBeCloseTo(sum, 2);
    expect(def17.savePts).toBe(0);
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
        gkHigh.bonusPts,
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
    // Clean-sheet bonus component for DEF on top of attacking bonus contribution (bps is 0)
    expect(br.bonusPts).toBeCloseTo(Math.exp(-1.0) * 0.25 + br.attackPts * 0.08, 2);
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
    // Shrunk xg90 = (0.1*900 + 0*360)/1260 = 0.07143; at fixtureAttRel=1.0 -> 0.07143 * 10 = 0.71
    expect(gkRes.attackPts).toBeCloseTo((0.1 * 900) / 1260 * 10, 2);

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
});
