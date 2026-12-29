import { describe, expect, it } from 'vitest';
import {
  selectCandidatePool,
  selectCaptainEligibleIds,
  solveOptimizer,
} from '@/engine/optimizer';
import { buildHorizonProjections } from '@/engine/projections';
import {
  validateClubLimit,
  validateFormation,
  validateSquadComposition,
} from '@/engine/rules';
import type {
  BaselineState,
  FplElement,
  FplFixture,
  FplTeam,
  OptimizerConstraints,
  PositionId,
} from '@/types/fpl';

function buildSyntheticLeague(): {
  teams: FplTeam[];
  elements: FplElement[];
  fixtures: FplFixture[];
  baseline: BaselineState;
} {
  const teams: FplTeam[] = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    code: i + 1,
    name: `Club ${i + 1}`,
    short_name: `C${String(i + 1).padStart(2, '0')}`,
    strength: null,
    strength_overall_home: (i % 4) + 2,
    strength_overall_away: (i % 4) + 2,
    position: i + 1,
    strength_attack_home: 0,
    strength_attack_away: 0,
    strength_defence_home: 0,
    strength_defence_away: 0,
  }));

  const elements: FplElement[] = [];
  let id = 1;
  // 20 teams * 8 players = 160 players spanning premiums, mid-range, and cheap enablers
  for (let t = 1; t <= 20; t++) {
    const quality = 1 + (20 - t) * 0.05;
    const defs: Array<{ pos: PositionId; cost: number; xg90: number; xa90: number; defcon: number }> = [
      { pos: 1, cost: t <= 4 ? 58 : t <= 12 ? 48 : 40, xg90: 0, xa90: 0, defcon: 0 },
      { pos: 2, cost: t <= 4 ? 65 : t <= 12 ? 50 : 40, xg90: 0.1 * quality, xa90: 0.1 * quality, defcon: 9.5 },
      { pos: 2, cost: t <= 4 ? 55 : 43, xg90: 0.06, xa90: 0.06, defcon: 8.0 },
      { pos: 3, cost: t <= 3 ? 120 : t <= 8 ? 85 : t <= 14 ? 60 : 45, xg90: 0.45 * quality, xa90: 0.32 * quality, defcon: 7.0 },
      { pos: 3, cost: t <= 5 ? 78 : 52, xg90: 0.25 * quality, xa90: 0.22 * quality, defcon: 8.5 },
      { pos: 3, cost: 45, xg90: 0.08, xa90: 0.08, defcon: 7.0 },
      { pos: 4, cost: t <= 2 ? 140 : t <= 7 ? 90 : t <= 14 ? 65 : 45, xg90: 0.65 * quality, xa90: 0.15 * quality, defcon: 3.0 },
      { pos: 4, cost: t <= 6 ? 72 : 50, xg90: 0.3 * quality, xa90: 0.1, defcon: 3.0 },
    ];
    for (const d of defs) {
      elements.push({
        id: id++,
        code: id,
        web_name: `T${t}_P${id}`,
        first_name: `F${id}`,
        second_name: `L${id}`,
        team: t,
        team_code: t,
        element_type: d.pos,
        now_cost: d.cost,
        cost_change_start: 0,
        cost_change_event: 0,
        total_points: Math.round((d.xg90 * 5 + d.xa90 * 3 + 2) * 14),
        event_points: 5,
        points_per_game: '4.5',
        form: (d.xg90 * 4 + d.xa90 * 3 + 2).toFixed(1),
        ep_next: '4.5',
        ep_this: '4.5',
        selected_by_percent: (Math.max(1, (22 - t) * 2)).toFixed(1),
        expected_goals: (d.xg90 * 14).toFixed(2),
        expected_assists: (d.xa90 * 14).toFixed(2),
        expected_goal_involvements: ((d.xg90 + d.xa90) * 14).toFixed(2),
        expected_goals_conceded: (12 + (t % 6) * 2).toFixed(2),
        expected_goals_per_90: d.xg90,
        expected_assists_per_90: d.xa90,
        expected_goal_involvements_per_90: d.xg90 + d.xa90,
        expected_goals_conceded_per_90: 1.0 + (t % 6) * 0.15,
        bps: Math.round(180 + (d.xg90 + d.xa90) * 250),
        defensive_contribution: Math.round(d.defcon * 14),
        defensive_contribution_per_90: d.defcon,
        minutes: 1260,
        starts: 14,
        goals_scored: Math.round(d.xg90 * 14),
        assists: Math.round(d.xa90 * 14),
        clean_sheets: 5,
        status: 'a',
        news: '',
        news_added: null,
        chance_of_playing_next_round: 100,
        chance_of_playing_this_round: 100,
        transfers_in_event: 1000,
        transfers_out_event: 500,
        can_select: true,
        can_transact: true,
        removed: false,
      });
    }
  }

  // Round-robin fixtures for GW17..GW24 + 14 finished matches
  const fixtures: FplFixture[] = [];
  let fxId = 1;
  for (let gw = 1; gw <= 24; gw++) {
    for (let i = 0; i < 10; i++) {
      const a = ((gw + i) % 20) + 1;
      const b = ((gw + 19 - i) % 20) + 1;
      fixtures.push({
        id: fxId++,
        event: gw,
        team_h: a,
        team_a: b,
        team_h_difficulty: Math.min(5, Math.max(1, 3 + (b <= 5 ? 1 : -1))),
        team_a_difficulty: Math.min(5, Math.max(1, 3 + (a <= 5 ? 1 : -1))),
        kickoff_time: null,
        finished: gw <= 14,
      });
    }
  }

  // Pick a legal, slightly suboptimal starting 15-man baseline (15 distinct clubs, under £100.0m)
  const gkps = [
    elements.find((e) => e.team === 11 && e.element_type === 1)!,
    elements.find((e) => e.team === 12 && e.element_type === 1)!,
  ];
  const defs = [13, 14, 15, 16, 17].map(
    (t) => elements.find((e) => e.team === t && e.element_type === 2)!
  );
  const mids = [8, 9, 10, 18, 19].map(
    (t) => elements.find((e) => e.team === t && e.element_type === 3)!
  );
  const fwds = [7, 11, 20].map(
    (t) => elements.find((e) => e.team === t && e.element_type === 4)!
  );
  const squad = [...gkps, ...defs, ...mids, ...fwds];
  const squadCost = squad.reduce((s, e) => s + e.now_cost, 0);

  const startingIds = [
    gkps[0].id,
    defs[0].id,
    defs[1].id,
    defs[2].id,
    mids[0].id,
    mids[1].id,
    mids[2].id,
    mids[3].id,
    fwds[0].id,
    fwds[1].id,
    fwds[2].id,
  ];
  const benchIds = [gkps[1].id, defs[3].id, defs[4].id, mids[4].id];
  const pricesByPlayerId: BaselineState['pricesByPlayerId'] = {};
  for (const el of squad) {
    pricesByPlayerId[el.id] = {
      playerId: el.id,
      purchasePriceTenths: el.now_cost,
      currentPriceTenths: el.now_cost,
      sellingPriceTenths: el.now_cost,
      priceEstimated: false,
    };
  }

  const baseline: BaselineState = {
    entryId: 1001,
    teamName: 'Bench Test XI',
    managerName: 'Tester',
    overallPoints: 800,
    overallRank: 200000,
    currentGw: 16,
    nextGw: 17,
    startedEvent: 1,
    bankTenths: Math.max(50, 1000 - squadCost),
    squadValueTenths: squadCost,
    freeTransfers: 2,
    startingIds,
    benchIds,
    captainId: fwds[0].id,
    viceCaptainId: mids[0].id,
    pricesByPlayerId,
    usedChips: [],
    activeChipInCurrentGw: null,
    fetchedAt: 0,
  };

  return { teams, elements, fixtures, baseline };
}

const defaultConstraints: OptimizerConstraints = {
  lockedPlayerIds: [],
  excludedPlayerIds: [],
  minutesOverrides: {},
  riskMode: 'balanced',
  ftRollValue: 1.5,
  horizonDecay: 0.92,
  benchWeights: [0.05, 0.15, 0.05, 0.02],
  playingBenchCover: false,
  targetGw: 17,
};

describe('HiGHS MILP Optimizer (all 5 modes + constraints + benchmarks)', () => {
  const { teams, elements, fixtures, baseline } = buildSyntheticLeague();
  const elMap = new Map(elements.map((e) => [e.id, e]));
  const overrides = { sellingPriceByPlayerId: {}, futurePriceDeltasByPlayerId: {} };

  it('mode=lineup picks exact legal Starting XI, C, VC, and Bench under 1000ms', async () => {
    const res = await solveOptimizer({
      mode: 'lineup',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.options.length).toBeGreaterThanOrEqual(1);
    const plan = res.options[0].gwPlans[0];
    expect(validateFormation(plan.startingIds, elMap)).toEqual([]);
    expect(plan.startingIds).toContain(plan.captainId);
    expect(plan.startingIds).toContain(plan.viceCaptainId);
    expect(plan.captainId).not.toBe(plan.viceCaptainId);
    expect(res.solveTimeMs).toBeLessThan(1000);
  });

  it('mode=free_hit builds strictly legal 15-man squad within budget and honors Lock/Exclude', async () => {
    const lockedId = elements.find((e) => e.element_type === 2 && e.team === 10)!.id;
    const excludedId = elements.find((e) => e.element_type === 4 && e.team === 1)!.id; // top FWD excluded

    const res = await solveOptimizer({
      mode: 'free_hit',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        lockedPlayerIds: [lockedId],
        excludedPlayerIds: [excludedId],
      },
    });
    expect(res.options).toHaveLength(1);
    const plan = res.options[0].gwPlans[0];
    const squad = [...plan.startingIds, ...plan.benchIds];

    expect(validateSquadComposition(squad, elMap)).toEqual([]);
    expect(validateClubLimit(squad, elMap)).toEqual([]);
    expect(validateFormation(plan.startingIds, elMap)).toEqual([]);
    expect(squad).toContain(lockedId);
    expect(squad).not.toContain(excludedId);
    expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
    expect(plan.activeChip).toBe('freehit');
    expect(res.solveTimeMs).toBeLessThan(1000);
  });

  it('mode=wildcard builds legal 15-man squad optimizing full 5-GW horizon under 1000ms', async () => {
    const res = await solveOptimizer({
      mode: 'wildcard',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.options).toHaveLength(1);
    const plan = res.options[0].gwPlans[0];
    const squad = [...plan.startingIds, ...plan.benchIds];

    expect(validateSquadComposition(squad, elMap)).toEqual([]);
    expect(validateClubLimit(squad, elMap)).toEqual([]);
    expect(validateFormation(plan.startingIds, elMap)).toEqual([]);
    expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
    expect(plan.activeChip).toBe('wildcard');
    expect(res.solveTimeMs).toBeLessThan(1000);
  });

  it('mode=wildcard remains feasible when locking two expensive premiums', async () => {
    const premFwd = elements
      .filter((e) => e.element_type === 4)
      .sort((a, b) => b.now_cost - a.now_cost)[0];
    const premMid = elements
      .filter((e) => e.element_type === 3)
      .sort((a, b) => b.now_cost - a.now_cost)[0];

    const res = await solveOptimizer({
      mode: 'wildcard',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        lockedPlayerIds: [premFwd.id, premMid.id],
      },
    });
    expect(res.options).toHaveLength(1);
    const plan = res.options[0].gwPlans[0];
    const squad = [...plan.startingIds, ...plan.benchIds];
    expect(squad).toContain(premFwd.id);
    expect(squad).toContain(premMid.id);
    expect(validateSquadComposition(squad, elMap)).toEqual([]);
    expect(validateClubLimit(squad, elMap)).toEqual([]);
    expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
  });

  it('mode=suggest_transfers returns ranked Roll + 1-3 transfer options with exact hits & FT rollover', async () => {
    const res = await solveOptimizer({
      mode: 'suggest_transfers',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.options.length).toBeGreaterThanOrEqual(3);
    // Verify hits math: baseline has 2 FT -> 3 transfers costs 4 pts
    const threeMove = res.options.find((o) => o.totalMoves === 3);
    if (threeMove) {
      expect(threeMove.totalHits).toBe(4);
    }
    const roll = res.options.find((o) => o.totalMoves === 0);
    expect(roll).toBeDefined();
    expect(roll!.totalHits).toBe(0);
    expect(roll!.gwPlans[0].freeTransfersAfter).toBe(3);

    for (const opt of res.options) {
      const plan = opt.gwPlans[0];
      const squad = [...plan.startingIds, ...plan.benchIds];
      expect(validateSquadComposition(squad, elMap)).toEqual([]);
      expect(validateClubLimit(squad, elMap)).toEqual([]);
      expect(validateFormation(plan.startingIds, elMap)).toEqual([]);
      expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
    }
    expect(res.solveTimeMs).toBeLessThan(1000);
  });

  it('mode=multi_gw_path solves 5-GW joint path respecting club cap, budget, FTs, and hits under 2500ms', async () => {
    const res = await solveOptimizer({
      mode: 'multi_gw_path',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.options).toHaveLength(1);
    const opt = res.options[0];
    expect(opt.gwPlans).toHaveLength(5);

    for (const plan of opt.gwPlans) {
      const squad = [...plan.startingIds, ...plan.benchIds];
      expect(validateSquadComposition(squad, elMap)).toEqual([]);
      expect(validateClubLimit(squad, elMap)).toEqual([]);
      expect(validateFormation(plan.startingIds, elMap)).toEqual([]);
      expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
      expect(plan.freeTransfersBefore).toBeGreaterThanOrEqual(1);
      expect(plan.freeTransfersBefore).toBeLessThanOrEqual(5);
    }
    expect(res.solveTimeMs).toBeLessThan(2500);
  });

  it('mode=multi_gw_path enforces Hold-Baseline Dominance Guard (non-negative Net Gain & transfer caps)', async () => {
    const res = await solveOptimizer({
      mode: 'multi_gw_path',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.options).toHaveLength(1);
    const opt = res.options[0];
    expect(opt.gainXPts).toBeGreaterThanOrEqual(0);
    expect(opt.totalMoves).toBeLessThanOrEqual(6);
    for (const plan of opt.gwPlans) {
      expect(plan.moves.length).toBeLessThanOrEqual(3);
    }
  });

  it('selectCaptainEligibleIds prunes pool to top scorers plus owned players', () => {
    const proj = buildHorizonProjections(elements, teams, fixtures, 17, 21);
    const ownedSet = new Set([...baseline.startingIds, ...baseline.benchIds]);
    const eligible = selectCaptainEligibleIds(
      elements,
      17,
      proj,
      ownedSet,
      'balanced',
      undefined,
      9
    );
    expect(eligible.size).toBeGreaterThanOrEqual(9);
    expect(eligible.size).toBeLessThanOrEqual(12);
    expect(eligible.size).toBeLessThan(elements.length);
  });

  it('mode=chip_advisor produces upside matrix including Wildcard across available chips', async () => {
    const res = await solveOptimizer({
      mode: 'chip_advisor',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: defaultConstraints,
    });
    expect(res.chipAdvisor?.length).toBeGreaterThan(0);
    const tcEntries = res.chipAdvisor!.filter((c) => c.chip === '3xc');
    const wcEntries = res.chipAdvisor!.filter((c) => c.chip === 'wildcard');
    expect(tcEntries).toHaveLength(5);
    expect(tcEntries.every((c) => c.gainXPts >= 0)).toBe(true);
    expect(wcEntries.length).toBeGreaterThanOrEqual(1);
    expect(wcEntries.some((c) => c.available && c.gainXPts >= 0)).toBe(true);
    expect(res.solveTimeMs).toBeLessThan(1500);
  });

  it('uses benchWeights[0] specifically for reserve GKP instead of outfield average', async () => {
    // Compare benchWeights[0] = 0 vs 0.9 with generous budget on wildcard
    const richBaseline: BaselineState = { ...baseline, bankTenths: 500 };
    const zeroGkp = await solveOptimizer({
      mode: 'wildcard',
      elements,
      teams,
      fixtures,
      baseline: richBaseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        benchWeights: [0, 0.9, 0.9, 0.9],
      },
    });
    const highGkp = await solveOptimizer({
      mode: 'wildcard',
      elements,
      teams,
      fixtures,
      baseline: richBaseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        benchWeights: [0.95, 0, 0, 0],
      },
    });
    const resZero = elMap.get(zeroGkp.options[0].gwPlans[0].benchIds[0])!;
    const resHigh = elMap.get(highGkp.options[0].gwPlans[0].benchIds[0])!;
    expect(resZero.element_type).toBe(1);
    expect(resHigh.element_type).toBe(1);
    // High GKP bench weight should pick a reserve GKP at least as strong/expensive as zero weight
    expect(resHigh.now_cost).toBeGreaterThanOrEqual(resZero.now_cost);
    expect(resHigh.total_points).toBeGreaterThanOrEqual(resZero.total_points);
  });

  it('prices owned players at sellingPrice in multi_gw_path Free Hit when permPrevIdx === -1', async () => {
    // Give every owned player stored value (now_cost = purchase + 20, sellingPrice = purchase + 10)
    // and lock all 15 owned players with bank = 0. Keeping them MUST be feasible!
    const storedPrices: BaselineState['pricesByPlayerId'] = {};
    const ownedIds = [...baseline.startingIds, ...baseline.benchIds];
    const inflatedElements = elements.map((el) => {
      if (!ownedIds.includes(el.id)) return el;
      const inflated = el.now_cost + 20;
      storedPrices[el.id] = {
        playerId: el.id,
        purchasePriceTenths: el.now_cost,
        currentPriceTenths: inflated,
        sellingPriceTenths: el.now_cost + 10,
        priceEstimated: false,
      };
      return { ...el, now_cost: inflated };
    });

    const fhBaseline: BaselineState = {
      ...baseline,
      bankTenths: 0,
      pricesByPlayerId: storedPrices,
    };

    const res = await solveOptimizer({
      mode: 'multi_gw_path',
      elements: inflatedElements,
      teams,
      fixtures,
      baseline: fhBaseline,
      overrides,
      mutationsByGw: {
        17: { transfers: [], chip: 'freehit' },
      },
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        lockedPlayerIds: ownedIds,
      },
    });
    expect(res.status).not.toBe('Infeasible');
    expect(res.options).toHaveLength(1);
    const gw17Plan = res.options[0].gwPlans[0];
    expect(gw17Plan.activeChip).toBe('freehit');
    expect(gw17Plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
    expect([...gw17Plan.startingIds, ...gw17Plan.benchIds].sort((a, b) => a - b)).toEqual(
      [...ownedIds].sort((a, b) => a - b)
    );
  });

  it('keeps Dominance Guard consistent under shield and chase risk modes with transparent unweighted gainXPts', async () => {
    const eoByPlayerId: Record<number, number> = {};
    for (const el of elements) {
      eoByPlayerId[el.id] = el.team <= 4 ? 140 : 8;
    }

    for (const riskMode of ['shield', 'chase'] as const) {
      const res = await solveOptimizer({
        mode: 'multi_gw_path',
        elements,
        teams,
        fixtures,
        baseline,
        overrides,
        mutationsByGw: {},
        horizonLength: 5,
        constraints: {
          ...defaultConstraints,
          riskMode,
        },
        eoByPlayerId,
      });
      expect(res.options).toHaveLength(1);
      const opt = res.options[0];
      expect(opt.gainXPts).toBeCloseTo(opt.netXPts - opt.baselineXPts, 2);
      expect(opt.objectiveNote).toContain(riskMode === 'shield' ? 'Shield' : 'Chase');
      for (const plan of opt.gwPlans) {
        expect(validateSquadComposition([...plan.startingIds, ...plan.benchIds], elMap)).toEqual([]);
        expect(validateClubLimit([...plan.startingIds, ...plan.benchIds], elMap)).toEqual([]);
        expect(plan.bankAfterTenths).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('selectCandidatePool guarantees non-owned non-enabler candidates across all 4 positions', () => {
    const ownedIds = [...baseline.startingIds, ...baseline.benchIds];
    const ownedSet = new Set(ownedIds);
    const proj = buildHorizonProjections(elements, teams, fixtures, 17, 21);
    const pool = selectCandidatePool({
      elements,
      ownedIds,
      lockedIds: [],
      excludedIds: [],
      gws: [17, 18, 19, 20, 21],
      proj,
      deltas: {},
      maxSize: 56,
      riskMode: 'balanced',
    });

    const minExpected: Record<PositionId, number> = { 1: 4, 2: 10, 3: 12, 4: 6 };
    for (const pos of [1, 2, 3, 4] as PositionId[]) {
      const nonOwned = pool.filter((e) => e.element_type === pos && !ownedSet.has(e.id));
      // Pool adds up to 3 enablers + minExpected[pos] non-owned top candidates
      expect(nonOwned.length).toBeGreaterThanOrEqual(minExpected[pos]);
    }
  });

  it('suggest_transfers ranks candidates using riskMode weighting while keeping gainXPts unweighted', async () => {
    const eoByPlayerId: Record<number, number> = {};
    for (const el of elements) {
      eoByPlayerId[el.id] = el.team <= 5 ? 160 : 5;
    }

    const res = await solveOptimizer({
      mode: 'suggest_transfers',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        riskMode: 'shield',
      },
      eoByPlayerId,
    });
    expect(res.options.length).toBeGreaterThanOrEqual(3);
    const roll = res.options.find((o) => o.totalMoves === 0)!;
    expect(roll.gainXPts).toBe(0);
    for (const opt of res.options) {
      expect(opt.gainXPts).toBeCloseTo(opt.netXPts - opt.baselineXPts, 2);
      expect(opt.objectiveNote).toContain('Shield');
    }
  });

  it('does not penalize spending a use-it-or-lose-it 5th FT in the final GW of multi_gw_path', async () => {
    // Give baseline 5 banked FT and high ftRollValue; spending 1 FT in final GW still yields 5 FT after
    const fiveFtBaseline: BaselineState = {
      ...baseline,
      freeTransfers: 5,
    };
    const res = await solveOptimizer({
      mode: 'multi_gw_path',
      elements,
      teams,
      fixtures,
      baseline: fiveFtBaseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        ftRollValue: 3.0,
      },
    });
    expect(res.options).toHaveLength(1);
    const opt = res.options[0];
    expect(opt.status).toBe('Optimal');
    expect(opt.gainXPts).toBeGreaterThanOrEqual(0);
    expect(opt.totalHits).toBe(0);
  });

  it('balanced-mode Dominance Guard preserves FT-rolling plan over greedy 1-move when ftRollValue justifies rolling', async () => {
    // With WC in GW20 and FH in GW21, rolling 1 FT in GW17 yields 4 FTs entering GW22
    // whereas greedy 1-move yields only 3 FTs — so ftRollValue=50 must strictly preserve Hold.
    const res = await solveOptimizer({
      mode: 'multi_gw_path',
      elements,
      teams,
      fixtures,
      baseline: { ...baseline, freeTransfers: 1 },
      overrides,
      mutationsByGw: {
        20: { transfers: [], chip: 'wildcard' },
        21: { transfers: [], chip: 'freehit' },
      },
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        riskMode: 'balanced',
        ftRollValue: 50.0,
      },
    });
    expect(res.options).toHaveLength(1);
    const opt = res.options[0];
    expect(opt.status).toBe('Optimal');
    // WC in GW20 can upgrade the squad for free with 0 non-chip moves in GW17..19
    expect(opt.gwPlans[0].moves).toHaveLength(0);
    expect(opt.gwPlans[4].freeTransfersAfter).toBe(4);
    expect(opt.totalHits).toBe(0);
  });

  it('1-week no-cover Free Hit caps reserve GKP bench weight so backup GKP is not over-weighted', async () => {
    const res = await solveOptimizer({
      mode: 'free_hit',
      elements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        playingBenchCover: false,
        benchWeights: [0.25, 0.15, 0.05, 0.02], // High GKP weight should still be capped to <= 0.005 on 1-wk no-cover FH
      },
    });
    expect(res.options).toHaveLength(1);
    const fhPlan = res.options[0].gwPlans[0];
    const reserveGkp = elMap.get(fhPlan.benchIds[0])!;
    expect(reserveGkp.element_type).toBe(1);
    // Cheapest GKP in synthetic league is £4.0m (40)
    expect(reserveGkp.now_cost).toBe(40);
  });

  it('credits rolled FTs cleanly when final GW of multi_gw_path uses Wildcard or Free Hit', async () => {
    for (const chip of ['wildcard', 'freehit'] as const) {
      const res = await solveOptimizer({
        mode: 'multi_gw_path',
        elements,
        teams,
        fixtures,
        baseline: { ...baseline, freeTransfers: 2 },
        overrides,
        mutationsByGw: {
          21: { transfers: [], chip },
        },
        horizonLength: 5,
        constraints: {
          ...defaultConstraints,
          ftRollValue: 4.0,
        },
      });
      expect(res.options).toHaveLength(1);
      const opt = res.options[0];
      expect(opt.status).toBe('Optimal');
      const last = opt.gwPlans[opt.gwPlans.length - 1];
      expect(last.gw).toBe(21);
      expect(last.activeChip).toBe(chip);
      // WC/FH retains exact saved FT count entering GW22
      expect(last.freeTransfersAfter).toBe(last.freeTransfersBefore);
      expect(last.freeTransfersAfter).toBeGreaterThanOrEqual(2);
    }
  });

  it('propagates Phase 4 xG renormalization & penalty promotion cleanly into solveOptimizer', async () => {
    const team1Fwd = elements.find((e) => e.team === 1 && e.element_type === 4)!;
    const team1Mid = elements.find((e) => e.team === 1 && e.element_type === 3)!;
    const patchedElements = elements.map((e) =>
      e.id === team1Fwd.id
        ? { ...e, penalties_order: 1 }
        : e.id === team1Mid.id
          ? { ...e, penalties_order: 2 }
          : e
    );

    const baseProj = buildHorizonProjections(patchedElements, teams, fixtures, 17, 17, {});
    const overrideProj = buildHorizonProjections(patchedElements, teams, fixtures, 17, 17, {
      [team1Fwd.id]: 0,
    });
    const baseMidBr = baseProj.playerBreakdowns.get(team1Mid.id)!.get(17)!;
    const overMidBr = overrideProj.playerBreakdowns.get(team1Mid.id)!.get(17)!;
    expect(overMidBr.promotedPenaltyTaker).toBe(true);
    expect(overMidBr.totalXPts).toBeGreaterThan(baseMidBr.totalXPts);

    const res = await solveOptimizer({
      mode: 'wildcard',
      elements: patchedElements,
      teams,
      fixtures,
      baseline,
      overrides,
      mutationsByGw: {},
      horizonLength: 5,
      constraints: {
        ...defaultConstraints,
        minutesOverrides: { [team1Fwd.id]: 0 },
      },
    });
    expect(res.options).toHaveLength(1);
    expect(res.options[0].status).toBe('Optimal');
    // Zeroed striker should not be picked
    expect(res.options[0].gwPlans[0].startingIds).not.toContain(team1Fwd.id);
  });
});
