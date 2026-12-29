import { describe, expect, it } from 'vitest';
import {
  buildHistoricalStateForGw,
  computeBasicMetrics,
  computeCsCalibration,
  computeSpearmanRho,
  extractActualBreakdown,
  type BacktestFixture,
  type LiveGwElement,
  type LiveGwPayload,
} from '@/engine/backtest';
import { buildHorizonProjections } from '@/engine/projections';
import type { FplElement, FplTeam, PositionId } from '@/types/fpl';

function makeTeam(id: number, short: string): FplTeam {
  return {
    id,
    code: id,
    name: `Team ${short}`,
    short_name: short,
    strength: null,
    strength_overall_home: 3,
    strength_overall_away: 3,
    position: id,
    strength_attack_home: 0,
    strength_attack_away: 0,
    strength_defence_home: 0,
    strength_defence_away: 0,
  };
}

function makeEl(id: number, team: number, pos: PositionId): FplElement {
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
    total_points: 999, // Deliberately poisoned future total to confirm override
    event_points: 15,
    points_per_game: '9.9',
    form: '9.9',
    ep_next: '9.9',
    ep_this: '9.9',
    selected_by_percent: '20.0',
    expected_goals: '99.00',
    expected_assists: '99.00',
    expected_goal_involvements: '198.00',
    expected_goals_conceded: '0.00',
    expected_goals_per_90: 9.9,
    expected_assists_per_90: 9.9,
    expected_goals_conceded_per_90: 0,
    defensive_contribution: 999,
    defensive_contribution_per_90: 99,
    saves_per_90: 99,
    bps: 9999,
    minutes: 9999,
    starts: 99,
    goals_scored: 99,
    assists: 99,
    clean_sheets: 99,
    status: 'i', // Deliberately injured in current bootstrap to verify no leakage
    news: 'Out',
    news_added: null,
    chance_of_playing_next_round: 0,
    chance_of_playing_this_round: 0,
    transfers_in_event: 0,
    transfers_out_event: 0,
    can_select: true,
    can_transact: true,
    removed: false,
  };
}

function makeLiveEl(id: number, overrides: Partial<LiveGwElement['stats']>): LiveGwElement {
  return {
    id,
    stats: {
      minutes: 90,
      starts: 1,
      goals_scored: 0,
      assists: 0,
      clean_sheets: 0,
      goals_conceded: 1,
      own_goals: 0,
      penalties_saved: 0,
      penalties_missed: 0,
      yellow_cards: 0,
      red_cards: 0,
      saves: 0,
      bonus: 0,
      bps: 20,
      defensive_contribution: 8,
      expected_goals: '0.20',
      expected_assists: '0.10',
      expected_goals_conceded: '1.00',
      total_points: 2,
      ...overrides,
    },
  };
}

describe('backtest engine', () => {
  it('reconstructs historical state with zero lookahead leakage from GW g or GW g+1', () => {
    const teams = [makeTeam(1, 'AAA'), makeTeam(2, 'BBB')];
    const elements = [makeEl(1, 1, 3), makeEl(2, 2, 2)];
    const fixtures: BacktestFixture[] = [
      { id: 1, event: 1, team_h: 1, team_a: 2, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: true, team_h_score: 2, team_a_score: 1 },
      { id: 2, event: 2, team_h: 2, team_a: 1, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: true, team_h_score: 0, team_a_score: 1 },
      { id: 3, event: 3, team_h: 1, team_a: 2, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: true, team_h_score: 5, team_a_score: 0 },
      { id: 4, event: 4, team_h: 2, team_a: 1, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: true, team_h_score: 0, team_a_score: 4 },
    ];

    const liveBase: Record<number, LiveGwPayload> = {
      1: { elements: [makeLiveEl(1, { total_points: 6, goals_scored: 1, expected_goals: '0.50', yellow_cards: 1 }), makeLiveEl(2, { total_points: 2 })] },
      2: { elements: [makeLiveEl(1, { total_points: 4, expected_goals: '0.30', red_cards: 1 }), makeLiveEl(2, { total_points: 6, clean_sheets: 1 })] },
      3: { elements: [makeLiveEl(1, { total_points: 2 }), makeLiveEl(2, { total_points: 1 })] },
      4: { elements: [makeLiveEl(1, { total_points: 2 }), makeLiveEl(2, { total_points: 1 })] },
    };

    const livePoisoned: Record<number, LiveGwPayload> = {
      ...liveBase,
      3: { elements: [makeLiveEl(1, { total_points: 30, goals_scored: 5, expected_goals: '4.50', yellow_cards: 2, red_cards: 1 }), makeLiveEl(2, { total_points: -5, minutes: 0 })] },
      4: { elements: [makeLiveEl(1, { total_points: 25, goals_scored: 4, expected_goals: '3.90', minutes: 10 }), makeLiveEl(2, { total_points: 12 })] },
    };

    const sBase = buildHistoricalStateForGw({ elements, fixtures, liveByGw: liveBase, targetGw: 3 });
    const sPoison = buildHistoricalStateForGw({ elements, fixtures, liveByGw: livePoisoned, targetGw: 3 });

    expect(sBase.histElements).toEqual(sPoison.histElements);
    expect(sBase.histElements[0].total_points).toBe(10); // 6 + 4 from GW 1–2 only
    expect(sBase.histElements[0].yellow_cards).toBe(1);
    expect(sBase.histElements[0].red_cards).toBe(1);
    expect(sBase.histElements[0].recentForm).toEqual(sPoison.histElements[0].recentForm);
    expect(sBase.histElements[0].recentForm?.gwsIncluded).toBe(2);
    expect(sBase.histElements[0].recentForm?.ewmMins).toBe(90);
    expect(sBase.histElements[0].status).toBe('a');
    expect(sBase.histElements[0].chance_of_playing_next_round).toBe(100);
    expect(sBase.histElements[0].form).toBe('5.0'); // (6 + 4) / 2
    expect(sBase.histElements[0].expected_goals_per_90).toBeCloseTo(0.4, 4);
    expect(sBase.histFixtures.find((f) => f.id === 3)?.finished).toBe(false);
    expect(sBase.histFixtures.find((f) => f.id === 4)?.finished).toBe(false);

    const pBase = buildHorizonProjections(sBase.histElements, teams, sBase.histFixtures, 3, 3, {});
    const pPoison = buildHorizonProjections(sPoison.histElements, teams, sPoison.histFixtures, 3, 3, {});
    expect(pBase.playerBreakdowns.get(1)?.get(3)).toEqual(
      pPoison.playerBreakdowns.get(1)?.get(3)
    );
  });

  it('extracts DGW explain components accurately including miscPts summing to totalPts', () => {
    const dgwDef: LiveGwElement = {
      id: 10,
      stats: {
        minutes: 150,
        starts: 2,
        goals_scored: 1,
        assists: 0,
        clean_sheets: 1,
        goals_conceded: 2,
        own_goals: 0,
        penalties_saved: 0,
        penalties_missed: 0,
        yellow_cards: 1,
        red_cards: 0,
        saves: 0,
        bonus: 3,
        bps: 65,
        defensive_contribution: 14,
        expected_goals: '0.40',
        expected_assists: '0.10',
        expected_goals_conceded: '1.80',
        total_points: 17, // 2+2(app) + 6(att) + 4(cs) - 1(gc) + 2(dc) + 3(bon) - 1(yc) = 17
      },
      explain: [
        {
          fixture: 101,
          stats: [
            { identifier: 'minutes', points: 2, value: 90 },
            { identifier: 'goals_scored', points: 6, value: 1 },
            { identifier: 'clean_sheets', points: 4, value: 1 },
            { identifier: 'defensive_contribution', points: 2, value: 14 },
            { identifier: 'bonus', points: 3, value: 3 },
          ],
        },
        {
          fixture: 102,
          stats: [
            { identifier: 'minutes', points: 2, value: 60 },
            { identifier: 'goals_conceded', points: -1, value: 2 },
            { identifier: 'yellow_cards', points: -1, value: 1 },
          ],
        },
      ],
    };

    const actual = extractActualBreakdown(dgwDef, 2);
    expect(actual.appearancePts).toBe(4);
    expect(actual.attackPts).toBe(6);
    expect(actual.cleanSheetPts).toBe(4);
    expect(actual.goalsConcededPenalty).toBe(-1);
    expect(actual.savePts).toBe(0);
    expect(actual.defConPts).toBe(2);
    expect(actual.bonusPts).toBe(3);
    expect(actual.cardPenalty).toBe(-1);
    expect(actual.miscPts).toBe(0);
    const sum =
      actual.appearancePts +
      actual.attackPts +
      actual.cleanSheetPts +
      actual.goalsConcededPenalty +
      actual.savePts +
      actual.defConPts +
      actual.bonusPts +
      actual.cardPenalty +
      actual.miscPts;
    expect(sum).toBe(actual.totalPts);
  });

  it('computes exact MAE, RMSE, bias sign, Brier score, and Spearman correlation', () => {
    const preds = [2, 4, 6, 8];
    const actuals = [1, 5, 5, 10];
    // errors (pred - actual): [+1, -1, +1, -2] -> meanBias = -0.25, MAE = 1.25, sq = [1,1,1,4]=7 -> RMSE = sqrt(1.75)
    const m = computeBasicMetrics(preds, actuals);
    expect(m.count).toBe(4);
    expect(m.meanBias).toBeCloseTo(-0.25, 3);
    expect(m.mae).toBeCloseTo(1.25, 3);
    expect(m.rmse).toBeCloseTo(Math.sqrt(1.75), 3);

    expect(computeSpearmanRho([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1, 4);
    expect(computeSpearmanRho([1, 2, 3, 4], [40, 30, 20, 10])).toBeCloseTo(-1, 4);

    // CS calibration: [0.2->0, 0.8->1] -> Brier = (0.04 + 0.04)/2 = 0.04, clim = 0.25, BSS = 1 - 0.16 = 0.84
    const cs = computeCsCalibration([
      { prob: 0.2, actualCs: 0 },
      { prob: 0.8, actualCs: 1 },
    ]);
    expect(cs.brierScore).toBeCloseTo(0.04, 4);
    expect(cs.climatologyBrier).toBeCloseTo(0.25, 4);
    expect(cs.brierSkillScore).toBeCloseTo(0.84, 4);
  });
});
