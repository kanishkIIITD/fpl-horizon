import { describe, expect, it } from 'vitest';
import { formatPlanSummary } from '@/lib/planSummary';
import type { FplElement, ResolvedGameweek } from '@/types/fpl';

function makeEl(id: number, web_name: string): FplElement {
  return {
    id,
    code: id,
    web_name,
    first_name: web_name,
    second_name: web_name,
    team: 1,
    team_code: 1,
    element_type: 3,
    now_cost: 70,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 60,
    event_points: 6,
    points_per_game: '5.0',
    form: '5.0',
    ep_next: '5.0',
    ep_this: '5.0',
    selected_by_percent: '20.0',
    expected_goals: '2.0',
    expected_assists: '2.0',
    expected_goal_involvements: '4.0',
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

function makeGw(overrides: Partial<ResolvedGameweek>): ResolvedGameweek {
  return {
    gw: 17,
    startingIds: [],
    benchIds: [],
    squadIds: [],
    players: {},
    captainId: 1,
    viceCaptainId: 2,
    bankTenths: 12,
    squadValueTenths: 1000,
    sellingSquadValueTenths: 1000,
    freeTransfers: 1,
    freeTransfersNextGw: 2,
    transfersUsed: 0,
    appliedTransfers: [],
    hitPoints: 0,
    activeChip: null,
    isFreeHitActive: false,
    revertedFromFreeHit: false,
    chipAvailability: {} as ResolvedGameweek['chipAvailability'],
    projectedPointsRaw: 55.2,
    projectedPointsNet: 55.2,
    validationErrors: [],
    conflicts: [],
    ...overrides,
  };
}

describe('formatPlanSummary', () => {
  it('formats header totals, chips, transfers, captain names, and Roll GWs concisely', () => {
    const elementsById = new Map<number, FplElement>([
      [1, makeEl(1, 'Haaland')],
      [2, makeEl(2, 'Saka')],
      [3, makeEl(3, 'Bogle')],
      [4, makeEl(4, 'De Cuyper')],
    ]);

    const timeline: ResolvedGameweek[] = [
      makeGw({
        gw: 17,
        captainId: 1,
        bankTenths: 12,
        projectedPointsRaw: 60.5,
        projectedPointsNet: 60.5,
      }),
      makeGw({
        gw: 18,
        captainId: 2,
        activeChip: '3xc',
        bankTenths: 8,
        transfersUsed: 1,
        appliedTransfers: [
          {
            id: 't1',
            outPlayerId: 3,
            inPlayerId: 4,
            outSellingPriceTenths: 45,
            inPriceTenths: 49,
            bankAfterTenths: 8,
          },
        ],
        hitPoints: 4,
        projectedPointsRaw: 72.0,
        projectedPointsNet: 68.0,
      }),
    ];

    const summary = formatPlanSummary({
      planName: 'Draft A',
      timeline,
      elementsById,
    });
    const lines = summary.split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('Draft A (GW 17–18) · 128.5 net xPts · 1 transfers (-4 hits)');
    expect(lines[1]).toBe('GW17: Roll · C: Haaland · 60.5 xPts · Bank £1.2m');
    expect(lines[2]).toBe('GW18 [TC]: Bogle → De Cuyper · C: Saka · 68.0 xPts · Bank £0.8m');
  });
});
