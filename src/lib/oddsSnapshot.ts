import fs from 'node:fs/promises';
import path from 'node:path';
import type { FixtureMarketOdds } from '@/types/fpl';

const BUNDLED_ODDS_PATH = path.join(process.cwd(), 'data', 'odds', 'latest.json');
const MAX_ODDS_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MEM_TTL_MS = 10 * 60 * 1000;

interface OddsSnapshotFile {
  updatedAt: number;
  season?: string;
  fixtures: Record<string, FixtureMarketOdds>;
}

const globalOddsHost = globalThis as typeof globalThis & {
  __fplOddsSnapshotCache?: {
    data: Record<number, FixtureMarketOdds>;
    expiresAt: number;
  };
};

/**
 * Loads bundled zero-DB weekly odds snapshot from `data/odds/latest.json`.
 * Never makes external API calls and requires zero Vercel env vars.
 * Returns `{}` gracefully if the snapshot is missing, empty, or stale.
 */
export async function getOddsSnapshot(): Promise<Record<number, FixtureMarketOdds>> {
  const now = Date.now();
  const cached = globalOddsHost.__fplOddsSnapshotCache;
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  try {
    const raw = await fs.readFile(BUNDLED_ODDS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as OddsSnapshotFile;
    if (
      !parsed ||
      typeof parsed.updatedAt !== 'number' ||
      parsed.updatedAt <= 0 ||
      now - parsed.updatedAt > MAX_ODDS_AGE_MS ||
      !parsed.fixtures ||
      typeof parsed.fixtures !== 'object'
    ) {
      globalOddsHost.__fplOddsSnapshotCache = {
        data: {},
        expiresAt: now + MEM_TTL_MS,
      };
      return {};
    }

    const out: Record<number, FixtureMarketOdds> = {};
    for (const [idStr, odds] of Object.entries(parsed.fixtures)) {
      const id = Number(idStr);
      if (
        Number.isInteger(id) &&
        odds &&
        typeof odds.homeLambda === 'number' &&
        typeof odds.awayLambda === 'number'
      ) {
        out[id] = odds;
      }
    }

    globalOddsHost.__fplOddsSnapshotCache = {
      data: out,
      expiresAt: now + MEM_TTL_MS,
    };
    return out;
  } catch {
    globalOddsHost.__fplOddsSnapshotCache = {
      data: {},
      expiresAt: now + MEM_TTL_MS,
    };
    return {};
  }
}
