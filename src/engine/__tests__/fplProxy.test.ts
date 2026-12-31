import { afterEach, describe, expect, it, vi } from 'vitest';
import * as formSnapshot from '@/lib/formSnapshot';
import {
  FplUpstreamError,
  getBootstrapData,
  getFixturesData,
  getHydratedManager,
  getLastFinishedGw,
} from '@/lib/fplProxy';
import type { FplEvent } from '@/types/fpl';

function makeEvent(id: number, overrides: Partial<FplEvent> = {}): FplEvent {
  return {
    id,
    name: `Gameweek ${id}`,
    deadline_time: '2026-12-26T11:00:00Z',
    deadline_time_epoch: 1798282800,
    finished: false,
    data_checked: false,
    is_previous: false,
    is_current: false,
    is_next: false,
    average_entry_score: 0,
    highest_score: null,
    ...overrides,
  };
}

describe('getLastFinishedGw', () => {
  it('returns 17 when GW18 is active (is_current=true, finished=false)', () => {
    const events: FplEvent[] = [
      makeEvent(16, { finished: true, is_previous: true }),
      makeEvent(17, { finished: true }),
      makeEvent(18, { is_current: true, finished: false }),
      makeEvent(19, { is_next: true, finished: false }),
    ];
    expect(getLastFinishedGw(events)).toBe(17);
  });

  it('returns 18 once GW18 is marked finished=true', () => {
    const events: FplEvent[] = [
      makeEvent(17, { finished: true, is_previous: true }),
      makeEvent(18, { is_current: true, finished: true }),
      makeEvent(19, { is_next: true, finished: false }),
    ];
    expect(getLastFinishedGw(events)).toBe(18);
  });

  it('returns 0 before GW1 finishes', () => {
    const events: FplEvent[] = [
      makeEvent(1, { is_next: true, finished: false }),
      makeEvent(2, { finished: false }),
    ];
    expect(getLastFinishedGw(events)).toBe(0);
    expect(getLastFinishedGw([])).toBe(0);
  });
});

describe('fplProxy 403 retry, 502 mapping, stale-while-error, and bundled snapshot fallback', () => {
  const clearProxyCaches = () => {
    const g = globalThis as typeof globalThis & {
      __fplHorizonCache?: Map<string, { data: unknown; expiresAt: number }>;
      __fplHorizonInFlight?: Map<string, Promise<unknown>>;
    };
    g.__fplHorizonCache?.clear();
    g.__fplHorizonInFlight?.clear();
  };

  const origBaseUrl = process.env.FPL_PROXY_BASE_URL;
  const origSecret = process.env.FPL_PROXY_SECRET;

  afterEach(() => {
    clearProxyCaches();
    if (origBaseUrl === undefined) delete process.env.FPL_PROXY_BASE_URL;
    else process.env.FPL_PROXY_BASE_URL = origBaseUrl;
    if (origSecret === undefined) delete process.env.FPL_PROXY_SECRET;
    else process.env.FPL_PROXY_SECRET = origSecret;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('retries once on upstream 403 with fallback User-Agent and maps to HTTP 502 when no fallback exists', async () => {
    clearProxyCaches();
    const fetchMock = vi.fn().mockImplementation(async () => new Response('blocked', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);

    // Warm bootstrap cache so getHydratedManager hits the live entry endpoint directly
    const g = globalThis as typeof globalThis & {
      __fplHorizonCache?: Map<string, { data: unknown; expiresAt: number }>;
    };
    g.__fplHorizonCache?.set('bootstrap', {
      expiresAt: Date.now() + 60_000,
      data: {
        elements: [],
        teams: [],
        events: [makeEvent(17, { is_current: true, finished: true })],
        element_types: [],
        currentGw: 17,
        nextGw: 18,
        total_players: 1000,
        fetchedAt: Date.now(),
      },
    });

    await expect(getHydratedManager(123456)).rejects.toMatchObject({
      name: 'FplUpstreamError',
      status: 502,
      message: 'FPL API temporarily blocked the server request (HTTP 403). Please try again shortly.',
    });

    // At least one endpoint attempted twice (initial 403 + retry with minimal fallback UA)
    const calls = fetchMock.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const entryCalls = calls.filter((c) => String(c[0]).endsWith('/entry/123456/'));
    expect(entryCalls).toHaveLength(2);
    const firstHeaders = (entryCalls[0][1] as RequestInit).headers as Record<string, string>;
    const secondHeaders = (entryCalls[1][1] as RequestInit).headers as Record<string, string>;
    expect(firstHeaders['User-Agent']).not.toBe(secondHeaders['User-Agent']);
    expect(secondHeaders['User-Agent']).toBe('FPLHorizon/2.0');
  });

  it('falls back cleanly to bundled data/fpl/*.json when live fetch returns 403 or 503', async () => {
    clearProxyCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) =>
        new Response('blocked', { status: String(url).includes('fixtures') ? 503 : 403 })
      )
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const bs = await getBootstrapData();
    const fx = await getFixturesData();

    expect(bs.elements.length).toBeGreaterThan(0);
    expect(bs.teams.length).toBe(20);
    expect(fx.fixtures.length).toBeGreaterThan(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[fplProxy] falling back to bundled bootstrap snapshot:')
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[fplProxy] falling back to bundled fixtures snapshot:')
    );
  });

  it('keeps freshly fetched live bootstrap payload when form attachment throws', async () => {
    clearProxyCaches();
    const liveBootstrap = {
      elements: [{ id: 777, web_name: 'LiveTestPlayer', team: 1, element_type: 3, now_cost: 80 }],
      teams: [{ id: 1, code: 3, name: 'Arsenal', short_name: 'ARS' }],
      events: [
        makeEvent(17, { finished: true, is_previous: true }),
        makeEvent(18, { is_current: true, finished: false }),
      ],
      element_types: [],
      total_players: 5000,
    };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('bootstrap-static')) {
        return new Response(JSON.stringify(liveBootstrap), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([
          { id: 1, event: 18, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 4, finished: false },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(formSnapshot, 'getRecentFormSnapshot').mockRejectedValue(
      new Error('form read boom')
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const bs = await getBootstrapData();
    expect(bs.elements).toHaveLength(1);
    expect(bs.elements[0].web_name).toBe('LiveTestPlayer');
    expect(warnSpy).toHaveBeenCalledWith(
      '[fplProxy] skipping rolling form enrichment: form read boom'
    );
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('falling back to bundled bootstrap snapshot')
    );
    // Verify raw bootstrap fetch used cache: 'no-store' (never hitting Next's 2MB fetch-cache limit)
    const bsCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).includes('bootstrap-static')
    );
    expect((bsCall?.[1] as RequestInit | undefined)?.cache).toBe('no-store');
  });

  it('serves stale in-memory cache on upstream failure instead of throwing', async () => {
    clearProxyCaches();
    const g = globalThis as typeof globalThis & {
      __fplHorizonCache?: Map<string, { data: unknown; expiresAt: number }>;
    };
    const stalePayload = {
      fixtures: [
        {
          id: 999,
          event: 18,
          team_h: 1,
          team_a: 2,
          team_h_difficulty: 3,
          team_a_difficulty: 3,
          kickoff_time: null,
          finished: false,
        },
      ],
      fetchedAt: 12345,
    };
    g.__fplHorizonCache?.set('fixtures', {
      expiresAt: Date.now() - 1000, // expired
      data: stalePayload,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => new Response('down', { status: 503 }))
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const fx = await getFixturesData();
    expect(fx).toEqual(stalePayload);
    expect(FplUpstreamError).toBeDefined();
  });

  it('routes outbound fetch through FPL_PROXY_BASE_URL with x-proxy-secret header', async () => {
    clearProxyCaches();
    process.env.FPL_PROXY_BASE_URL = 'https://relay.example.workers.dev/api///';
    process.env.FPL_PROXY_SECRET = 'top-secret-token';

    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify([
          { id: 1, event: 18, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 4, finished: false },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const fx = await getFixturesData();
    expect(fx.fixtures).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://relay.example.workers.dev/api/fixtures/'
    );
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers['x-proxy-secret']).toBe('top-secret-token');
  });

  it('falls back to direct official FPL API without x-proxy-secret when relay returns 429 or 503', async () => {
    for (const relayStatus of [429, 503] as const) {
      clearProxyCaches();
      process.env.FPL_PROXY_BASE_URL = 'https://relay.example.workers.dev/api';
      process.env.FPL_PROXY_SECRET = 'relay-secret';

      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).startsWith('https://relay.example.workers.dev/')) {
          return new Response('quota exceeded', { status: relayStatus });
        }
        return new Response(
          JSON.stringify([
            { id: 42, event: 19, team_h: 3, team_a: 4, team_h_difficulty: 3, team_a_difficulty: 3, finished: false },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });
      vi.stubGlobal('fetch', fetchMock);

      const fx = await getFixturesData();
      expect(fx.fixtures).toHaveLength(1);
      expect(fx.fixtures[0].id).toBe(42);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0][0])).toBe(
        'https://relay.example.workers.dev/api/fixtures/'
      );
      expect(
        ((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>)['x-proxy-secret']
      ).toBe('relay-secret');
      expect(String(fetchMock.mock.calls[1][0])).toBe(
        'https://fantasy.premierleague.com/api/fixtures/'
      );
      expect(
        ((fetchMock.mock.calls[1][1] as RequestInit).headers as Record<string, string>)['x-proxy-secret']
      ).toBeUndefined();
    }
  });
});
