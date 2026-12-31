import fs from 'node:fs/promises';
import path from 'node:path';
import { unstable_cache } from 'next/cache';
import { buildBaselineState } from '@/engine/reconstruct';
import { getRecentFormSnapshot } from '@/lib/formSnapshot';
import { getOddsSnapshot } from '@/lib/oddsSnapshot';
import type {
  ClassicLeagueStandingsPayload,
  FplBootstrapPayload,
  FplElement,
  FplElementType,
  FplEntryHistory,
  FplEntryInfo,
  FplEvent,
  FplFixture,
  FplFixturesPayload,
  FplPicksResponse,
  FplTeam,
  FplTransferRecord,
  HydratedManagerPayload,
  LiveElementStats,
  LiveGwPayload,
  PositionId,
  PlayerStatus,
  ChipName,
  RivalSnapshotPayload,
} from '@/types/fpl';

export const DIRECT_FPL_BASE_URL = 'https://fantasy.premierleague.com/api';

export function getFplRelayConfig(): {
  baseUrl: string;
  isRelay: boolean;
  secret: string | undefined;
} {
  const rawBase = process.env.FPL_PROXY_BASE_URL?.trim().replace(/\/+$/, '');
  const baseUrl = rawBase || DIRECT_FPL_BASE_URL;
  const isRelay = baseUrl !== DIRECT_FPL_BASE_URL;
  const secret = isRelay
    ? process.env.FPL_PROXY_SECRET?.trim() || undefined
    : undefined;
  return { baseUrl, isRelay, secret };
}
const REQUEST_TIMEOUT_MS = 10_000;
const BOOTSTRAP_TIMEOUT_MS = 12_000;
const PRIMARY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FALLBACK_USER_AGENT = 'FPLHorizon/2.0';
const RETRY_DELAY_MS = 350;

const BUNDLED_BOOTSTRAP_PATH = path.join(process.cwd(), 'data', 'fpl', 'bootstrap.json');
const BUNDLED_FIXTURES_PATH = path.join(process.cwd(), 'data', 'fpl', 'fixtures.json');

export const BOOTSTRAP_TTL_MS = 10 * 60 * 1000;
export const FIXTURES_TTL_MS = 15 * 60 * 1000;
export const ENTRY_TTL_MS = 2 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const globalCacheHost = globalThis as typeof globalThis & {
  __fplHorizonCache?: Map<string, CacheEntry<unknown>>;
  __fplHorizonInFlight?: Map<string, Promise<unknown>>;
};

const cacheStore =
  globalCacheHost.__fplHorizonCache ??
  (globalCacheHost.__fplHorizonCache = new Map<string, CacheEntry<unknown>>());

const inFlightStore =
  globalCacheHost.__fplHorizonInFlight ??
  (globalCacheHost.__fplHorizonInFlight = new Map<string, Promise<unknown>>());

export class FplUpstreamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'FplUpstreamError';
    this.status = status;
  }
}

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new FplUpstreamError(400, `Invalid ${label}. Must be a positive integer.`);
  }
}

// Strict allowlist of official FPL API endpoints
function buildAllowedUrl(
  target:
    | { kind: 'bootstrap' }
    | { kind: 'fixtures' }
    | { kind: 'entry'; entryId: number }
    | { kind: 'history'; entryId: number }
    | { kind: 'transfers'; entryId: number }
    | { kind: 'picks'; entryId: number; gw: number }
    | { kind: 'live'; gw: number }
    | { kind: 'league'; leagueId: number; page: number }
): string {
  const { baseUrl } = getFplRelayConfig();
  switch (target.kind) {
    case 'bootstrap':
      return `${baseUrl}/bootstrap-static/`;
    case 'fixtures':
      return `${baseUrl}/fixtures/`;
    case 'live':
      assertPositiveInt(target.gw, 'Gameweek');
      if (target.gw > 38) {
        throw new FplUpstreamError(400, 'Invalid Gameweek (must be 1–38).');
      }
      return `${baseUrl}/event/${target.gw}/live/`;
    case 'league':
      assertPositiveInt(target.leagueId, 'League ID');
      assertPositiveInt(target.page, 'Page');
      if (target.page > 10) {
        throw new FplUpstreamError(400, 'Invalid page (must be 1–10).');
      }
      return `${baseUrl}/leagues-classic/${target.leagueId}/standings/?page_standings=${target.page}`;
    case 'entry':
      assertPositiveInt(target.entryId, 'Team ID');
      return `${baseUrl}/entry/${target.entryId}/`;
    case 'history':
      assertPositiveInt(target.entryId, 'Team ID');
      return `${baseUrl}/entry/${target.entryId}/history/`;
    case 'transfers':
      assertPositiveInt(target.entryId, 'Team ID');
      return `${baseUrl}/entry/${target.entryId}/transfers/`;
    case 'picks':
      assertPositiveInt(target.entryId, 'Team ID');
      assertPositiveInt(target.gw, 'Gameweek');
      if (target.gw > 38) {
        throw new FplUpstreamError(400, 'Invalid Gameweek (must be 1–38).');
      }
      return `${baseUrl}/entry/${target.entryId}/event/${target.gw}/picks/`;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  staggerMs = 60
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) return [];
  const results = new Array<PromiseSettledResult<R>>(items.length);
  const workerCount = Math.max(1, Math.min(limit, items.length));
  let nextIdx = 0;

  async function worker(workerIndex: number): Promise<void> {
    if (staggerMs > 0 && workerIndex > 0) {
      await sleep(workerIndex * staggerMs);
    }
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) return;
      try {
        const value = await fn(items[idx]);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
      if (staggerMs > 0 && nextIdx < items.length) {
        await sleep(staggerMs);
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, (_, i) => worker(i)));
  return results;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options?: { revalidateSeconds?: number; timeoutMs?: number }
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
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
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const userAgent = attempt === 0 ? PRIMARY_USER_AGENT : FALLBACK_USER_AGENT;

    try {
      const headers: Record<string, string> = {
        'User-Agent': userAgent,
        Accept: 'application/json',
        'Accept-Language': 'en-GB,en;q=0.9',
      };
      if (useRelaySecret && secret) {
        headers['x-proxy-secret'] = secret;
      }

      const fetchInit: RequestInit & { next?: { revalidate: number } } = {
        headers,
        signal: controller.signal,
      };
      if (options?.revalidateSeconds !== undefined) {
        fetchInit.next = { revalidate: options.revalidateSeconds };
      } else {
        fetchInit.cache = 'no-store';
      }

      const res = await fetch(activeUrl, fetchInit);

      // Graceful relay quota / outage fallback: retry once directly against official FPL API
      if (
        isRelayTarget &&
        !fellBackToDirect &&
        attempt === 0 &&
        (res.status === 429 || res.status >= 500)
      ) {
        activeUrl = directUrl;
        useRelaySecret = false;
        fellBackToDirect = true;
        continue;
      }

      if ((res.status === 403 || res.status === 429) && attempt === 0) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      if (res.status === 403) {
        throw new FplUpstreamError(
          502,
          'FPL API temporarily blocked the server request (HTTP 403). Please try again shortly.'
        );
      }
      if (res.status === 404) {
        throw new FplUpstreamError(404, 'Resource not found on FPL API.');
      }
      if (res.status === 503) {
        throw new FplUpstreamError(
          503,
          'The FPL game is currently updating. Please try again shortly.'
        );
      }
      if (!res.ok) {
        throw new FplUpstreamError(
          res.status >= 500 ? 502 : res.status,
          `Upstream FPL API error (HTTP ${res.status}).`
        );
      }

      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof FplUpstreamError) throw err;
      // Network/timeout failure on relay -> retry once directly against official FPL API
      if (isRelayTarget && !fellBackToDirect && attempt === 0) {
        activeUrl = directUrl;
        useRelaySecret = false;
        fellBackToDirect = true;
        continue;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new FplUpstreamError(
          504,
          'Timed out waiting for the official FPL API.'
        );
      }
      throw new FplUpstreamError(
        502,
        'Unable to reach the official FPL API. Please check connectivity and try again.'
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new FplUpstreamError(
    502,
    'FPL API temporarily blocked the server request (HTTP 403). Please try again shortly.'
  );
}

async function getCached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const hit = cacheStore.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  const existing = inFlightStore.get(key);
  if (existing) {
    return (await existing) as T;
  }

  const promise = loader()
    .then((data) => {
      cacheStore.set(key, { data, expiresAt: Date.now() + ttlMs });
      return data;
    })
    .catch((err) => {
      // Stale-while-error: preserve and serve last known good in-memory value
      if (hit) {
        console.warn(`[fplProxy] serving stale in-memory cache for "${key}"`);
        return hit.data as T;
      }
      throw err;
    })
    .finally(() => {
      inFlightStore.delete(key);
    });

  inFlightStore.set(key, promise);
  return promise;
}

async function readBundledBootstrapSnapshot(): Promise<FplBootstrapPayload | null> {
  try {
    const raw = await fs.readFile(BUNDLED_BOOTSTRAP_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FplBootstrapPayload>;
    if (
      !parsed ||
      !Array.isArray(parsed.elements) ||
      !Array.isArray(parsed.teams) ||
      !Array.isArray(parsed.events) ||
      parsed.elements.length === 0
    ) {
      return null;
    }
    return parsed as FplBootstrapPayload;
  } catch {
    return null;
  }
}

async function readBundledFixturesSnapshot(): Promise<FplFixturesPayload | null> {
  try {
    const raw = await fs.readFile(BUNDLED_FIXTURES_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FplFixturesPayload>;
    if (!parsed || !Array.isArray(parsed.fixtures) || parsed.fixtures.length === 0) {
      return null;
    }
    return parsed as FplFixturesPayload;
  } catch {
    return null;
  }
}

interface RawBootstrap {
  elements: Array<Record<string, unknown>>;
  teams: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
  element_types: Array<Record<string, unknown>>;
  total_players?: number;
}

function slimBootstrap(raw: RawBootstrap): FplBootstrapPayload {
  const events: FplEvent[] = (raw.events ?? []).map((e) => ({
    id: Number(e.id),
    name: String(e.name ?? ''),
    deadline_time: String(e.deadline_time ?? ''),
    deadline_time_epoch: Number(e.deadline_time_epoch ?? 0),
    finished: Boolean(e.finished),
    data_checked: Boolean(e.data_checked),
    is_previous: Boolean(e.is_previous),
    is_current: Boolean(e.is_current),
    is_next: Boolean(e.is_next),
    average_entry_score: Number(e.average_entry_score ?? 0),
    highest_score:
      e.highest_score === null || e.highest_score === undefined
        ? null
        : Number(e.highest_score),
  }));

  const currentEvent =
    events.find((e) => e.is_current) ??
    [...events].reverse().find((e) => e.finished) ??
    events[0];
  const currentGw = currentEvent?.id ?? 1;
  const nextEvent =
    events.find((e) => e.is_next) ??
    events.find((e) => e.id === currentGw + 1) ??
    events[events.length - 1];
  const nextGw = Math.min(38, nextEvent?.id ?? Math.min(38, currentGw + 1));

  const teams: FplTeam[] = (raw.teams ?? []).map((t) => ({
    id: Number(t.id),
    code: Number(t.code ?? 0),
    name: String(t.name ?? ''),
    short_name: String(t.short_name ?? ''),
    strength:
      t.strength === null || t.strength === undefined ? null : Number(t.strength),
    strength_overall_home: Number(t.strength_overall_home ?? 0),
    strength_overall_away: Number(t.strength_overall_away ?? 0),
    strength_attack_home: Number(t.strength_attack_home ?? 0),
    strength_attack_away: Number(t.strength_attack_away ?? 0),
    strength_defence_home: Number(t.strength_defence_home ?? 0),
    strength_defence_away: Number(t.strength_defence_away ?? 0),
    position: Number(t.position ?? 0),
  }));

  const element_types: FplElementType[] = (raw.element_types ?? []).map((et) => ({
    id: Number(et.id) as PositionId,
    plural_name: String(et.plural_name ?? ''),
    plural_name_short: String(et.plural_name_short ?? 'MID') as FplElementType['plural_name_short'],
    singular_name: String(et.singular_name ?? ''),
    singular_name_short: String(et.singular_name_short ?? 'MID') as FplElementType['singular_name_short'],
    squad_select: Number(et.squad_select ?? 0),
    squad_min_play: Number(et.squad_min_play ?? 0),
    squad_max_play: Number(et.squad_max_play ?? 0),
  }));

  const elements: FplElement[] = (raw.elements ?? []).map((el) => ({
    id: Number(el.id),
    code: Number(el.code ?? 0),
    web_name: String(el.web_name ?? ''),
    first_name: String(el.first_name ?? ''),
    second_name: String(el.second_name ?? ''),
    team: Number(el.team),
    team_code: Number(el.team_code ?? 0),
    element_type: Number(el.element_type) as PositionId,
    now_cost: Number(el.now_cost ?? 0),
    cost_change_start: Number(el.cost_change_start ?? 0),
    cost_change_event: Number(el.cost_change_event ?? 0),
    total_points: Number(el.total_points ?? 0),
    event_points: Number(el.event_points ?? 0),
    points_per_game: String(el.points_per_game ?? '0.0'),
    form: String(el.form ?? '0.0'),
    ep_next: el.ep_next === null || el.ep_next === undefined ? null : String(el.ep_next),
    ep_this: el.ep_this === null || el.ep_this === undefined ? null : String(el.ep_this),
    selected_by_percent: String(el.selected_by_percent ?? '0.0'),
    expected_goals: String(el.expected_goals ?? '0.00'),
    expected_assists: String(el.expected_assists ?? '0.00'),
    expected_goal_involvements: String(el.expected_goal_involvements ?? '0.00'),
    expected_goals_conceded: String(el.expected_goals_conceded ?? '0.00'),
    minutes: Number(el.minutes ?? 0),
    starts: Number(el.starts ?? 0),
    goals_scored: Number(el.goals_scored ?? 0),
    assists: Number(el.assists ?? 0),
    clean_sheets: Number(el.clean_sheets ?? 0),
    status: String(el.status ?? 'a') as PlayerStatus,
    news: String(el.news ?? ''),
    news_added:
      el.news_added === null || el.news_added === undefined
        ? null
        : String(el.news_added),
    chance_of_playing_next_round:
      el.chance_of_playing_next_round === null ||
      el.chance_of_playing_next_round === undefined
        ? null
        : Number(el.chance_of_playing_next_round),
    chance_of_playing_this_round:
      el.chance_of_playing_this_round === null ||
      el.chance_of_playing_this_round === undefined
        ? null
        : Number(el.chance_of_playing_this_round),
    transfers_in_event: Number(el.transfers_in_event ?? 0),
    transfers_out_event: Number(el.transfers_out_event ?? 0),
    transfers_in: Number(el.transfers_in ?? 0),
    transfers_out: Number(el.transfers_out ?? 0),
    expected_goals_per_90: Number(el.expected_goals_per_90 ?? 0),
    expected_assists_per_90: Number(el.expected_assists_per_90 ?? 0),
    expected_goal_involvements_per_90: Number(el.expected_goal_involvements_per_90 ?? 0),
    expected_goals_conceded_per_90: Number(el.expected_goals_conceded_per_90 ?? 0),
    bps: Number(el.bps ?? 0),
    defensive_contribution: Number(el.defensive_contribution ?? 0),
    defensive_contribution_per_90: Number(el.defensive_contribution_per_90 ?? 0),
    clearances_blocks_interceptions: Number(el.clearances_blocks_interceptions ?? 0),
    tackles: Number(el.tackles ?? 0),
    recoveries: Number(el.recoveries ?? 0),
    penalties_order:
      el.penalties_order === null || el.penalties_order === undefined
        ? null
        : Number(el.penalties_order),
    corners_and_indirect_freekicks_order:
      el.corners_and_indirect_freekicks_order === null ||
      el.corners_and_indirect_freekicks_order === undefined
        ? null
        : Number(el.corners_and_indirect_freekicks_order),
    direct_freekicks_order:
      el.direct_freekicks_order === null || el.direct_freekicks_order === undefined
        ? null
        : Number(el.direct_freekicks_order),
    starts_per_90: Number(el.starts_per_90 ?? 0),
    clean_sheets_per_90: Number(el.clean_sheets_per_90 ?? 0),
    saves_per_90: Number(el.saves_per_90 ?? 0),
    goals_conceded_per_90: Number(el.goals_conceded_per_90 ?? 0),
    yellow_cards: Number(el.yellow_cards ?? 0),
    red_cards: Number(el.red_cards ?? 0),
    can_select: el.can_select !== false,
    can_transact: el.can_transact !== false,
    removed: Boolean(el.removed),
  }));

  return {
    elements,
    teams,
    events,
    element_types,
    currentGw,
    nextGw,
    total_players: Number(raw.total_players ?? 0),
    totalPlayers: Number(raw.total_players ?? 0),
    fetchedAt: Date.now(),
  };
}

export function getLastFinishedGw(events: FplEvent[]): number {
  let last = 0;
  for (const e of events) {
    if (e.finished && e.id > last) {
      last = e.id;
    }
  }
  return last;
}

async function fetchAndSlimBootstrap(): Promise<FplBootstrapPayload> {
  // Raw bootstrap-static/ exceeds Next.js's 2MB fetch-cache limit (~2.47MB);
  // fetch with no-store and cache the slimmed ~882KB payload via unstable_cache instead.
  const raw = await fetchJsonWithTimeout<RawBootstrap>(
    buildAllowedUrl({ kind: 'bootstrap' }),
    { timeoutMs: BOOTSTRAP_TIMEOUT_MS }
  );
  return slimBootstrap(raw);
}

const getCachedSlimBootstrap = unstable_cache(
  fetchAndSlimBootstrap,
  ['fpl-slim-bootstrap-v2'],
  { revalidate: 600 }
);

async function loadSlimBootstrapShared(): Promise<FplBootstrapPayload> {
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return fetchAndSlimBootstrap();
  }
  try {
    return await getCachedSlimBootstrap();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('incrementalCache missing') ||
      msg.includes('static generation store missing')
    ) {
      return fetchAndSlimBootstrap();
    }
    throw err;
  }
}

export async function getBootstrapData(): Promise<FplBootstrapPayload> {
  return getCached('bootstrap', BOOTSTRAP_TTL_MS, async () => {
    let slim: FplBootstrapPayload;
    try {
      slim = await loadSlimBootstrapShared();
    } catch (err) {
      const stale = cacheStore.get('bootstrap');
      if (stale) {
        console.warn('[fplProxy] serving stale in-memory bootstrap cache');
        return stale.data as FplBootstrapPayload;
      }
      const fallback = await readBundledBootstrapSnapshot();
      if (!fallback) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(`[fplProxy] falling back to bundled bootstrap snapshot: ${reason}`);
      slim = fallback;
    }

    // Isolate fixtures/form attachment so enrichment errors never discard live bootstrap data
    const lastFinishedGw = getLastFinishedGw(slim.events);
    if (lastFinishedGw >= 1) {
      try {
        const fxPayload = await getFixturesData();
        const formMap = await getRecentFormSnapshot(
          lastFinishedGw,
          slim.elements,
          fxPayload.fixtures
        );
        if (Object.keys(formMap).length > 0) {
          slim = {
            ...slim,
            elements: slim.elements.map((el) => {
              const rf = formMap[el.id];
              return rf ? { ...el, recentForm: rf } : el;
            }),
          };
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        console.warn(`[fplProxy] skipping rolling form enrichment: ${reason}`);
      }
    }

    return slim;
  });
}

export async function getFixturesData(): Promise<FplFixturesPayload> {
  return getCached('fixtures', FIXTURES_TTL_MS, async () => {
    let fixtures: FplFixture[];
    let fetchedAt: number;
    try {
      const raw = await fetchJsonWithTimeout<Array<Record<string, unknown>>>(
        buildAllowedUrl({ kind: 'fixtures' }),
        { revalidateSeconds: 900 }
      );
      fixtures = raw.map((f) => ({
        id: Number(f.id),
        event: f.event === null || f.event === undefined ? null : Number(f.event),
        team_h: Number(f.team_h),
        team_a: Number(f.team_a),
        team_h_difficulty: Number(f.team_h_difficulty ?? 3),
        team_a_difficulty: Number(f.team_a_difficulty ?? 3),
        kickoff_time:
          f.kickoff_time === null || f.kickoff_time === undefined
            ? null
            : String(f.kickoff_time),
        finished: Boolean(f.finished),
        ...(f.started !== undefined ? { started: Boolean(f.started) } : {}),
        ...(f.finished_provisional !== undefined
          ? { finished_provisional: Boolean(f.finished_provisional) }
          : {}),
        ...(f.team_h_score !== undefined
          ? {
              team_h_score:
                f.team_h_score === null ? null : Number(f.team_h_score),
            }
          : {}),
        ...(f.team_a_score !== undefined
          ? {
              team_a_score:
                f.team_a_score === null ? null : Number(f.team_a_score),
            }
          : {}),
        ...(f.minutes !== undefined ? { minutes: Number(f.minutes ?? 0) } : {}),
      }));
      fetchedAt = Date.now();
    } catch (err) {
      const stale = cacheStore.get('fixtures');
      if (stale) {
        console.warn('[fplProxy] serving stale in-memory fixtures cache');
        return stale.data as FplFixturesPayload;
      }
      const fallback = await readBundledFixturesSnapshot();
      if (!fallback) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(`[fplProxy] falling back to bundled fixtures snapshot: ${reason}`);
      fixtures = fallback.fixtures;
      fetchedAt = fallback.fetchedAt ?? Date.now();
    }
    const oddsByFixtureId = await getOddsSnapshot();
    return { fixtures, oddsByFixtureId, fetchedAt };
  });
}

export async function getHydratedManager(
  entryId: number
): Promise<HydratedManagerPayload> {
  assertPositiveInt(entryId, 'Team ID');

  return getCached(`entry:${entryId}`, ENTRY_TTL_MS, async () => {
    // Resolves immediately from 10-min cache once bootstrap has loaded
    const bootstrap = await getBootstrapData();

    const [entry, rawHistory, transfers, picksResponse] = await Promise.all([
      fetchJsonWithTimeout<FplEntryInfo>(
        buildAllowedUrl({ kind: 'entry', entryId })
      ),
      fetchJsonWithTimeout<{
        current?: FplEntryHistory['current'];
        chips?: Array<{ name: string; event: number; time: string }>;
      }>(buildAllowedUrl({ kind: 'history', entryId })),
      fetchJsonWithTimeout<FplTransferRecord[]>(
        buildAllowedUrl({ kind: 'transfers', entryId })
      ),
      fetchJsonWithTimeout<FplPicksResponse>(
        buildAllowedUrl({ kind: 'picks', entryId, gw: bootstrap.currentGw })
      ),
    ]);

    if (!picksResponse?.picks || picksResponse.picks.length === 0) {
      throw new FplUpstreamError(
        404,
        `No squad picks found for Team ID ${entryId} in Gameweek ${bootstrap.currentGw}.`
      );
    }

    const validChipNames = new Set<ChipName>([
      'wildcard',
      'freehit',
      'bboost',
      '3xc',
    ]);
    const history: FplEntryHistory = {
      current: rawHistory.current ?? [],
      chips: (rawHistory.chips ?? []).filter((c): c is { name: ChipName; event: number; time: string } =>
        validChipNames.has(c.name as ChipName)
      ),
    };

    const elementsById = new Map<number, FplElement>(
      bootstrap.elements.map((el) => [el.id, el])
    );

    // If currentGw is an active Free Hit, fetch prior GW's permanent picks so nextGw
    // starts from the reverting pre-FH squad & bank (falling back safely on error).
    let revertedPicksResponse: FplPicksResponse | undefined;
    if (
      picksResponse.active_chip === 'freehit' &&
      bootstrap.currentGw > Math.max(1, entry.started_event)
    ) {
      try {
        const prev = await fetchJsonWithTimeout<FplPicksResponse>(
          buildAllowedUrl({ kind: 'picks', entryId, gw: bootstrap.currentGw - 1 })
        );
        if (prev?.picks && prev.picks.length > 0) {
          revertedPicksResponse = prev;
        }
      } catch {
        // Fall back safely to picksResponse if prior GW lookup fails
      }
    }

    return buildBaselineState({
      entry,
      history,
      transfers: Array.isArray(transfers) ? transfers : [],
      picksResponse,
      revertedPicksResponse,
      elements: elementsById,
      currentGw: bootstrap.currentGw,
      nextGw: bootstrap.nextGw,
      fetchedAt: Date.now(),
    });
  });
}

interface RawLiveExplainStat {
  identifier?: string;
  points?: number;
  value?: number;
}

interface RawLiveExplainFixture {
  fixture?: number;
  stats?: RawLiveExplainStat[];
}

interface RawLiveResponse {
  elements?: Array<{
    id: number;
    stats?: Record<string, unknown>;
    explain?: RawLiveExplainFixture[];
  }>;
}

export async function getLiveGwData(
  gw: number,
  isFinished = false
): Promise<LiveGwPayload> {
  assertPositiveInt(gw, 'Gameweek');
  if (gw > 38) {
    throw new FplUpstreamError(400, 'Invalid Gameweek (must be 1–38).');
  }
  const ttlMs = isFinished ? 24 * 60 * 60 * 1000 : 45 * 1000;
  const revalidateSeconds = isFinished ? 86400 : 45;

  return getCached(`live:${gw}`, ttlMs, async () => {
    const raw = await fetchJsonWithTimeout<RawLiveResponse>(
      buildAllowedUrl({ kind: 'live', gw }),
      { revalidateSeconds }
    );
    const elements: Record<number, LiveElementStats> = {};
    for (const entry of raw.elements ?? []) {
      const st = entry.stats ?? {};
      const explainList = Array.isArray(entry.explain) ? entry.explain : [];
      const fixtureIds: number[] = [];
      const bonusByFixture: Record<number, number> = {};
      for (const ex of explainList) {
        if (typeof ex.fixture === 'number') {
          fixtureIds.push(ex.fixture);
          const bonusItem = (ex.stats ?? []).find((s) => s.identifier === 'bonus');
          if (bonusItem && typeof bonusItem.points === 'number') {
            bonusByFixture[ex.fixture] = bonusItem.points;
          }
        }
      }
      elements[Number(entry.id)] = {
        minutes: Number(st.minutes ?? 0),
        goals_scored: Number(st.goals_scored ?? 0),
        assists: Number(st.assists ?? 0),
        clean_sheets: Number(st.clean_sheets ?? 0),
        goals_conceded: Number(st.goals_conceded ?? 0),
        saves: Number(st.saves ?? 0),
        bonus: Number(st.bonus ?? 0),
        bps: Number(st.bps ?? 0),
        defensive_contribution: Number(st.defensive_contribution ?? 0),
        yellow_cards: Number(st.yellow_cards ?? 0),
        red_cards: Number(st.red_cards ?? 0),
        own_goals: Number(st.own_goals ?? 0),
        penalties_saved: Number(st.penalties_saved ?? 0),
        penalties_missed: Number(st.penalties_missed ?? 0),
        total_points: Number(st.total_points ?? 0),
        expected_goals: String(st.expected_goals ?? '0.00'),
        expected_assists: String(st.expected_assists ?? '0.00'),
        expected_goals_conceded: String(st.expected_goals_conceded ?? '0.00'),
        fixtureIds,
        ...(Object.keys(bonusByFixture).length > 0 ? { bonusByFixture } : {}),
      };
    }

    return {
      gw,
      updatedAt: Date.now(),
      elements,
    };
  });
}

export async function getManagerGwPicks(
  entryId: number,
  gw: number,
  isFinished: boolean
): Promise<FplPicksResponse> {
  assertPositiveInt(entryId, 'Team ID');
  assertPositiveInt(gw, 'Gameweek');
  if (gw > 38) {
    throw new FplUpstreamError(400, 'Invalid Gameweek (must be 1–38).');
  }

  if (!isFinished) {
    return fetchJsonWithTimeout<FplPicksResponse>(
      buildAllowedUrl({ kind: 'picks', entryId, gw })
    );
  }

  return getCached(`picks:${entryId}:${gw}`, 24 * 60 * 60 * 1000, async () =>
    fetchJsonWithTimeout<FplPicksResponse>(
      buildAllowedUrl({ kind: 'picks', entryId, gw }),
      { revalidateSeconds: 86400 }
    )
  );
}

export async function getManagerMeta(entryId: number): Promise<{
  history: FplEntryHistory;
  transfers: FplTransferRecord[];
}> {
  assertPositiveInt(entryId, 'Team ID');
  const validChipNames = new Set<ChipName>([
    'wildcard',
    'freehit',
    'bboost',
    '3xc',
  ]);

  return getCached(`meta:${entryId}`, ENTRY_TTL_MS, async () => {
    const [rawHistory, transfers] = await Promise.all([
      fetchJsonWithTimeout<{
        current?: FplEntryHistory['current'];
        chips?: Array<{ name: string; event: number; time: string }>;
      }>(buildAllowedUrl({ kind: 'history', entryId })),
      fetchJsonWithTimeout<FplTransferRecord[]>(
        buildAllowedUrl({ kind: 'transfers', entryId })
      ),
    ]);

    const history: FplEntryHistory = {
      current: rawHistory.current ?? [],
      chips: (rawHistory.chips ?? []).filter(
        (c): c is { name: ChipName; event: number; time: string } =>
          validChipNames.has(c.name as ChipName)
      ),
    };

    return {
      history,
      transfers: Array.isArray(transfers) ? transfers : [],
    };
  });
}

interface RawClassicLeagueResponse {
  league?: { id?: number; name?: string };
  standings?: {
    has_next?: boolean;
    results?: Array<{
      entry?: number;
      entry_name?: string;
      player_name?: string;
      rank?: number;
      last_rank?: number;
      event_total?: number;
      total?: number;
    }>;
  };
}

export async function getClassicLeagueStandings(
  leagueId: number,
  page = 1
): Promise<ClassicLeagueStandingsPayload> {
  assertPositiveInt(leagueId, 'League ID');
  assertPositiveInt(page, 'Page');
  if (page > 10) {
    throw new FplUpstreamError(400, 'Invalid page (must be 1–10).');
  }

  return getCached(`league:${leagueId}:${page}`, 120 * 1000, async () => {
    const raw = await fetchJsonWithTimeout<RawClassicLeagueResponse>(
      buildAllowedUrl({ kind: 'league', leagueId, page }),
      { revalidateSeconds: 120 }
    );
    return {
      league: {
        id: Number(raw.league?.id ?? leagueId),
        name: String(raw.league?.name ?? `League ${leagueId}`),
      },
      page,
      hasNext: Boolean(raw.standings?.has_next),
      standings: (raw.standings?.results ?? []).map((r) => ({
        entry: Number(r.entry ?? 0),
        entryName: String(r.entry_name ?? ''),
        playerName: String(r.player_name ?? ''),
        rank: Number(r.rank ?? 0),
        lastRank: Number(r.last_rank ?? 0),
        eventTotal: Number(r.event_total ?? 0),
        total: Number(r.total ?? 0),
      })),
    };
  });
}

export async function getRivalSnapshot(
  entryId: number,
  gw: number,
  isFinished: boolean
): Promise<RivalSnapshotPayload> {
  assertPositiveInt(entryId, 'Team ID');
  assertPositiveInt(gw, 'Gameweek');
  if (gw > 38) {
    throw new FplUpstreamError(400, 'Invalid Gameweek (must be 1–38).');
  }

  const ttlMs = isFinished ? 10 * 60 * 1000 : 60 * 1000;
  return getCached(`rival:${entryId}:${gw}`, ttlMs, async () => {
    const [picksRes, rawHistory] = await Promise.all([
      getManagerGwPicks(entryId, gw, isFinished),
      fetchJsonWithTimeout<{
        current?: FplEntryHistory['current'];
        chips?: Array<{ name: string; event: number }>;
      }>(
        buildAllowedUrl({ kind: 'history', entryId }),
        isFinished ? { revalidateSeconds: 300 } : undefined
      ),
    ]);

    if (!picksRes?.picks || picksRes.picks.length === 0) {
      throw new FplUpstreamError(
        404,
        `No squad picks found for Team ID ${entryId} in Gameweek ${gw}.`
      );
    }

    const priorRows = (rawHistory.current ?? [])
      .filter((row) => row.event < gw)
      .sort((a, b) => a.event - b.event);
    const prevTotalPoints =
      gw <= 1 || priorRows.length === 0
        ? 0
        : Number(priorRows[priorRows.length - 1].total_points ?? 0);

    return {
      entryId,
      gw,
      picks: picksRes.picks,
      activeChip: picksRes.active_chip ?? null,
      eventTransfersCost: Number(picksRes.entry_history?.event_transfers_cost ?? 0),
      prevTotalPoints,
      chipsUsed: (rawHistory.chips ?? []).map((c) => ({
        name: String(c.name),
        event: Number(c.event),
      })),
    };
  });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof FplUpstreamError) {
    return Response.json(
      { error: err.message },
      { status: err.status }
    );
  }
  return Response.json(
    { error: 'Unexpected server error while contacting FPL API.' },
    { status: 500 }
  );
}
