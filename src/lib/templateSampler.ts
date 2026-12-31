import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DIRECT_FPL_BASE_URL,
  FplUpstreamError,
  getBootstrapData,
  getFplRelayConfig,
} from '@/lib/fplProxy';
import type {
  FplPicksResponse,
  TemplatePlayerStat,
  TemplateSnapshot,
  TemplateTier,
} from '@/types/fpl';

const PRIMARY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FALLBACK_USER_AGENT = 'FPLHorizon/2.0';

const SNAPSHOT_DIR = path.join(process.cwd(), 'data', 'snapshots');
const TMP_CACHE_DIR = path.join(os.tmpdir(), 'fpl-horizon-cache');
const MAX_CONCURRENCY = 6;
const MIN_VALID_SAMPLE = 50;
const REQUEST_TIMEOUT_MS = 8000;

interface TierConfig {
  maxPages: number;
  pageSampleCount: number;
  entriesPerPage: number;
}

const TIER_CONFIGS: Record<Exclude<TemplateTier, 'overall'>, TierConfig> = {
  '1k': { maxPages: 20, pageSampleCount: 19, entriesPerPage: 8 }, // ~152 managers
  '10k': { maxPages: 200, pageSampleCount: 25, entriesPerPage: 8 }, // ~200 managers
  '100k': { maxPages: 2000, pageSampleCount: 25, entriesPerPage: 8 }, // ~200 managers
};

interface CompactSnapshotPlayer {
  ownPct: number;
  capPct: number;
  tcPct?: number;
  eoPct: number;
}

interface CompactSnapshotFile {
  gw: number;
  tier: TemplateTier;
  exact?: boolean;
  sampleSize: number;
  attempted?: number;
  marginOfError?: number;
  computedAt: number;
  players: Record<string, CompactSnapshotPlayer | TemplatePlayerStat>;
}

const globalTemplateHost = globalThis as typeof globalThis & {
  __fplTemplateCache?: Map<string, TemplateSnapshot>;
  __fplTemplateInFlight?: Map<string, Promise<TemplateSnapshot>>;
};

const memCache =
  globalTemplateHost.__fplTemplateCache ??
  (globalTemplateHost.__fplTemplateCache = new Map<string, TemplateSnapshot>());
const inFlight =
  globalTemplateHost.__fplTemplateInFlight ??
  (globalTemplateHost.__fplTemplateInFlight = new Map<string, Promise<TemplateSnapshot>>());

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getTmpCacheFilePath(gw: number, tier: TemplateTier): string {
  return path.join(TMP_CACHE_DIR, `fpl-template-gw${gw}-${tier}.json`);
}

function getBundledSnapshotPath(gw: number, tier: TemplateTier): string {
  return path.join(SNAPSHOT_DIR, `gw${gw}-${tier}.json`);
}

function calcMarginOfError(sampleSize: number, exact: boolean): number {
  if (exact || sampleSize <= 0) return 0;
  return Math.round((0.98 / Math.sqrt(sampleSize)) * 1000) / 10;
}

/**
 * Parses either a compact collector snapshot (`ownPct/capPct/tcPct/eoPct`)
 * or a full `TemplateSnapshot` payload.
 */
export function parseSnapshotFile(
  rawJson: string,
  expectedGw: number,
  expectedTier: TemplateTier,
  source: 'snapshot' | 'disk'
): TemplateSnapshot | null {
  try {
    const parsed = JSON.parse(rawJson) as CompactSnapshotFile;
    if (
      !parsed ||
      parsed.tier !== expectedTier ||
      parsed.gw !== expectedGw ||
      !parsed.players ||
      typeof parsed.players !== 'object'
    ) {
      return null;
    }

    const players: Record<number, TemplatePlayerStat> = {};
    for (const [idStr, entry] of Object.entries(parsed.players)) {
      const id = Number(idStr);
      if (!Number.isInteger(id) || !entry || typeof entry !== 'object') continue;
      if ('ownPct' in entry) {
        players[id] = {
          playerId: id,
          ownershipPct: entry.ownPct,
          captainPct: Math.round(((entry.capPct ?? 0) + (entry.tcPct ?? 0)) * 10) / 10,
          effectiveOwnershipPct: entry.eoPct,
        };
      } else {
        players[id] = {
          playerId: id,
          ownershipPct: entry.ownershipPct,
          captainPct: entry.captainPct,
          effectiveOwnershipPct: entry.effectiveOwnershipPct,
        };
      }
    }

    const exact = Boolean(parsed.exact);
    const sampleSize = parsed.sampleSize ?? 0;
    return {
      tier: expectedTier,
      gw: expectedGw,
      sampleSize,
      attempted: parsed.attempted ?? sampleSize,
      succeeded: sampleSize,
      rateLimited: 0,
      isSampled: !exact,
      exact,
      marginOfError:
        parsed.marginOfError !== undefined
          ? parsed.marginOfError
          : calcMarginOfError(sampleSize, exact),
      source,
      computedAt: parsed.computedAt ?? Date.now(),
      players,
    };
  } catch {
    return null;
  }
}

async function readBundledSnapshot(
  gw: number,
  tier: TemplateTier
): Promise<TemplateSnapshot | null> {
  try {
    const raw = await fs.readFile(getBundledSnapshotPath(gw, tier), 'utf8');
    return parseSnapshotFile(raw, gw, tier, 'snapshot');
  } catch {
    return null;
  }
}

async function readTmpDiskCache(
  gw: number,
  tier: TemplateTier
): Promise<TemplateSnapshot | null> {
  try {
    const raw = await fs.readFile(getTmpCacheFilePath(gw, tier), 'utf8');
    return parseSnapshotFile(raw, gw, tier, 'disk');
  } catch {
    return null;
  }
}

async function writeTmpDiskCache(snapshot: TemplateSnapshot): Promise<void> {
  try {
    await fs.mkdir(TMP_CACHE_DIR, { recursive: true });
    await fs.writeFile(
      getTmpCacheFilePath(snapshot.gw, snapshot.tier),
      JSON.stringify(snapshot),
      'utf8'
    );
  } catch {
    // Non-fatal fallback to in-memory cache only (e.g., read-only FS / EROFS)
  }
}

interface FetchResult<T> {
  data: T | null;
  rateLimited: boolean;
}

async function fetchWithRetry<T>(
  url: string,
  onRateLimit: () => void
): Promise<FetchResult<T>> {
  let rateLimited = false;
  const { baseUrl, isRelay, secret } = getFplRelayConfig();
  const isRelayTarget = isRelay && url.startsWith(baseUrl);
  const directUrl = isRelayTarget
    ? `${DIRECT_FPL_BASE_URL}${url.slice(baseUrl.length)}`
    : url;

  let activeUrl = url;
  let useRelaySecret = isRelayTarget && Boolean(secret);
  let fellBackToDirect = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        'User-Agent': attempt === 0 ? PRIMARY_USER_AGENT : FALLBACK_USER_AGENT,
        Accept: 'application/json',
        'Accept-Language': 'en-GB,en;q=0.9',
      };
      if (useRelaySecret && secret) {
        headers['x-proxy-secret'] = secret;
      }

      const res = await fetch(activeUrl, {
        headers,
        signal: controller.signal,
        cache: 'no-store',
      });
      if (
        isRelayTarget &&
        !fellBackToDirect &&
        attempt === 0 &&
        (res.status === 429 || res.status >= 500)
      ) {
        if (res.status === 429) {
          rateLimited = true;
          onRateLimit();
        }
        activeUrl = directUrl;
        useRelaySecret = false;
        fellBackToDirect = true;
        continue;
      }
      if (res.status === 403 || res.status === 429) {
        if (res.status === 429) {
          rateLimited = true;
          onRateLimit();
        }
        if (attempt === 0) {
          await sleep(350 + Math.floor(Math.random() * 200));
          continue;
        }
        return { data: null, rateLimited };
      }
      if (!res.ok) {
        return { data: null, rateLimited };
      }
      return { data: (await res.json()) as T, rateLimited };
    } catch {
      if (isRelayTarget && !fellBackToDirect && attempt === 0) {
        activeUrl = directUrl;
        useRelaySecret = false;
        fellBackToDirect = true;
        continue;
      }
      if (attempt === 0) {
        await sleep(300);
        continue;
      }
      return { data: null, rateLimited };
    } finally {
      clearTimeout(timer);
    }
  }
  return { data: null, rateLimited };
}

function buildStratifiedPages(maxPages: number, count: number): number[] {
  const actual = Math.min(maxPages, count);
  const pages = new Set<number>();
  for (let i = 0; i < actual; i++) {
    const page = Math.max(
      1,
      Math.min(maxPages, Math.floor((i * (maxPages - 1)) / Math.max(1, actual - 1)) + 1)
    );
    pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

interface LeagueStandingsResponse {
  standings?: {
    results?: Array<{ entry: number }>;
  };
}

/**
 * Aggregates raw FPL manager picks arrays into Ownership %, active Captaincy %,
 * and Active Effective Ownership (EO%) by summing `p.multiplier` across picks
 * (benched players with multiplier 0 contribute 0% to Active EO).
 */
export function aggregatePicksToTemplateStats(
  pickLists: Array<Array<{ element: number; is_captain: boolean; multiplier: number }> | null | undefined>
): { sampleSize: number; players: Record<number, TemplatePlayerStat> } {
  const ownedCounts = new Map<number, number>();
  const captainCounts = new Map<number, number>();
  const eoSums = new Map<number, number>();
  let sampleSize = 0;

  for (const picks of pickLists) {
    if (!picks || picks.length === 0) continue;
    sampleSize += 1;
    for (const p of picks) {
      ownedCounts.set(p.element, (ownedCounts.get(p.element) ?? 0) + 1);
      if (p.is_captain && p.multiplier >= 2) {
        captainCounts.set(p.element, (captainCounts.get(p.element) ?? 0) + 1);
      }
      eoSums.set(p.element, (eoSums.get(p.element) ?? 0) + Math.max(0, p.multiplier));
    }
  }

  const players: Record<number, TemplatePlayerStat> = {};
  if (sampleSize > 0) {
    for (const [id, owned] of ownedCounts.entries()) {
      const cap = captainCounts.get(id) ?? 0;
      const eoSum = eoSums.get(id) ?? 0;
      const ownershipPct = Math.round((owned / sampleSize) * 1000) / 10;
      const captainPct = Math.round((cap / sampleSize) * 1000) / 10;
      const eoPct = Math.round((eoSum / sampleSize) * 1000) / 10;
      if (owned > 0 || cap > 0 || eoSum > 0) {
        players[id] = {
          playerId: id,
          ownershipPct,
          captainPct,
          effectiveOwnershipPct: eoPct,
        };
      }
    }
  }
  return { sampleSize, players };
}

export async function getTemplateSnapshot(
  tier: TemplateTier,
  requestedGw?: number
): Promise<TemplateSnapshot> {
  const bootstrap = await getBootstrapData();
  const gw =
    requestedGw && requestedGw >= 1 && requestedGw <= 38
      ? requestedGw
      : bootstrap.currentGw;

  // Instant overall tier directly from bootstrap-static
  if (tier === 'overall') {
    const players: Record<number, TemplatePlayerStat> = {};
    for (const el of bootstrap.elements) {
      const own = Number.parseFloat(el.selected_by_percent) || 0;
      players[el.id] = {
        playerId: el.id,
        ownershipPct: Math.round(own * 10) / 10,
        captainPct: 0,
        effectiveOwnershipPct: Math.round(own * 10) / 10,
      };
    }
    return {
      tier: 'overall',
      gw,
      sampleSize: bootstrap.total_players ?? 0,
      attempted: 0,
      succeeded: 0,
      rateLimited: 0,
      isSampled: false,
      exact: true,
      marginOfError: 0,
      source: 'bootstrap',
      computedAt: Date.now(),
      players,
    };
  }

  const key = `${gw}:${tier}`;
  // 1. In-memory cache
  const memHit = memCache.get(key);
  if (memHit) {
    return { ...memHit, source: 'memory' };
  }

  // 2. Bundled exact/high-confidence snapshot from GitHub Actions collector
  const bundledHit = await readBundledSnapshot(gw, tier);
  if (bundledHit) {
    memCache.set(key, bundledHit);
    return bundledHit;
  }

  // 3. Runtime disk cache in os.tmpdir()
  const diskHit = await readTmpDiskCache(gw, tier);
  if (diskHit) {
    memCache.set(key, diskHit);
    return diskHit;
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  // 4. Live stratified sampling fallback (150 for 1K, 200 for 10K/100K)
  const job = (async (): Promise<TemplateSnapshot> => {
    const startClock = performance.now();
    const cfg = TIER_CONFIGS[tier];
    const pages = buildStratifiedPages(cfg.maxPages, cfg.pageSampleCount);
    let rateLimitedCount = 0;

    const entryIds: number[] = [];
    const seenIds = new Set<number>();
    const pageBatchSize = 4;

    const { baseUrl } = getFplRelayConfig();

    for (let i = 0; i < pages.length; i += pageBatchSize) {
      const batch = pages.slice(i, i + pageBatchSize);
      const batchResults = await Promise.all(
        batch.map((page) =>
          fetchWithRetry<LeagueStandingsResponse>(
            `${baseUrl}/leagues-classic/314/standings/?page_standings=${page}`,
            () => {
              rateLimitedCount += 1;
            }
          )
        )
      );

      for (const r of batchResults) {
        const rows = r.data?.standings?.results ?? [];
        if (rows.length === 0) continue;
        const step = Math.max(1, Math.floor(rows.length / cfg.entriesPerPage));
        let taken = 0;
        for (let k = 0; k < rows.length && taken < cfg.entriesPerPage; k += step) {
          const entryId = rows[k]?.entry;
          if (entryId && !seenIds.has(entryId)) {
            seenIds.add(entryId);
            entryIds.push(entryId);
            taken += 1;
          }
        }
      }

      if (i + pageBatchSize < pages.length) {
        await sleep(180);
      }
    }

    const attempted = entryIds.length;
    const pickResults = await mapWithConcurrency(
      entryIds,
      MAX_CONCURRENCY,
      (entryId) =>
        fetchWithRetry<FplPicksResponse>(
          `${baseUrl}/entry/${entryId}/event/${gw}/picks/`,
          () => {
            rateLimitedCount += 1;
          }
        )
    );

    const { sampleSize: succeeded, players } = aggregatePicksToTemplateStats(
      pickResults.map((r) => r.data?.picks)
    );

    const timeMs = Math.round(performance.now() - startClock);
    console.log(
      `[template] tier=${tier} gw=${gw} attempted=${attempted} succeeded=${succeeded} rateLimited=${rateLimitedCount} timeMs=${timeMs} source=live`
    );

    if (succeeded < MIN_VALID_SAMPLE) {
      throw new FplUpstreamError(
        503,
        `Template sampling throttled (only ${succeeded}/${MIN_VALID_SAMPLE} managers retrieved). Please try again shortly.`
      );
    }

    const snapshot: TemplateSnapshot = {
      tier,
      gw,
      sampleSize: succeeded,
      attempted,
      succeeded,
      rateLimited: rateLimitedCount,
      isSampled: true,
      exact: false,
      marginOfError: calcMarginOfError(succeeded, false),
      source: 'live',
      computedAt: Date.now(),
      players,
    };

    memCache.set(key, snapshot);
    await writeTmpDiskCache(snapshot);
    return snapshot;
  })();

  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}
