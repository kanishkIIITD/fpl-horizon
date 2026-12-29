import type { FplTeam } from '@/types/fpl';

const DEFAULT_LEAGUE_TOTAL_GOALS = 2.76;
const MIN_LAMBDA = 0.25;
const MAX_LAMBDA = 4.2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Removes bookmaker overround using the power method:
 * solves sum((1 / o_i)^k) = 1 for k > 0 via 50-iteration bisection.
 * Falls back to multiplicative normalization if inputs are invalid.
 */
export function devigPower(decimalOdds: number[]): number[] {
  const n = decimalOdds.length;
  if (n === 0) return [];
  const valid = decimalOdds.every((o) => Number.isFinite(o) && o > 1.0001);
  if (!valid) {
    const raw = decimalOdds.map((o) => (Number.isFinite(o) && o > 0 ? 1 / o : 0));
    const sum = raw.reduce((s, p) => s + p, 0);
    if (sum <= 0) return decimalOdds.map(() => 1 / n);
    return raw.map((p) => p / sum);
  }

  const implied = decimalOdds.map((o) => 1 / o);
  const impliedSum = implied.reduce((s, p) => s + p, 0);
  if (Math.abs(impliedSum - 1) < 1e-9) {
    return implied;
  }

  // f(k) = sum(p_i^k) - 1 is strictly decreasing in k for p_i in (0, 1).
  let lo = 0.05;
  let hi = 5.0;
  const f = (k: number) => implied.reduce((s, p) => s + Math.pow(p, k), 0) - 1;

  if (f(lo) < 0) lo = 0.001;
  if (f(hi) > 0) hi = 20.0;

  if (f(lo) < 0 || f(hi) > 0) {
    return implied.map((p) => p / impliedSum);
  }

  for (let i = 0; i < 50; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }

  const k = 0.5 * (lo + hi);
  const probs = implied.map((p) => Math.pow(p, k));
  const total = probs.reduce((s, p) => s + p, 0);
  return total > 0 ? probs.map((p) => p / total) : implied.map((p) => p / impliedSum);
}

export interface DixonColesSummary {
  homeWin: number;
  draw: number;
  awayWin: number;
  over25: number;
  homeCs: number;
  awayCs: number;
}

/**
 * Computes the normalized (maxGoals + 1) x (maxGoals + 1) bivariate Poisson
 * matrix with exact Dixon-Coles low-score correlation adjustment.
 */
export function buildDixonColesMatrix(
  lambdaHome: number,
  lambdaAway: number,
  rho = -0.1,
  maxGoals = 9
): DixonColesSummary {
  const lh = Math.max(0.01, lambdaHome);
  const la = Math.max(0.01, lambdaAway);

  const pH = new Array<number>(maxGoals + 1);
  const pA = new Array<number>(maxGoals + 1);
  pH[0] = Math.exp(-lh);
  pA[0] = Math.exp(-la);
  for (let g = 1; g <= maxGoals; g++) {
    pH[g] = (pH[g - 1] * lh) / g;
    pA[g] = (pA[g - 1] * la) / g;
  }

  let total = 0;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  let homeCs = 0;
  let awayCs = 0;

  for (let x = 0; x <= maxGoals; x++) {
    for (let y = 0; y <= maxGoals; y++) {
      let tau = 1;
      if (x === 0 && y === 0) tau = Math.max(0.01, 1 - lh * la * rho);
      else if (x === 0 && y === 1) tau = Math.max(0.01, 1 + lh * rho);
      else if (x === 1 && y === 0) tau = Math.max(0.01, 1 + la * rho);
      else if (x === 1 && y === 1) tau = Math.max(0.01, 1 - rho);

      const cell = tau * pH[x] * pA[y];
      total += cell;
      if (x > y) homeWin += cell;
      else if (x === y) draw += cell;
      else awayWin += cell;
      if (x + y >= 3) over25 += cell;
      if (y === 0) homeCs += cell;
      if (x === 0) awayCs += cell;
    }
  }

  const inv = total > 0 ? 1 / total : 1;
  return {
    homeWin: homeWin * inv,
    draw: draw * inv,
    awayWin: awayWin * inv,
    over25: over25 * inv,
    homeCs: homeCs * inv,
    awayCs: awayCs * inv,
  };
}

export interface OddsInversionInput {
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  over25Odds?: number | null;
  under25Odds?: number | null;
}

export interface OddsInversionResult {
  homeLambda: number;
  awayLambda: number;
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  fairHomeProb: number;
  fairDrawProb: number;
  fairAwayProb: number;
  fairOver25Prob: number;
  residual: number;
}

/**
 * Inverts decimal 1X2 (+ optional Over/Under 2.5) bookmaker odds into
 * Dixon-Coles goal intensities (homeLambda, awayLambda) via deterministic
 * coarse grid search + coordinate/pattern refinement (< 1 ms per match).
 */
export function invertOddsToDixonColes(
  input: OddsInversionInput,
  rho = -0.1
): OddsInversionResult {
  const [fairH, fairD, fairA] = devigPower([
    input.homeOdds,
    input.drawOdds,
    input.awayOdds,
  ]);

  const hasTotals =
    typeof input.over25Odds === 'number' &&
    typeof input.under25Odds === 'number' &&
    Number.isFinite(input.over25Odds) &&
    Number.isFinite(input.under25Odds) &&
    input.over25Odds > 1.01 &&
    input.under25Odds > 1.01;

  const fairO25 = hasTotals
    ? devigPower([input.over25Odds!, input.under25Odds!])[0]
    : 0.5;

  const loss = (lh: number, la: number): number => {
    const m = buildDixonColesMatrix(lh, la, rho, 9);
    const e1x2 =
      (m.homeWin - fairH) * (m.homeWin - fairH) +
      (m.draw - fairD) * (m.draw - fairD) +
      (m.awayWin - fairA) * (m.awayWin - fairA);
    if (hasTotals) {
      return e1x2 + 1.5 * (m.over25 - fairO25) * (m.over25 - fairO25);
    }
    const totDiff = lh + la - DEFAULT_LEAGUE_TOTAL_GOALS;
    return e1x2 + 0.03 * totDiff * totDiff;
  };

  // Coarse grid search across realistic Premier League goal intensities
  let bestH = 1.45;
  let bestA = 1.25;
  let bestLoss = Infinity;
  for (let lh = 0.3; lh <= 3.9; lh += 0.3) {
    for (let la = 0.3; la <= 3.6; la += 0.3) {
      const l = loss(lh, la);
      if (l < bestLoss) {
        bestLoss = l;
        bestH = lh;
        bestA = la;
      }
    }
  }

  // Deterministic coordinate-descent / pattern search refinement
  const steps = [0.25, 0.12, 0.06, 0.025, 0.01, 0.004];
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  for (const step of steps) {
    let improved = true;
    let guard = 0;
    while (improved && guard < 12) {
      improved = false;
      guard += 1;
      for (const [dh, da] of dirs) {
        const ch = clamp(bestH + dh * step, MIN_LAMBDA, MAX_LAMBDA);
        const ca = clamp(bestA + da * step, MIN_LAMBDA, MAX_LAMBDA);
        const l = loss(ch, ca);
        if (l + 1e-12 < bestLoss) {
          bestLoss = l;
          bestH = ch;
          bestA = ca;
          improved = true;
        }
      }
    }
  }

  const finalM = buildDixonColesMatrix(bestH, bestA, rho, 9);
  return {
    homeLambda: round4(bestH),
    awayLambda: round4(bestA),
    homeCleanSheetProb: round4(clamp(finalM.homeCs, 0.03, 0.75)),
    awayCleanSheetProb: round4(clamp(finalM.awayCs, 0.03, 0.75)),
    fairHomeProb: round4(fairH),
    fairDrawProb: round4(fairD),
    fairAwayProb: round4(fairA),
    fairOver25Prob: round4(hasTotals ? fairO25 : finalM.over25),
    residual: round4(Math.sqrt(Math.max(0, bestLoss))),
  };
}

/**
 * Normalizes a club name to a lowercase alphanumeric key for cross-source matching.
 */
export function normalizeTeamName(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/['’.]/g, '')
    .replace(/\b(afc|fc|cf)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Canonical key -> normalized aliases across FPL, The Odds API, and football-data.co.uk
const TEAM_ALIAS_GROUPS: Record<string, string[]> = {
  arsenal: ['arsenal', 'ars'],
  astonvilla: ['aston villa', 'villa', 'avl'],
  bournemouth: ['bournemouth', 'afc bournemouth', 'bou'],
  brentford: ['brentford', 'bre'],
  brighton: ['brighton', 'brighton and hove albion', 'brighton hove albion', 'bha'],
  burnley: ['burnley', 'bur'],
  chelsea: ['chelsea', 'che'],
  coventry: ['coventry', 'coventry city', 'cov'],
  crystalpalace: ['crystal palace', 'palace', 'cry'],
  everton: ['everton', 'eve'],
  fulham: ['fulham', 'ful'],
  hull: ['hull', 'hull city', 'hul'],
  ipswich: ['ipswich', 'ipswich town', 'ips'],
  leeds: ['leeds', 'leeds united', 'leeds utd', 'lee'],
  leicester: ['leicester', 'leicester city', 'lei'],
  liverpool: ['liverpool', 'liv'],
  luton: ['luton', 'luton town', 'lut'],
  mancity: ['man city', 'manchester city', 'mci'],
  manunited: ['man united', 'man utd', 'manchester united', 'manchester utd', 'mun'],
  newcastle: ['newcastle', 'newcastle united', 'newcastle utd', 'new'],
  nottmforest: [
    'nottm forest',
    'nottingham forest',
    'nott m forest',
    'nott forest',
    'forest',
    'nfo',
  ],
  sheffieldutd: ['sheffield united', 'sheffield utd', 'sheff utd', 'shu'],
  southampton: ['southampton', 'sou'],
  spurs: ['spurs', 'tottenham', 'tottenham hotspur', 'tot'],
  sunderland: ['sunderland', 'sun'],
  westham: ['west ham', 'west ham united', 'west ham utd', 'whu'],
  wolves: ['wolves', 'wolverhampton', 'wolverhampton wanderers', 'wol'],
};

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(TEAM_ALIAS_GROUPS)) {
  for (const a of aliases) {
    ALIAS_TO_CANONICAL.set(normalizeTeamName(a), canonical);
  }
}

/**
 * Resolves a club name from FPL, The Odds API (`soccer_epl`), or `football-data.co.uk`
 * (`E0.csv`) to its FPL `team.id`.
 */
export function resolveTeamId(rawName: string, teams: FplTeam[]): number | null {
  const norm = normalizeTeamName(rawName);
  if (!norm) return null;

  // Direct match against FPL name / short_name
  for (const t of teams) {
    if (normalizeTeamName(t.name) === norm || normalizeTeamName(t.short_name) === norm) {
      return t.id;
    }
  }

  // Canonical alias match
  const canonical = ALIAS_TO_CANONICAL.get(norm);
  if (canonical) {
    for (const t of teams) {
      const nName = normalizeTeamName(t.name);
      const nShort = normalizeTeamName(t.short_name);
      if (
        ALIAS_TO_CANONICAL.get(nName) === canonical ||
        ALIAS_TO_CANONICAL.get(nShort) === canonical
      ) {
        return t.id;
      }
    }
  }

  // Safe prefix/contains fallback for compound names (min length 4 to avoid false positives)
  if (norm.length >= 4) {
    for (const t of teams) {
      const nName = normalizeTeamName(t.name);
      if (nName.startsWith(norm) || norm.startsWith(nName)) {
        return t.id;
      }
    }
  }

  return null;
}
