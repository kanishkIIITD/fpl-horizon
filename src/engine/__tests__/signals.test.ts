import { describe, expect, it } from 'vitest';
import {
  getTransferMomentum,
  getYellowCardRisk,
  isDefConStandout,
} from '@/engine/signals';

describe('getYellowCardRisk', () => {
  it('flags 4 yellow cards before club match 19 as ban_imminent', () => {
    const res = getYellowCardRisk({ yellow_cards: 4 }, 18);
    expect(res.level).toBe('ban_imminent');
    expect(res.label).toBe('4 YC');
    expect(res.tooltip).toContain('match 19');
  });

  it('clears 4 yellow card risk once club match 19 is reached', () => {
    const res = getYellowCardRisk({ yellow_cards: 4 }, 19);
    expect(res.level).toBeNull();
    expect(res.label).toBe('');
  });

  it('flags 9 yellow cards before club match 32 as ban_imminent', () => {
    const res = getYellowCardRisk({ yellow_cards: 9 }, 31);
    expect(res.level).toBe('ban_imminent');
    expect(res.label).toBe('9 YC');
    expect(res.tooltip).toContain('2-match ban');
  });

  it('flags 8 yellow cards before club match 32 as watch', () => {
    const res = getYellowCardRisk({ yellow_cards: 8 }, 31);
    expect(res.level).toBe('watch');
    expect(res.label).toBe('8 YC');
  });

  it('clears 9 yellow card risk once club match 32 is reached', () => {
    const res = getYellowCardRisk({ yellow_cards: 9 }, 32);
    expect(res.level).toBeNull();
    expect(res.label).toBe('');
  });
});

describe('getTransferMomentum', () => {
  it('flags rising_fast when net >= 60k and ratio >= 4%', () => {
    // 10% ownership of 10m = 1m estOwners; net = 60k => 6% ratio
    const res = getTransferMomentum(
      {
        transfers_in_event: 70_000,
        transfers_out_event: 10_000,
        selected_by_percent: '10.0',
      },
      10_000_000
    );
    expect(res.direction).toBe('rising_fast');
    expect(res.net).toBe(60_000);
    expect(res.momentumRatio).toBeCloseTo(0.06, 6);
    expect(res.tooltip).toContain('heuristic');
  });

  it('flags rising_fast when net >= 150k even if ownership ratio is below 4%', () => {
    // 60% ownership of 10m = 6m estOwners; net = 160k => 2.67% ratio
    const res = getTransferMomentum(
      {
        transfers_in_event: 180_000,
        transfers_out_event: 20_000,
        selected_by_percent: '60.0',
      },
      10_000_000
    );
    expect(res.direction).toBe('rising_fast');
    expect(res.net).toBe(160_000);
    expect(res.momentumRatio).toBeLessThan(0.04);
  });

  it('flags falling_fast when net <= -60k and ratio <= -4%', () => {
    const res = getTransferMomentum(
      {
        transfers_in_event: 5_000,
        transfers_out_event: 65_000,
        selected_by_percent: '10.0',
      },
      10_000_000
    );
    expect(res.direction).toBe('falling_fast');
    expect(res.net).toBe(-60_000);
    expect(res.momentumRatio).toBeCloseTo(-0.06, 6);
  });

  it('flags falling_fast when net <= -150k even on high-ownership players', () => {
    const res = getTransferMomentum(
      {
        transfers_in_event: 10_000,
        transfers_out_event: 160_000,
        selected_by_percent: '60.0',
      },
      10_000_000
    );
    expect(res.direction).toBe('falling_fast');
    expect(res.net).toBe(-150_000);
  });

  it('returns neutral for modest net transfers', () => {
    const res = getTransferMomentum(
      {
        transfers_in_event: 20_000,
        transfers_out_event: 5_000,
        selected_by_percent: '10.0',
      },
      10_000_000
    );
    expect(res.direction).toBe('neutral');
    expect(res.net).toBe(15_000);
  });
});

describe('isDefConStandout', () => {
  it('flags DEF with defcon90 >= 9.0 and at least 270 season minutes', () => {
    expect(
      isDefConStandout({
        element_type: 2,
        defensive_contribution_per_90: 9.0,
        minutes: 270,
      })
    ).toBe(true);
  });

  it('rejects DEF below 270 season minutes without sufficient recent minutes', () => {
    expect(
      isDefConStandout({
        element_type: 2,
        defensive_contribution_per_90: 12.0,
        minutes: 180,
      })
    ).toBe(false);
  });

  it('flags MID/FWD meeting 10.5 threshold via recent 180+ minute sample', () => {
    const recentForm = {
      gwsIncluded: 2,
      ewmMins: 90,
      ewmStartsRate: 1,
      recentMinutes: 180,
      xg90: 0,
      xa90: 0,
      defcon90: 10.5,
      saves90: 0,
      bps90: 0,
    };

    expect(
      isDefConStandout({
        element_type: 3,
        defensive_contribution_per_90: 10.5,
        minutes: 180,
        recentForm,
      })
    ).toBe(true);

    expect(
      isDefConStandout({
        element_type: 4,
        defensive_contribution_per_90: 10.0,
        minutes: 900,
        recentForm: { ...recentForm, defcon90: 10.0 },
      })
    ).toBe(false);
  });

  it('never flags goalkeepers', () => {
    expect(
      isDefConStandout({
        element_type: 1,
        defensive_contribution_per_90: 15.0,
        minutes: 900,
      })
    ).toBe(false);
  });
});
