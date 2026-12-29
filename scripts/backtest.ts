#!/usr/bin/env tsx
/**
 * Walk-forward backtesting CLI for FPL Horizon projections.
 *
 * Usage:
 *   npm run backtest
 *   npm run backtest -- --startGw=6 --endGw=17 --saveBaseline
 *   npm run backtest -- --compare=.cache/backtest/baseline.json
 *   npm run backtest -- --refresh
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  runWalkForwardBacktest,
  type BacktestFixture,
  type BacktestReport,
  type LiveGwPayload,
} from '@/engine/backtest';
import { invertOddsToDixonColes, resolveTeamId } from '@/engine/odds';
import type {
  FixtureMarketOdds,
  FplElement,
  FplEvent,
  FplTeam,
  PositionShort,
} from '@/types/fpl';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const FOOTBALL_DATA_URL = 'https://www.football-data.co.uk/mmz4281/2627/E0.csv';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizonBacktest/1.0';
const CACHE_DIR = path.join(process.cwd(), '.cache', 'backtest');
const CONCURRENCY = 4;

interface CliOptions {
  startGw: number;
  endGw: number | null;
  refresh: boolean;
  saveBaseline: boolean;
  comparePath: string | null;
  noOdds: boolean;
  marketWeight: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    startGw: 6,
    endGw: null,
    refresh: false,
    saveBaseline: false,
    comparePath: null,
    noOdds: false,
    marketWeight: 0.75,
  };
  for (const arg of argv) {
    if (arg.startsWith('--startGw=')) {
      const n = Number(arg.slice(10));
      if (Number.isInteger(n) && n >= 2 && n <= 38) opts.startGw = n;
    } else if (arg.startsWith('--endGw=')) {
      const n = Number(arg.slice(8));
      if (Number.isInteger(n) && n >= 2 && n <= 38) opts.endGw = n;
    } else if (arg === '--refresh') {
      opts.refresh = true;
    } else if (arg === '--saveBaseline') {
      opts.saveBaseline = true;
    } else if (arg === '--noOdds') {
      opts.noOdds = true;
    } else if (arg.startsWith('--marketWeight=')) {
      const n = Number(arg.slice(15));
      if (Number.isFinite(n) && n >= 0 && n <= 1) opts.marketWeight = n;
    } else if (arg.startsWith('--compare=')) {
      opts.comparePath = arg.slice(10).trim() || null;
    }
  }
  return opts;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseFdDate(raw: string | undefined): number | null {
  if (!raw) return null;
  const parts = raw.trim().split('/');
  if (parts.length !== 3) return null;
  const d = Number(parts[0]);
  const m = Number(parts[1]);
  const yRaw = Number(parts[2]);
  const y = yRaw < 100 ? 2000 + yRaw : yRaw;
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return null;
  return Date.UTC(y, m - 1, d);
}

function pickOddsTriplet(
  row: Record<string, string>,
  candidates: ReadonlyArray<[string, string, string]>
): [number, number, number] | null {
  for (const [hk, dk, ak] of candidates) {
    const h = Number(row[hk]);
    const d = Number(row[dk]);
    const a = Number(row[ak]);
    if (
      Number.isFinite(h) &&
      Number.isFinite(d) &&
      Number.isFinite(a) &&
      h > 1.01 &&
      d > 1.01 &&
      a > 1.01
    ) {
      return [h, d, a];
    }
  }
  return null;
}

function pickTotalsPair(
  row: Record<string, string>,
  candidates: ReadonlyArray<[string, string]>
): [number, number] | null {
  for (const [ok, uk] of candidates) {
    const o = Number(row[ok]);
    const u = Number(row[uk]);
    if (Number.isFinite(o) && Number.isFinite(u) && o > 1.01 && u > 1.01) {
      return [o, u];
    }
  }
  return null;
}

async function getHistoricalOdds(
  teams: FplTeam[],
  fixtures: BacktestFixture[],
  refresh: boolean
): Promise<Record<number, FixtureMarketOdds> | undefined> {
  const filePath = path.join(CACHE_DIR, 'e0-2627.csv');
  let csv = '';
  if (!refresh) {
    try {
      csv = await fs.readFile(filePath, 'utf8');
    } catch {
      // Cache miss
    }
  }
  if (!csv) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(FOOTBALL_DATA_URL, {
          headers: { 'User-Agent': USER_AGENT },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        csv = await res.text();
        await fs.mkdir(CACHE_DIR, { recursive: true });
        await fs.writeFile(filePath, csv, 'utf8');
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      console.warn(
        `[backtest] Warning: could not fetch historical closing odds (${err instanceof Error ? err.message : String(err)}). Continuing xG-only.`
      );
      return undefined;
    }
  }

  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return undefined;
  const headers = parseCsvLine(lines[0]).map((h) => h.trim().replace(/^\uFEFF/, ''));

  const finishedFx = fixtures.filter((f) => f.finished && f.event !== null);
  const out: Record<number, FixtureMarketOdds> = {};
  const now = Date.now();

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      row[headers[c]] = (cols[c] ?? '').trim();
    }

    const homeId = resolveTeamId(row.HomeTeam ?? '', teams);
    const awayId = resolveTeamId(row.AwayTeam ?? '', teams);
    if (!homeId || !awayId) continue;

    const h2h = pickOddsTriplet(row, [
      ['PSCH', 'PSCD', 'PSCA'],
      ['PSH', 'PSD', 'PSA'],
      ['AvgCH', 'AvgCD', 'AvgCA'],
      ['AvgH', 'AvgD', 'AvgA'],
      ['B365CH', 'B365CD', 'B365CA'],
      ['B365H', 'B365D', 'B365A'],
    ]);
    if (!h2h) continue;

    const totals = pickTotalsPair(row, [
      ['PC>2.5', 'PC<2.5'],
      ['P>2.5', 'P<2.5'],
      ['AvgC>2.5', 'AvgC<2.5'],
      ['Avg>2.5', 'Avg<2.5'],
      ['B365C>2.5', 'B365C<2.5'],
      ['B365>2.5', 'B365<2.5'],
    ]);

    const candidates = finishedFx.filter((f) => f.team_h === homeId && f.team_a === awayId);
    if (candidates.length === 0) continue;

    const rowDateMs = parseFdDate(row.Date);
    let bestFx = candidates[0];
    if (rowDateMs !== null) {
      let bestDiff = Infinity;
      for (const fx of candidates) {
        const fxMs = fx.kickoff_time ? Date.parse(fx.kickoff_time) : NaN;
        const diff = Number.isFinite(fxMs) ? Math.abs(fxMs - rowDateMs) : Infinity;
        if (diff < bestDiff) {
          bestDiff = diff;
          bestFx = fx;
        }
      }
      if (bestDiff < Infinity && bestDiff > 7 * 24 * 60 * 60 * 1000) continue;
    }

    const inv = invertOddsToDixonColes({
      homeOdds: h2h[0],
      drawOdds: h2h[1],
      awayOdds: h2h[2],
      over25Odds: totals?.[0],
      under25Odds: totals?.[1],
    });
    out[bestFx.id] = {
      fixtureId: bestFx.id,
      gw: bestFx.event!,
      ...inv,
      bookmakerCount: 1,
      source: 'football-data',
      updatedAt: now,
    };
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJsonWithRetry<T>(url: string, maxAttempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${url}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts - 1) {
        await sleep(400 * Math.pow(2, attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed fetching ${url}`);
}

async function getCachedJson<T>(
  filename: string,
  url: string,
  refresh: boolean
): Promise<T> {
  const filePath = path.join(CACHE_DIR, filename);
  if (!refresh) {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      // Cache miss -> fetch below
    }
  }
  const data = await fetchJsonWithRetry<T>(url);
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data), 'utf8');
  return data;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

function fmt(n: number, digits = 3): string {
  return n.toFixed(digits);
}

function signed(n: number, digits = 3): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
}

function pad(s: string | number, width: number, right = false): string {
  const str = String(s);
  return right ? str.padStart(width) : str.padEnd(width);
}

function printReport(report: BacktestReport, baseline?: BacktestReport): void {
  console.log('');
  console.log(`=== FPL Horizon Walk-Forward Backtest (GW ${report.startGw}–${report.endGw}, ${report.gwsEvaluated} GWs) ===`);
  if (report.oddsCoverage) {
    console.log(
      `Closing Odds Coverage: Matched ${report.oddsCoverage.matched}/${report.oddsCoverage.total} fixtures (marketWeight=${report.oddsCoverage.marketWeightGw0.toFixed(2)})`
    );
  } else {
    console.log('Closing Odds Coverage: xG-only (--noOdds or unavailable)');
  }
  console.log('');

  console.log('1) OVERALL COHORTS vs. SEASON PPG BASELINE');
  console.log(
    `${pad('Cohort', 15)} ${pad('N', 6, true)} ${pad('MeanP', 7, true)} ${pad('MeanA', 7, true)} ${pad('Bias', 8, true)} ${pad('MAE', 7, true)} ${pad('RMSE', 7, true)} ${pad('Rho', 7, true)} ${pad('xM MAE', 7, true)} ${pad('PPG MAE', 8, true)} ${pad('PPG RMSE', 9, true)}`
  );
  console.log('-'.repeat(98));
  for (const [label, key] of [
    ['All Active', 'allActive'],
    ['Played (>=1m)', 'played'],
    ['Played 60+', 'played60Plus'],
  ] as const) {
    const c = report.cohorts[key];
    const p = report.ppgBaseline[key];
    console.log(
      `${pad(label, 15)} ${pad(c.count, 6, true)} ${pad(fmt(c.meanPredicted, 2), 7, true)} ${pad(fmt(c.meanActual, 2), 7, true)} ${pad(signed(c.meanBias, 2), 8, true)} ${pad(fmt(c.mae, 3), 7, true)} ${pad(fmt(c.rmse, 3), 7, true)} ${pad(fmt(c.spearmanRho, 3), 7, true)} ${pad(fmt(c.xMinsMae, 1), 7, true)} ${pad(fmt(p.mae, 3), 8, true)} ${pad(fmt(p.rmse, 3), 9, true)}`
    );
  }

  console.log('');
  console.log('2) POSITIONAL ERROR & COMPONENT BIAS (Played 60+) — (pred - actual)');
  console.log(
    `${pad('Pos', 4)} ${pad('N', 5, true)} ${pad('Bias', 7, true)} ${pad('MAE', 6, true)} ${pad('RMSE', 6, true)} | ${pad('App', 6, true)} ${pad('Att', 6, true)} ${pad('CS', 6, true)} ${pad('GC', 6, true)} ${pad('Sav', 6, true)} ${pad('DC', 6, true)} ${pad('Bon', 6, true)} ${pad('Cards', 6, true)} ${pad('Misc', 6, true)}`
  );
  console.log('-'.repeat(97));
  for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as PositionShort[]) {
    const m = report.byPosition.played60Plus[pos];
    const cb = m.componentBias;
    console.log(
      `${pad(pos, 4)} ${pad(m.count, 5, true)} ${pad(signed(m.meanBias, 2), 7, true)} ${pad(fmt(m.mae, 2), 6, true)} ${pad(fmt(m.rmse, 2), 6, true)} | ${pad(signed(cb.appearance, 2), 6, true)} ${pad(signed(cb.attack, 2), 6, true)} ${pad(signed(cb.cleanSheet, 2), 6, true)} ${pad(signed(cb.goalsConceded, 2), 6, true)} ${pad(signed(cb.saves, 2), 6, true)} ${pad(signed(cb.defCon, 2), 6, true)} ${pad(signed(cb.bonus, 2), 6, true)} ${pad(signed(cb.cards, 2), 6, true)} ${pad(signed(cb.unmodeledMisc, 2), 6, true)}`
    );
  }

  console.log('');
  console.log('2b) POSITIONAL ERROR (All Active)');
  console.log(
    `${pad('Pos', 4)} ${pad('N', 5, true)} ${pad('Bias', 7, true)} ${pad('MAE', 6, true)} ${pad('RMSE', 6, true)}`
  );
  console.log('-'.repeat(34));
  for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as PositionShort[]) {
    const m = report.byPosition.allActive[pos];
    console.log(
      `${pad(pos, 4)} ${pad(m.count, 5, true)} ${pad(signed(m.meanBias, 2), 7, true)} ${pad(fmt(m.mae, 2), 6, true)} ${pad(fmt(m.rmse, 2), 6, true)}`
    );
  }

  const cs = report.cleanSheetCalibration;
  console.log('');
  console.log(
    `3) CLEAN SHEET CALIBRATION (Club-Match N=${cs.count}, Actual CS%=${(cs.actualCsRate * 100).toFixed(1)}%, Brier=${cs.brierScore.toFixed(4)}, Clim=${cs.climatologyBrier.toFixed(4)}, BSS=${signed(cs.brierSkillScore, 4)})`
  );
  console.log(`${pad('Bucket', 10)} ${pad('N', 5, true)} ${pad('Pred CS%', 10, true)} ${pad('Actual CS%', 12, true)} ${pad('Gap', 8, true)}`);
  console.log('-'.repeat(50));
  for (const b of cs.buckets) {
    const gap = b.count > 0 ? (b.meanPredicted - b.actualCsRate) * 100 : 0;
    console.log(
      `${pad(b.label, 10)} ${pad(b.count, 5, true)} ${pad(b.count > 0 ? `${(b.meanPredicted * 100).toFixed(1)}%` : '—', 10, true)} ${pad(b.count > 0 ? `${(b.actualCsRate * 100).toFixed(1)}%` : '—', 12, true)} ${pad(b.count > 0 ? `${signed(gap, 1)}%` : '—', 8, true)}`
    );
  }

  const cap = report.captaincy;
  console.log('');
  console.log(`4) CAPTAINCY & RANKING REGRET (avg per GW, ${cap.gwsEvaluated} GWs)`);
  console.log(
    `  Model #1 Actual: ${fmt(cap.modelTop1Actual, 2)} | Top-3 Avg: ${fmt(cap.modelTop3AvgActual, 2)} | 4-GW Form #1: ${fmt(cap.formTop1Actual, 2)} | Oracle Max: ${fmt(cap.oracleMaxActual, 2)}`
  );
  console.log(
    `  Regret vs Oracle: ${fmt(cap.regretVsOracle, 2)} | Advantage vs Form #1: ${signed(cap.advantageOverForm, 2)}`
  );

  if (baseline) {
    console.log('');
    console.log('5) DELTA vs BASELINE (current - baseline)');
    console.log(
      `  All Active  — MAE: ${signed(report.cohorts.allActive.mae - baseline.cohorts.allActive.mae, 4)} | RMSE: ${signed(report.cohorts.allActive.rmse - baseline.cohorts.allActive.rmse, 4)} | Bias: ${signed(report.cohorts.allActive.meanBias - baseline.cohorts.allActive.meanBias, 4)} | Rho: ${signed(report.cohorts.allActive.spearmanRho - baseline.cohorts.allActive.spearmanRho, 4)}`
    );
    console.log(
      `  Played 60+  — MAE: ${signed(report.cohorts.played60Plus.mae - baseline.cohorts.played60Plus.mae, 4)} | RMSE: ${signed(report.cohorts.played60Plus.rmse - baseline.cohorts.played60Plus.rmse, 4)} | Bias: ${signed(report.cohorts.played60Plus.meanBias - baseline.cohorts.played60Plus.meanBias, 4)} | Rho: ${signed(report.cohorts.played60Plus.spearmanRho - baseline.cohorts.played60Plus.spearmanRho, 4)}`
    );
    console.log(
      `  CS Brier    — ${signed(cs.brierScore - baseline.cleanSheetCalibration.brierScore, 4)} | BSS: ${signed(cs.brierSkillScore - baseline.cleanSheetCalibration.brierSkillScore, 4)}`
    );
    console.log(
      `  Captaincy   — Model #1: ${signed(cap.modelTop1Actual - baseline.captaincy.modelTop1Actual, 2)} | Top-3 Avg: ${signed(cap.modelTop3AvgActual - baseline.captaincy.modelTop3AvgActual, 2)}`
    );
  }

  console.log('');
  console.log('Notes / Limitations:');
  for (const note of report.limitations) {
    console.log(`  - ${note}`);
  }
  console.log('');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bs = await getCachedJson<{
    elements: FplElement[];
    teams: FplTeam[];
    events: FplEvent[];
  }>('bootstrap-static.json', `${FPL_BASE_URL}/bootstrap-static/`, opts.refresh);

  const fixtures = await getCachedJson<BacktestFixture[]>(
    'fixtures.json',
    `${FPL_BASE_URL}/fixtures/`,
    opts.refresh
  );

  const finishedGws = bs.events
    .filter((e) => e.finished)
    .map((e) => e.id)
    .sort((a, b) => a - b);
  if (finishedGws.length === 0) {
    throw new Error('No finished Gameweeks found in bootstrap-static.');
  }
  const lastFinished = finishedGws[finishedGws.length - 1];
  const endGw = opts.endGw ? Math.min(opts.endGw, lastFinished) : lastFinished;
  const startGw = Math.min(opts.startGw, endGw);

  const gwsToFetch = Array.from({ length: endGw }, (_, i) => i + 1);
  console.log(
    `[backtest] Loading live payloads GW 1..${endGw} (evaluating GW ${startGw}..${endGw})${opts.refresh ? ' [refresh]' : ''}`
  );
  const payloads = await mapWithConcurrency(gwsToFetch, CONCURRENCY, (gw) =>
    getCachedJson<LiveGwPayload>(
      `event-${gw}-live.json`,
      `${FPL_BASE_URL}/event/${gw}/live/`,
      opts.refresh
    )
  );
  const liveByGw: Record<number, LiveGwPayload> = {};
  for (let i = 0; i < gwsToFetch.length; i++) {
    liveByGw[gwsToFetch[i]] = payloads[i];
  }

  const oddsByFixtureId = opts.noOdds
    ? undefined
    : await getHistoricalOdds(bs.teams, fixtures, opts.refresh);

  const report = runWalkForwardBacktest({
    elements: bs.elements,
    teams: bs.teams,
    fixtures,
    liveByGw,
    startGw,
    endGw,
    oddsByFixtureId,
    marketWeightGw0: opts.marketWeight,
  });

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const latestPath = path.join(CACHE_DIR, 'latest-report.json');
  await fs.writeFile(latestPath, JSON.stringify(report, null, 2), 'utf8');

  if (opts.saveBaseline) {
    const baselinePath = path.join(CACHE_DIR, 'baseline.json');
    await fs.writeFile(baselinePath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[backtest] Saved baseline to ${path.relative(process.cwd(), baselinePath)}`);
  }

  let compareBaseline: BacktestReport | undefined;
  if (opts.comparePath) {
    const raw = await fs.readFile(path.resolve(opts.comparePath), 'utf8');
    compareBaseline = JSON.parse(raw) as BacktestReport;
  }

  printReport(report, compareBaseline);
  console.log(`[backtest] Latest report written to ${path.relative(process.cwd(), latestPath)}`);
}

main().catch((err) => {
  console.error('[backtest] fatal:', err);
  process.exit(1);
});
