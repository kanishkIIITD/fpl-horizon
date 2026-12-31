import { describe, expect, it } from 'vitest';
import {
  computeRivalComparison,
  getRemainingChipsForHalf,
} from '@/engine/rivalCompare';
import type {
  FplElement,
  FplFixture,
  LiveElementStats,
  PositionId,
} from '@/types/fpl';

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

function makeStats(pts: number, mins = 90): LiveElementStats {
  return {
    minutes: mins,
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
    total_points: pts,
    expected_goals: '0.00',
    expected_assists: '0.00',
    expected_goals_conceded: '0.00',
    fixtureIds: [1],
  };
}

describe('getRemainingChipsForHalf', () => {
  it('filters used chips within Half 1 (GW 1–19)', () => {
    expect(
      getRemainingChipsForHalf(
        [
          { name: 'wildcard', event: 4 },
          { name: 'bboost', event: 7 },
        ],
        10
      )
    ).toEqual(['freehit', '3xc']);

    expect(
      getRemainingChipsForHalf(
        [
          { name: 'wildcard', event: 4 },
          { name: 'freehit', event: 8 },
          { name: 'bboost', event: 12 },
          { name: '3xc', event: 15 },
        ],
        19
      )
    ).toEqual([]);
  });

  it('resets all 4 chips at GW 20 for Half 2', () => {
    expect(
      getRemainingChipsForHalf(
        [
          { name: 'wildcard', event: 4 },
          { name: 'freehit', event: 8 },
          { name: 'bboost', event: 12 },
          { name: '3xc', event: 15 },
        ],
        20
      )
    ).toEqual(['wildcard', 'freehit', 'bboost', '3xc']);

    expect(
      getRemainingChipsForHalf(
        [
          { name: 'wildcard', event: 4 },
          { name: 'wildcard', event: 21 },
        ],
        25
      )
    ).toEqual(['freehit', 'bboost', '3xc']);
  });
});

describe('computeRivalComparison', () => {
  it('computes net score, hits, pre/live gaps, captaincy swings, differentials, and half chips', () => {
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
      makeElement(10, 5, 4), // shared player: I captain (2x), rival starts (1x)
      makeElement(11, 6, 4), // my differential
      makeElement(12, 6, 1),
      makeElement(13, 7, 3),
      makeElement(14, 7, 4),
      makeElement(15, 8, 2),
      makeElement(16, 8, 4), // rival differential (and rival captain 2x)
    ];
    const elementsById = new Map(els.map((e) => [e.id, e]));

    const fixtures: FplFixture[] = [
      {
        id: 1,
        event: 20,
        team_h: 1,
        team_a: 2,
        team_h_difficulty: 3,
        team_a_difficulty: 3,
        kickoff_time: '2027-01-02T15:00:00Z',
        finished: true,
        started: true,
        finished_provisional: true,
        minutes: 90,
      },
      {
        id: 2,
        event: 20,
        team_h: 6,
        team_a: 8,
        team_h_difficulty: 3,
        team_a_difficulty: 3,
        kickoff_time: '2027-01-03T15:00:00Z',
        finished: false,
        started: false,
        finished_provisional: false,
        minutes: 0,
      },
    ];

    const live: Record<number, LiveElementStats> = {};
    for (let id = 1; id <= 16; id++) {
      live[id] = makeStats(2);
    }
    live[10] = makeStats(10); // shared: I 2x (+20), rival 1x (+10) -> swing +10
    live[11] = makeStats(8, 0); // my diff, yet_to_play
    live[16] = makeStats(12, 0); // rival diff & C, yet_to_play

    const res = computeRivalComparison({
      currentGw: 20,
      me: {
        picks: {
          startingIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          benchIds: [12, 13, 14, 15],
          captainId: 10,
          viceCaptainId: 5,
        },
        activeChip: null,
        transferCost: 4,
        prevTotalPoints: 1000,
        chipsUsed: [{ name: 'wildcard', event: 5 }], // Half 1 -> all 4 remain at GW20!
      },
      rival: {
        picks: {
          startingIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16],
          benchIds: [12, 13, 14, 15],
          captainId: 16,
          viceCaptainId: 10,
        },
        activeChip: null,
        transferCost: 0,
        prevTotalPoints: 1010,
        chipsUsed: [{ name: 'wildcard', event: 20 }], // Half 2 -> 3 remain
      },
      liveElements: live,
      gwFixtures: fixtures,
      elementsById,
      provisionalBonusByPlayer: {},
    });

    // My live: 9 starters*2 (18) + C 10*2 (20) + 11 (8) = 46; net = 46 - 4 = 42
    expect(res.myLivePts).toBe(46);
    expect(res.myLiveNet).toBe(42);
    // Rival live: 9 starters*2 (18) + 10 (10) + C 16*2 (24) = 52; net = 52
    expect(res.rivalLivePts).toBe(52);
    expect(res.rivalLiveNet).toBe(52);

    expect(res.preGwGap).toBe(-10);
    expect(res.gwSwing).toBe(-10);
    expect(res.liveGap).toBe(-20);

    // Differentials & shared captaincy swing
    expect(res.myDifferentials.map((d) => d.elementId)).toEqual([11]);
    expect(res.myDifferentials[0].netPtsSwing).toBe(8);
    expect(res.rivalDifferentials.map((d) => d.elementId)).toEqual([16]);
    expect(res.rivalDifferentials[0].netPtsSwing).toBe(-24);

    const shared10 = res.shared.find((s) => s.elementId === 10);
    expect(shared10).toMatchObject({
      myMult: 2,
      rivalMult: 1,
      netMult: 1,
      netPtsSwing: 10,
    });
    expect(res.captaincyCovered).toBe(false);

    // GW20 chip reset
    expect(res.myRemainingChips).toEqual(['wildcard', 'freehit', 'bboost', '3xc']);
    expect(res.rivalRemainingChips).toEqual(['freehit', 'bboost', '3xc']);

    // Yet to play tracking (fixture 2 has teams 6 & 8)
    expect(res.myPlayersToPlay).toBe(1);
    expect(res.rivalPlayersToPlay).toBe(1);
  });

  it('marks captaincyCovered false when one manager plays Triple Captain on the same player', () => {
    const els = Array.from({ length: 15 }, (_, i) =>
      makeElement(i + 1, (i % 8) + 1, i === 0 || i === 11 ? 1 : i <= 3 || i === 14 ? 2 : i <= 8 || i === 12 ? 3 : 4)
    );
    const elementsById = new Map(els.map((e) => [e.id, e]));
    const live: Record<number, LiveElementStats> = {};
    for (const el of els) live[el.id] = makeStats(10);
    const picks = {
      startingIds: els.slice(0, 11).map((e) => e.id),
      benchIds: els.slice(11).map((e) => e.id),
      captainId: 10,
      viceCaptainId: 5,
    };

    const res = computeRivalComparison({
      currentGw: 10,
      me: { picks, activeChip: '3xc', transferCost: 0, prevTotalPoints: 500, chipsUsed: [] },
      rival: { picks, activeChip: null, transferCost: 0, prevTotalPoints: 500, chipsUsed: [] },
      liveElements: live,
      gwFixtures: [],
      elementsById,
      provisionalBonusByPlayer: {},
    });

    expect(res.captaincyCovered).toBe(false);
    expect(res.gwSwing).toBe(10);
    expect(res.shared.find((s) => s.elementId === 10)?.netMult).toBe(1);
  });
});
