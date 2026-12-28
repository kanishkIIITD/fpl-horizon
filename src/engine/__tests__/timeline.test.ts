import { describe, expect, it } from 'vitest';
import { resolveTimeline } from '@/engine/timeline';
import type {
  BaselineState,
  FplElement,
  FplFixture,
  ManualOverrides,
  PositionId,
} from '@/types/fpl';

function makeElement(
  id: number,
  team: number,
  element_type: PositionId,
  now_cost: number,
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
    element_type,
    now_cost,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 60,
    event_points: 5,
    points_per_game: '4.0',
    form: '4.0',
    ep_next: '4.0',
    ep_this: '4.0',
    selected_by_percent: '15.0',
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
    ...overrides,
  };
}

function buildTestElements(): Map<number, FplElement> {
  // 15 baseline players (ids 1..15), unique teams 1..15
  // + replacement players (ids 101..115)
  const list: FplElement[] = [
    makeElement(1, 1, 1, 55),
    makeElement(2, 2, 1, 45),
    makeElement(3, 3, 2, 60),
    makeElement(4, 4, 2, 55),
    makeElement(5, 5, 2, 50),
    makeElement(6, 6, 2, 45),
    makeElement(7, 7, 2, 40),
    makeElement(8, 8, 3, 100),
    makeElement(9, 9, 3, 85),
    makeElement(10, 10, 3, 70),
    makeElement(11, 11, 3, 60),
    makeElement(12, 12, 3, 45),
    makeElement(13, 13, 4, 110),
    makeElement(14, 14, 4, 75),
    makeElement(15, 15, 4, 55),
    // Market targets
    makeElement(101, 16, 3, 95), // MID replacing 8 (profit)
    makeElement(102, 17, 3, 90), // MID replacing 101
    makeElement(103, 18, 3, 80), // MID replacing 9
    makeElement(104, 19, 3, 65), // MID
    makeElement(105, 1, 3, 55), // Team 1
    makeElement(106, 1, 2, 50), // Team 1
    makeElement(107, 1, 4, 65), // Team 1 (4th -> club limit)
    makeElement(108, 16, 4, 120), // Expensive FWD -> negative bank
  ];
  return new Map(list.map((e) => [e.id, e]));
}

function buildBaseline(overrides: Partial<BaselineState> = {}): BaselineState {
  const els = buildTestElements();
  const pricesByPlayerId: BaselineState['pricesByPlayerId'] = {};
  for (let id = 1; id <= 15; id++) {
    const p = els.get(id)!.now_cost;
    pricesByPlayerId[id] = {
      playerId: id,
      purchasePriceTenths: p,
      currentPriceTenths: p,
      sellingPriceTenths: p,
      priceEstimated: false,
    };
  }
  return {
    entryId: 12345,
    teamName: 'Horizon FC',
    managerName: 'Test Manager',
    overallPoints: 900,
    overallRank: 50000,
    currentGw: 16,
    nextGw: 17,
    startedEvent: 1,
    bankTenths: 10, // £1.0m
    squadValueTenths: 950,
    freeTransfers: 2,
    startingIds: [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15], // 1-3-4-3
    benchIds: [2, 6, 7, 12],
    captainId: 13,
    viceCaptainId: 8,
    pricesByPlayerId,
    usedChips: [],
    activeChipInCurrentGw: null,
    fetchedAt: 0,
    ...overrides,
  };
}

const emptyOverrides: ManualOverrides = {
  sellingPriceByPlayerId: {},
  futurePriceDeltasByPlayerId: {},
};

const simpleFixtures: FplFixture[] = [
  { id: 1, event: 17, team_h: 13, team_a: 1, team_h_difficulty: 2, team_a_difficulty: 4, kickoff_time: null, finished: false },
  { id: 2, event: 17, team_h: 8, team_a: 2, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: false },
];

describe('resolveTimeline', () => {
  it('propagates transfers, bank, FTs, and hit costs across 5 GWs', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ freeTransfers: 2, bankTenths: 10 });

    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        17: { transfers: [{ id: 't1', outPlayerId: 8, inPlayerId: 101 }] }, // 100 -> 95 (+5 bank => 15), 2FT -> 2FT next
        18: { transfers: [] }, // roll: 2 -> 3FT
        19: {
          transfers: [
            { id: 't2', outPlayerId: 101, inPlayerId: 102 }, // 95 -> 90 (+5 => 20)
            { id: 't3', outPlayerId: 9, inPlayerId: 103 }, // 85 -> 80 (+5 => 25)
            { id: 't4', outPlayerId: 10, inPlayerId: 104 }, // 70 -> 65 (+5 => 30)
            { id: 't5', outPlayerId: 15, inPlayerId: 108 }, // 55 -> 120 (-65 => -35 bank error!)
          ],
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline.map((g) => g.gw)).toEqual([17, 18, 19, 20, 21]);
    expect(timeline[0].bankTenths).toBe(15);
    expect(timeline[0].freeTransfers).toBe(2);
    expect(timeline[0].hitPoints).toBe(0);
    expect(timeline[0].squadIds).toContain(101);
    expect(timeline[0].squadIds).not.toContain(8);
    // VC was player 8 -> replaced by 101
    expect(timeline[0].viceCaptainId).toBe(101);

    expect(timeline[1].freeTransfers).toBe(2);
    expect(timeline[1].freeTransfersNextGw).toBe(3);

    expect(timeline[2].freeTransfers).toBe(3);
    expect(timeline[2].transfersUsed).toBe(4);
    expect(timeline[2].hitPoints).toBe(4); // 4 - 3 = 1 extra -> 4 pts
    expect(timeline[2].bankTenths).toBe(-35);
    expect(timeline[2].validationErrors.some((e) => e.code === 'negative_bank')).toBe(true);
    expect(timeline[3].freeTransfers).toBe(1);
  });

  it('retains FTs on wildcard with zero hit cost', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ freeTransfers: 3, bankTenths: 50 });

    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        17: {
          chip: 'wildcard',
          transfers: [
            { id: 't1', outPlayerId: 8, inPlayerId: 101 },
            { id: 't2', outPlayerId: 9, inPlayerId: 103 },
            { id: 't3', outPlayerId: 10, inPlayerId: 104 },
            { id: 't4', outPlayerId: 11, inPlayerId: 105 },
          ],
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline[0].activeChip).toBe('wildcard');
    expect(timeline[0].hitPoints).toBe(0);
    expect(timeline[0].freeTransfers).toBe(3);
    expect(timeline[0].freeTransfersNextGw).toBe(3); // Retained!
    expect(timeline[1].freeTransfers).toBe(3);
    expect(timeline[1].squadIds).toContain(101); // Permanent transfer kept
  });

  it('reverts squad, bank, lineup, captaincy, and prices after Free Hit and retains FTs + blocks GW19->GW20', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ freeTransfers: 4, bankTenths: 10 });

    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        19: {
          chip: 'freehit',
          transfers: [
            { id: 'fh1', outPlayerId: 8, inPlayerId: 101 },
            { id: 'fh2', outPlayerId: 9, inPlayerId: 103 },
          ],
          captainId: 101,
          viceCaptainId: 103,
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    const gw19 = timeline.find((g) => g.gw === 19)!;
    const gw20 = timeline.find((g) => g.gw === 20)!;

    expect(gw19.activeChip).toBe('freehit');
    expect(gw19.hitPoints).toBe(0);
    expect(gw19.squadIds).toContain(101);
    expect(gw19.captainId).toBe(101);
    expect(gw19.bankTenths).toBe(20); // 10 + (100-95) + (85-80)

    // GW20 reverts completely to GW18 pre-FH state
    expect(gw20.revertedFromFreeHit).toBe(true);
    expect(gw20.squadIds).toContain(8);
    expect(gw20.squadIds).not.toContain(101);
    expect(gw20.captainId).toBe(13);
    expect(gw20.viceCaptainId).toBe(8);
    expect(gw20.bankTenths).toBe(10);
    // FT retained at 5 entering GW19 (GW17 rolled 4->5, GW18 rolled 5->5), stays 5 entering GW20!
    expect(gw19.freeTransfers).toBe(5);
    expect(gw19.freeTransfersNextGw).toBe(5);
    expect(gw20.freeTransfers).toBe(5);
    // Consecutive Free Hit blocked in GW20 even though Half 2 started!
    expect(gw20.chipAvailability.freehit.available).toBe(false);
    expect(gw20.chipAvailability.freehit.status).toBe('consecutive_freehit');
  });

  it('detects cascade conflicts when editing GW N invalidates GW N+2 without crashing', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline();

    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        17: {
          transfers: [{ id: 'early', outPlayerId: 8, inPlayerId: 101 }],
        },
        19: {
          transfers: [
            { id: 'stale-out', outPlayerId: 8, inPlayerId: 103 }, // 8 no longer owned!
            { id: 'stale-in', outPlayerId: 9, inPlayerId: 101 }, // 101 already owned!
            { id: 'valid', outPlayerId: 10, inPlayerId: 104 }, // still valid!
          ],
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    const gw19 = timeline.find((g) => g.gw === 19)!;
    expect(gw19.conflicts).toHaveLength(2);
    expect(gw19.conflicts.map((c) => c.reason)).toEqual([
      'out_not_owned',
      'in_already_owned',
    ]);
    // Valid transfer still applied cleanly
    expect(gw19.squadIds).toContain(104);
    expect(gw19.squadIds).not.toContain(10);
    expect(gw19.transfersUsed).toBe(1);
  });

  it('flags club limit error when >3 players share a club', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline();
    // Baseline has 1 player from team 1 (player 1). Adding 105, 106, 107 => 4 players from team 1!
    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        17: {
          chip: 'wildcard',
          transfers: [
            { id: 'c1', outPlayerId: 8, inPlayerId: 105 },
            { id: 'c2', outPlayerId: 5, inPlayerId: 106 },
            { id: 'c3', outPlayerId: 15, inPlayerId: 107 },
          ],
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline[0].validationErrors.some((e) => e.code === 'club_limit' && e.teamId === 1)).toBe(true);
  });

  it('applies manual overrides for bank, free transfers, selling prices, and future price deltas', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ bankTenths: 5, freeTransfers: 1 });
    const overrides: ManualOverrides = {
      bankTenths: 25,
      freeTransfers: 4,
      sellingPriceByPlayerId: { 8: 105 },
      futurePriceDeltasByPlayerId: { 101: 2 }, // 95 + 2 = 97
    };

    const timeline = resolveTimeline({
      baseline,
      overrides,
      mutationsByGw: {
        17: { transfers: [{ id: 't1', outPlayerId: 8, inPlayerId: 101 }] },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline[0].freeTransfers).toBe(4);
    // 25 + 105 - 97 = 33
    expect(timeline[0].bankTenths).toBe(33);
    expect(timeline[0].appliedTransfers[0].outSellingPriceTenths).toBe(105);
    expect(timeline[0].appliedTransfers[0].inPriceTenths).toBe(97);
  });

  it('clears baseline selling price override if player is sold and later bought back', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ bankTenths: 10 });
    const overrides: ManualOverrides = {
      sellingPriceByPlayerId: { 8: 105 },
      futurePriceDeltasByPlayerId: {},
    };

    const timeline = resolveTimeline({
      baseline,
      overrides,
      mutationsByGw: {
        17: { transfers: [{ id: 't1', outPlayerId: 8, inPlayerId: 101 }] }, // sell at 105, buy 95 => bank 20
        18: { transfers: [{ id: 't2', outPlayerId: 101, inPlayerId: 8 }] }, // sell 95, buy 8 at 100 => bank 15
        19: { transfers: [{ id: 't3', outPlayerId: 8, inPlayerId: 102 }] }, // sell 8 at 100 (NOT 105!), buy 90 => bank 25
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline[0].appliedTransfers[0].outSellingPriceTenths).toBe(105);
    expect(timeline[1].bankTenths).toBe(15);
    expect(timeline[2].appliedTransfers[0].outSellingPriceTenths).toBe(100);
    expect(timeline[2].bankTenths).toBe(25);
  });

  it('promotes VC when captain is swapped to bench and preserves bench outfield order', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline(); // C=13 (110), VC=8 (100), bench=[2, 6, 7, 12]

    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        17: {
          transfers: [],
          swaps: [{ id: 's1', starterId: 13, benchId: 6 }],
          benchOutfieldOrder: [12, 13, 7],
        },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(timeline[0].captainId).toBe(8);
    expect(timeline[0].viceCaptainId).toBe(9); // highest priced remaining starter (85)
    expect(timeline[0].benchIds).toEqual([2, 12, 13, 7]);
  });

  it('scores BGW as 0 and DGW as sum of fixtures, and reflects bboost and 3xc chips', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline();
    const dgwFixtures: FplFixture[] = [
      { id: 1, event: 17, team_h: 13, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 4, kickoff_time: null, finished: false },
      { id: 2, event: 17, team_h: 13, team_a: 3, team_h_difficulty: 2, team_a_difficulty: 4, kickoff_time: null, finished: false },
      // Team 14 has BGW in GW17
      { id: 3, event: 17, team_h: 6, team_a: 7, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: false },
      { id: 4, event: 17, team_h: 12, team_a: 1, team_h_difficulty: 3, team_a_difficulty: 3, kickoff_time: null, finished: false },
    ];

    const base = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {},
      elements,
      fixtures: dgwFixtures,
      horizonLength: 5,
    });
    const tc = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], chip: '3xc' } },
      elements,
      fixtures: dgwFixtures,
      horizonLength: 5,
    });
    const bb = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], chip: 'bboost' } },
      elements,
      fixtures: dgwFixtures,
      horizonLength: 5,
    });

    expect(base[0].players[14].projectedPoints).toBe(0); // BGW
    expect(base[0].players[13].projectedPoints).toBeGreaterThan(8); // DGW
    expect(tc[0].projectedPointsRaw).toBeCloseTo(
      base[0].projectedPointsRaw + base[0].players[13].projectedPoints,
      1
    );
    const benchPts = base[0].benchIds.reduce(
      (s, id) => s + base[0].players[id].projectedPoints,
      0
    );
    expect(bb[0].projectedPointsRaw).toBeCloseTo(
      base[0].projectedPointsRaw + benchPts,
      1
    );
  });

  it('supports planning across Half 1 to Half 2 chip reset in an 8-GW horizon', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({ nextGw: 17 });
    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {
        18: { transfers: [], chip: 'wildcard' },
        21: { transfers: [], chip: 'wildcard' },
      },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 8,
    });

    expect(timeline).toHaveLength(8);
    expect(timeline.find((g) => g.gw === 18)?.activeChip).toBe('wildcard');
    expect(timeline.find((g) => g.gw === 19)?.chipAvailability.wildcard.available).toBe(false);
    expect(timeline.find((g) => g.gw === 20)?.chipAvailability.wildcard.status).toBe('used_plan');
    expect(timeline.find((g) => g.gw === 21)?.activeChip).toBe('wildcard');
    expect(timeline.find((g) => g.gw === 21)?.validationErrors).toEqual([]);
  });

  it('blocks Free Hit in nextGw if Free Hit was played in currentGw', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline({
      currentGw: 16,
      nextGw: 17,
      usedChips: [{ name: 'freehit', event: 16, time: '2026-12-19T10:00:00Z' }],
    });
    const timeline = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: { 17: { transfers: [], chip: 'freehit' } },
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });
    expect(timeline[0].chipAvailability.freehit.available).toBe(false);
    expect(timeline[0].chipAvailability.freehit.status).toBe('consecutive_freehit');
    expect(timeline[0].activeChip).toBeNull();
    expect(timeline[0].validationErrors.some((e) => e.code === 'invalid_chip')).toBe(true);
  });

  it('uses provided playerXPts map when passed and falls back cleanly when omitted', () => {
    const elements = buildTestElements();
    const baseline = buildBaseline();
    const playerXPts = new Map<number, Map<number, number>>([
      [13, new Map([[17, 11.2]])], // Captain overridden to 11.2
      [8, new Map([[17, 0]])], // Minutes override 0
    ]);

    const withMap = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {},
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
      playerXPts,
    });
    const withoutMap = resolveTimeline({
      baseline,
      overrides: emptyOverrides,
      mutationsByGw: {},
      elements,
      fixtures: simpleFixtures,
      horizonLength: 5,
    });

    expect(withMap[0].players[13].projectedPoints).toBe(11.2);
    expect(withMap[0].players[8].projectedPoints).toBe(0);
    // Unmapped starter falls back to estimatePlayerPoints
    expect(withMap[0].players[1].projectedPoints).toBe(
      withoutMap[0].players[1].projectedPoints
    );
    expect(withoutMap[0].players[13].projectedPoints).not.toBe(11.2);
    expect(withoutMap[0].players[8].projectedPoints).toBeGreaterThan(0);
  });
});
