#!/usr/bin/env node
/**
 * FPL Horizon — Exact Top 1K & Top 10K + High-Confidence Top 100K Collector.
 * Pure Node.js 20+ (native fetch, zero external dependencies).
 *
 * Usage:
 *   node scripts/collect-template.mjs
 *   node scripts/collect-template.mjs --gw=16 --maxRank=10000
 *   node scripts/collect-template.mjs --limit=40 --skip100k
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizonCollector/3.1';
const CONCURRENCY = 10;
const REQUEST_TIMEOUT_MS = 10_000;
const SNAPSHOT_DIR = path.join(process.cwd(), 'data', 'snapshots');

function parseArgs(argv) {
  const opts = {
    gw: null,
    maxRank: 10000,
    limit: null,
    skip100k: false,
  };
  for (const arg of argv) {
    if (arg.startsWith('--gw=')) {
      const n = Number(arg.slice(5));
      if (Number.isInteger(n) && n >= 1 && n <= 38) opts.gw = n;
    } else if (arg.startsWith('--maxRank=')) {
      const n = Number(arg.slice(10));
      if (Number.isInteger(n) && n >= 50) opts.maxRank = n;
    } else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice(8));
      if (Number.isInteger(n) && n >= 1) opts.limit = n;
    } else if (arg === '--skip100k') {
      opts.skip100k = true;
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJsonWithBackoff(url, stats, maxAttempts = 4) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        stats.rateLimited += 1;
        if (attempt < maxAttempts - 1) {
          const delay = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
          await sleep(delay);
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      if (attempt < maxAttempts - 1) {
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

function aggregateSnapshot({ gw, tier, exact, attempted, records }) {
  const ownedCounts = new Map();
  const capCounts = new Map();
  const tcCounts = new Map();
  const eoSums = new Map();
  let sampleSize = 0;

  for (const picks of records) {
    if (!picks || picks.length === 0) continue;
    sampleSize += 1;
    for (const p of picks) {
      const id = p.element;
      const mult = Math.max(0, p.multiplier ?? 0);
      ownedCounts.set(id, (ownedCounts.get(id) ?? 0) + 1);
      eoSums.set(id, (eoSums.get(id) ?? 0) + mult);
      if (p.is_captain && mult >= 2) {
        if (mult >= 3) {
          tcCounts.set(id, (tcCounts.get(id) ?? 0) + 1);
        } else {
          capCounts.set(id, (capCounts.get(id) ?? 0) + 1);
        }
      }
    }
  }

  const players = {};
  if (sampleSize > 0) {
    for (const [id, owned] of ownedCounts.entries()) {
      const cap = capCounts.get(id) ?? 0;
      const tc = tcCounts.get(id) ?? 0;
      const eoSum = eoSums.get(id) ?? 0;
      const ownPct = Math.round((owned / sampleSize) * 1000) / 10;
      const capPct = Math.round((cap / sampleSize) * 1000) / 10;
      const tcPct = Math.round((tc / sampleSize) * 1000) / 10;
      const eoPct = Math.round((eoSum / sampleSize) * 1000) / 10;
      if (ownPct > 0 || eoPct > 0) {
        players[id] = { ownPct, capPct, tcPct, eoPct };
      }
    }
  }

  const marginOfError =
    exact || sampleSize === 0
      ? 0
      : Math.round((0.98 / Math.sqrt(sampleSize)) * 1000) / 10;

  return {
    gw,
    tier,
    exact,
    sampleSize,
    attempted,
    marginOfError,
    computedAt: Date.now(),
    players,
  };
}

function buildStratifiedPages(maxPages, count) {
  const actual = Math.min(maxPages, count);
  const pages = new Set();
  for (let i = 0; i < actual; i++) {
    const page = Math.max(
      1,
      Math.min(maxPages, Math.floor((i * (maxPages - 1)) / Math.max(1, actual - 1)) + 1)
    );
    pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}

async function writeSnapshot(snapshot) {
  await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
  const filePath = path.join(SNAPSHOT_DIR, `gw${snapshot.gw}-${snapshot.tier}.json`);
  const json = JSON.stringify(snapshot);
  await fs.writeFile(filePath, json, 'utf8');
  console.log(
    `[collect] wrote ${path.relative(process.cwd(), filePath)} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB, sample=${snapshot.sampleSize}/${snapshot.attempted}, exact=${snapshot.exact}, moe=±${snapshot.marginOfError}%)`
  );
}

async function main() {
  const t0 = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const stats = { rateLimited: 0 };

  const bootstrap = await fetchJsonWithBackoff(`${FPL_BASE_URL}/bootstrap-static/`, stats);
  if (!bootstrap || !Array.isArray(bootstrap.events)) {
    throw new Error('Failed to fetch bootstrap-static from FPL API.');
  }

  const currentEvent =
    bootstrap.events.find((e) => e.is_current) ??
    bootstrap.events.find((e) => e.is_previous) ??
    bootstrap.events[0];
  const gw = opts.gw ?? currentEvent.id;

  const targetCount = opts.limit ? Math.min(opts.limit, opts.maxRank) : opts.maxRank;
  const pageCount = Math.ceil(targetCount / 50);
  console.log(
    `[collect] starting GW${gw} | target=${targetCount} managers (${pageCount} pages) | skip100k=${opts.skip100k}`
  );

  // 1. Collect Top 10K standings pages (1..pageCount)
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);
  const pageRows = await mapWithConcurrency(pages, 4, async (page) => {
    const data = await fetchJsonWithBackoff(
      `${FPL_BASE_URL}/leagues-classic/314/standings/?page_standings=${page}`,
      stats
    );
    return (data?.standings?.results ?? []).map((r) => ({
      entry: r.entry,
      rank: r.rank ?? (page - 1) * 50 + 1,
    }));
  });

  const orderedEntries = [];
  const seen = new Set();
  for (const rows of pageRows) {
    for (const row of rows) {
      if (row.entry && !seen.has(row.entry)) {
        seen.add(row.entry);
        orderedEntries.push(row);
        if (orderedEntries.length >= targetCount) break;
      }
    }
    if (orderedEntries.length >= targetCount) break;
  }

  // 2. Single-pass fetch of picks for Top 10K (also slices Top 1K with zero extra requests)
  const picksByIdx = await mapWithConcurrency(
    orderedEntries,
    CONCURRENCY,
    async (item) => {
      const data = await fetchJsonWithBackoff(
        `${FPL_BASE_URL}/entry/${item.entry}/event/${gw}/picks/`,
        stats
      );
      return data?.picks ?? null;
    }
  );

  const isFullRun = !opts.limit && opts.maxRank >= 10000;
  const top10kSnapshot = aggregateSnapshot({
    gw,
    tier: '10k',
    exact: isFullRun,
    attempted: orderedEntries.length,
    records: picksByIdx,
  });
  await writeSnapshot(top10kSnapshot);

  // Slice Top 1K directly from ranks 1..1000 of the same run
  const top1kSliceCount = Math.min(1000, orderedEntries.length);
  const top1kSnapshot = aggregateSnapshot({
    gw,
    tier: '1k',
    exact: !opts.limit && top1kSliceCount >= 1000,
    attempted: top1kSliceCount,
    records: picksByIdx.slice(0, top1kSliceCount),
  });
  await writeSnapshot(top1kSnapshot);

  // 3. Stratified Top 100K sample (2,000 managers across pages 1..2000)
  if (!opts.skip100k) {
    const pages100k = buildStratifiedPages(2000, 200);
    const entry100k = [];
    const seen100k = new Set();
    const rows100k = await mapWithConcurrency(pages100k, 4, async (page) => {
      const data = await fetchJsonWithBackoff(
        `${FPL_BASE_URL}/leagues-classic/314/standings/?page_standings=${page}`,
        stats
      );
      return data?.standings?.results ?? [];
    });

    for (const rows of rows100k) {
      if (rows.length === 0) continue;
      const step = Math.max(1, Math.floor(rows.length / 10));
      let taken = 0;
      for (let k = 0; k < rows.length && taken < 10; k += step) {
        const entryId = rows[k]?.entry;
        if (entryId && !seen100k.has(entryId)) {
          seen100k.add(entryId);
          entry100k.push(entryId);
          taken += 1;
        }
      }
    }

    const picks100k = await mapWithConcurrency(entry100k, CONCURRENCY, async (entryId) => {
      const data = await fetchJsonWithBackoff(
        `${FPL_BASE_URL}/entry/${entryId}/event/${gw}/picks/`,
        stats
      );
      return data?.picks ?? null;
    });

    const snap100k = aggregateSnapshot({
      gw,
      tier: '100k',
      exact: false,
      attempted: entry100k.length,
      records: picks100k,
    });
    await writeSnapshot(snap100k);
  }

  const timeMs = Math.round(performance.now() - t0);
  console.log(
    `[collect] completed GW${gw} | rateLimited=${stats.rateLimited} | timeMs=${timeMs}`
  );
}

main().catch((err) => {
  console.error('[collect] fatal:', err);
  process.exit(1);
});
