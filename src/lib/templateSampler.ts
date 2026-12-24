import fs from 'node:fs/promises';
import path from 'node:path';
import { FplUpstreamError, getBootstrapData } from '@/lib/fplProxy';
import type {
  FplPicksResponse,
  TemplatePlayerStat,
  TemplateSnapshot,
  TemplateTier,
} from '@/types/fpl';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizon/2.0';

const CACHE_DIR = process.env.VERCEL
  ? path.join('/tmp', 'fpl-horizon-cache')
  : path.join(process.cwd(), '.cache');
const MAX_CONCURRENCY = 6;
const MIN_VALID_SAMPLE = 50;
const REQUEST_TIMEOUT_MS = 8000;

interface TierConfig {
  maxPages: number;
  pageSampleCount: number;
  entriesPerPage: number;
}

const TIER_CONFIGS: Record<Exclude<TemplateTier, 'overall'>, TierConfig> = {
  '1k': { maxPages: 20, pageSampleCount: 16, entriesPerPage: 8 }, // ~128 managers
  '10k': { maxPages: 200, pageSampleCount: 20, entriesPerPage: 7 }, // ~140 managers
  '100k': { maxPages: 2000, pageSampleCount: 20, entriesPerPage: 7 }, // ~140 managers
};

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

function getCacheFilePath(gw: number, tier: TemplateTier): string {
  return path.join(CACHE_DIR, `fpl-template-gw${gw}-${tier}.json`);
}

async function readDiskCache(gw: number, tier: TemplateTier): Promise<TemplateSnapshot | null> {
  try {
    const raw = await fs.readFile(getCacheFilePath(gw, tier), 'utf8');
    const parsed = JSON.parse(raw) as TemplateSnapshot;
    if (parsed && parsed.tier === tier && parsed.gw === gw && parsed.players) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeDiskCache(snapshot: TemplateSnapshot): Promise<void> {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(
      getCacheFilePath(snapshot.gw, snapshot.tier),
      JSON.stringify(snapshot),
      'utf8'
    );
  } catch {
    // non-fatal disk cache write error (e.g., read-only FS)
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
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (res.status === 429) {
        rateLimited = true;
        onRateLimit();
        if (attempt === 0) {
          await sleep(650 + Math.floor(Math.random() * 250));
          continue;
        }
        return { data: null, rateLimited };
      }
      if (!res.ok) {
        return { data: null, rateLimited };
      }
      return { data: (await res.json()) as T, rateLimited };
    } catch {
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
      computedAt: Date.now(),
      players,
    };
  }

  const key = `${gw}:${tier}`;
  const memHit = memCache.get(key);
  if (memHit) {
    return memHit;
  }

  const diskHit = await readDiskCache(gw, tier);
  if (diskHit) {
    memCache.set(key, diskHit);
    return diskHit;
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  const job = (async (): Promise<TemplateSnapshot> => {
    const startClock = performance.now();
    const cfg = TIER_CONFIGS[tier];
    const pages = buildStratifiedPages(cfg.maxPages, cfg.pageSampleCount);
    let rateLimitedCount = 0;

    // Fetch league pages in staggered batches of 4 to avoid burst 429s
    const entryIds: number[] = [];
    const seenIds = new Set<number>();
    const pageBatchSize = 4;

    for (let i = 0; i < pages.length; i += pageBatchSize) {
      const batch = pages.slice(i, i + pageBatchSize);
      const batchResults = await Promise.all(
        batch.map((page) =>
          fetchWithRetry<LeagueStandingsResponse>(
            `${FPL_BASE_URL}/leagues-classic/314/standings/?page_standings=${page}`,
            () => {
              rateLimitedCount += 1;
            }
          )
        )
      );

      for (const r of batchResults) {
        const rows = r.data?.standings?.results ?? [];
        if (rows.length === 0) continue;
        // Take evenly spaced entries from each 50-row page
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

    // Bounded concurrency fetch of picks for each sampled manager
    const pickResults = await mapWithConcurrency(
      entryIds,
      MAX_CONCURRENCY,
      (entryId) =>
        fetchWithRetry<FplPicksResponse>(
          `${FPL_BASE_URL}/entry/${entryId}/event/${gw}/picks/`,
          () => {
            rateLimitedCount += 1;
          }
        )
    );

    const ownedCounts = new Map<number, number>();
    const captainCounts = new Map<number, number>();
    const tcCounts = new Map<number, number>();
    let succeeded = 0;

    for (const res of pickResults) {
      const picks = res.data?.picks;
      if (!picks || picks.length === 0) continue;
      succeeded += 1;
      for (const p of picks) {
        ownedCounts.set(p.element, (ownedCounts.get(p.element) ?? 0) + 1);
        if (p.is_captain) {
          if (p.multiplier >= 3) {
            tcCounts.set(p.element, (tcCounts.get(p.element) ?? 0) + 1);
          } else {
            captainCounts.set(p.element, (captainCounts.get(p.element) ?? 0) + 1);
          }
        }
      }
    }

    const timeMs = Math.round(performance.now() - startClock);
    console.log(
      `[template] tier=${tier} gw=${gw} attempted=${attempted} succeeded=${succeeded} rateLimited=${rateLimitedCount} timeMs=${timeMs}`
    );

    if (succeeded < MIN_VALID_SAMPLE) {
      throw new FplUpstreamError(
        503,
        `Template sampling throttled (only ${succeeded}/${MIN_VALID_SAMPLE} managers retrieved). Please try again shortly.`
      );
    }

    const players: Record<number, TemplatePlayerStat> = {};
    for (const el of bootstrap.elements) {
      const owned = ownedCounts.get(el.id) ?? 0;
      const cap = captainCounts.get(el.id) ?? 0;
      const tc = tcCounts.get(el.id) ?? 0;
      const ownershipPct = Math.round((owned / succeeded) * 1000) / 10;
      const captainPct = Math.round(((cap + tc) / succeeded) * 1000) / 10;
      const eoPct =
        Math.round(((owned + cap + 2 * tc) / succeeded) * 1000) / 10;
      if (owned > 0 || cap > 0 || tc > 0) {
        players[el.id] = {
          playerId: el.id,
          ownershipPct,
          captainPct,
          effectiveOwnershipPct: eoPct,
        };
      }
    }

    const snapshot: TemplateSnapshot = {
      tier,
      gw,
      sampleSize: succeeded,
      attempted,
      succeeded,
      rateLimited: rateLimitedCount,
      isSampled: true,
      computedAt: Date.now(),
      players,
    };

    memCache.set(key, snapshot);
    await writeDiskCache(snapshot);
    return snapshot;
  })();

  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}
