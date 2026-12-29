import { describe, expect, it } from 'vitest';
import { validateFormation } from '@/engine/rules';
import { resolveTimeline } from '@/engine/timeline';
import { computeLineupSwaps } from '@/store/plannerStore';
import type {
  BaselineState,
  FplElement,
  ManualOverrides,
  PositionId,
} from '@/types/fpl';

function makeEl(id: number, element_type: PositionId): FplElement {
  return {
    id,
    code: id,
    web_name: `P${id}`,
    first_name: `F${id}`,
    second_name: `L${id}`,
    team: id,
    team_code: id,
    element_type,
    now_cost: 50,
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
    goals_scored: 1,
    assists: 1,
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

// 15-player squad: GKP [1,2], DEF [3,4,5,6,7], MID [8,9,10,11,12], FWD [13,14,15]
function buildSquadElements(): Map<number, FplElement> {
  const list: FplElement[] = [
    makeEl(1, 1),
    makeEl(2, 1),
    makeEl(3, 2),
    makeEl(4, 2),
    makeEl(5, 2),
    makeEl(6, 2),
    makeEl(7, 2),
    makeEl(8, 3),
    makeEl(9, 3),
    makeEl(10, 3),
    makeEl(11, 3),
    makeEl(12, 3),
    makeEl(13, 4),
    makeEl(14, 4),
    makeEl(15, 4),
  ];
  return new Map(list.map((e) => [e.id, e]));
}

function makeBaseline(startingIds: number[], benchIds: number[]): BaselineState {
  const pricesByPlayerId: BaselineState['pricesByPlayerId'] = {};
  for (const id of [...startingIds, ...benchIds]) {
    pricesByPlayerId[id] = {
      playerId: id,
      purchasePriceTenths: 50,
      currentPriceTenths: 50,
      sellingPriceTenths: 50,
      priceEstimated: false,
    };
  }
  return {
    entryId: 9001,
    teamName: 'Swap FC',
    managerName: 'Tester',
    overallPoints: 500,
    overallRank: 100000,
    currentGw: 16,
    nextGw: 17,
    startedEvent: 1,
    bankTenths: 10,
    squadValueTenths: 750,
    freeTransfers: 2,
    startingIds,
    benchIds,
    captainId: startingIds[10],
    viceCaptainId: startingIds[9],
    pricesByPlayerId,
    usedChips: [],
    activeChipInCurrentGw: null,
    fetchedAt: 0,
  };
}

const emptyOverrides: ManualOverrides = {
  sellingPriceByPlayerId: {},
  futurePriceDeltasByPlayerId: {},
};

function assertSequentialValidity(
  startingIds: number[],
  swaps: ReturnType<typeof computeLineupSwaps>,
  elements: Map<number, FplElement>
) {
  const working = [...startingIds];
  for (const sw of swaps) {
    const outEl = elements.get(sw.starterId);
    const inEl = elements.get(sw.benchId);
    expect((outEl?.element_type === 1) === (inEl?.element_type === 1)).toBe(true);
    const idx = working.indexOf(sw.starterId);
    expect(idx).toBeGreaterThanOrEqual(0);
    working[idx] = sw.benchId;
    expect(validateFormation(working, elements)).toEqual([]);
  }
}

describe('computeLineupSwaps (GKP + formation-safe ordering)', () => {
  const elements = buildSquadElements();

  it('pairs GKP<->GKP and outfield<->outfield separately when swapped simultaneously', () => {
    // Deliberately put outfielder before GKP in target mismatch order
    const currentStarting = [3, 4, 5, 8, 9, 10, 11, 13, 14, 15, 1]; // GKP 1 is last!
    const currentBench = [2, 6, 7, 12];
    const targetStarting = [2, 3, 4, 6, 8, 9, 10, 11, 13, 14, 15]; // GKP 1->2 and DEF 5->6

    const swaps = computeLineupSwaps(
      currentStarting,
      currentBench,
      targetStarting,
      elements
    );
    expect(swaps).toHaveLength(2);
    expect(swaps[0].starterId).toBe(1);
    expect(swaps[0].benchId).toBe(2);
    expect(swaps[1].starterId).toBe(5);
    expect(swaps[1].benchId).toBe(6);

    assertSequentialValidity(currentStarting, swaps, elements);

    const tl = resolveTimeline({
      baseline: makeBaseline(currentStarting, currentBench),
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], swaps } },
      elements,
      fixtures: [],
      horizonLength: 5,
    });
    expect([...tl[0].startingIds].sort((a, b) => a - b)).toEqual(
      [...targetStarting].sort((a, b) => a - b)
    );
  });

  it('handles 3-5-2 -> 4-3-3 shift with valid intermediate formations and exact resolveTimeline result', () => {
    // 3-5-2: GKP 1, DEF 3,4,5, MID 8,9,10,11,12, FWD 13,14
    const currentStarting = [1, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14];
    const currentBench = [2, 6, 7, 15];
    // 4-3-3: GKP 1, DEF 3,4,5,6, MID 8,9,10, FWD 13,14,15
    const targetStarting = [1, 3, 4, 5, 6, 8, 9, 10, 13, 14, 15];

    const swaps = computeLineupSwaps(
      currentStarting,
      currentBench,
      targetStarting,
      elements
    );
    expect(swaps).toHaveLength(2);
    assertSequentialValidity(currentStarting, swaps, elements);

    const tl = resolveTimeline({
      baseline: makeBaseline(currentStarting, currentBench),
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], swaps } },
      elements,
      fixtures: [],
      horizonLength: 5,
    });
    expect([...tl[0].startingIds].sort((a, b) => a - b)).toEqual(
      [...targetStarting].sort((a, b) => a - b)
    );
  });

  it('handles 5-2-3 -> 3-5-2 shift (plus simultaneous GKP swap) cleanly via resolveTimeline', () => {
    // 5-2-3: GKP 1, DEF 3,4,5,6,7, MID 8,9, FWD 13,14,15
    const currentStarting = [1, 3, 4, 5, 6, 7, 8, 9, 13, 14, 15];
    const currentBench = [2, 10, 11, 12];
    // 3-5-2: GKP 2, DEF 3,4,5, MID 8,9,10,11,12, FWD 13,14
    const targetStarting = [2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14];

    const swaps = computeLineupSwaps(
      currentStarting,
      currentBench,
      targetStarting,
      elements
    );
    expect(swaps).toHaveLength(4);
    assertSequentialValidity(currentStarting, swaps, elements);

    const tl = resolveTimeline({
      baseline: makeBaseline(currentStarting, currentBench),
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], swaps } },
      elements,
      fixtures: [],
      horizonLength: 5,
    });
    expect([...tl[0].startingIds].sort((a, b) => a - b)).toEqual(
      [...targetStarting].sort((a, b) => a - b)
    );
  });
});
