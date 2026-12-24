import { describe, expect, it } from 'vitest';
import {
  calculateHitCost,
  calculateNextFreeTransfers,
  calculateSellingPrice,
  getChipAvailabilityMap,
  normalizeCaptaincy,
  validateClubLimit,
  validateFormation,
  validateSquadComposition,
  canSwapPlayers,
} from '@/engine/rules';
import type { FplElement, PositionId, UsedChipRecord } from '@/types/fpl';
import { formatChipReason, formatMoney } from '@/engine/constants';

function makeElement(
  id: number,
  team: number,
  element_type: PositionId,
  now_cost: number
): FplElement {
  return {
    id,
    code: id,
    web_name: `P${id}`,
    first_name: `First${id}`,
    second_name: `Last${id}`,
    team,
    team_code: team,
    element_type,
    now_cost,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 50,
    event_points: 5,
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
  };
}

describe('formatChipReason', () => {
  it('formats all chip availability statuses cleanly with no snake_case enum leaks', () => {
    expect(formatChipReason('active', 18)).toBe('Active in GW18');
    expect(formatChipReason('available', undefined, 2)).toBe('Available (Half 2)');
    expect(formatChipReason('used_history', 6)).toBe('Used in GW6');
    expect(formatChipReason('used_history', undefined, 1)).toBe('Already used in Half 1');
    expect(formatChipReason('used_plan', 21)).toBe('Planned in GW21');
    expect(formatChipReason('consecutive_freehit', 19)).toBe('Blocked: Free Hit used in GW19');
    expect(formatChipReason('consecutive_freehit')).toBe('Blocked: Free Hit used in previous GW');
    expect(formatChipReason('not_started')).toBe('Available from GW2');
    expect(formatChipReason('expired')).toBe('Expired after GW19');
  });
});

describe('formatMoney', () => {
  it('formats integer tenths cleanly including zero and negatives', () => {
    expect(formatMoney(150)).toBe('£15.0m');
    expect(formatMoney(5)).toBe('£0.5m');
    expect(formatMoney(0)).toBe('£0.0m');
    expect(formatMoney(-12)).toBe('-£1.2m');
    expect(formatMoney(1008)).toBe('£100.8m');
  });
});

describe('calculateSellingPrice', () => {
  it('halves profits rounding down to nearest tenth', () => {
    expect(calculateSellingPrice(100, 100)).toBe(100);
    expect(calculateSellingPrice(100, 101)).toBe(100); // +1 -> floor(0.5)=0
    expect(calculateSellingPrice(100, 102)).toBe(101); // +2 -> +1
    expect(calculateSellingPrice(100, 103)).toBe(101); // +3 -> floor(1.5)=1
    expect(calculateSellingPrice(100, 104)).toBe(102); // +4 -> +2
    expect(calculateSellingPrice(45, 52)).toBe(48); // +7 -> floor(3.5)=3
  });

  it('passes full loss when current price falls below purchase price', () => {
    expect(calculateSellingPrice(100, 99)).toBe(99);
    expect(calculateSellingPrice(100, 95)).toBe(95);
    expect(calculateSellingPrice(75, 70)).toBe(70);
  });
});

describe('free transfers and hits math', () => {
  it('caps rolled free transfers at 5 and deducts transfers made', () => {
    expect(calculateNextFreeTransfers(1, 0, null)).toBe(2);
    expect(calculateNextFreeTransfers(2, 0, null)).toBe(3);
    expect(calculateNextFreeTransfers(4, 0, null)).toBe(5);
    expect(calculateNextFreeTransfers(5, 0, null)).toBe(5); // capped at 5
    expect(calculateNextFreeTransfers(3, 1, null)).toBe(3); // 3-1+1=3
    expect(calculateNextFreeTransfers(3, 3, null)).toBe(1); // 0+1=1
    expect(calculateNextFreeTransfers(2, 4, null)).toBe(1); // clamped at 0, +1 = 1
    expect(calculateNextFreeTransfers(5, 2, null)).toBe(4); // 5-2+1=4
  });

  it('retains exact saved FT count on wildcard and freehit without deduction or +1', () => {
    expect(calculateNextFreeTransfers(1, 10, 'wildcard')).toBe(1);
    expect(calculateNextFreeTransfers(3, 8, 'wildcard')).toBe(3);
    expect(calculateNextFreeTransfers(5, 15, 'wildcard')).toBe(5);
    expect(calculateNextFreeTransfers(2, 11, 'freehit')).toBe(2);
    expect(calculateNextFreeTransfers(5, 4, 'freehit')).toBe(5);
  });

  it('applies standard FT rollover on bboost and 3xc', () => {
    expect(calculateNextFreeTransfers(3, 1, 'bboost')).toBe(3);
    expect(calculateNextFreeTransfers(2, 0, '3xc')).toBe(3);
    expect(calculateNextFreeTransfers(1, 2, 'bboost')).toBe(1);
  });

  it('calculates hit costs correctly at 4 points per extra transfer', () => {
    expect(calculateHitCost(0, 1, null)).toBe(0);
    expect(calculateHitCost(1, 1, null)).toBe(0);
    expect(calculateHitCost(2, 1, null)).toBe(4);
    expect(calculateHitCost(4, 2, null)).toBe(8);
    expect(calculateHitCost(15, 1, 'wildcard')).toBe(0);
    expect(calculateHitCost(15, 1, 'freehit')).toBe(0);
    expect(calculateHitCost(3, 1, 'bboost')).toBe(8);
    expect(calculateHitCost(3, 1, '3xc')).toBe(8);
  });
});

describe('getChipAvailabilityMap (2026/27 two-set chip rules)', () => {
  it('blocks wildcard and freehit in GW1 but allows bboost and 3xc', () => {
    const map = getChipAvailabilityMap(1, [], {}, null, null);
    expect(map.wildcard.available).toBe(false);
    expect(map.wildcard.status).toBe('not_started');
    expect(map.freehit.available).toBe(false);
    expect(map.freehit.status).toBe('not_started');
    expect(map.bboost.available).toBe(true);
    expect(map['3xc'].available).toBe(true);
  });

  it('refreshes all 4 chips at GW20 even when all 4 were used in GW1-19', () => {
    const usedChips: UsedChipRecord[] = [
      { name: 'wildcard', event: 5, time: '2026-09-20T10:00:00Z' },
      { name: 'freehit', event: 10, time: '2026-10-25T10:00:00Z' },
      { name: 'bboost', event: 12, time: '2026-11-10T10:00:00Z' },
      { name: '3xc', event: 14, time: '2026-11-25T10:00:00Z' },
    ];
    const half1 = getChipAvailabilityMap(18, usedChips, {}, null, null);
    expect(half1.wildcard.available).toBe(false);
    expect(half1.wildcard.status).toBe('used_history');
    expect(half1.freehit.status).toBe('used_history');
    expect(half1.bboost.status).toBe('used_history');
    expect(half1['3xc'].status).toBe('used_history');

    const half2 = getChipAvailabilityMap(20, usedChips, {}, null, null);
    expect(half2.wildcard.available).toBe(true);
    expect(half2.freehit.available).toBe(true);
    expect(half2.bboost.available).toBe(true);
    expect(half2['3xc'].available).toBe(true);
  });

  it('blocks consecutive freehit including across GW19 to GW20 boundary', () => {
    const usedIn19: UsedChipRecord[] = [
      { name: 'freehit', event: 19, time: '2026-12-30T10:00:00Z' },
    ];
    const gw20 = getChipAvailabilityMap(20, usedIn19, {}, null, 19);
    expect(gw20.freehit.available).toBe(false);
    expect(gw20.freehit.status).toBe('consecutive_freehit');
    expect(gw20.wildcard.available).toBe(true);

    const gw21 = getChipAvailabilityMap(21, usedIn19, {}, null, 19);
    expect(gw21.freehit.available).toBe(true);
  });

  it('marks chips planned in another GW of the same half as used_plan', () => {
    const planned = { 18: 'wildcard' as const, 22: 'bboost' as const };
    const gw17 = getChipAvailabilityMap(17, [], planned, null, null);
    expect(gw17.wildcard.available).toBe(false);
    expect(gw17.wildcard.status).toBe('used_plan');
    expect(gw17.wildcard.usedEvent).toBe(18);
    expect(gw17.bboost.available).toBe(true); // GW22 is in Half 2

    const gw21 = getChipAvailabilityMap(21, [], planned, null, null);
    expect(gw21.wildcard.available).toBe(true);
    expect(gw21.bboost.available).toBe(false);
    expect(gw21.bboost.status).toBe('used_plan');
    expect(gw21.bboost.usedEvent).toBe(22);
  });

  it('reports active chip on its own GW as active and available to toggle off', () => {
    const gw18 = getChipAvailabilityMap(18, [], { 18: '3xc' }, '3xc', null);
    expect(gw18['3xc'].status).toBe('active');
    expect(gw18['3xc'].available).toBe(true);
  });
});

describe('squad, club cap, formation, and swap validations', () => {
  const elements = new Map<number, FplElement>([
    [1, makeElement(1, 1, 1, 55)],
    [2, makeElement(2, 2, 1, 45)],
    [3, makeElement(3, 1, 2, 60)],
    [4, makeElement(4, 1, 2, 55)],
    [5, makeElement(5, 3, 2, 50)],
    [6, makeElement(6, 4, 2, 45)],
    [7, makeElement(7, 5, 2, 40)],
    [8, makeElement(8, 6, 3, 100)],
    [9, makeElement(9, 7, 3, 90)],
    [10, makeElement(10, 8, 3, 80)],
    [11, makeElement(11, 9, 3, 60)],
    [12, makeElement(12, 10, 3, 45)],
    [13, makeElement(13, 11, 4, 110)],
    [14, makeElement(14, 12, 4, 75)],
    [15, makeElement(15, 13, 4, 55)],
    [16, makeElement(16, 1, 4, 50)], // 4th Arsenal player
  ]);

  it('validates 15-player composition and detects duplicates or wrong counts', () => {
    const valid = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    expect(validateSquadComposition(valid, elements)).toEqual([]);

    const dup = [1, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    expect(validateSquadComposition(dup, elements).length).toBeGreaterThan(0);

    const short = [1, 2, 3, 4, 5];
    expect(validateSquadComposition(short, elements).length).toBeGreaterThan(0);
  });

  it('enforces max 3 players per club', () => {
    const ok = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]; // 3 from team 1
    expect(validateClubLimit(ok, elements)).toEqual([]);

    const over = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16]; // 4 from team 1
    const errors = validateClubLimit(over, elements);
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('club_limit');
    expect(errors[0].teamId).toBe(1);
  });

  it('enforces valid starting XI formations', () => {
    // 1-3-4-3 valid
    expect(validateFormation([1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15], elements)).toEqual([]);
    // 1-5-4-1 valid
    expect(validateFormation([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13], elements)).toEqual([]);
    // 1-4-5-1 valid
    expect(validateFormation([1, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13], elements)).toEqual([]);
    // 1-5-2-3 valid
    expect(validateFormation([1, 3, 4, 5, 6, 7, 8, 9, 13, 14, 15], elements)).toEqual([]);
    // 1-2-5-3 invalid (only 2 DEF)
    expect(
      validateFormation([1, 3, 4, 8, 9, 10, 11, 12, 13, 14, 15], elements)[0]?.code
    ).toBe('invalid_formation');
    // 1-5-5-0 invalid (0 FWD)
    expect(
      validateFormation([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], elements)[0]?.code
    ).toBe('invalid_formation');
    // 0-5-3-3 invalid (0 GKP)
    expect(
      validateFormation([3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15], elements)[0]?.code
    ).toBe('invalid_formation');
  });

  it('checks valid starter-bench swaps preserving formation rules', () => {
    const starting = [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15]; // 1-3-4-3
    expect(canSwapPlayers(1, 2, starting, elements)).toBe(true); // GKP <-> GKP
    expect(canSwapPlayers(1, 6, starting, elements)).toBe(false); // GKP <-> DEF
    expect(canSwapPlayers(3, 6, starting, elements)).toBe(true); // DEF <-> DEF
    expect(canSwapPlayers(3, 12, starting, elements)).toBe(false); // would leave 2 DEF
    expect(canSwapPlayers(13, 6, starting, elements)).toBe(true); // 1-3-4-3 -> 1-4-4-2
  });

  it('deterministically normalizes captaincy when C or VC is benched', () => {
    const starting = [1, 3, 4, 8, 9, 10, 11, 13, 14, 15, 5]; // prices: 13=110, 8=100, 9=90
    // Both valid
    expect(normalizeCaptaincy(starting, 13, 8, elements)).toEqual({
      captainId: 13,
      viceCaptainId: 8,
    });
    // Captain benched -> promote VC (8), pick highest-priced remaining starter (13) as VC
    expect(normalizeCaptaincy(starting, 2, 8, elements)).toEqual({
      captainId: 8,
      viceCaptainId: 13,
    });
    // VC benched -> keep C (13), pick highest-priced remaining starter (8) as VC
    expect(normalizeCaptaincy(starting, 13, 6, elements)).toEqual({
      captainId: 13,
      viceCaptainId: 8,
    });
    // Both equal -> pick highest-priced other starter
    expect(normalizeCaptaincy(starting, 8, 8, elements)).toEqual({
      captainId: 8,
      viceCaptainId: 13,
    });
  });
});
