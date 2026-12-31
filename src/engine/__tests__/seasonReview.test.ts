import { describe, expect, it } from 'vitest';
import {
  buildSeasonReview,
  computeRealizedPlayerXPts,
} from '@/engine/seasonReview';
import type {
  FplElement,
  FplEvent,
  FplFixture,
  FplPick,
  LiveElementStats,
  PositionId,
  ReviewGwBundle,
} from '@/types/fpl';

function makeStats(overrides: Partial<LiveElementStats> = {}): LiveElementStats {
  return {
    minutes: 90,
    goals_scored: 0,
    assists: 0,
    clean_sheets: 0,
    goals_conceded: 0,
    saves: 0,
    bonus: 0,
    bps: 10,
    defensive_contribution: 0,
    yellow_cards: 0,
    red_cards: 0,
    own_goals: 0,
    penalties_saved: 0,
    penalties_missed: 0,
    total_points: 2,
    expected_goals: '0.00',
    expected_assists: '0.00',
    expected_goals_conceded: '0.00',
    fixtureIds: [1],
    ...overrides,
  };
}

function makeElement(id: number, team: number, pos: PositionId): FplElement {
  return {
    id,
    code: id,
    web_name: `P${id}`,
    first_name: `P${id}`,
    second_name: `P${id}`,
    team,
    team_code: team,
    element_type: pos,
    now_cost: 50,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 50,
    event_points: 0,
    points_per_game: '4.0',
    form: '4.0',
    ep_next: '4.0',
    ep_this: '4.0',
    selected_by_percent: '10.0',
    expected_goals: '0.0',
    expected_assists: '0.0',
    expected_goal_involvements: '0.0',
    expected_goals_conceded: '0.0',
    minutes: 900,
    starts: 10,
    goals_scored: 0,
    assists: 0,
    clean_sheets: 0,
    status: 'a',
    news: '',
    news_added: null,
    chance_of_playing_next_round: 100,
    chance_of_playing_this_round: 100,
    can_select: true,
    can_transact: true,
    removed: false,
  };
}

function makePicks(
  ids: number[],
  captainId: number,
  viceCaptainId: number,
  elementsById: Map<number, FplElement>
): FplPick[] {
  return ids.map((id, idx) => ({
    element: id,
    position: idx + 1,
    multiplier: idx < 11 ? (id === captainId ? 2 : 1) : 0,
    is_captain: id === captainId,
    is_vice_captain: id === viceCaptainId,
    element_type: elementsById.get(id)?.element_type ?? 3,
  }));
}

function makeFixture(id: number, gw: number, teamH: number, teamA: number): FplFixture {
  return {
    id,
    event: gw,
    team_h: teamH,
    team_a: teamA,
    team_h_difficulty: 3,
    team_a_difficulty: 3,
    kickoff_time: '2026-10-01T15:00:00Z',
    finished: true,
    started: true,
    finished_provisional: true,
    minutes: 90,
  };
}

function makeEvent(id: number, avg: number): FplEvent {
  return {
    id,
    name: `Gameweek ${id}`,
    deadline_time: '2026-10-01T13:30:00Z',
    deadline_time_epoch: 1790861400,
    finished: true,
    data_checked: true,
    is_previous: false,
    is_current: false,
    is_next: false,
    average_entry_score: avg,
    highest_score: 100,
  };
}

describe('computeRealizedPlayerXPts', () => {
  it('computes realized xPts and positive luck delta for an overperforming FWD', () => {
    const res = computeRealizedPlayerXPts(
      makeStats({
        minutes: 90,
        expected_goals: '0.50',
        expected_assists: '0.20',
        goals_scored: 1,
        bonus: 1,
        yellow_cards: 1,
        total_points: 6,
      }),
      4
    );
    // 2 (app) + 0.5*4 + 0.2*3 + 1 (bonus) - 1 (YC) = 4.6
    expect(res.actualPts).toBe(6);
    expect(res.expectedPts).toBeCloseTo(4.6, 2);
    expect(res.luckDelta).toBeCloseTo(1.4, 2);
  });

  it('uses Poisson CS, exact GC penalty, saves, penalty save, and GKP goal weight 10', () => {
    const xgc = 1.0;
    const expectedCs = Math.exp(-xgc) * 4;
    const expectedGc = -0.5 * (xgc - (1 - Math.exp(-2 * xgc)) / 2);
    const expected = 2 + 0.1 * 10 + expectedCs + expectedGc + 2 + 2 + 5; // app + 0.1*10 + cs + gc + saves(6/3) + bonus + penSave

    const res = computeRealizedPlayerXPts(
      makeStats({
        minutes: 90,
        expected_goals: '0.10',
        expected_goals_conceded: '1.00',
        saves: 6,
        bonus: 2,
        penalties_saved: 1,
        total_points: 13,
      }),
      1
    );
    expect(res.expectedPts).toBeCloseTo(expected, 2);
    expect(res.luckDelta).toBeCloseTo(13 - res.expectedPts, 2);
  });

  it('handles DefCon bonus, own goals, penalty misses, and red cards accurately', () => {
    const defRes = computeRealizedPlayerXPts(
      makeStats({
        minutes: 90,
        expected_goals_conceded: '0.00',
        defensive_contribution: 10,
        own_goals: 1,
        penalties_missed: 1,
        total_points: 4,
      }),
      2
    );
    // 2 (app) + 4 (CS, exp(0)=1) + 0 (GC) + 2 (DefCon >=10) - 2 (OG) - 2 (penMiss) = 4
    expect(defRes.expectedPts).toBe(4);
    expect(defRes.luckDelta).toBe(0);

    const midRes = computeRealizedPlayerXPts(
      makeStats({
        minutes: 90,
        expected_goals_conceded: '0.00',
        defensive_contribution: 12,
        red_cards: 1,
        total_points: 2,
      }),
      3
    );
    // 2 (app) + 1 (MID CS) + 2 (DefCon >=12) - 3 (RC) = 2
    expect(midRes.expectedPts).toBe(2);
    expect(midRes.luckDelta).toBe(0);
  });
});

describe('buildSeasonReview', () => {
  it('audits auto-subs, bench left, captaincy, WC exclusion, hit payback, rank arrows, and luck', () => {
    // Squad: 1(GKP), 2-4(DEF), 5-9(MID), 10-11(FWD), Bench: 12(GKP), 13(MID), 14(FWD), 15(DEF)
    const els: FplElement[] = [
      makeElement(1, 1, 1),
      makeElement(2, 1, 2),
      makeElement(3, 2, 2),
      makeElement(4, 2, 2),
      makeElement(5, 3, 3),
      makeElement(6, 3, 3),
      makeElement(7, 4, 3),
      makeElement(8, 4, 3),
      makeElement(9, 5, 3),
      makeElement(10, 5, 4),
      makeElement(11, 6, 4),
      makeElement(12, 6, 1),
      makeElement(13, 7, 3),
      makeElement(14, 7, 4),
      makeElement(15, 8, 2),
      makeElement(16, 8, 3), // transfer target in GW2
      makeElement(17, 9, 4), // WC transfer target in GW3
    ];
    const elementsById = new Map(els.map((e) => [e.id, e]));
    const events = [makeEvent(1, 50), makeEvent(2, 45), makeEvent(3, 55)];
    const fixtures = [
      makeFixture(101, 1, 1, 2),
      makeFixture(102, 2, 1, 2),
      makeFixture(103, 3, 1, 2),
    ];

    const makeAllLive = (pts: number, overrides: Record<number, Partial<LiveElementStats>> = {}) => {
      const map: Record<number, LiveElementStats> = {};
      for (let id = 1; id <= 17; id++) {
        map[id] = makeStats({
          total_points: pts,
          expected_goals: '0.00',
          expected_assists: '0.00',
          expected_goals_conceded: '0.00',
          ...(overrides[id] ?? {}),
        });
      }
      return map;
    };

    // GW1: Starter 5 gets 0 mins -> Bench 13 (7 pts) auto-subs ON (NOT left on bench).
    // Bench 14 (4 pts) stays on bench. Captain 10 gets 6 pts (12), best starter is 11 (10 -> 20).
    const gw1: ReviewGwBundle = {
      gw: 1,
      picks: makePicks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 10, 6, elementsById),
      activeChip: null,
      live: makeAllLive(2, {
        5: { minutes: 0, total_points: 0 },
        10: { total_points: 6 },
        11: { total_points: 10 },
        12: { total_points: 1 },
        13: { total_points: 7 },
        14: { total_points: 4 },
        15: { total_points: 0 },
      }),
      entryHistory: {
        event: 1,
        points: 46,
        total_points: 46,
        rank: 500000,
        overall_rank: 500000,
        bank: 0,
        value: 1000,
        event_transfers: 0,
        event_transfers_cost: 0,
        points_on_bench: 5,
      },
    };

    // GW2: Regular transfer 6 -> 16 with -4 hit! 16 scores 8, 6 scores 2 (+6 in GW2)
    // Rank improves to 300000 ('up').
    const gw2: ReviewGwBundle = {
      gw: 2,
      picks: makePicks([1, 2, 3, 4, 5, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15], 16, 10, elementsById),
      activeChip: null,
      live: makeAllLive(2, {
        16: { total_points: 8 },
        6: { total_points: 2 },
      }),
      entryHistory: {
        event: 2,
        points: 36,
        total_points: 78,
        rank: 200000,
        overall_rank: 300000,
        bank: 0,
        value: 1000,
        event_transfers: 2,
        event_transfers_cost: 4,
        points_on_bench: 8,
      },
    };

    // GW3: Wildcard active! Transfer 11 -> 17 must be excluded from regular transfer ROI.
    // Bench points left behind = 8 (wait: still non-BB). Let's test 16 (5 pts) vs 6 (1 pt) for GW3 ROI (+4).
    // Rank drops to 400000 ('down').
    const gw3: ReviewGwBundle = {
      gw: 3,
      picks: makePicks([1, 2, 3, 4, 5, 16, 7, 8, 9, 10, 17, 12, 13, 14, 15], 16, 10, elementsById),
      activeChip: 'wildcard',
      live: makeAllLive(2, {
        16: { total_points: 5 },
        6: { total_points: 1 },
        17: { total_points: 12 },
        11: { total_points: 0 },
      }),
      entryHistory: {
        event: 3,
        points: 38,
        total_points: 116,
        rank: 600000,
        overall_rank: 400000,
        bank: 0,
        value: 1000,
        event_transfers: 1,
        event_transfers_cost: 0,
        points_on_bench: 8,
      },
    };

    const res = buildSeasonReview({
      historyCurrent: [gw1.entryHistory, gw2.entryHistory, gw3.entryHistory],
      chipsUsed: [{ name: 'wildcard', event: 3, time: '2026-10-01T12:00:00Z' }],
      transfers: [
        {
          element_in: 16,
          element_in_cost: 50,
          element_out: 6,
          element_out_cost: 50,
          entry: 1,
          event: 2,
          time: '2026-09-25T10:00:00Z',
        },
        {
          element_in: 17,
          element_in_cost: 50,
          element_out: 11,
          element_out_cost: 50,
          entry: 1,
          event: 3,
          time: '2026-10-01T10:00:00Z',
        },
      ],
      gwBundles: [gw1, gw2, gw3],
      events,
      fixtures,
      elementsById,
    });

    expect(res.rows).toHaveLength(3);
    // Rank arrows
    expect(res.rows[0].rankArrow).toBe('same');
    expect(res.rows[1].rankArrow).toBe('up');
    expect(res.rows[2].rankArrow).toBe('down');

    // GW1 bench left: 13 (7 pts) auto-subbed ON -> excluded. Left: 12(1) + 14(4) + 15(0) = 5 (starter 5 scored 0)
    expect(res.rows[0].benchPointsLeft).toBe(5);
    // GW1 captaincy: 10 (6*2=12) vs best starter 11 (10*2=20) => missed 8
    expect(res.rows[0].actualCaptainPts).toBe(12);
    expect(res.rows[0].optimalCaptainPts).toBe(20);
    expect(res.rows[0].captainPtsMissed).toBe(8);

    // Wildcard transfer excluded from regular Transfer ROI
    expect(res.summary.regularTransferCount).toBe(1);
    const wcAudit = res.transfers.find((t) => t.event === 3);
    expect(wcAudit?.excludedChip).toBe('wildcard');

    // Regular transfer 6 -> 16: GW2 = +6, GW3 = +4 => 1-GW = +6, 3-GW (2 loaded GWs) = +10
    const regAudit = res.transfers.find((t) => t.event === 2);
    expect(regAudit?.gain1Gw).toBe(6);
    expect(regAudit?.gain3Gw).toBe(10);
    expect(regAudit?.horizonGws).toBe(2);

    expect(res.summary.transferRoi1Gw).toBe(6);
    expect(res.summary.transferRoi3Gw).toBe(10);

    // Hit payback: -4 hit in GW2
    expect(res.summary.hitPayback.totalHitCost).toBe(4);
    expect(res.summary.hitPayback.netHitPayback1Gw).toBe(2); // 6 - 4
    expect(res.summary.hitPayback.netHitPayback3Gw).toBe(6); // 10 - 4

    // Net points deduct GW2 hit
    expect(res.rows[1].netPoints).toBe(res.rows[1].points - 4);
  });

  it('returns 0 bench points left when Bench Boost is active and handles empty bundles', () => {
    const empty = buildSeasonReview({
      historyCurrent: [],
      chipsUsed: [],
      transfers: [],
      gwBundles: [],
      events: [],
      fixtures: [],
      elementsById: new Map(),
    });
    expect(empty.rows).toEqual([]);
    expect(empty.summary.captainEfficiencyPct).toBe(100);

    const els = Array.from({ length: 15 }, (_, i) =>
      makeElement(i + 1, (i % 8) + 1, i === 0 || i === 11 ? 1 : i <= 3 || i === 14 ? 2 : i <= 8 || i === 12 ? 3 : 4)
    );
    const elementsById = new Map(els.map((e) => [e.id, e]));
    const live: Record<number, LiveElementStats> = {};
    for (const el of els) live[el.id] = makeStats({ total_points: 5 });
    const bundle: ReviewGwBundle = {
      gw: 1,
      picks: makePicks(els.map((e) => e.id), 10, 5, elementsById),
      activeChip: 'bboost',
      live,
      entryHistory: {
        event: 1,
        points: 80,
        total_points: 80,
        rank: 1000,
        overall_rank: 1000,
        bank: 0,
        value: 1000,
        event_transfers: 0,
        event_transfers_cost: 0,
        points_on_bench: 0,
      },
    };
    const bb = buildSeasonReview({
      historyCurrent: [bundle.entryHistory],
      chipsUsed: [{ name: 'bboost', event: 1, time: '2026-08-15T10:00:00Z' }],
      transfers: [],
      gwBundles: [bundle],
      events: [makeEvent(1, 50)],
      fixtures: [makeFixture(1, 1, 1, 2)],
      elementsById,
    });
    expect(bb.rows[0].benchPointsLeft).toBe(0);
    expect(bb.summary.totalBenchPointsLeft).toBe(0);
  });
});
