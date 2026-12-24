import { describe, expect, it } from 'vitest';
import { buildDemoBaseline } from '@/engine/demo';
import {
  validateClubLimit,
  validateFormation,
  validateSquadComposition,
} from '@/engine/rules';
import type { FplBootstrapPayload, FplElement, PositionId } from '@/types/fpl';

function makePlayer(
  id: number,
  team: number,
  pos: PositionId,
  cost: number,
  owned: number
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
    now_cost: cost,
    cost_change_start: 0,
    cost_change_event: 0,
    total_points: 50,
    event_points: 5,
    points_per_game: '4.0',
    form: '4.0',
    ep_next: '4.0',
    ep_this: '4.0',
    selected_by_percent: owned.toFixed(1),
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

describe('buildDemoBaseline', () => {
  it('constructs a legal 15-man squad under £100.0m with <= 3 per club from live bootstrap data', () => {
    const elements: FplElement[] = [];
    let id = 1;
    // Create lots of expensive popular players AND budget enablers across 20 teams
    for (let t = 1; t <= 20; t++) {
      elements.push(makePlayer(id++, t, 1, t <= 3 ? 60 : 42, 40 - t));
      elements.push(makePlayer(id++, t, 2, t <= 5 ? 68 : 44, 50 - t));
      elements.push(makePlayer(id++, t, 3, t <= 5 ? 115 : 50, 60 - t));
      elements.push(makePlayer(id++, t, 4, t <= 4 ? 130 : 52, 55 - t));
    }
    const bootstrap: FplBootstrapPayload = {
      elements,
      teams: [],
      events: [],
      element_types: [],
      currentGw: 16,
      nextGw: 17,
      fetchedAt: 0,
    };

    const baseline = buildDemoBaseline(bootstrap);
    const elMap = new Map(elements.map((e) => [e.id, e]));
    const squad = [...baseline.startingIds, ...baseline.benchIds];

    expect(baseline.isDemo).toBe(true);
    expect(validateSquadComposition(squad, elMap)).toEqual([]);
    expect(validateClubLimit(squad, elMap)).toEqual([]);
    expect(validateFormation(baseline.startingIds, elMap)).toEqual([]);
    expect(baseline.bankTenths).toBeGreaterThanOrEqual(0);
    expect(baseline.squadValueTenths + baseline.bankTenths).toBeLessThanOrEqual(1000);
    expect(baseline.startingIds).toContain(baseline.captainId);
    expect(baseline.startingIds).toContain(baseline.viceCaptainId);
    expect(baseline.captainId).not.toBe(baseline.viceCaptainId);
  });
});
