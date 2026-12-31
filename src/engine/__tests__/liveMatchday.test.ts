import { describe, expect, it } from 'vitest';
import {
  computeLiveFieldComparison,
  computeLiveTeamScore,
  computeProvisionalBonus,
} from '@/engine/liveMatchday';
import type {
  FplElement,
  FplFixture,
  LiveElementStats,
  PositionId,
} from '@/types/fpl';

function makeStats(
  fixtureIds: number[],
  overrides: Partial<LiveElementStats> = {}
): LiveElementStats {
  return {
    minutes: 90,
    goals_scored: 0,
    assists: 0,
    clean_sheets: 0,
    goals_conceded: 0,
    saves: 0,
    bonus: 0,
    bps: 0,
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
    fixtureIds,
    ...overrides,
  };
}

function makeFixture(
  id: number,
  teamH: number,
  teamA: number,
  overrides: Partial<FplFixture> = {}
): FplFixture {
  return {
    id,
    event: 18,
    team_h: teamH,
    team_a: teamA,
    team_h_difficulty: 3,
    team_a_difficulty: 3,
    kickoff_time: '2026-12-26T15:00:00Z',
    finished: false,
    started: true,
    finished_provisional: false,
    team_h_score: 0,
    team_a_score: 0,
    minutes: 60,
    ...overrides,
  };
}

function makeElement(
  id: number,
  team: number,
  elementType: PositionId,
  webName = `P${id}`
): FplElement {
  return {
    id,
    code: id,
    web_name: webName,
    first_name: webName,
    second_name: webName,
    team,
    team_code: team,
    element_type: elementType,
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

function makeStandardSquad() {
  // Starting XI: 1 GKP (1), 3 DEF (2,3,4), 5 MID (5,6,7,8,9), 2 FWD (10,11)
  // Bench: GKP (12), MID (13), FWD (14), DEF (15)
  const elements: FplElement[] = [
    makeElement(1, 1, 1, 'GKP1'),
    makeElement(2, 1, 2, 'DEF1'),
    makeElement(3, 1, 2, 'DEF2'),
    makeElement(4, 2, 2, 'DEF3'),
    makeElement(5, 2, 3, 'MID1'),
    makeElement(6, 3, 3, 'MID2'),
    makeElement(7, 3, 3, 'MID3'),
    makeElement(8, 4, 3, 'MID4'),
    makeElement(9, 4, 3, 'MID5'),
    makeElement(10, 5, 4, 'FWD1'),
    makeElement(11, 5, 4, 'FWD2'),
    makeElement(12, 6, 1, 'GKP2'),
    makeElement(13, 6, 3, 'SUB_MID'),
    makeElement(14, 7, 4, 'SUB_FWD'),
    makeElement(15, 7, 2, 'SUB_DEF'),
  ];
  const elementsById = new Map(elements.map((e) => [e.id, e]));
  const picks = {
    startingIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    benchIds: [12, 13, 14, 15],
    captainId: 10,
    viceCaptainId: 5,
  };
  return { elementsById, picks };
}

describe('computeProvisionalBonus', () => {
  it('awards standard 3-2-1 provisional bonus', () => {
    const fx = makeFixture(100, 1, 2);
    const res = computeProvisionalBonus(
      {
        1: makeStats([100], { bps: 40 }),
        2: makeStats([100], { bps: 30 }),
        3: makeStats([100], { bps: 20 }),
        4: makeStats([100], { bps: 10 }),
      },
      [fx]
    );
    expect(res).toEqual({ 1: 3, 2: 2, 3: 1 });
  });

  it('handles 2-way tie for 1st (3, 3, 1 — no 2nd)', () => {
    const fx = makeFixture(100, 1, 2);
    const res = computeProvisionalBonus(
      {
        1: makeStats([100], { bps: 40 }),
        2: makeStats([100], { bps: 40 }),
        3: makeStats([100], { bps: 20 }),
        4: makeStats([100], { bps: 10 }),
      },
      [fx]
    );
    expect(res).toEqual({ 1: 3, 2: 3, 3: 1 });
  });

  it('handles 3-way tie for 1st (3, 3, 3 — no 2nd or 3rd)', () => {
    const fx = makeFixture(100, 1, 2);
    const res = computeProvisionalBonus(
      {
        1: makeStats([100], { bps: 40 }),
        2: makeStats([100], { bps: 40 }),
        3: makeStats([100], { bps: 40 }),
        4: makeStats([100], { bps: 10 }),
      },
      [fx]
    );
    expect(res).toEqual({ 1: 3, 2: 3, 3: 3 });
  });

  it('handles 2-way tie for 2nd (3, 2, 2 — no 3rd)', () => {
    const fx = makeFixture(100, 1, 2);
    const res = computeProvisionalBonus(
      {
        1: makeStats([100], { bps: 40 }),
        2: makeStats([100], { bps: 30 }),
        3: makeStats([100], { bps: 30 }),
        4: makeStats([100], { bps: 10 }),
      },
      [fx]
    );
    expect(res).toEqual({ 1: 3, 2: 2, 3: 2 });
  });

  it('returns no provisional bonus for fixtures where official bonus is already awarded', () => {
    const fx1 = makeFixture(100, 1, 2, { finished: true, minutes: 90 });
    const fx2 = makeFixture(101, 1, 3, { started: true, finished: false, minutes: 70 });

    const res = computeProvisionalBonus(
      {
        1: makeStats([100, 101], {
          bps: 75,
          bonus: 3,
          bonusByFixture: { 100: 3, 101: 0 },
          bpsByFixture: { 100: 40, 101: 35 },
        }),
        2: makeStats([100], {
          bps: 25,
          bonus: 0,
          bonusByFixture: { 100: 0 },
          bpsByFixture: { 100: 25 },
        }),
        3: makeStats([101], {
          bps: 22,
          bonus: 0,
          bonusByFixture: { 101: 0 },
          bpsByFixture: { 101: 22 },
        }),
      },
      [fx1, fx2]
    );

    // Fixture 100 has official bonus (skip); fixture 101 gets provisional 3 for player 1 and 2 for player 3
    expect(res).toEqual({ 1: 3, 3: 2 });
  });
});

describe('computeLiveTeamScore', () => {
  it('does not sub out a 0-min starter whose match is yet_to_play or playing', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [
      makeFixture(1, 1, 8, { finished: true, minutes: 90 }),
      makeFixture(2, 2, 9, { started: true, finished: false, minutes: 55 }), // MID1 (5) playing on 0 mins
      makeFixture(3, 3, 10, { started: false, finished: false, minutes: 0 }), // MID2 (6) yet_to_play
      makeFixture(4, 4, 11, { finished: true, minutes: 90 }),
      makeFixture(5, 5, 12, { finished: true, minutes: 90 }),
      makeFixture(6, 6, 13, { finished: true, minutes: 90 }),
      makeFixture(7, 7, 14, { finished: true, minutes: 90 }),
    ];

    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 2 });
    }
    live[5] = makeStats([2], { minutes: 0, total_points: 0 });
    live[6] = makeStats([3], { minutes: 0, total_points: 0 });
    live[13] = makeStats([6], { minutes: 90, total_points: 10 });

    const res = computeLiveTeamScore(picks, null, live, fixtures, elementsById, {});
    expect(res.autoSubs).toEqual([]);
    expect(res.breakdownByPlayer[5].subbedOut).toBe(false);
    expect(res.breakdownByPlayer[6].subbedOut).toBe(false);
    expect(res.effectiveMultipliers[13]).toBeUndefined();
    expect(res.playersPlaying).toBeGreaterThanOrEqual(1);
    expect(res.playersToPlay).toBeGreaterThanOrEqual(1);
  });

  it('subs out finished 0-min starter in bench order 13 -> 14 -> 15', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [1, 2, 3, 4, 5, 6, 7].map((t) =>
      makeFixture(t, t, t + 10, { finished: true, minutes: 90 })
    );
    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 2 });
    }
    // Starter MID1 (5) finished on 0 mins; bench 13 (MID) played 0, bench 14 (FWD) played 90 for 8 pts
    live[5] = makeStats([2], { minutes: 0, total_points: 0 });
    live[13] = makeStats([6], { minutes: 0, total_points: 0 });
    live[14] = makeStats([7], { minutes: 90, total_points: 8 });

    const res = computeLiveTeamScore(picks, null, live, fixtures, elementsById, {});
    expect(res.autoSubs).toEqual([{ outId: 5, inId: 14 }]);
    expect(res.breakdownByPlayer[5].subbedOut).toBe(true);
    expect(res.breakdownByPlayer[14].subbedIn).toBe(true);
    expect(res.effectiveMultipliers[14]).toBe(1);
  });

  it('skips ineligible outfield subs to preserve >= 3 DEF and picks the valid DEF sub', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [1, 2, 3, 4, 5, 6, 7].map((t) =>
      makeFixture(t, t, t + 10, { finished: true, minutes: 90 })
    );
    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 2 });
    }
    // Only 3 DEF started (2, 3, 4). DEF1 (2) finished on 0 mins.
    // Bench order: 13 (MID, 90m), 14 (FWD, 90m), 15 (DEF, 90m).
    // Replacing DEF1 with MID or FWD would drop to 2 DEF -> must pick DEF (15).
    live[2] = makeStats([1], { minutes: 0, total_points: 0 });
    live[13] = makeStats([6], { minutes: 90, total_points: 9 });
    live[14] = makeStats([7], { minutes: 90, total_points: 7 });
    live[15] = makeStats([7], { minutes: 90, total_points: 6 });

    const res = computeLiveTeamScore(picks, null, live, fixtures, elementsById, {});
    expect(res.autoSubs).toEqual([{ outId: 2, inId: 15 }]);
    expect(res.effectiveMultipliers[15]).toBe(1);
    expect(res.effectiveMultipliers[13]).toBeUndefined();
    expect(res.effectiveMultipliers[14]).toBeUndefined();
  });

  it('swaps starter GKP only with reserve GKP when starter finished on 0 mins', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [1, 2, 3, 4, 5, 6, 7].map((t) =>
      makeFixture(t, t, t + 10, { finished: true, minutes: 90 })
    );
    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 2 });
    }
    live[1] = makeStats([1], { minutes: 0, total_points: 0 });
    live[12] = makeStats([6], { minutes: 90, total_points: 7 });

    const res = computeLiveTeamScore(picks, null, live, fixtures, elementsById, {});
    expect(res.autoSubs).toEqual([{ outId: 1, inId: 12 }]);
    expect(res.effectiveMultipliers[12]).toBe(1);
    expect(res.effectiveMultipliers[1]).toBeUndefined();
  });

  it('bypasses auto-subs when Bench Boost is active and counts all 15 players', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [1, 2, 3, 4, 5, 6, 7].map((t) =>
      makeFixture(t, t, t + 10, { finished: true, minutes: 90 })
    );
    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 3 });
    }
    live[2] = makeStats([1], { minutes: 0, total_points: 0 });

    const res = computeLiveTeamScore(picks, 'bboost', live, fixtures, elementsById, {});
    expect(res.autoSubs).toEqual([]);
    // 14 active * 3 = 42, plus captain bonus (+3) = 45
    expect(res.totalLivePts).toBe(45);
    expect(Object.keys(res.effectiveMultipliers)).toHaveLength(15);
  });

  it('promotes vice-captain (2x normal, 3x with Triple Captain) when captain finishes on 0 mins', () => {
    const { elementsById, picks } = makeStandardSquad();
    const fixtures = [1, 2, 3, 4, 5, 6, 7].map((t) =>
      makeFixture(t, t, t + 10, { finished: true, minutes: 90 })
    );
    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 15; id++) {
      live[id] = makeStats([1], { minutes: 90, total_points: 2 });
    }
    // Captain (10) finished 0 mins; VC (5) scored 10 pts
    live[10] = makeStats([5], { minutes: 0, total_points: 0 });
    live[5] = makeStats([2], { minutes: 90, total_points: 10 });

    const normal = computeLiveTeamScore(picks, null, live, fixtures, elementsById, {});
    expect(normal.vcPromoted).toBe(true);
    expect(normal.effectiveMultipliers[5]).toBe(2);
    expect(normal.effectiveMultipliers[10]).toBeUndefined();

    const tc = computeLiveTeamScore(picks, '3xc', live, fixtures, elementsById, {});
    expect(tc.vcPromoted).toBe(true);
    expect(tc.effectiveMultipliers[5]).toBe(3);
  });
});

describe('computeLiveFieldComparison', () => {
  it('computes exact safetyScore, netEoPct, stars/killers, and Who to Root For CS swing math', () => {
    const elements: FplElement[] = [
      makeElement(1, 1, 2, 'HomeDefA'),
      makeElement(2, 1, 2, 'HomeDefB'),
      makeElement(3, 2, 3, 'AwayMid'),
      makeElement(4, 3, 4, 'DiffFwd'),
    ];
    const elementsById = new Map(elements.map((e) => [e.id, e]));
    const teamsById = new Map([
      [1, { name: 'Arsenal', short_name: 'ARS' }],
      [2, { name: 'Chelsea', short_name: 'CHE' }],
    ]);

    const fixtures = [
      makeFixture(50, 1, 2, { started: false, finished: false, minutes: 0 }),
    ];

    // You own 2 Arsenal DEFs starting (200% total DEF exposure) + DiffFwd (100%).
    // Field has 45% EO on HomeDefA + 45% EO on HomeDefB = 90% Arsenal DEF EO.
    // Field also has 150% EO on AwayMid (captained widely), unowned by you.
    const effectiveMultipliers = { 1: 1, 2: 1, 4: 1 };
    const activeEoByPlayer = { 1: 45, 2: 45, 3: 150, 4: 10 };
    const livePtsByPlayer = { 1: 6, 2: 6, 3: 10, 4: 8 };

    const res = computeLiveFieldComparison(
      effectiveMultipliers,
      activeEoByPlayer,
      livePtsByPlayer,
      fixtures,
      elementsById,
      teamsById
    );

    // safetyScore = 0.45*6 + 0.45*6 + 1.50*10 + 0.10*8 = 2.7 + 2.7 + 15.0 + 0.8 = 21.2
    expect(res.safetyScore).toBe(21.2);
    // myTotal = 6 + 6 + 8 = 20.0 -> netVsSafety = -1.2
    expect(res.netVsSafety).toBe(-1.2);

    // Net EO & netPtsVsField
    expect(res.byPlayer[4].netEoPct).toBe(90);
    expect(res.byPlayer[4].netPtsVsField).toBe(7.2);
    expect(res.byPlayer[3].netEoPct).toBe(-150);
    expect(res.byPlayer[3].netPtsVsField).toBe(-15);

    // Stars & Killers
    expect(res.stars[0].playerId).toBe(4);
    expect(res.killers[0].playerId).toBe(3);

    // Who to Root For: (2.0 - 0.9) * 4 = +4.4 CS swing for Arsenal
    expect(res.rootingFixtures).toHaveLength(1);
    const fxInsight = res.rootingFixtures[0];
    expect(fxInsight.homeCsSwingPts).toBe(4.4);
    expect(fxInsight.directives.some((d) => d.includes('CS') && d.includes('+4.4'))).toBe(
      true
    );
  });
});
