import loadHighs, { type LegacyHighs } from 'highs';
import {
  formatChipReason,
  MAX_FREE_TRANSFERS,
  MAX_PLAYERS_PER_CLUB,
  SQUAD_POSITION_COUNTS,
  TOTAL_GAMEWEEKS,
} from '@/engine/constants';
import {
  buildHorizonProjections,
  type HorizonProjectionsResult,
} from '@/engine/projections';
import { resolveTimeline } from '@/engine/timeline';
import type {
  ChipAdvisorEntry,
  ChipName,
  FplElement,
  GameweekMutations,
  OptimizerCandidateOption,
  OptimizerGwPlan,
  OptimizerMove,
  OptimizerRequest,
  OptimizerResponse,
  PositionId,
  ResolvedGameweek,
  RiskMode,
} from '@/types/fpl';

const globalHighsHost = globalThis as typeof globalThis & {
  __fplHighsPromise?: Promise<LegacyHighs>;
};

async function getHighs(): Promise<LegacyHighs> {
  if (!globalHighsHost.__fplHighsPromise) {
    globalHighsHost.__fplHighsPromise = loadHighs();
  }
  return globalHighsHost.__fplHighsPromise;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function fmtCoeff(v: number): string {
  const n = Math.abs(v) < 1e-6 ? 0 : v;
  return n.toFixed(4);
}

function applyRiskWeight(
  rawXPts: number,
  el: FplElement,
  riskMode: RiskMode,
  eoByPlayerId?: Record<number, number>
): number {
  if (riskMode === 'balanced' || rawXPts <= 0) return rawXPts;
  const eoPct =
    eoByPlayerId?.[el.id] ?? (Number.parseFloat(el.selected_by_percent) || 0);
  if (riskMode === 'shield') {
    return rawXPts * (1 + 0.08 * (clamp(eoPct, 0, 200) / 100));
  }
  // chase
  return rawXPts * (1 + 0.1 * (1 - clamp(eoPct / 100, 0, 1)));
}

function getEffectivePrice(
  el: FplElement,
  deltas: Record<number, number>
): number {
  return Math.max(10, el.now_cost + (deltas[el.id] ?? 0));
}

/**
 * Matches outgoing and incoming player IDs by position to produce clean same-pos move pairs.
 */
function buildMovesByPosition(
  prevIds: number[],
  nextIds: number[],
  elementsById: Map<number, FplElement>,
  sellPriceById: Map<number, number>,
  buyPriceById: Map<number, number>
): OptimizerMove[] {
  const prevSet = new Set(prevIds);
  const nextSet = new Set(nextIds);
  const outs = prevIds.filter((id) => !nextSet.has(id));
  const ins = nextIds.filter((id) => !prevSet.has(id));

  const insByPos = new Map<PositionId, number[]>();
  for (const id of ins) {
    const el = elementsById.get(id);
    if (!el) continue;
    const arr = insByPos.get(el.element_type);
    if (arr) arr.push(id);
    else insByPos.set(el.element_type, [id]);
  }

  const moves: OptimizerMove[] = [];
  for (const outId of outs) {
    const el = elementsById.get(outId);
    if (!el) continue;
    const pool = insByPos.get(el.element_type);
    const inId = pool?.shift();
    if (inId === undefined) continue;
    moves.push({
      outPlayerId: outId,
      inPlayerId: inId,
      outPriceTenths: sellPriceById.get(outId) ?? el.now_cost,
      inPriceTenths: buyPriceById.get(inId) ?? elementsById.get(inId)?.now_cost ?? 0,
    });
  }
  return moves;
}

/**
 * Orders bench deterministically: [reserveGkp, outfield1, outfield2, outfield3] by xPts desc.
 */
function orderBenchIds(
  squadIds: number[],
  startingIds: number[],
  elementsById: Map<number, FplElement>,
  scoreFn: (id: number) => number
): number[] {
  const startSet = new Set(startingIds);
  const bench = squadIds.filter((id) => !startSet.has(id));
  const gkp = bench.find((id) => elementsById.get(id)?.element_type === 1);
  const outfield = bench
    .filter((id) => id !== gkp)
    .sort((a, b) => scoreFn(b) - scoreFn(a) || a - b);
  return gkp !== undefined ? [gkp, ...outfield] : outfield;
}

/**
 * Selects optimal Vice-Captain post-solve from starting XI (highest projected starter != C).
 */
function pickViceCaptain(
  startingIds: number[],
  captainId: number,
  scoreFn: (id: number) => number
): number {
  const cands = startingIds
    .filter((id) => id !== captainId)
    .sort((a, b) => scoreFn(b) - scoreFn(a) || a - b);
  return cands[0] ?? startingIds[0];
}

function selectCandidatePool(params: {
  elements: FplElement[];
  ownedIds: number[];
  lockedIds: number[];
  excludedIds: number[];
  gws: number[];
  proj: HorizonProjectionsResult;
  deltas: Record<number, number>;
  maxSize: number;
  riskMode: RiskMode;
  eoByPlayerId?: Record<number, number>;
}): FplElement[] {
  const {
    elements,
    ownedIds,
    lockedIds,
    excludedIds,
    gws,
    proj,
    deltas,
    maxSize,
    riskMode,
    eoByPlayerId,
  } = params;

  const ownedSet = new Set(ownedIds);
  const lockedSet = new Set(lockedIds);
  const excludedSet = new Set(excludedIds);
  const chosen = new Map<number, FplElement>();

  const elById = new Map(elements.map((e) => [e.id, e]));

  // 1. Always keep currently owned (even if excluded, so solver can sell them!)
  for (const id of ownedIds) {
    const el = elById.get(id);
    if (el) chosen.set(id, el);
  }
  // 2. Always keep locked players
  for (const id of lockedIds) {
    const el = elById.get(id);
    if (el) chosen.set(id, el);
  }

  const horizonScore = (el: FplElement): number => {
    let sum = 0;
    for (let i = 0; i < gws.length; i++) {
      const raw = proj.playerXPts.get(el.id)?.get(gws[i]) ?? 0;
      sum += applyRiskWeight(raw, el, riskMode, eoByPlayerId) * Math.pow(0.92, i);
    }
    return sum;
  };

  const selectable = elements.filter(
    (el) =>
      !el.removed &&
      el.can_select &&
      !chosen.has(el.id) &&
      (!excludedSet.has(el.id) || lockedSet.has(el.id)) &&
      el.now_cost > 0
  );

  // 3. Guarantee cheapest 3 enablers per position so budget feasibility never breaks
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const cheap = selectable
      .filter((e) => e.element_type === pos && e.status !== 'u')
      .sort((a, b) => {
        const pDiff = getEffectivePrice(a, deltas) - getEffectivePrice(b, deltas);
        return pDiff !== 0 ? pDiff : horizonScore(b) - horizonScore(a);
      })
      .slice(0, 3);
    for (const el of cheap) chosen.set(el.id, el);
  }

  // 4. Fill remaining slots with positional quotas blending top xPts and top xPts/price
  const quotas: Record<PositionId, number> = {
    1: Math.max(4, Math.round(maxSize * 0.12)),
    2: Math.max(12, Math.round(maxSize * 0.3)),
    3: Math.max(16, Math.round(maxSize * 0.38)),
    4: Math.max(10, Math.round(maxSize * 0.2)),
  };

  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const remaining = selectable
      .filter((e) => e.element_type === pos && !chosen.has(e.id))
      .map((el) => ({
        el,
        score: horizonScore(el),
        ppm: horizonScore(el) / Math.max(40, getEffectivePrice(el, deltas)),
      }));

    const byScore = [...remaining].sort((a, b) => b.score - a.score);
    const byPpm = [...remaining].sort((a, b) => b.ppm - a.ppm);
    const currentPosCount = [...chosen.values()].filter(
      (e) => e.element_type === pos
    ).length;
    const needed = Math.max(0, quotas[pos] - currentPosCount);

    let added = 0;
    let i = 0;
    while (added < needed && (i < byScore.length || i < byPpm.length)) {
      if (i < byScore.length && !chosen.has(byScore[i].el.id)) {
        chosen.set(byScore[i].el.id, byScore[i].el);
        added += 1;
        if (added >= needed) break;
      }
      if (i < byPpm.length && !chosen.has(byPpm[i].el.id)) {
        chosen.set(byPpm[i].el.id, byPpm[i].el);
        added += 1;
      }
      i += 1;
    }
  }

  // Ensure owned players are strictly preserved even if pool exceeds quota slightly
  void ownedSet;
  return [...chosen.values()].sort((a, b) => a.id - b.id);
}

function buildLpObjective(terms: Array<{ coef: number; varName: string }>): string {
  if (terms.length === 0) return '0';
  const parts: string[] = [];
  for (let i = 0; i < terms.length; i++) {
    const { coef, varName } = terms[i];
    if (Math.abs(coef) < 1e-6) continue;
    const sign = coef >= 0 ? (parts.length === 0 ? '' : ' + ') : parts.length === 0 ? '-' : ' - ';
    parts.push(`${sign}${fmtCoeff(Math.abs(coef))} ${varName}`);
  }
  return parts.length > 0 ? parts.join('') : '0';
}

function buildLpExpr(terms: Array<{ coef: number; varName: string }>): string {
  if (terms.length === 0) return '0';
  const parts: string[] = [];
  for (const { coef, varName } of terms) {
    if (Math.abs(coef) < 1e-6) continue;
    const abs = Math.abs(coef);
    const numStr = Number.isInteger(abs) ? String(abs) : fmtCoeff(abs);
    const coefStr = abs === 1 ? '' : `${numStr} `;
    const sign =
      coef >= 0
        ? parts.length === 0
          ? ''
          : ' + '
        : parts.length === 0
          ? '-'
          : ' - ';
    parts.push(`${sign}${coefStr}${varName}`);
  }
  return parts.length > 0 ? parts.join('') : '0';
}

function getColumnValue(
  cols: Record<string, unknown>,
  name: string
): number {
  const entry = cols[name];
  if (entry && typeof entry === 'object' && 'Primal' in entry) {
    const val = (entry as { Primal?: unknown }).Primal;
    return typeof val === 'number' ? val : 0;
  }
  return 0;
}

/**
 * Exact 15-player Lineup/Captain/VC solver using HiGHS.
 */
function solveLineupModel(
  highs: LegacyHighs,
  squadIds: number[],
  elementsById: Map<number, FplElement>,
  gw: number,
  proj: HorizonProjectionsResult,
  activeChip: ChipName | null,
  riskMode: RiskMode,
  eoByPlayerId?: Record<number, number>
): {
  startingIds: number[];
  benchIds: number[];
  captainId: number;
  viceCaptainId: number;
  rawXPts: number;
  weightedObj: number;
  status: string;
} {
  const isBB = activeChip === 'bboost';
  const isTC = activeChip === '3xc';
  const capExtra = isTC ? 2 : 1;

  const rawById = new Map<number, number>();
  const wById = new Map<number, number>();
  for (const id of squadIds) {
    const el = elementsById.get(id)!;
    const raw = proj.playerXPts.get(id)?.get(gw) ?? 0;
    rawById.set(id, raw);
    wById.set(id, applyRiskWeight(raw, el, riskMode, eoByPlayerId));
  }

  const objTerms: Array<{ coef: number; varName: string }> = [];
  const constraints: string[] = [];
  const binaries: string[] = [];

  for (const id of squadIds) {
    const w = wById.get(id) ?? 0;
    objTerms.push({ coef: isBB ? 0 : w, varName: `x_${id}` });
    objTerms.push({ coef: w * capExtra, varName: `c_${id}` });
    binaries.push(`x_${id}`, `c_${id}`);
    constraints.push(`cx_${id}: c_${id} - x_${id} <= 0`);
  }

  constraints.push(
    `xi: ${buildLpExpr(squadIds.map((id) => ({ coef: 1, varName: `x_${id}` })))} = 11`
  );
  constraints.push(
    `cap: ${buildLpExpr(squadIds.map((id) => ({ coef: 1, varName: `c_${id}` })))} = 1`
  );

  const posBounds: Record<PositionId, [number, number]> = {
    1: [1, 1],
    2: [3, 5],
    3: [2, 5],
    4: [1, 3],
  };
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const pIds = squadIds.filter((id) => elementsById.get(id)?.element_type === pos);
    const [lo, hi] = posBounds[pos];
    const expr = buildLpExpr(pIds.map((id) => ({ coef: 1, varName: `x_${id}` })));
    if (lo === hi) constraints.push(`p${pos}: ${expr} = ${lo}`);
    else {
      constraints.push(`p${pos}l: ${expr} >= ${lo}`);
      constraints.push(`p${pos}u: ${expr} <= ${hi}`);
    }
  }

  const lp = [
    'Maximize',
    `  obj: ${buildLpObjective(objTerms)}`,
    'Subject To',
    ...constraints.map((c) => `  ${c}`),
    'Binary',
    `  ${binaries.join(' ')}`,
    'End',
  ].join('\n');

  const sol = highs.solve(lp, { output_flag: false, time_limit: 2 });
  const startingIds = squadIds.filter(
    (id) => getColumnValue(sol.Columns, `x_${id}`) > 0.5
  );
  const captainId =
    squadIds.find((id) => getColumnValue(sol.Columns, `c_${id}`) > 0.5) ??
    startingIds[0];
  const viceCaptainId = pickViceCaptain(
    startingIds,
    captainId,
    (id) => rawById.get(id) ?? 0
  );
  const benchIds = orderBenchIds(
    squadIds,
    startingIds,
    elementsById,
    (id) => rawById.get(id) ?? 0
  );

  let rawXPts = 0;
  for (const id of startingIds) {
    const r = rawById.get(id) ?? 0;
    rawXPts += id === captainId ? r * (isTC ? 3 : 2) : r;
  }
  if (isBB) {
    for (const id of benchIds) rawXPts += rawById.get(id) ?? 0;
  }

  return {
    startingIds,
    benchIds,
    captainId,
    viceCaptainId,
    rawXPts: round2(rawXPts),
    weightedObj: sol.ObjectiveValue,
    status: sol.Status,
  };
}

/**
 * Computes exact squad xPts for a GW plan array with decay and active chips.
 */
function scoreHorizonRaw(
  squadIds: number[],
  startingIdsByGw: Map<number, number[]>,
  captainByGw: Map<number, number>,
  gws: number[],
  chipsByGw: Map<number, ChipName | null>,
  proj: HorizonProjectionsResult,
  horizonDecay: number
): number {
  let total = 0;
  for (let i = 0; i < gws.length; i++) {
    const gw = gws[i];
    const starters = startingIdsByGw.get(gw) ?? [];
    const cap = captainByGw.get(gw);
    const chip = chipsByGw.get(gw) ?? null;
    const isTC = chip === '3xc';
    const isBB = chip === 'bboost';
    let gwPts = 0;
    const starterSet = new Set(starters);
    for (const id of starters) {
      const r = proj.playerXPts.get(id)?.get(gw) ?? 0;
      gwPts += id === cap ? r * (isTC ? 3 : 2) : r;
    }
    if (isBB) {
      for (const id of squadIds) {
        if (!starterSet.has(id)) {
          gwPts += proj.playerXPts.get(id)?.get(gw) ?? 0;
        }
      }
    }
    total += gwPts * Math.pow(horizonDecay, i);
  }
  return round2(total);
}

/**
 * Solves a fixed-squad multi-GW or single-GW squad selection problem (Free Hit, Wildcard, or fixed-k transfers).
 */
function solveSquadSelectionModel(params: {
  highs: LegacyHighs;
  pool: FplElement[];
  ownedIds: number[];
  sellPriceById: Map<number, number>;
  buyPriceById: Map<number, number>;
  budgetTenths: number;
  gws: number[];
  chipsByGw: Map<number, ChipName | null>;
  proj: HorizonProjectionsResult;
  constraints: OptimizerRequest['constraints'];
  eoByPlayerId?: Record<number, number>;
  exactTransfers?: number; // when set, constrains number of newly bought players = exactTransfers
  excludePreviousSquadMoves?: number[]; // optional banned-in player IDs for diversity
  mipRelGap?: number;
}): {
  squadIds: number[];
  gwPlans: OptimizerGwPlan[];
  remainingBankTenths: number;
  weightedObj: number;
  status: string;
} | null {
  const {
    highs,
    pool,
    ownedIds,
    sellPriceById,
    buyPriceById,
    budgetTenths,
    gws,
    chipsByGw,
    proj,
    constraints,
    eoByPlayerId,
    exactTransfers,
    excludePreviousSquadMoves,
    mipRelGap = 0.005,
  } = params;

  const ownedSet = new Set(ownedIds);
  const lockedSet = new Set(constraints.lockedPlayerIds);
  const excludedSet = new Set(constraints.excludedPlayerIds);
  const bannedInSet = new Set(excludePreviousSquadMoves ?? []);
  const elById = new Map(pool.map((e) => [e.id, e]));

  const objTerms: Array<{ coef: number; varName: string }> = [];
  const lpCons: string[] = [];
  const binaries: string[] = [];

  // Cost of holding each player relative to total selling value + bank
  const costTerms: Array<{ coef: number; varName: string }> = [];
  const transferTerms: Array<{ coef: number; varName: string }> = [];

  for (const el of pool) {
    const id = el.id;
    const isOwned = ownedSet.has(id);
    const effCost = isOwned
      ? sellPriceById.get(id) ?? el.now_cost
      : buyPriceById.get(id) ?? el.now_cost;
    costTerms.push({ coef: effCost, varName: `s_${id}` });
    binaries.push(`s_${id}`);

    if (!isOwned) {
      transferTerms.push({ coef: 1, varName: `s_${id}` });
    }

    if (lockedSet.has(id)) {
      lpCons.push(`lk_${id}: s_${id} = 1`);
    } else if (excludedSet.has(id) || bannedInSet.has(id)) {
      lpCons.push(`ex_${id}: s_${id} = 0`);
    }
  }

  lpCons.push(`sq: ${buildLpExpr(pool.map((e) => ({ coef: 1, varName: `s_${e.id}` })))} = 15`);
  lpCons.push(`bud: ${buildLpExpr(costTerms)} <= ${budgetTenths}`);

  if (exactTransfers !== undefined) {
    lpCons.push(`trx: ${buildLpExpr(transferTerms)} = ${exactTransfers}`);
  }

  // Position counts
  for (const pos of [1, 2, 3, 4] as PositionId[]) {
    const pEls = pool.filter((e) => e.element_type === pos);
    lpCons.push(
      `pos_${pos}: ${buildLpExpr(pEls.map((e) => ({ coef: 1, varName: `s_${e.id}` })))} = ${SQUAD_POSITION_COUNTS[pos]}`
    );
  }

  // Max 3 per club
  const byTeam = new Map<number, FplElement[]>();
  for (const el of pool) {
    const arr = byTeam.get(el.team);
    if (arr) arr.push(el);
    else byTeam.set(el.team, [el]);
  }
  for (const [teamId, tEls] of byTeam.entries()) {
    if (tEls.length > MAX_PLAYERS_PER_CLUB) {
      lpCons.push(
        `clb_${teamId}: ${buildLpExpr(tEls.map((e) => ({ coef: 1, varName: `s_${e.id}` })))} <= ${MAX_PLAYERS_PER_CLUB}`
      );
    }
  }

  // Per-GW lineup & captaincy
  const posBounds: Record<PositionId, [number, number]> = {
    1: [1, 1],
    2: [3, 5],
    3: [2, 5],
    4: [1, 3],
  };

  for (let t = 0; t < gws.length; t++) {
    const gw = gws[t];
    const decay = Math.pow(constraints.horizonDecay, t);
    const chip = chipsByGw.get(gw) ?? null;
    const isBB = chip === 'bboost';
    const isTC = chip === '3xc';
    const capExtra = isTC ? 2 : 1;
    const benchFactor = isBB
      ? 1.0
      : gws.length === 1
        ? constraints.playingBenchCover
          ? 0.14
          : 0.015
        : (constraints.benchWeights[1] + constraints.benchWeights[2] + constraints.benchWeights[3]) / 3;

    const xTerms: Array<{ coef: number; varName: string }> = [];
    const cTerms: Array<{ coef: number; varName: string }> = [];

    for (const el of pool) {
      const id = el.id;
      const raw = proj.playerXPts.get(id)?.get(gw) ?? 0;
      const w = applyRiskWeight(raw, el, constraints.riskMode, eoByPlayerId) * decay;
      const xName = `x_${t}_${id}`;
      const cName = `c_${t}_${id}`;
      binaries.push(xName, cName);
      xTerms.push({ coef: 1, varName: xName });
      cTerms.push({ coef: 1, varName: cName });

      lpCons.push(`xs_${t}_${id}: ${xName} - s_${id} <= 0`);
      lpCons.push(`cx_${t}_${id}: ${cName} - ${xName} <= 0`);

      // bench gets benchFactor * w; starter gets w; captain adds capExtra * w
      objTerms.push({ coef: benchFactor * w, varName: `s_${id}` });
      objTerms.push({ coef: (1 - benchFactor) * w, varName: xName });
      objTerms.push({ coef: capExtra * w, varName: cName });
    }

    lpCons.push(`xi_${t}: ${buildLpExpr(xTerms)} = 11`);
    lpCons.push(`cp_${t}: ${buildLpExpr(cTerms)} = 1`);

    for (const pos of [1, 2, 3, 4] as PositionId[]) {
      const pEls = pool.filter((e) => e.element_type === pos);
      const [lo, hi] = posBounds[pos];
      const expr = buildLpExpr(pEls.map((e) => ({ coef: 1, varName: `x_${t}_${e.id}` })));
      if (lo === hi) lpCons.push(`fm_${t}_${pos}: ${expr} = ${lo}`);
      else {
        lpCons.push(`fl_${t}_${pos}: ${expr} >= ${lo}`);
        lpCons.push(`fu_${t}_${pos}: ${expr} <= ${hi}`);
      }
    }
  }

  const lp = [
    'Maximize',
    `  obj: ${buildLpObjective(objTerms)}`,
    'Subject To',
    ...lpCons.map((c) => `  ${c}`),
    'Binary',
    `  ${binaries.join(' ')}`,
    'End',
  ].join('\n');

  const sol = highs.solve(lp, {
    output_flag: false,
    time_limit: 4.5,
    mip_rel_gap: mipRelGap,
  });

  if (sol.Status === 'Infeasible' || sol.Status === 'Unbounded') {
    return null;
  }

  const squadIds = pool
    .filter((e) => getColumnValue(sol.Columns, `s_${e.id}`) > 0.5)
    .map((e) => e.id);

  if (squadIds.length !== 15) return null;

  const spend = squadIds.reduce((sum, id) => {
    const el = elById.get(id)!;
    return (
      sum +
      (ownedSet.has(id)
        ? sellPriceById.get(id) ?? el.now_cost
        : buyPriceById.get(id) ?? el.now_cost)
    );
  }, 0);
  const remainingBankTenths = Math.round(budgetTenths - spend);
  const moves = buildMovesByPosition(
    ownedIds,
    squadIds,
    elById,
    sellPriceById,
    buyPriceById
  );

  const gwPlans: OptimizerGwPlan[] = gws.map((gw, t) => {
    const startingIds = squadIds.filter(
      (id) => getColumnValue(sol.Columns, `x_${t}_${id}`) > 0.5
    );
    const captainId =
      squadIds.find((id) => getColumnValue(sol.Columns, `c_${t}_${id}`) > 0.5) ??
      startingIds[0];
    const viceCaptainId = pickViceCaptain(
      startingIds,
      captainId,
      (id) => proj.playerXPts.get(id)?.get(gw) ?? 0
    );
    const benchIds = orderBenchIds(
      squadIds,
      startingIds,
      elById,
      (id) => proj.playerXPts.get(id)?.get(gw) ?? 0
    );
    const chip = chipsByGw.get(gw) ?? null;
    const isTC = chip === '3xc';
    const isBB = chip === 'bboost';
    let raw = 0;
    for (const id of startingIds) {
      const r = proj.playerXPts.get(id)?.get(gw) ?? 0;
      raw += id === captainId ? r * (isTC ? 3 : 2) : r;
    }
    if (isBB) {
      for (const id of benchIds) raw += proj.playerXPts.get(id)?.get(gw) ?? 0;
    }

    return {
      gw,
      startingIds,
      benchIds,
      captainId,
      viceCaptainId,
      moves: t === 0 ? moves : [],
      bankAfterTenths: remainingBankTenths,
      freeTransfersBefore: 0,
      freeTransfersAfter: 0,
      hitPoints: 0,
      activeChip: chip,
      projectedPointsRaw: round2(raw),
      projectedPointsNet: round2(raw),
    };
  });

  return {
    squadIds,
    gwPlans,
    remainingBankTenths,
    weightedObj: sol.ObjectiveValue,
    status: sol.Status,
  };
}

/**
 * Solves joint 5-GW transfer path with free transfers, hits, lineups, captaincy,
 * and pre-toggled chips (WC/FH/BB/TC).
 */
function solveMultiGwPath(params: {
  highs: LegacyHighs;
  pool: FplElement[];
  ownedIds: number[];
  sellPriceById: Map<number, number>;
  buyPriceById: Map<number, number>;
  initialBankTenths: number;
  initialFt: number;
  gws: number[];
  chipsByGw: Map<number, ChipName | null>;
  proj: HorizonProjectionsResult;
  constraints: OptimizerRequest['constraints'];
  eoByPlayerId?: Record<number, number>;
}): {
  gwPlans: OptimizerGwPlan[];
  status: string;
  totalHits: number;
  totalMoves: number;
  remainingBankTenths: number;
} | null {
  const {
    highs,
    pool,
    ownedIds,
    sellPriceById,
    buyPriceById,
    initialBankTenths,
    initialFt,
    gws,
    chipsByGw,
    proj,
    constraints,
    eoByPlayerId,
  } = params;

  const ownedSet = new Set(ownedIds);
  const lockedSet = new Set(constraints.lockedPlayerIds);
  const excludedSet = new Set(constraints.excludedPlayerIds);
  const elById = new Map(pool.map((e) => [e.id, e]));

  const T = gws.length;
  const objTerms: Array<{ coef: number; varName: string }> = [];
  const lpCons: string[] = [];
  const binaries: string[] = [];
  const generals: string[] = [];
  const bounds: string[] = [];

  const byTeam = new Map<number, FplElement[]>();
  for (const el of pool) {
    const arr = byTeam.get(el.team);
    if (arr) arr.push(el);
    else byTeam.set(el.team, [el]);
  }
  const posBounds: Record<PositionId, [number, number]> = {
    1: [1, 1],
    2: [3, 5],
    3: [2, 5],
    4: [1, 3],
  };

  // Track which previous permanent index each GW connects to (Free Hit reverts!)
  let permPrevIdx = -1; // -1 represents baseline ownedIds / initialBankTenths
  const permPrevByGw: number[] = [];

  for (let t = 0; t < T; t++) {
    permPrevByGw.push(permPrevIdx);
    const gw = gws[t];
    const chip = chipsByGw.get(gw) ?? null;
    const isFH = chip === 'freehit';
    const isWC = chip === 'wildcard';
    const isBB = chip === 'bboost';
    const isTC = chip === '3xc';
    const decay = Math.pow(constraints.horizonDecay, t);
    const benchFactor = isBB
      ? 1.0
      : (constraints.benchWeights[1] + constraints.benchWeights[2] + constraints.benchWeights[3]) / 3;
    const capExtra = isTC ? 2 : 1;

    const sTerms: Array<{ coef: number; varName: string }> = [];
    const xTerms: Array<{ coef: number; varName: string }> = [];
    const cTerms: Array<{ coef: number; varName: string }> = [];
    const inTerms: Array<{ coef: number; varName: string }> = [];
    const cashFlowTerms: Array<{ coef: number; varName: string }> = [];

    for (const el of pool) {
      const id = el.id;
      const sName = `s_${t}_${id}`;
      const xName = `x_${t}_${id}`;
      const cName = `c_${t}_${id}`;
      const inName = `i_${t}_${id}`;
      const outName = `o_${t}_${id}`;
      binaries.push(sName, xName, cName);
      sTerms.push({ coef: 1, varName: sName });
      xTerms.push({ coef: 1, varName: xName });
      cTerms.push({ coef: 1, varName: cName });

      const sellP = sellPriceById.get(id) ?? el.now_cost;
      const buyP = buyPriceById.get(id) ?? el.now_cost;

      if (!isFH) {
        binaries.push(inName, outName);
        inTerms.push({ coef: 1, varName: inName });
        cashFlowTerms.push({ coef: sellP, varName: outName });
        cashFlowTerms.push({ coef: -buyP, varName: inName });

        if (permPrevIdx === -1) {
          const initVal = ownedSet.has(id) ? 1 : 0;
          lpCons.push(`flw_${t}_${id}: ${sName} - ${inName} + ${outName} = ${initVal}`);
        } else {
          lpCons.push(
            `flw_${t}_${id}: ${sName} - s_${permPrevIdx}_${id} - ${inName} + ${outName} = 0`
          );
        }
        lpCons.push(`io_${t}_${id}: ${inName} + ${outName} <= 1`);
      }

      lpCons.push(`xs_${t}_${id}: ${xName} - ${sName} <= 0`);
      lpCons.push(`cx_${t}_${id}: ${cName} - ${xName} <= 0`);

      if (lockedSet.has(id)) {
        lpCons.push(`lk_${t}_${id}: ${sName} = 1`);
      } else if (excludedSet.has(id)) {
        lpCons.push(`ex_${t}_${id}: ${sName} = 0`);
      }

      const raw = proj.playerXPts.get(id)?.get(gw) ?? 0;
      const w = applyRiskWeight(raw, el, constraints.riskMode, eoByPlayerId) * decay;
      objTerms.push({ coef: benchFactor * w, varName: sName });
      objTerms.push({ coef: (1 - benchFactor) * w, varName: xName });
      objTerms.push({ coef: capExtra * w, varName: cName });
    }

    lpCons.push(`sq_${t}: ${buildLpExpr(sTerms)} = 15`);
    lpCons.push(`xi_${t}: ${buildLpExpr(xTerms)} = 11`);
    lpCons.push(`cp_${t}: ${buildLpExpr(cTerms)} = 1`);

    for (const pos of [1, 2, 3, 4] as PositionId[]) {
      const pEls = pool.filter((e) => e.element_type === pos);
      lpCons.push(
        `ps_${t}_${pos}: ${buildLpExpr(pEls.map((e) => ({ coef: 1, varName: `s_${t}_${e.id}` })))} = ${SQUAD_POSITION_COUNTS[pos]}`
      );
      const [lo, hi] = posBounds[pos];
      const expr = buildLpExpr(pEls.map((e) => ({ coef: 1, varName: `x_${t}_${e.id}` })));
      if (lo === hi) lpCons.push(`fm_${t}_${pos}: ${expr} = ${lo}`);
      else {
        lpCons.push(`fl_${t}_${pos}: ${expr} >= ${lo}`);
        lpCons.push(`fu_${t}_${pos}: ${expr} <= ${hi}`);
      }
    }

    for (const [teamId, tEls] of byTeam.entries()) {
      if (tEls.length > MAX_PLAYERS_PER_CLUB) {
        lpCons.push(
          `cb_${t}_${teamId}: ${buildLpExpr(tEls.map((e) => ({ coef: 1, varName: `s_${t}_${e.id}` })))} <= ${MAX_PLAYERS_PER_CLUB}`
        );
      }
    }

    // Bank & FT constraints
    const ftName = `ft_${t}`;
    generals.push(ftName);
    if (t === 0) {
      bounds.push(`${ftName} = ${initialFt}`);
    } else {
      bounds.push(`1 <= ${ftName} <= ${MAX_FREE_TRANSFERS}`);
    }

    if (isFH) {
      // FH budget = prev permanent bank + sum(sell_i * s_prev_i)
      const fhCostTerms: Array<{ coef: number; varName: string }> = [];
      for (const el of pool) {
        const buyP = buyPriceById.get(el.id) ?? el.now_cost;
        const sellP = sellPriceById.get(el.id) ?? el.now_cost;
        fhCostTerms.push({ coef: buyP, varName: `s_${t}_${el.id}` });
        if (permPrevIdx >= 0) {
          fhCostTerms.push({ coef: -sellP, varName: `s_${permPrevIdx}_${el.id}` });
        }
      }
      if (permPrevIdx === -1) {
        const totalSellInit = ownedIds.reduce(
          (s, id) => s + (sellPriceById.get(id) ?? elById.get(id)?.now_cost ?? 0),
          0
        );
        lpCons.push(`fhb_${t}: ${buildLpExpr(fhCostTerms)} <= ${initialBankTenths + totalSellInit}`);
      } else {
        fhCostTerms.push({ coef: -1, varName: `bk_${permPrevIdx}` });
        lpCons.push(`fhb_${t}: ${buildLpExpr(fhCostTerms)} <= 0`);
      }

      if (t + 1 < T) {
        lpCons.push(`ftr_${t}: ft_${t + 1} - ${ftName} = 0`);
      }
    } else {
      const bkName = `bk_${t}`;
      bounds.push(`${bkName} >= 0`);
      // bk_t = bk_prev + sum(sell_i * o_i - buy_i * i_i)
      // => bk_t - bk_prev - sum(sell_i * o_i) + sum(buy_i * i_i) = 0
      const bkTerms: Array<{ coef: number; varName: string }> = [
        { coef: 1, varName: bkName },
        ...cashFlowTerms.map((term) => ({
          coef: -term.coef,
          varName: term.varName,
        })),
      ];
      if (permPrevIdx === -1) {
        lpCons.push(`bkc_${t}: ${buildLpExpr(bkTerms)} = ${initialBankTenths}`);
      } else {
        bkTerms.push({ coef: -1, varName: `bk_${permPrevIdx}` });
        lpCons.push(`bkc_${t}: ${buildLpExpr(bkTerms)} = 0`);
      }

      if (isWC) {
        if (t + 1 < T) {
          lpCons.push(`ftr_${t}: ft_${t + 1} - ${ftName} = 0`);
        }
      } else {
        const freeUsed = `fu_${t}`;
        const hitName = `ht_${t}`;
        generals.push(freeUsed, hitName);
        bounds.push(`0 <= ${freeUsed} <= ${MAX_FREE_TRANSFERS}`);
        bounds.push(`${hitName} >= 0`);

        lpCons.push(
          `tr_${t}: ${buildLpExpr(inTerms)} - ${freeUsed} - ${hitName} = 0`
        );
        lpCons.push(`fub_${t}: ${freeUsed} - ${ftName} <= 0`);

        // Penalize hits by exact 4 pts (with slight decay matching FPL planning horizon)
        objTerms.push({ coef: -4.0 * decay, varName: hitName });

        if (t + 1 < T) {
          lpCons.push(`ftn_${t}: ft_${t + 1} - ${ftName} + ${freeUsed} <= 1`);
        } else {
          // Value remaining FTs at end of horizon using user's ftRollValue
          objTerms.push({ coef: constraints.ftRollValue * 0.5, varName: ftName });
          objTerms.push({ coef: -constraints.ftRollValue * 0.5, varName: freeUsed });
        }
      }
      permPrevIdx = t;
    }
  }

  const lp = [
    'Maximize',
    `  obj: ${buildLpObjective(objTerms)}`,
    'Subject To',
    ...lpCons.map((c) => `  ${c}`),
    'Bounds',
    ...bounds.map((b) => `  ${b}`),
    'General',
    `  ${generals.join(' ')}`,
    'Binary',
    `  ${binaries.join(' ')}`,
    'End',
  ].join('\n');

  const sol = highs.solve(lp, {
    output_flag: false,
    time_limit: 2.3,
    mip_rel_gap: 0.015,
  });

  if (sol.Status === 'Infeasible' || sol.Status === 'Unbounded') {
    return null;
  }

  const gwPlans: OptimizerGwPlan[] = [];
  let runningFt = initialFt;
  let totalHits = 0;
  let totalMoves = 0;
  let lastBank = initialBankTenths;

  const squadByT = new Map<number, number[]>();
  const bankByT = new Map<number, number>();

  for (let t = 0; t < T; t++) {
    const gw = gws[t];
    const chip = chipsByGw.get(gw) ?? null;
    const isFH = chip === 'freehit';
    const isWC = chip === 'wildcard';
    const isBB = chip === 'bboost';
    const isTC = chip === '3xc';

    const prevIdx = permPrevByGw[t];
    const prevSquadIds = prevIdx === -1 ? ownedIds : squadByT.get(prevIdx) ?? ownedIds;
    const prevBank = prevIdx === -1 ? initialBankTenths : bankByT.get(prevIdx) ?? initialBankTenths;

    const squadIds = pool
      .filter((e) => getColumnValue(sol.Columns, `s_${t}_${e.id}`) > 0.5)
      .map((e) => e.id);
    squadByT.set(t, squadIds);

    const startingIds = squadIds.filter(
      (id) => getColumnValue(sol.Columns, `x_${t}_${id}`) > 0.5
    );
    const captainId =
      squadIds.find((id) => getColumnValue(sol.Columns, `c_${t}_${id}`) > 0.5) ??
      startingIds[0];
    const viceCaptainId = pickViceCaptain(
      startingIds,
      captainId,
      (id) => proj.playerXPts.get(id)?.get(gw) ?? 0
    );
    const benchIds = orderBenchIds(
      squadIds,
      startingIds,
      elById,
      (id) => proj.playerXPts.get(id)?.get(gw) ?? 0
    );

    const moves = buildMovesByPosition(
      prevSquadIds,
      squadIds,
      elById,
      sellPriceById,
      buyPriceById
    );
    const netSpend = moves.reduce(
      (s, m) => s + m.inPriceTenths - m.outPriceTenths,
      0
    );
    const bankAfter = Math.round(prevBank - netSpend);
    if (!isFH) {
      bankByT.set(t, bankAfter);
      lastBank = bankAfter;
    }

    const ftBefore = runningFt;
    const hits =
      isFH || isWC ? 0 : Math.max(0, moves.length - ftBefore) * 4;
    const ftAfter =
      isFH || isWC
        ? ftBefore
        : Math.min(MAX_FREE_TRANSFERS, Math.max(0, ftBefore - moves.length) + 1);
    runningFt = ftAfter;
    totalHits += hits;
    totalMoves += moves.length;

    let raw = 0;
    for (const id of startingIds) {
      const r = proj.playerXPts.get(id)?.get(gw) ?? 0;
      raw += id === captainId ? r * (isTC ? 3 : 2) : r;
    }
    if (isBB) {
      for (const id of benchIds) raw += proj.playerXPts.get(id)?.get(gw) ?? 0;
    }

    gwPlans.push({
      gw,
      startingIds,
      benchIds,
      captainId,
      viceCaptainId,
      moves,
      bankAfterTenths: bankAfter,
      freeTransfersBefore: ftBefore,
      freeTransfersAfter: ftAfter,
      hitPoints: hits,
      activeChip: chip,
      projectedPointsRaw: round2(raw),
      projectedPointsNet: round2(raw - hits),
    });
  }

  return {
    gwPlans,
    status: sol.Status,
    totalHits,
    totalMoves,
    remainingBankTenths: lastBank,
  };
}

/**
 * Main entry point for all HiGHS MILP optimizer modes.
 * Logs `[optimizer] mode=<mode> pool=<n> status=<status> timeMs=<ms>`.
 */
export async function solveOptimizer(
  req: OptimizerRequest
): Promise<OptimizerResponse> {
  const startClock = performance.now();
  const highs = await getHighs();

  const {
    mode,
    elements,
    teams,
    fixtures,
    baseline,
    overrides,
    mutationsByGw,
    horizonLength,
    constraints,
    eoByPlayerId,
  } = req;

  const elementsById = new Map(elements.map((e) => [e.id, e]));
  const teamsById = new Map(teams.map((t) => [t.id, t]));

  const horizonStart = baseline.nextGw;
  const horizonEnd = Math.min(TOTAL_GAMEWEEKS, horizonStart + horizonLength - 1);
  const targetGw = clamp(constraints.targetGw ?? horizonStart, horizonStart, horizonEnd);

  // Build baseline state entering targetGw (clearing mutations from targetGw onward)
  const priorMutations: Record<number, GameweekMutations | undefined> = {};
  for (let gw = horizonStart; gw < targetGw; gw++) {
    priorMutations[gw] = mutationsByGw[gw];
  }
  const preTimeline = resolveTimeline({
    baseline,
    overrides,
    mutationsByGw: priorMutations,
    elements: elementsById,
    fixtures,
    teamsById,
    horizonLength,
  });
  const currentTimeline = resolveTimeline({
    baseline,
    overrides,
    mutationsByGw,
    elements: elementsById,
    fixtures,
    teamsById,
    horizonLength,
  });

  const entryGwData: ResolvedGameweek =
    preTimeline.find((g) => g.gw === targetGw) ?? preTimeline[0];
  const fullEntryGwData: ResolvedGameweek =
    currentTimeline.find((g) => g.gw === targetGw) ?? currentTimeline[0];

  const ownedIds = [...entryGwData.squadIds];
  const sellPriceById = new Map<number, number>();
  const buyPriceById = new Map<number, number>();

  for (const el of elements) {
    const bp = getEffectivePrice(el, overrides.futurePriceDeltasByPlayerId);
    buyPriceById.set(el.id, bp);
    const ownedInfo = entryGwData.players[el.id];
    sellPriceById.set(el.id, ownedInfo ? ownedInfo.sellingPriceTenths : bp);
  }

  const totalBudgetTenths =
    entryGwData.bankTenths +
    ownedIds.reduce((s, id) => s + (sellPriceById.get(id) ?? 0), 0);

  const proj = buildHorizonProjections(
    elements,
    teams,
    fixtures,
    horizonStart,
    horizonEnd,
    constraints.minutesOverrides
  );

  // Helper to compute baseline horizon xPts for comparison
  const computeBaselineScore = (gws: number[], chips: Map<number, ChipName | null>): number => {
    const startersByGw = new Map<number, number[]>();
    const capByGw = new Map<number, number>();
    for (const gw of gws) {
      const d = currentTimeline.find((x) => x.gw === gw) ?? fullEntryGwData;
      startersByGw.set(gw, d.startingIds);
      capByGw.set(gw, d.captainId);
    }
    return scoreHorizonRaw(
      fullEntryGwData.squadIds,
      startersByGw,
      capByGw,
      gws,
      chips,
      proj,
      constraints.horizonDecay
    );
  };

  let options: OptimizerCandidateOption[] = [];
  let chipAdvisor: ChipAdvisorEntry[] | undefined;
  let overallStatus = 'Optimal';
  let poolSize = ownedIds.length;

  try {
    if (mode === 'lineup') {
      const targetGws = constraints.allGws
        ? currentTimeline.map((g) => g.gw)
        : [targetGw];
      const gwPlans: OptimizerGwPlan[] = [];
      let totalNet = 0;
      let totalBase = 0;

      for (const gw of targetGws) {
        const gData = currentTimeline.find((g) => g.gw === gw) ?? fullEntryGwData;
        const solved = solveLineupModel(
          highs,
          gData.squadIds,
          elementsById,
          gw,
          proj,
          gData.activeChip,
          constraints.riskMode,
          eoByPlayerId
        );
        overallStatus = solved.status;
        const baseRaw = scoreHorizonRaw(
          gData.squadIds,
          new Map([[gw, gData.startingIds]]),
          new Map([[gw, gData.captainId]]),
          [gw],
          new Map([[gw, gData.activeChip]]),
          proj,
          1
        );
        totalBase += baseRaw;
        totalNet += solved.rawXPts - gData.hitPoints;
        gwPlans.push({
          gw,
          startingIds: solved.startingIds,
          benchIds: solved.benchIds,
          captainId: solved.captainId,
          viceCaptainId: solved.viceCaptainId,
          moves: [],
          bankAfterTenths: gData.bankTenths,
          freeTransfersBefore: gData.freeTransfers,
          freeTransfersAfter: gData.freeTransfersNextGw,
          hitPoints: gData.hitPoints,
          activeChip: gData.activeChip,
          projectedPointsRaw: solved.rawXPts,
          projectedPointsNet: round2(solved.rawXPts - gData.hitPoints),
        });
      }

      const elapsed = Math.round(performance.now() - startClock);
      options = [
        {
          id: `lineup-${targetGw}`,
          label: constraints.allGws
            ? `Auto-XI & Captain (GW ${targetGws[0]}–${targetGws[targetGws.length - 1]})`
            : `Auto-XI & Captain (GW ${targetGw})`,
          description: 'Optimal starting XI, captain, vice-captain, and bench priority order.',
          gwPlans,
          totalMoves: 0,
          totalHits: gwPlans.reduce((s, p) => s + p.hitPoints, 0),
          netXPts: round2(totalNet),
          baselineXPts: round2(totalBase),
          gainXPts: round2(totalNet - totalBase),
          remainingBankTenths: gwPlans[gwPlans.length - 1]?.bankAfterTenths ?? 0,
          status: overallStatus,
          solveTimeMs: elapsed,
          poolSize: 15,
        },
      ];
    } else if (mode === 'free_hit') {
      const gws = [targetGw];
      const chipsByGw = new Map<number, ChipName | null>([[targetGw, 'freehit']]);
      const pool = selectCandidatePool({
        elements,
        ownedIds,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws,
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 105,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });
      poolSize = pool.length;

      const solved = solveSquadSelectionModel({
        highs,
        pool,
        ownedIds,
        sellPriceById,
        buyPriceById,
        budgetTenths: totalBudgetTenths,
        gws,
        chipsByGw,
        proj,
        constraints,
        eoByPlayerId,
      });
      const elapsed = Math.round(performance.now() - startClock);
      if (solved) {
        overallStatus = solved.status;
        const baseScore = computeBaselineScore(gws, new Map([[targetGw, null]]));
        options = [
          {
            id: `fh-${targetGw}`,
            label: `Free Hit XI (GW ${targetGw})`,
            description: constraints.playingBenchCover
              ? '1-week Free Hit draft weighted with playing bench cover.'
              : 'Max-ceiling 1-week Free Hit squad within total squad value + bank.',
            gwPlans: solved.gwPlans.map((p) => ({
              ...p,
              freeTransfersBefore: entryGwData.freeTransfers,
              freeTransfersAfter: entryGwData.freeTransfers,
            })),
            totalMoves: solved.gwPlans[0].moves.length,
            totalHits: 0,
            netXPts: solved.gwPlans[0].projectedPointsNet,
            baselineXPts: baseScore,
            gainXPts: round2(solved.gwPlans[0].projectedPointsNet - baseScore),
            remainingBankTenths: solved.remainingBankTenths,
            status: solved.status,
            solveTimeMs: elapsed,
            poolSize,
          },
        ];
      } else {
        overallStatus = 'Infeasible';
      }
    } else if (mode === 'wildcard') {
      const gws: number[] = [];
      for (let g = targetGw; g <= horizonEnd; g++) gws.push(g);
      const chipsByGw = new Map<number, ChipName | null>(
        gws.map((g) => [g, g === targetGw ? 'wildcard' : mutationsByGw[g]?.chip ?? null])
      );
      const pool = selectCandidatePool({
        elements,
        ownedIds,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws,
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 64,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });
      poolSize = pool.length;

      const solved = solveSquadSelectionModel({
        highs,
        pool,
        ownedIds,
        sellPriceById,
        buyPriceById,
        budgetTenths: totalBudgetTenths,
        gws,
        chipsByGw,
        proj,
        constraints,
        eoByPlayerId,
        mipRelGap: 0.012,
      });
      const elapsed = Math.round(performance.now() - startClock);
      if (solved) {
        overallStatus = solved.status;
        const baseScore = computeBaselineScore(gws, chipsByGw);
        const netDecayed = solved.gwPlans.reduce(
          (s, p, i) => s + p.projectedPointsNet * Math.pow(constraints.horizonDecay, i),
          0
        );
        options = [
          {
            id: `wc-${targetGw}`,
            label: `Wildcard Squad (GW ${targetGw}–${horizonEnd})`,
            description: `Optimal 15-man Wildcard over ${gws.length} GWs with ${constraints.horizonDecay.toFixed(2)} decay & bench weights.`,
            gwPlans: solved.gwPlans.map((p) => ({
              ...p,
              freeTransfersBefore: entryGwData.freeTransfers,
              freeTransfersAfter: entryGwData.freeTransfers,
            })),
            totalMoves: solved.gwPlans[0].moves.length,
            totalHits: 0,
            netXPts: round2(netDecayed),
            baselineXPts: baseScore,
            gainXPts: round2(netDecayed - baseScore),
            remainingBankTenths: solved.remainingBankTenths,
            status: solved.status,
            solveTimeMs: elapsed,
            poolSize,
          },
        ];
      } else {
        overallStatus = 'Infeasible';
      }
    } else if (mode === 'suggest_transfers') {
      const gws: number[] = [];
      for (let g = targetGw; g <= horizonEnd; g++) gws.push(g);
      const chipsByGw = new Map<number, ChipName | null>(
        gws.map((g) => [g, mutationsByGw[g]?.chip ?? null])
      );
      const pool = selectCandidatePool({
        elements,
        ownedIds,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws,
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 64,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });
      poolSize = pool.length;

      const baseScore = computeBaselineScore(gws, chipsByGw);
      const candidates: OptimizerCandidateOption[] = [];
      const activeChip = chipsByGw.get(targetGw) ?? null;

      // Evaluate k = 0 (Roll), 1, 2, 3 transfers
      for (const k of [0, 1, 2, 3]) {
        const tStart = performance.now();
        const solved = solveSquadSelectionModel({
          highs,
          pool,
          ownedIds,
          sellPriceById,
          buyPriceById,
          budgetTenths: totalBudgetTenths,
          gws,
          chipsByGw,
          proj,
          constraints,
          eoByPlayerId,
          exactTransfers: k,
          mipRelGap: 0.008,
        });
        if (!solved) continue;
        overallStatus = solved.status;

        const hitPoints =
          activeChip === 'wildcard' || activeChip === 'freehit'
            ? 0
            : Math.max(0, k - entryGwData.freeTransfers) * 4;
        const ftAfter =
          activeChip === 'wildcard' || activeChip === 'freehit'
            ? entryGwData.freeTransfers
            : Math.min(
                MAX_FREE_TRANSFERS,
                Math.max(0, entryGwData.freeTransfers - k) + 1
              );
        const decayedPts = solved.gwPlans.reduce(
          (s, p, i) => s + p.projectedPointsRaw * Math.pow(constraints.horizonDecay, i),
          0
        );
        const net = round2(decayedPts - hitPoints + ftAfter * constraints.ftRollValue);
        const baseWithFt = round2(
          baseScore +
            Math.min(MAX_FREE_TRANSFERS, entryGwData.freeTransfers + 1) *
              constraints.ftRollValue
        );

        const plansWithMeta = solved.gwPlans.map((p, idx) =>
          idx === 0
            ? {
                ...p,
                freeTransfersBefore: entryGwData.freeTransfers,
                freeTransfersAfter: ftAfter,
                hitPoints,
                projectedPointsNet: round2(p.projectedPointsRaw - hitPoints),
              }
            : p
        );

        candidates.push({
          id: `suggest-${targetGw}-k${k}`,
          label:
            k === 0
              ? `Roll Transfer (${entryGwData.freeTransfers}→${ftAfter} FT)`
              : `${k} Transfer${k > 1 ? 's' : ''}${hitPoints > 0 ? ` (-${hitPoints})` : ' (Free)'}`,
          description:
            k === 0
              ? 'Save your transfer and optimize starting XI & captaincy.'
              : `Optimal ${k}-move package ranked with -4 hit cost & ${constraints.ftRollValue.toFixed(1)} FT roll value.`,
          gwPlans: plansWithMeta,
          totalMoves: k,
          totalHits: hitPoints,
          netXPts: round2(decayedPts - hitPoints),
          baselineXPts: baseScore,
          gainXPts: round2(net - baseWithFt),
          remainingBankTenths: solved.remainingBankTenths,
          status: solved.status,
          solveTimeMs: Math.round(performance.now() - tStart),
          poolSize,
        });
      }

      // Add one alternative 1-transfer move (excluding the top 1-transfer incoming player)
      const bestOne = candidates.find((c) => c.totalMoves === 1);
      const bannedId = bestOne?.gwPlans[0].moves[0]?.inPlayerId;
      if (bannedId !== undefined) {
        const altStart = performance.now();
        const altSolved = solveSquadSelectionModel({
          highs,
          pool,
          ownedIds,
          sellPriceById,
          buyPriceById,
          budgetTenths: totalBudgetTenths,
          gws,
          chipsByGw,
          proj,
          constraints,
          eoByPlayerId,
          exactTransfers: 1,
          excludePreviousSquadMoves: [bannedId],
          mipRelGap: 0.008,
        });
        if (altSolved) {
          const hitPoints =
            activeChip === 'wildcard' || activeChip === 'freehit'
              ? 0
              : Math.max(0, 1 - entryGwData.freeTransfers) * 4;
          const ftAfter =
            activeChip === 'wildcard' || activeChip === 'freehit'
              ? entryGwData.freeTransfers
              : Math.min(
                  MAX_FREE_TRANSFERS,
                  Math.max(0, entryGwData.freeTransfers - 1) + 1
                );
          const decayedPts = altSolved.gwPlans.reduce(
            (s, p, i) => s + p.projectedPointsRaw * Math.pow(constraints.horizonDecay, i),
            0
          );
          const baseWithFt = round2(
            baseScore +
              Math.min(MAX_FREE_TRANSFERS, entryGwData.freeTransfers + 1) *
                constraints.ftRollValue
          );
          candidates.push({
            id: `suggest-${targetGw}-k1-alt`,
            label: `Alt 1 Transfer${hitPoints > 0 ? ` (-${hitPoints})` : ' (Free)'}`,
            description: 'Second-best single transfer excluding top recommendation.',
            gwPlans: altSolved.gwPlans.map((p, idx) =>
              idx === 0
                ? {
                    ...p,
                    freeTransfersBefore: entryGwData.freeTransfers,
                    freeTransfersAfter: ftAfter,
                    hitPoints,
                    projectedPointsNet: round2(p.projectedPointsRaw - hitPoints),
                  }
                : p
            ),
            totalMoves: 1,
            totalHits: hitPoints,
            netXPts: round2(decayedPts - hitPoints),
            baselineXPts: baseScore,
            gainXPts: round2(
              decayedPts - hitPoints + ftAfter * constraints.ftRollValue - baseWithFt
            ),
            remainingBankTenths: altSolved.remainingBankTenths,
            status: altSolved.status,
            solveTimeMs: Math.round(performance.now() - altStart),
            poolSize,
          });
        }
      }

      candidates.sort((a, b) => b.gainXPts - a.gainXPts);
      options = candidates;
    } else if (mode === 'multi_gw_path') {
      const gws: number[] = [];
      const maxPathEnd = Math.min(horizonEnd, horizonStart + 4);
      for (let g = horizonStart; g <= maxPathEnd; g++) gws.push(g);
      const chipsByGw = new Map<number, ChipName | null>(
        gws.map((g) => [g, mutationsByGw[g]?.chip ?? null])
      );
      const startEntry = preTimeline.find((g) => g.gw === horizonStart) ?? entryGwData;
      const startOwned = [...startEntry.squadIds];
      const pool = selectCandidatePool({
        elements,
        ownedIds: startOwned,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws,
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 48,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });
      poolSize = pool.length;

      const solved = solveMultiGwPath({
        highs,
        pool,
        ownedIds: startOwned,
        sellPriceById,
        buyPriceById,
        initialBankTenths: startEntry.bankTenths,
        initialFt: startEntry.freeTransfers,
        gws,
        chipsByGw,
        proj,
        constraints,
        eoByPlayerId,
      });
      const elapsed = Math.round(performance.now() - startClock);
      if (solved) {
        overallStatus = solved.status;
        const baseScore = computeBaselineScore(gws, chipsByGw);
        const totalNetDecayed = solved.gwPlans.reduce(
          (s, p, i) => s + p.projectedPointsNet * Math.pow(constraints.horizonDecay, i),
          0
        );
        options = [
          {
            id: `path-${horizonStart}-${maxPathEnd}`,
            label: `Optimal ${gws.length}-GW Path (GW ${horizonStart}–${maxPathEnd})`,
            description: 'Jointly solves transfers, rolled FTs, hits, lineups & captaincy across the horizon.',
            gwPlans: solved.gwPlans,
            totalMoves: solved.totalMoves,
            totalHits: solved.totalHits,
            netXPts: round2(totalNetDecayed),
            baselineXPts: baseScore,
            gainXPts: round2(totalNetDecayed - baseScore),
            remainingBankTenths: solved.remainingBankTenths,
            status: solved.status,
            solveTimeMs: elapsed,
            poolSize,
          },
        ];
      } else {
        overallStatus = 'Infeasible';
      }
    } else if (mode === 'chip_advisor') {
      const entries: ChipAdvisorEntry[] = [];
      const evalGws = currentTimeline.slice(0, 5);
      const fhPool = selectCandidatePool({
        elements,
        ownedIds: fullEntryGwData.squadIds,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws: evalGws.map((g) => g.gw),
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 80,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });
      poolSize = fhPool.length;

      for (const gwData of evalGws) {
        const gw = gwData.gw;
        const baseLineup = solveLineupModel(
          highs,
          gwData.squadIds,
          elementsById,
          gw,
          proj,
          null,
          constraints.riskMode,
          eoByPlayerId
        );
        const tcLineup = solveLineupModel(
          highs,
          gwData.squadIds,
          elementsById,
          gw,
          proj,
          '3xc',
          constraints.riskMode,
          eoByPlayerId
        );
        const bbLineup = solveLineupModel(
          highs,
          gwData.squadIds,
          elementsById,
          gw,
          proj,
          'bboost',
          constraints.riskMode,
          eoByPlayerId
        );

        entries.push({
          chip: '3xc',
          gw,
          available: gwData.chipAvailability['3xc'].available,
          baselineXPts: baseLineup.rawXPts,
          chipXPts: tcLineup.rawXPts,
          gainXPts: round2(tcLineup.rawXPts - baseLineup.rawXPts),
          reason: `Captain: ${elementsById.get(tcLineup.captainId)?.web_name ?? ''}`,
        });
        entries.push({
          chip: 'bboost',
          gw,
          available: gwData.chipAvailability.bboost.available,
          baselineXPts: baseLineup.rawXPts,
          chipXPts: bbLineup.rawXPts,
          gainXPts: round2(bbLineup.rawXPts - baseLineup.rawXPts),
          reason: 'Projected bench contribution',
        });

        const fhAvail = gwData.chipAvailability.freehit.available;
        if (fhAvail) {
          const gwSell = new Map<number, number>();
          for (const id of gwData.squadIds) {
            gwSell.set(id, gwData.players[id]?.sellingPriceTenths ?? buyPriceById.get(id) ?? 0);
          }
          const gwBudget =
            gwData.bankTenths +
            gwData.squadIds.reduce((s, id) => s + (gwSell.get(id) ?? 0), 0);
          const fhSolved = solveSquadSelectionModel({
            highs,
            pool: fhPool,
            ownedIds: gwData.squadIds,
            sellPriceById: gwSell,
            buyPriceById,
            budgetTenths: gwBudget,
            gws: [gw],
            chipsByGw: new Map([[gw, 'freehit']]),
            proj,
            constraints: { ...constraints, playingBenchCover: false },
            eoByPlayerId,
          });
          const fhPts = fhSolved?.gwPlans[0].projectedPointsRaw ?? baseLineup.rawXPts;
          entries.push({
            chip: 'freehit',
            gw,
            available: true,
            baselineXPts: baseLineup.rawXPts,
            chipXPts: fhPts,
            gainXPts: round2(Math.max(0, fhPts - baseLineup.rawXPts)),
            reason: '1-week optimal XI upside',
          });
        } else {
          entries.push({
            chip: 'freehit',
            gw,
            available: false,
            baselineXPts: baseLineup.rawXPts,
            chipXPts: baseLineup.rawXPts,
            gainXPts: 0,
            reason: formatChipReason(
              gwData.chipAvailability.freehit.status,
              gwData.chipAvailability.freehit.usedEvent,
              gwData.chipAvailability.freehit.half
            ),
          });
        }
      }

      // Evaluate Wildcard across every eligible GW in evalGws (e.g. GW20+ once Half-1 WC used)
      const wcPool = selectCandidatePool({
        elements,
        ownedIds: fullEntryGwData.squadIds,
        lockedIds: constraints.lockedPlayerIds,
        excludedIds: constraints.excludedPlayerIds,
        gws: evalGws.map((g) => g.gw),
        proj,
        deltas: overrides.futurePriceDeltasByPlayerId,
        maxSize: 56,
        riskMode: constraints.riskMode,
        eoByPlayerId,
      });

      const eligibleWcGws = evalGws.filter((g) => g.chipAvailability.wildcard.available);
      // Solve at the first eligible GW (and if Half 1 & Half 2 cross inside horizon, evaluate GW20 too)
      const evaluatedWcSet = new Set<number>();
      for (const gwData of eligibleWcGws) {
        if (evaluatedWcSet.size >= 2) break;
        // Prioritize first eligible GW in each half
        const half = gwData.gw <= 19 ? 1 : 2;
        if ([...evaluatedWcSet].some((g) => (g <= 19 ? 1 : 2) === half)) continue;
        evaluatedWcSet.add(gwData.gw);

        const remGws = evalGws.filter((g) => g.gw >= gwData.gw).map((g) => g.gw);
        const remBase = computeBaselineScore(remGws, new Map());
        const gwSell = new Map<number, number>();
        for (const id of gwData.squadIds) {
          gwSell.set(
            id,
            gwData.players[id]?.sellingPriceTenths ?? buyPriceById.get(id) ?? 0
          );
        }
        const gwBudget =
          gwData.bankTenths +
          gwData.squadIds.reduce((s, id) => s + (gwSell.get(id) ?? 0), 0);
        const wcSolved = solveSquadSelectionModel({
          highs,
          pool: wcPool,
          ownedIds: gwData.squadIds,
          sellPriceById: gwSell,
          buyPriceById,
          budgetTenths: gwBudget,
          gws: remGws,
          chipsByGw: new Map(remGws.map((g, i) => [g, i === 0 ? 'wildcard' : null])),
          proj,
          constraints,
          eoByPlayerId,
          mipRelGap: 0.012,
        });
        const wcPts = wcSolved
          ? wcSolved.gwPlans.reduce(
              (s, p, i) => s + p.projectedPointsRaw * Math.pow(constraints.horizonDecay, i),
              0
            )
          : remBase;
        entries.push({
          chip: 'wildcard',
          gw: gwData.gw,
          available: true,
          baselineXPts: round2(remBase),
          chipXPts: round2(wcPts),
          gainXPts: round2(Math.max(0, wcPts - remBase)),
          reason: `${remGws.length}-GW horizon upside (GW ${remGws[0]}–${remGws[remGws.length - 1]})`,
        });
      }
      // Show unavailable Wildcard status for non-eligible GWs in matrix
      for (const gwData of evalGws) {
        if (!gwData.chipAvailability.wildcard.available) {
          entries.push({
            chip: 'wildcard',
            gw: gwData.gw,
            available: false,
            baselineXPts: 0,
            chipXPts: 0,
            gainXPts: 0,
            reason: formatChipReason(
              gwData.chipAvailability.wildcard.status,
              gwData.chipAvailability.wildcard.usedEvent,
              gwData.chipAvailability.wildcard.half
            ),
          });
        }
      }

      chipAdvisor = entries;
      overallStatus = 'Optimal';
    }
  } catch (err) {
    const elapsed = Math.round(performance.now() - startClock);
    const msg = err instanceof Error ? err.message : 'HiGHS solver failed.';
    console.log(
      `[optimizer] mode=${mode} pool=${poolSize} status=Error timeMs=${elapsed} error=${msg}`
    );
    return {
      mode,
      status: 'Error',
      solveTimeMs: elapsed,
      poolSize,
      options: [],
      error: msg,
    };
  }

  const solveTimeMs = Math.round(performance.now() - startClock);
  console.log(
    `[optimizer] mode=${mode} pool=${poolSize} status=${overallStatus} timeMs=${solveTimeMs}`
  );

  return {
    mode,
    status: overallStatus,
    solveTimeMs,
    poolSize,
    options,
    chipAdvisor,
  };
}
