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
      def17.defConPts +
      def17.bonusPts;
    expect(def17.totalXPts).toBeCloseTo(sum, 2);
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
});
