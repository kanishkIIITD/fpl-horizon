'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  Minus,
  ShieldCheck,
  Swords,
  Users,
} from 'lucide-react';
import { CHIP_LABELS, POSITION_SHORT } from '@/engine/constants';
import { computeProvisionalBonus } from '@/engine/liveMatchday';
import {
  computeRivalComparison,
  type RivalDiffPlayerRow,
} from '@/engine/rivalCompare';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  BaselineState,
  ClassicLeagueStandingsPayload,
  FplElement,
  FplFixture,
  FplTeam,
  LiveGwPayload,
  RivalSnapshotPayload,
} from '@/types/fpl';

interface MiniLeagueViewProps {
  baseline: BaselineState;
  currentGw: number;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtures: FplFixture[];
  onInspectPlayer: (id: number) => void;
  onFocusImport?: () => void;
  onRefreshLiveSquad?: () => void;
}

function formatSigned(val: number): string {
  return val > 0 ? `+${val}` : String(val);
}

function statusDotClass(state: RivalDiffPlayerRow['matchState']): string {
  if (state === 'playing') return 'bg-emerald-500 animate-pulse';
  if (state === 'yet_to_play') return 'bg-slate-400';
  return 'bg-slate-600/50 dark:bg-slate-500/50';
}

function DiffRowList({
  title,
  accentClass,
  rows,
  elementsById,
  teamsById,
  onInspectPlayer,
  mode,
}: {
  title: string;
  accentClass: string;
  rows: RivalDiffPlayerRow[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  onInspectPlayer: (id: number) => void;
  mode: 'mine' | 'rival' | 'shared';
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div
        className={`flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider ${accentClass}`}
      >
        <span>{title}</span>
        <span className="font-mono">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <div className="px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
          None
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)]">
          {rows.map((r) => {
            const el = elementsById.get(r.elementId);
            const team = el ? teamsById.get(el.team) : undefined;
            const swingClass =
              r.netPtsSwing > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : r.netPtsSwing < 0
                  ? 'text-rose-500'
                  : 'text-[var(--text-muted)]';
            return (
              <div
                key={r.elementId}
                className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-[var(--bg-subtle)]/60"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(r.matchState)}`}
                    title={r.matchState.replace(/_/g, ' ')}
                  />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInspectPlayer(r.elementId)}
                      className="truncate font-semibold text-[var(--text-primary)] hover:underline cursor-pointer"
                    >
                      {el?.web_name ?? `#${r.elementId}`}
                    </button>
                    <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-[var(--text-muted)]">
                      <span>{team?.short_name ?? ''}</span>
                      <span>{el ? POSITION_SHORT[el.element_type] : ''}</span>
                      {mode === 'shared' ? (
                        <span className={r.netMult !== 0 ? 'font-bold text-amber-600 dark:text-amber-300' : ''}>
                          {r.myMult}x vs {r.rivalMult}x
                        </span>
                      ) : mode === 'mine' ? (
                        <span>{r.myMult === 0 ? 'Bench' : `${r.myMult}x`}</span>
                      ) : (
                        <span>{r.rivalMult === 0 ? 'Bench' : `${r.rivalMult}x`}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-[11px] font-bold text-[var(--text-primary)]">
                    {r.livePts} {Math.abs(r.livePts) === 1 ? 'pt' : 'pts'}
                  </div>
                  {r.netMult !== 0 ? (
                    <div className={`text-[9.5px] font-bold ${swingClass}`}>
                      {formatSigned(r.netPtsSwing)}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MiniLeagueView({
  baseline,
  currentGw,
  elementsById,
  teamsById,
  fixtures,
  onInspectPlayer,
  onFocusImport,
  onRefreshLiveSquad,
}: MiniLeagueViewProps) {
  const [showPublic, setShowPublic] = useState(false);
  const allLeagues = useMemo(() => baseline.classicLeagues ?? [], [baseline.classicLeagues]);
  const privateLeagues = useMemo(
    () => allLeagues.filter((l) => l.leagueType === 'x'),
    [allLeagues]
  );
  const visibleLeagues = useMemo(() => {
    if (showPublic || privateLeagues.length === 0) return allLeagues;
    return privateLeagues;
  }, [showPublic, privateLeagues, allLeagues]);

  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(
    () => visibleLeagues[0]?.id ?? null
  );
  const [page, setPage] = useState(1);

  const standingsCacheRef = useRef<Map<string, ClassicLeagueStandingsPayload>>(new Map());
  const rivalCacheRef = useRef<Map<string, RivalSnapshotPayload>>(new Map());

  const [standings, setStandings] = useState<ClassicLeagueStandingsPayload | null>(null);
  const [loadingStandings, setLoadingStandings] = useState(false);
  const [standingsError, setStandingsError] = useState<string | null>(null);

  const [livePayload, setLivePayload] = useState<LiveGwPayload | null>(null);
  const [mySnapshot, setMySnapshot] = useState<RivalSnapshotPayload | null>(null);
  const [selectedRivalId, setSelectedRivalId] = useState<number | null>(null);
  const [rivalSnapshot, setRivalSnapshot] = useState<RivalSnapshotPayload | null>(null);
  const [loadingRival, setLoadingRival] = useState(false);
  const [rivalError, setRivalError] = useState<string | null>(null);

  const activeLeagueId = useMemo(() => {
    if (selectedLeagueId && visibleLeagues.some((l) => l.id === selectedLeagueId)) {
      return selectedLeagueId;
    }
    return visibleLeagues[0]?.id ?? null;
  }, [selectedLeagueId, visibleLeagues]);

  // Fetch live GW data once per currentGw
  useEffect(() => {
    if (baseline.isDemo) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fpl/live/${currentGw}`);
        if (!res.ok) return;
        const body = (await res.json()) as LiveGwPayload;
        if (!cancelled) setLivePayload(body);
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseline.isDemo, currentGw]);

  // Use baseline.liveSelfSnapshot when already hydrated for currentGw (saves 2 upstream FPL calls!)
  const bundledSelfSnapshot =
    baseline.liveSelfSnapshot && baseline.liveSelfSnapshot.gw === currentGw
      ? baseline.liveSelfSnapshot
      : null;

  useEffect(() => {
    if (baseline.isDemo || bundledSelfSnapshot) return;
    const key = `${baseline.entryId}:${currentGw}`;
    const cached = rivalCacheRef.current.get(key);
    let cancelled = false;
    (async () => {
      if (cached) {
        if (!cancelled) setMySnapshot(cached);
        return;
      }
      try {
        const res = await fetch(`/api/fpl/rival/${baseline.entryId}?gw=${currentGw}`);
        if (!res.ok) return;
        const body = (await res.json()) as RivalSnapshotPayload;
        rivalCacheRef.current.set(key, body);
        if (!cancelled) setMySnapshot(body);
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseline.isDemo, baseline.entryId, currentGw, bundledSelfSnapshot]);

  const effectiveMySnapshot = bundledSelfSnapshot ?? mySnapshot;

  // Fetch standings for active league + page (cached in ref)
  useEffect(() => {
    if (baseline.isDemo || !activeLeagueId) return;
    const cacheKey = `${activeLeagueId}:${page}`;
    const cached = standingsCacheRef.current.get(cacheKey);
    let cancelled = false;

    (async () => {
      if (cached) {
        if (!cancelled) {
          setStandings(cached);
          setStandingsError(null);
          setLoadingStandings(false);
          const defaultRow =
            cached.standings.find((r) => r.entry !== baseline.entryId && r.rank === 1) ??
            cached.standings.find((r) => r.entry !== baseline.entryId);
          if (defaultRow) {
            setSelectedRivalId((prev) => prev ?? defaultRow.entry);
          }
        }
        return;
      }
      if (!cancelled) {
        setLoadingStandings(true);
        setStandingsError(null);
      }
      try {
        const res = await fetch(`/api/fpl/league/${activeLeagueId}?page=${page}`);
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || `League API failed (HTTP ${res.status})`);
        }
        const payload = body as ClassicLeagueStandingsPayload;
        standingsCacheRef.current.set(cacheKey, payload);
        if (!cancelled) {
          setStandings(payload);
          const defaultRow =
            payload.standings.find((r) => r.entry !== baseline.entryId && r.rank === 1) ??
            payload.standings.find((r) => r.entry !== baseline.entryId);
          if (defaultRow) {
            setSelectedRivalId((prev) => prev ?? defaultRow.entry);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setStandingsError(
            err instanceof Error ? err.message : 'Unable to load league standings.'
          );
        }
      } finally {
        if (!cancelled) setLoadingStandings(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [baseline.isDemo, baseline.entryId, activeLeagueId, page]);

  // Lazy-load ONLY the selected rival snapshot (never loop over standings!)
  useEffect(() => {
    if (baseline.isDemo || !selectedRivalId) return;
    const key = `${selectedRivalId}:${currentGw}`;
    const cached = rivalCacheRef.current.get(key);
    let cancelled = false;

    (async () => {
      if (cached) {
        if (!cancelled) {
          setRivalSnapshot(cached);
          setRivalError(null);
          setLoadingRival(false);
        }
        return;
      }
      if (!cancelled) {
        setLoadingRival(true);
        setRivalError(null);
      }
      try {
        const res = await fetch(`/api/fpl/rival/${selectedRivalId}?gw=${currentGw}`);
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || `Rival API failed (HTTP ${res.status})`);
        }
        const payload = body as RivalSnapshotPayload;
        rivalCacheRef.current.set(key, payload);
        if (!cancelled) setRivalSnapshot(payload);
      } catch (err) {
        if (!cancelled) {
          setRivalError(
            err instanceof Error ? err.message : 'Could not load rival squad.'
          );
        }
      } finally {
        if (!cancelled) setLoadingRival(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [baseline.isDemo, selectedRivalId, currentGw]);

  const gwFixtures = useMemo(
    () => fixtures.filter((f) => f.event === currentGw),
    [fixtures, currentGw]
  );

  const provBonusByPlayer = useMemo(() => {
    if (!livePayload) return {};
    return computeProvisionalBonus(livePayload.elements, gwFixtures);
  }, [livePayload, gwFixtures]);

  const rivalRow = useMemo(
    () => standings?.standings.find((r) => r.entry === selectedRivalId) ?? null,
    [standings, selectedRivalId]
  );

  const myRow = useMemo(
    () => standings?.standings.find((r) => r.entry === baseline.entryId) ?? null,
    [standings, baseline.entryId]
  );

  const comparison = useMemo(() => {
    if (!livePayload || !effectiveMySnapshot || !rivalSnapshot) return null;
    return computeRivalComparison({
      currentGw,
      me: {
        picks: effectiveMySnapshot.picks,
        activeChip: effectiveMySnapshot.activeChip,
        transferCost: effectiveMySnapshot.eventTransfersCost,
        prevTotalPoints: effectiveMySnapshot.prevTotalPoints,
        chipsUsed: effectiveMySnapshot.chipsUsed,
      },
      rival: {
        picks: rivalSnapshot.picks,
        activeChip: rivalSnapshot.activeChip,
        transferCost: rivalSnapshot.eventTransfersCost,
        prevTotalPoints: rivalSnapshot.prevTotalPoints,
        chipsUsed: rivalSnapshot.chipsUsed,
      },
      liveElements: livePayload.elements,
      gwFixtures,
      elementsById,
      provisionalBonusByPlayer: provBonusByPlayer,
    });
  }, [
    currentGw,
    livePayload,
    effectiveMySnapshot,
    rivalSnapshot,
    gwFixtures,
    elementsById,
    provBonusByPlayer,
  ]);

  const selectRival = (entryId: number) => {
    if (entryId === selectedRivalId) return;
    setSelectedRivalId(entryId);
  };

  const handlePresetLeader = () => {
    const first = standings?.standings.find((r) => r.rank === 1);
    if (first && first.entry !== baseline.entryId) {
      selectRival(first.entry);
    } else {
      const second = standings?.standings.find((r) => r.entry !== baseline.entryId);
      if (second) selectRival(second.entry);
    }
  };

  const handlePresetAhead = () => {
    if (!standings) return;
    if (myRow && myRow.rank > 1) {
      const ahead =
        standings.standings.find((r) => r.rank === myRow.rank - 1 && r.entry !== baseline.entryId) ??
        standings.standings
          .filter((r) => r.rank < myRow.rank && r.entry !== baseline.entryId)
          .pop();
      if (ahead) {
        selectRival(ahead.entry);
        return;
      }
    }
    handlePresetLeader();
  };

  if (baseline.isDemo) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center">
        <Swords className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          Import your live FPL Team ID to spy on Mini-Leagues
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Compare live squads, captaincy cover, hits, remaining chips, and exact
          differentials head-to-head against any mini-league rival.
        </p>
        {onFocusImport ? (
          <button
            type="button"
            onClick={onFocusImport}
            className="mt-4 inline-flex h-8 items-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            Import Team ID
          </button>
        ) : null}
      </div>
    );
  }

  if (allLeagues.length === 0) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center">
        <Users className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          No classic mini-leagues loaded for this plan
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Re-import Team ID #{baseline.entryId} to pull your latest classic mini-league list.
        </p>
        {onRefreshLiveSquad ? (
          <button
            type="button"
            onClick={onRefreshLiveSquad}
            className="mt-4 inline-flex h-8 items-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            Refresh Live Squad
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* League Selector Bar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="league-select"
            className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
          >
            League
          </label>
          <select
            id="league-select"
            value={activeLeagueId ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              setSelectedLeagueId(id);
              setPage(1);
              setSelectedRivalId(null);
              setRivalSnapshot(null);
            }}
            className="h-8 max-w-[280px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-semibold text-[var(--text-primary)] focus:border-emerald-500 focus:outline-none"
          >
            {visibleLeagues.map((lg) => (
              <option key={lg.id} value={lg.id}>
                {lg.name} (#{lg.entryRank > 0 ? lg.entryRank.toLocaleString() : '—'})
              </option>
            ))}
          </select>

          {privateLeagues.length > 0 && allLeagues.length > privateLeagues.length ? (
            <button
              type="button"
              onClick={() => setShowPublic((v) => !v)}
              className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer ${
                showPublic
                  ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {showPublic ? 'Showing All' : 'Include Public'}
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!standings}
            onClick={handlePresetLeader}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-emerald-500/50 disabled:opacity-50 cursor-pointer"
          >
            <Crown className="h-3 w-3 text-amber-500" />
            Leader (#1)
          </button>
          <button
            type="button"
            disabled={!standings}
            onClick={handlePresetAhead}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-emerald-500/50 disabled:opacity-50 cursor-pointer"
          >
            <Swords className="h-3 w-3 text-emerald-500" />
            1 Spot Ahead
          </button>
        </div>
      </div>

      {standingsError ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          {standingsError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start">
        {/* Left: Top-50 Standings Table */}
        <div className="surface-card overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            <span className="truncate">
              {standings?.league.name ?? 'Standings'} (Page {page})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1 || loadingStandings}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                aria-label="Previous standings page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!standings?.hasNext || page >= 10 || loadingStandings}
                onClick={() => setPage((p) => Math.min(10, p + 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                aria-label="Next standings page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {loadingStandings && !standings ? (
            <div className="space-y-2 p-3.5">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="h-7 w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
              ))}
            </div>
          ) : (
            <div className="relative">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-xs">
                  <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-2 py-2">Manager / Team</th>
                      <th className="px-2 py-2 text-right">GW</th>
                      <th className="px-2 py-2 text-right">Tot</th>
                      <th className="px-2 py-2 text-right whitespace-nowrap">
                        <Tooltip content="Rival total minus your total (negative green = you are ahead)">
                          <span className="cursor-help">Gap vs You</span>
                        </Tooltip>
                      </th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {(standings?.standings ?? []).map((row) => {
                    const isMe = row.entry === baseline.entryId;
                    const isSelected = row.entry === selectedRivalId;
                    const gap = myRow ? row.total - myRow.total : row.total - baseline.overallPoints;
                    return (
                      <tr
                        key={row.entry}
                        className={[
                          'transition-colors',
                          isMe
                            ? 'bg-emerald-500/[0.08]'
                            : isSelected
                              ? 'bg-indigo-500/[0.08]'
                              : 'hover:bg-[var(--bg-subtle)]/60',
                        ].join(' ')}
                      >
                        <td className="px-3 py-2 font-mono font-bold tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            {row.rank < row.lastRank && row.lastRank > 0 ? (
                              <ArrowUpRight className="h-3 w-3 text-emerald-500" />
                            ) : row.rank > row.lastRank && row.lastRank > 0 ? (
                              <ArrowDownRight className="h-3 w-3 text-rose-500" />
                            ) : (
                              <Minus className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                            )}
                            {row.rank}
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          <div className="font-semibold text-[var(--text-primary)] leading-tight">
                            {row.entryName}
                            {isMe ? (
                              <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                                YOU
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] leading-tight">
                            {row.playerName}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {row.eventTotal}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold tabular-nums text-[var(--text-primary)]">
                          {row.total}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-mono text-[11px] tabular-nums ${
                            isMe
                              ? 'text-[var(--text-muted)]'
                              : gap > 0
                                ? 'text-rose-500'
                                : gap < 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {isMe ? '—' : gap === 0 ? '0' : formatSigned(gap)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isMe ? null : (
                            <button
                              type="button"
                              onClick={() => selectRival(row.entry)}
                              className={[
                                'rounded-md border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer transition-colors',
                                isSelected
                                  ? 'border-indigo-500 bg-indigo-600 text-white'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-indigo-400 hover:bg-indigo-500/10',
                              ].join(' ')}
                            >
                              {isSelected ? 'Spying' : 'Spy'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--bg-surface)] to-transparent md:hidden" />
            </div>
          )}
        </div>

        {/* Right: Lazy-Loaded Head-to-Head Rival Diff Panel */}
        <div className="space-y-3">
          {rivalError ? (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
              {rivalError}
            </div>
          ) : null}

          {!selectedRivalId ? (
            <div className="surface-card rounded-xl p-10 text-center text-xs text-[var(--text-muted)]">
              Select a rival from the standings table to compare squads head-to-head.
            </div>
          ) : loadingRival || !comparison ? (
            <div className="space-y-3">
              <div className="surface-card space-y-3 rounded-xl p-4">
                <div className="h-4 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="h-14 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {Array.from({ length: 2 }, (_, i) => (
                  <div key={i} className="surface-card space-y-2 rounded-xl p-3">
                    {Array.from({ length: 4 }, (_, j) => (
                      <div key={j} className="h-6 animate-pulse rounded bg-[var(--bg-subtle)]" />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Live Scoreboard */}
              <div className="surface-card rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      GW{currentGw} Head-to-Head
                    </div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {baseline.teamName}{' '}
                      <span className="font-normal text-[var(--text-muted)]">vs</span>{' '}
                      {rivalRow?.entryName ?? `Team #${selectedRivalId}`}
                    </h3>
                  </div>

                  {comparison.captaincyCovered ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      Captain Covered ({elementsById.get(comparison.myCaptainId)?.web_name ?? ''})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                      <Crown className="h-3 w-3" />
                      {elementsById.get(comparison.myCaptainId)?.web_name ?? '?'} vs{' '}
                      {elementsById.get(comparison.rivalCaptainId)?.web_name ?? '?'}
                    </span>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Live GW Net
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {comparison.myLiveNet}
                      </span>
                      <span className="mx-1 text-[var(--text-muted)]">–</span>
                      <span className="text-[var(--text-primary)]">
                        {comparison.rivalLiveNet}
                      </span>
                    </div>
                    {comparison.myTransferCost > 0 || comparison.rivalTransferCost > 0 ? (
                      <div className="mt-0.5 font-mono text-[9.5px] text-rose-500">
                        Hits: -{comparison.myTransferCost} / -{comparison.rivalTransferCost}
                      </div>
                    ) : null}
                  </div>

                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      GW Swing
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                        comparison.gwSwing > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : comparison.gwSwing < 0
                            ? 'text-rose-500'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {formatSigned(comparison.gwSwing)} pts
                    </div>
                    <div className="mt-0.5 font-mono text-[9.5px] text-[var(--text-muted)]">
                      Pre-GW: {formatSigned(comparison.preGwGap)}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Live Gap
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                        comparison.liveGap > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : comparison.liveGap < 0
                            ? 'text-rose-500'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {comparison.liveGap >= 0
                        ? `+${comparison.liveGap} ahead`
                        : `${Math.abs(comparison.liveGap)} behind`}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Left to Play
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-[var(--text-primary)]">
                      {comparison.myPlayersToPlay} vs {comparison.rivalPlayersToPlay}
                    </div>
                    <div className="mt-0.5 font-mono text-[9.5px] text-[var(--text-muted)]">
                      Live: {comparison.myPlayersPlaying} / {comparison.rivalPlayersPlaying}
                    </div>
                  </div>
                </div>

                {/* Remaining Chips (Half-aware) */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[10.5px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--text-muted)]">You left:</span>
                    {comparison.myActiveChip ? (
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white">
                        {CHIP_LABELS[comparison.myActiveChip].short} LIVE
                      </span>
                    ) : null}
                    {comparison.myRemainingChips.length === 0 ? (
                      <span className="text-[var(--text-muted)]">None</span>
                    ) : (
                      comparison.myRemainingChips.map((c) => (
                        <span
                          key={c}
                          className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--text-primary)]"
                        >
                          {CHIP_LABELS[c].short}
                        </span>
                      ))
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--text-muted)]">Rival left:</span>
                    {comparison.rivalActiveChip ? (
                      <span className="rounded bg-indigo-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white">
                        {CHIP_LABELS[comparison.rivalActiveChip].short} LIVE
                      </span>
                    ) : null}
                    {comparison.rivalRemainingChips.length === 0 ? (
                      <span className="text-[var(--text-muted)]">None</span>
                    ) : (
                      comparison.rivalRemainingChips.map((c) => (
                        <span
                          key={c}
                          className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--text-primary)]"
                        >
                          {CHIP_LABELS[c].short}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Differentials Breakdown */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <DiffRowList
                  title="Your Differentials"
                  accentClass="bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300"
                  rows={comparison.myDifferentials}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  onInspectPlayer={onInspectPlayer}
                  mode="mine"
                />
                <DiffRowList
                  title="Rival Differentials"
                  accentClass="bg-rose-500/[0.08] text-rose-700 dark:text-rose-300"
                  rows={comparison.rivalDifferentials}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  onInspectPlayer={onInspectPlayer}
                  mode="rival"
                />
              </div>

              <DiffRowList
                title="Shared Players (Captaincy / Bench Swings)"
                accentClass="bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                rows={comparison.shared}
                elementsById={elementsById}
                teamsById={teamsById}
                onInspectPlayer={onInspectPlayer}
                mode="shared"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
