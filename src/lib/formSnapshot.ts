import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FplElement, FplFixture, RecentPlayerForm } from '@/types/fpl';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizonForm/1.0';
const BUNDLED_FORM_PATH = path.join(process.cwd(), 'data', 'form', 'latest.json');
const TMP_CACHE_DIR = path.join(os.tmpdir(), 'fpl-horizon-cache');

export interface FormLiveElementStats {
  minutes: number;
  starts?: number;
  bps?: number;
  saves?: number;
  defensive_contribution?: number;
  expected_goals?: string | number;
  expected_assists?: string | number;
}

export interface FormLiveGwPayload {
  elements: Array<{ id: number; stats: FormLiveElementStats }>;
}

export interface RecentFormSnapshotFile {
  gw: number;
  windowGws: number;
  decay: number;
  computedAt: number;
  players: Record<string, RecentPlayerForm>;
}

const globalFormHost = globalThis as typeof globalThis & {
  __fplRecentFormCache?: Map<number, Record<number, RecentPlayerForm>>;
  __fplRecentFormInFlight?: Map<number, Promise<Record<number, RecentPlayerForm>>>;
};

const memCache =
  globalFormHost.__fplRecentFormCache ??
  (globalFormHost.__fplRecentFormCache = new Map());
const inFlight =
  globalFormHost.__fplRecentFormInFlight ??
  (globalFormHost.__fplRecentFormInFlight = new Map());

function num(v: string | number | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const p = Number.parseFloat(v);
    return Number.isFinite(p) ? p : 0;
  }
  return 0;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Pure rolling exponentially weighted form builder strictly over GWs
 * `[max(1, targetGw - windowGws) .. targetGw - 1]` (zero lookahead leakage).
 *
 * - Skips club BGWs so resting teams aren't penalized with 0 minutes.
 * - Normalizes club DGWs by fixture count so `ewmMins` stays on a 0..90 per-fixture scale.
 */
export function computeRecentFormFromLiveGws(
  elements: FplElement[],
  fixtures: FplFixture[],
  liveGws: Record<number, FormLiveGwPayload | undefined>,
  targetGw: number,
  windowGws = 6,
  decay = 0.85
): Record<number, RecentPlayerForm> {
  const startGw = Math.max(1, targetGw - windowGws);
  const endGw = targetGw - 1;
  if (endGw < startGw) return {};

  // Club fixture count per GW inside the window
  const clubFxCountByGw = new Map<number, Map<number, number>>();
  for (const fx of fixtures) {
    if (fx.event === null || fx.event < startGw || fx.event > endGw) continue;
    let map = clubFxCountByGw.get(fx.event);
    if (!map) {
      map = new Map();
      clubFxCountByGw.set(fx.event, map);
    }
    map.set(fx.team_h, (map.get(fx.team_h) ?? 0) + 1);
    map.set(fx.team_a, (map.get(fx.team_a) ?? 0) + 1);
  }

  // Index live GW stats by gw -> playerId -> stats
  const liveMaps = new Map<number, Map<number, FormLiveElementStats>>();
  for (let k = startGw; k <= endGw; k++) {
    const payload = liveGws[k];
    if (!payload?.elements) continue;
    const m = new Map<number, FormLiveElementStats>();
    for (const el of payload.elements) {
      m.set(el.id, el.stats);
    }
    liveMaps.set(k, m);
  }

  const out: Record<number, RecentPlayerForm> = {};

  for (const el of elements) {
    if (el.removed) continue;

    let gwsIncluded = 0;
    let weightSum = 0;
    let weightedMins = 0;
    let weightedApps = 0;
    let wMinsSum = 0;
    let wStartsSum = 0;
    let recentMinutes = 0;
    let wMinutesForRates = 0;
    let wXg = 0;
    let wXa = 0;
    let wDefCon = 0;
    let wSaves = 0;
    let wBps = 0;

    for (let k = startGw; k <= endGw; k++) {
      const clubFx = clubFxCountByGw.get(k)?.get(el.team) ?? 0;
      if (clubFx <= 0) continue; // Skip BGW for this club

      const st = liveMaps.get(k)?.get(el.id);
      if (!st && !liveMaps.has(k)) continue; // GW payload missing

      const weight = Math.pow(decay, endGw - k);
      const mins = st?.minutes ?? 0;
      const starts = st?.starts !== undefined ? st.starts : mins >= 60 ? 1 : 0;
      const apps = mins > 0 ? Math.min(clubFx, Math.max(1, Math.ceil(mins / 90))) : 0;
      const perFxMins = Math.min(90, mins / clubFx);
      const perFxStarts = Math.min(1, starts / clubFx);

      gwsIncluded += clubFx;
      weightSum += weight * clubFx;
      weightedMins += weight * mins;
      weightedApps += weight * apps;
      wMinsSum += weight * clubFx * perFxMins;
      wStartsSum += weight * clubFx * perFxStarts;
      recentMinutes += mins;

      if (mins > 0) {
        wMinutesForRates += weight * mins;
        wXg += weight * num(st?.expected_goals);
        wXa += weight * num(st?.expected_assists);
        wDefCon += weight * (st?.defensive_contribution ?? 0);
        wSaves += weight * (st?.saves ?? 0);
        wBps += weight * (st?.bps ?? 0);
      }
    }

    if (gwsIncluded === 0) continue;

    const rateFactor = wMinutesForRates > 0 ? 90 / wMinutesForRates : 0;
    const ewmPlayRate = Math.max(0, Math.min(1, weightSum > 0 ? weightedApps / weightSum : 0));
    const ewmMinsWhenPlayed =
      weightedApps > 0 ? Math.max(0, Math.min(90, weightedMins / weightedApps)) : 0;
    out[el.id] = {
      gwsIncluded: Math.min(windowGws, gwsIncluded),
      ewmMins: round3(weightSum > 0 ? wMinsSum / weightSum : 0),
      ewmStartsRate: round3(weightSum > 0 ? wStartsSum / weightSum : 0),
      ewmPlayRate: round3(ewmPlayRate),
      ewmMinsWhenPlayed: round3(ewmMinsWhenPlayed),
      recentMinutes,
      xg90: round4(wXg * rateFactor),
      xa90: round4(wXa * rateFactor),
      defcon90: round4(wDefCon * rateFactor),
      saves90: round4(wSaves * rateFactor),
      bps90: round4(wBps * rateFactor),
    };
  }

  return out;
}

function parseFormSnapshotFile(
  raw: string,
  expectedGw: number
): Record<number, RecentPlayerForm> | null {
  try {
    const parsed = JSON.parse(raw) as RecentFormSnapshotFile;
    if (!parsed || parsed.gw !== expectedGw || !parsed.players || typeof parsed.players !== 'object') {
      return null;
    }
    const map: Record<number, RecentPlayerForm> = {};
    for (const [idStr, val] of Object.entries(parsed.players)) {
      const id = Number(idStr);
      if (Number.isInteger(id) && val && typeof val === 'object') {
        map[id] = val;
      }
    }
    return map;
  } catch {
    return null;
  }
}

async function fetchLiveGw(gw: number): Promise<FormLiveGwPayload | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${FPL_BASE_URL}/event/${gw}/live/`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as FormLiveGwPayload;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Layered cache loader matching templateSampler.ts:
 *   1. In-memory cache
 *   2. Bundled data/form/latest.json (if gw === currentGw)
 *   3. os.tmpdir() disk cache
 *   4. Live fallback fetching last 6 finished GW live endpoints (non-fatal {} on error)
 */
export async function getRecentFormSnapshot(
  currentGw: number,
  elements: FplElement[],
  fixtures: FplFixture[]
): Promise<Record<number, RecentPlayerForm>> {
  if (currentGw < 1) return {};

  // 1. Memory cache
  const memHit = memCache.get(currentGw);
  if (memHit) return memHit;

  // 2. Bundled snapshot
  try {
    const raw = await fs.readFile(BUNDLED_FORM_PATH, 'utf8');
    const parsed = parseFormSnapshotFile(raw, currentGw);
    if (parsed) {
      memCache.set(currentGw, parsed);
      return parsed;
    }
  } catch {
    // Missing bundled snapshot -> continue
  }

  // 3. os.tmpdir() disk cache
  const tmpPath = path.join(TMP_CACHE_DIR, `fpl-form-gw${currentGw}.json`);
  try {
    const raw = await fs.readFile(tmpPath, 'utf8');
    const parsed = parseFormSnapshotFile(raw, currentGw);
    if (parsed) {
      memCache.set(currentGw, parsed);
      return parsed;
    }
  } catch {
    // Cache miss -> continue
  }

  const existing = inFlight.get(currentGw);
  if (existing) return existing;

  // 4. Live fallback: last 6 finished GWs (<= currentGw), concurrency 3
  const job = (async (): Promise<Record<number, RecentPlayerForm>> => {
    try {
      const targetGw = currentGw + 1;
      const startGw = Math.max(1, targetGw - 6);
      const gws: number[] = [];
      for (let g = startGw; g <= currentGw; g++) gws.push(g);

      const liveGws: Record<number, FormLiveGwPayload | undefined> = {};
      for (let i = 0; i < gws.length; i += 3) {
        const batch = gws.slice(i, i + 3);
        const results = await Promise.all(batch.map((gw) => fetchLiveGw(gw)));
        for (let j = 0; j < batch.length; j++) {
          if (results[j]) liveGws[batch[j]] = results[j]!;
        }
      }

      if (Object.keys(liveGws).length === 0) return {};

      const computed = computeRecentFormFromLiveGws(
        elements,
        fixtures,
        liveGws,
        targetGw,
        6,
        0.85
      );
      memCache.set(currentGw, computed);

      try {
        await fs.mkdir(TMP_CACHE_DIR, { recursive: true });
        const payload: RecentFormSnapshotFile = {
          gw: currentGw,
          windowGws: 6,
          decay: 0.85,
          computedAt: Date.now(),
          players: computed,
        };
        await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
      } catch {
        // Non-fatal EROFS fallback
      }

      return computed;
    } catch {
      return {};
    }
  })();

  inFlight.set(currentGw, job);
  try {
    return await job;
  } finally {
    inFlight.delete(currentGw);
  }
}
