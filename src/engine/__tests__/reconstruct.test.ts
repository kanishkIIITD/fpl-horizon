import { describe, expect, it } from 'vitest';
import {
  buildBaselineState,
  reconstructFreeTransfers,
  reconstructPlayerPrices,
} from '@/engine/reconstruct';
import { resolveTimeline } from '@/engine/timeline';
import type {
  FplElement,
  FplEntryInfo,
  FplHistoryCurrentRow,
  FplPick,
  FplPicksResponse,
  FplTransferRecord,
  PositionId,
  UsedChipRecord,
} from '@/types/fpl';

function row(event: number, event_transfers: number): FplHistoryCurrentRow {
  return {
    event,
    points: 50,
    total_points: 50 * event,
    rank: 100000,
    overall_rank: 100000,
    bank: 5,
    value: 1000,
    event_transfers,
    event_transfers_cost: 0,
    points_on_bench: 5,
  };
}

function makeEl(id: number, now_cost: number, cost_change_start: number, element_type: PositionId = 3): FplElement {
  return {
    id,
    code: id,
    web_name: `E${id}`,
    first_name: `F${id}`,
    second_name: `S${id}`,
    team: (id % 15) + 1,
    team_code: (id % 15) + 1,
    element_type,
    now_cost,
    cost_change_start,
    cost_change_event: 0,
    total_points: 40,
    event_points: 4,
    points_per_game: '4.0',
    form: '4.0',
    ep_next: '4.0',
    ep_this: '4.0',
    selected_by_percent: '10.0',
    expected_goals: '1.0',
    expected_assists: '1.0',
    expected_goal_involvements: '2.0',
    expected_goals_conceded: '5.0',
    minutes: 900,
    starts: 10,
    goals_scored: 2,
    assists: 2,
    clean_sheets: 2,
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
  };
}

describe('reconstructFreeTransfers', () => {
  it('replays banked FTs chronologically with cap at 5', () => {
    const history = [
      row(1, 0), // entering GW2: 1
      row(2, 0), // entering GW3: 2
      row(3, 0), // entering GW4: 3
      row(4, 0), // entering GW5: 4
      row(5, 0), // entering GW6: 5
      row(6, 0), // entering GW7: 5 (capped)
      row(7, 2), // entering GW8: 5-2+1 = 4
      row(8, 5), // entering GW9: max(0, 4-5)+1 = 1
    ];
    expect(reconstructFreeTransfers(history, [], 8)).toBe(1);
    expect(reconstructFreeTransfers(history.slice(0, 6), [], 6)).toBe(5);
    expect(reconstructFreeTransfers(history.slice(0, 7), [], 7)).toBe(4);
  });

  it('retains FT count across wildcard and freehit chips', () => {
    const history = [
      row(1, 0), // -> GW2: 1
      row(2, 0), // -> GW3: 2
      row(3, 0), // -> GW4: 3
      row(4, 12), // WC -> stays 3 entering GW5
      row(5, 1), // -> GW6: 3-1+1 = 3
      row(6, 9), // FH -> stays 3 entering GW7
      row(7, 0), // -> GW8: 4
    ];
    const chips: UsedChipRecord[] = [
      { name: 'wildcard', event: 4, time: '2026-09-12T10:00:00Z' },
      { name: 'freehit', event: 6, time: '2026-09-26T10:00:00Z' },
    ];
    expect(reconstructFreeTransfers(history, chips, 7)).toBe(4);
  });

  it('handles managers joining after GW1', () => {
    const history = [
      row(5, 0), // firstGw = 5 -> entering GW6: 1
      row(6, 0), // -> GW7: 2
      row(7, 1), // -> GW8: 2
    ];
    expect(reconstructFreeTransfers(history, [], 7)).toBe(2);
  });

  it('returns 1 when history is empty', () => {
    expect(reconstructFreeTransfers([], [], 0)).toBe(1);
  });
});

describe('reconstructPlayerPrices', () => {
  const picks: FplPick[] = [
    { element: 1, position: 1, multiplier: 1, is_captain: false, is_vice_captain: false, element_type: 1 },
    { element: 2, position: 2, multiplier: 1, is_captain: false, is_vice_captain: false, element_type: 2 },
    { element: 3, position: 3, multiplier: 1, is_captain: false, is_vice_captain: false, element_type: 3 },
  ];

  const elements = new Map<number, FplElement>([
    [1, makeEl(1, 62, 2, 1)], // GW1 price = 60
    [2, makeEl(2, 54, 4, 2)], // GW1 price = 50
    [3, makeEl(3, 85, -3, 3)], // GW1 price = 88
  ]);

  it('uses latest non-FH transfer element_in_cost ascending by time', () => {
    const transfers: FplTransferRecord[] = [
      // Intentionally unsorted (newest first, like FPL API)
      { element_in: 1, element_in_cost: 61, element_out: 99, element_out_cost: 55, entry: 1, event: 10, time: '2026-11-01T10:00:00Z' },
      { element_in: 1, element_in_cost: 59, element_out: 98, element_out_cost: 55, entry: 1, event: 4, time: '2026-09-15T10:00:00Z' },
      // FH transfer should be ignored
      { element_in: 2, element_in_cost: 53, element_out: 97, element_out_cost: 50, entry: 1, event: 8, time: '2026-10-15T10:00:00Z' },
    ];
    const chips: UsedChipRecord[] = [
      { name: 'freehit', event: 8, time: '2026-10-15T09:00:00Z' },
    ];

    const res = reconstructPlayerPrices(picks, transfers, elements, 1, chips);
    // Player 1 bought at 61, now 62 -> selling 61 + floor(1/2) = 61
    expect(res[1]).toEqual({
      playerId: 1,
      purchasePriceTenths: 61,
      currentPriceTenths: 62,
      sellingPriceTenths: 61,
      priceEstimated: false,
    });
    // Player 2 FH transfer ignored -> derived GW1 price 54 - 4 = 50, now 54 -> selling 52
    expect(res[2]).toEqual({
      playerId: 2,
      purchasePriceTenths: 50,
      currentPriceTenths: 54,
      sellingPriceTenths: 52,
      priceEstimated: false,
    });
    // Player 3 never transferred -> GW1 price 85 - (-3) = 88, now 85 -> selling 85
    expect(res[3]).toEqual({
      playerId: 3,
      purchasePriceTenths: 88,
      currentPriceTenths: 85,
      sellingPriceTenths: 85,
      priceEstimated: false,
    });
  });

  it('flags players without transfer records as estimated when firstGw > 1', () => {
    const res = reconstructPlayerPrices(picks, [], elements, 5, []);
    expect(res[1].purchasePriceTenths).toBe(62);
    expect(res[1].sellingPriceTenths).toBe(62);
    expect(res[1].priceEstimated).toBe(true);
  });
});

describe('buildBaselineState active Free Hit reversion', () => {
  it('restores prior GW permanent squad and bank while keeping activeChipInCurrentGw = freehit', () => {
    const elMap = new Map<number, FplElement>();
    // Create 17 legal players: 1..15 permanent squad, 16..17 FH temp players
    const positions: PositionId[] = [
      1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 1, 2, 3, 4, 3, 4,
    ];
    for (let id = 1; id <= 17; id++) {
      elMap.set(id, makeEl(id, 50, 0, positions[id - 1]));
    }

    const mkPick = (element: number, position: number, isCap = false, isVc = false): FplPick => ({
      element,
      position,
      multiplier: position <= 11 ? (isCap ? 2 : 1) : 0,
      is_captain: isCap,
      is_vice_captain: isVc,
      element_type: positions[element - 1],
    });

    const fhPicks: FplPicksResponse = {
      active_chip: 'freehit',
      entry_history: { ...row(16, 8), bank: 42 },
      picks: [
        mkPick(1, 1),
        mkPick(2, 2),
        mkPick(3, 3),
        mkPick(4, 4),
        mkPick(5, 5),
        mkPick(16, 6, true), // temp FH captain
        mkPick(7, 7),
        mkPick(8, 8),
        mkPick(9, 9),
        mkPick(17, 10, false, true), // temp FH VC
        mkPick(11, 11),
        mkPick(12, 12),
        mkPick(13, 13),
        mkPick(14, 14),
        mkPick(15, 15),
      ],
    };

    const prevPermPicks: FplPicksResponse = {
      active_chip: null,
      entry_history: { ...row(15, 1), bank: 15 },
      picks: [
        mkPick(1, 1),
        mkPick(2, 2),
        mkPick(3, 3),
        mkPick(4, 4),
        mkPick(5, 5),
        mkPick(6, 6, true),
        mkPick(7, 7),
        mkPick(8, 8),
        mkPick(9, 9),
        mkPick(10, 10, false, true),
        mkPick(11, 11),
        mkPick(12, 12),
        mkPick(13, 13),
        mkPick(14, 14),
        mkPick(15, 15),
      ],
    };

    const entry: FplEntryInfo = {
      id: 777,
      name: 'FH Test FC',
      player_first_name: 'Test',
      player_last_name: 'User',
      summary_overall_points: 900,
      summary_overall_rank: 50000,
      last_deadline_bank: 42,
      last_deadline_value: 1000,
      last_deadline_total_transfers: 10,
      current_event: 16,
      started_event: 1,
    };

    const baseline = buildBaselineState({
      entry,
      history: {
        current: [row(14, 0), row(15, 1), row(16, 8)],
        chips: [{ name: 'freehit', event: 16, time: '2026-12-19T10:00:00Z' }],
      },
      transfers: [],
      picksResponse: fhPicks,
      revertedPicksResponse: prevPermPicks,
      elements: elMap,
      currentGw: 16,
      nextGw: 17,
      fetchedAt: 0,
    });

    // Squad, captaincy, and bank reverted to GW15 permanent state
    expect(baseline.startingIds).toContain(6);
    expect(baseline.startingIds).toContain(10);
    expect(baseline.startingIds).not.toContain(16);
    expect(baseline.startingIds).not.toContain(17);
    expect(baseline.captainId).toBe(6);
    expect(baseline.viceCaptainId).toBe(10);
    expect(baseline.bankTenths).toBe(15);
    // Active chip preserved so consecutive FH is blocked in GW17
    expect(baseline.activeChipInCurrentGw).toBe('freehit');

    const tl = resolveTimeline({
      baseline,
      overrides: { sellingPriceByPlayerId: {}, futurePriceDeltasByPlayerId: {} },
      mutationsByGw: { 17: { transfers: [], chip: 'freehit' } },
      elements: elMap,
      fixtures: [],
      horizonLength: 5,
    });
    expect(tl[0].chipAvailability.freehit.available).toBe(false);
    expect(tl[0].chipAvailability.freehit.status).toBe('consecutive_freehit');
    expect(tl[0].activeChip).toBeNull();
  });
});
