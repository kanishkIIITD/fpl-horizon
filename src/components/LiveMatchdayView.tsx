'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Flame,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { POSITION_SHORT } from '@/engine/constants';
import {
  computeLiveFieldComparison,
  computeLiveTeamScore,
  computeProvisionalBonus,
} from '@/engine/liveMatchday';
import { ClubCrestImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  BaselineState,
  FplElement,
  FplFixture,
  FplTeam,
  LiveGwPayload,
  TemplateSnapshot,
  TemplateTier,
} from '@/types/fpl';

interface LiveMatchdayViewProps {
  currentGw: number;
  baseline: BaselineState | null;
  elements: FplElement[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtures: FplFixture[];
  onInspectPlayer: (id: number) => void;
  onFocusImport?: () => void;
  onLoadDemo?: () => void;
}

const TIER_OPTIONS: Array<{ id: TemplateTier; label: string }> = [
  { id: '10k', label: 'Top 10K' },
  { id: '1k', label: 'Top 1K' },
  { id: '100k', label: 'Top 100K' },
  { id: 'overall', label: 'Overall' },
];

export function LiveMatchdayView({
  currentGw,
  baseline,
  elements,
  elementsById,
  teamsById,
  fixtures,
  onInspectPlayer,
  onFocusImport,
  onLoadDemo,
}: LiveMatchdayViewProps) {
  const [livePayload, setLivePayload] = useState<LiveGwPayload | null>(null);
  const [loadingLive, setLoadingLive] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [tier, setTier] = useState<TemplateTier>('10k');
  const [eoSnap, setEoSnap] = useState<TemplateSnapshot | null>(null);
  const [loadingEo, setLoadingEo] = useState(true);

  const fetchLive = useCallback(async () => {
    setLoadingLive(true);
    setLiveError(null);
    try {
      const res = await fetch(`/api/fpl/live/${currentGw}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Live API failed (HTTP ${res.status})`);
      setLivePayload(body as LiveGwPayload);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Could not fetch live GW data.');
    } finally {
      setLoadingLive(false);
    }
  }, [currentGw]);

  const fetchEo = useCallback(async (selectedTier: TemplateTier) => {
    setLoadingEo(true);
    try {
      const res = await fetch(`/api/fpl/template?tier=${selectedTier}&gw=${currentGw}`);
      if (!res.ok) return;
      const body = (await res.json()) as TemplateSnapshot;
      setEoSnap(body);
    } catch {
      // Non-fatal; fallback to ownership % inside memo
    } finally {
      setLoadingEo(false);
    }
  }, [currentGw]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fpl/live/${currentGw}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || `Live API failed (HTTP ${res.status})`);
        if (!cancelled) {
          setLivePayload(body as LiveGwPayload);
          setLiveError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setLiveError(err instanceof Error ? err.message : 'Could not fetch live GW data.');
        }
      } finally {
        if (!cancelled) setLoadingLive(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentGw]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fpl/template?tier=${tier}&gw=${currentGw}`);
        if (!res.ok) return;
        const body = (await res.json()) as TemplateSnapshot;
        if (!cancelled) setEoSnap(body);
      } catch {
        // Non-fatal; fallback to ownership % inside memo
      } finally {
        if (!cancelled) setLoadingEo(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tier, currentGw]);

  const gwFixtures = useMemo(
    () =>
      fixtures
        .filter((f) => f.event === currentGw)
        .sort((a, b) => (a.kickoff_time ?? '').localeCompare(b.kickoff_time ?? '')),
    [fixtures, currentGw]
  );

  const provBonusByPlayer = useMemo(() => {
    if (!livePayload) return {};
    return computeProvisionalBonus(livePayload.elements, gwFixtures);
  }, [livePayload, gwFixtures]);

  const livePtsByPlayer = useMemo(() => {
    const out: Record<number, number> = {};
    if (!livePayload) return out;
    for (const [idStr, stats] of Object.entries(livePayload.elements)) {
      const id = Number(idStr);
      out[id] = stats.total_points + (provBonusByPlayer[id] ?? 0);
    }
    return out;
  }, [livePayload, provBonusByPlayer]);

  const activeEoByPlayer = useMemo(() => {
    const out: Record<number, number> = {};
    if (eoSnap) {
      for (const [idStr, st] of Object.entries(eoSnap.players)) {
        out[Number(idStr)] = st.effectiveOwnershipPct;
      }
      return out;
    }
    for (const el of elements) {
      out[el.id] = Number.parseFloat(el.selected_by_percent) || 0;
    }
    return out;
  }, [eoSnap, elements]);

  const isRealSquad = baseline !== null && !baseline.isDemo;

  const teamScore = useMemo(() => {
    if (!livePayload || !baseline) return null;
    return computeLiveTeamScore(
      {
        startingIds: baseline.startingIds,
        benchIds: baseline.benchIds,
        captainId: baseline.captainId,
        viceCaptainId: baseline.viceCaptainId,
      },
      baseline.activeChipInCurrentGw,
      livePayload.elements,
      gwFixtures,
      elementsById,
      provBonusByPlayer
    );
  }, [livePayload, baseline, gwFixtures, elementsById, provBonusByPlayer]);

  const fieldComp = useMemo(() => {
    if (!livePayload) return null;
    return computeLiveFieldComparison(
      teamScore?.effectiveMultipliers ?? {},
      activeEoByPlayer,
      livePtsByPlayer,
      gwFixtures,
      elementsById,
      teamsById
    );
  }, [livePayload, teamScore, activeEoByPlayer, livePtsByPlayer, gwFixtures, elementsById, teamsById]);

  const squadOrder = useMemo(() => {
    if (!baseline) return [];
    return [...baseline.startingIds, ...baseline.benchIds];
  }, [baseline]);

  const usedPriorSnapshot = eoSnap !== null && eoSnap.gw !== currentGw;

  return (
    <div className="space-y-3">
      {/* Top Summary Strip */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              GW {currentGw} Live Points
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {teamScore ? teamScore.totalLivePts : '—'}
              </span>
              {teamScore && teamScore.provisionalBonusTotal > 0 ? (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  +{teamScore.provisionalBonusTotal} prov. bonus
                </span>
              ) : null}
              {teamScore?.vcPromoted ? (
                <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                  VC Promoted
                </span>
              ) : null}
            </div>
          </div>

          <div className="hidden sm:block h-8 w-px bg-[var(--border-hairline)]" />

          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Safety Score</span>
              <span className="font-normal normal-case">(pre-hit EO avg)</span>
            </div>
            <div className="flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-xl font-bold text-[var(--text-primary)]">
                {fieldComp ? fieldComp.safetyScore.toFixed(1) : '—'}
              </span>
              {teamScore && fieldComp ? (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${
                    fieldComp.netVsSafety >= 0
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {fieldComp.netVsSafety >= 0 ? '+' : ''}
                  {fieldComp.netVsSafety.toFixed(1)}
                </span>
              ) : null}
            </div>
          </div>

          {teamScore ? (
            <>
              <div className="hidden md:block h-8 w-px bg-[var(--border-hairline)]" />
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Remaining
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
                  {teamScore.playersToPlay} to play
                  <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {teamScore.playersPlaying} live
                  </span>
                </div>
              </div>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
            {TIER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  if (opt.id !== tier) {
                    setLoadingEo(true);
                    setTier(opt.id);
                  }
                }}
                className={[
                  'rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer transition-colors',
                  tier === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loadingLive}
            onClick={() => {
              void fetchLive();
              void fetchEo(tier);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-55 cursor-pointer"
          >
            {loadingLive || loadingEo ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-emerald-500" />
            )}
            Refresh
          </button>
        </div>
      </div>

      {liveError ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          {liveError}
        </div>
      ) : null}

      {usedPriorSnapshot && eoSnap ? (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
          Using GW{eoSnap.gw} {eoSnap.tier.toUpperCase()} EO snapshot until GW{currentGw} finishes collecting.
        </div>
      ) : null}

      {baseline?.activeChipInCurrentGw === 'freehit' ? (
        <div className="rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-[11px] text-indigo-800 dark:text-indigo-200">
          Note: Free Hit is active in GW{currentGw}. Imported baseline reflects your permanent pre-Free-Hit squad for planning GW{baseline.nextGw}.
        </div>
      ) : null}

      {!isRealSquad ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/70 px-4 py-3 text-xs text-[var(--text-secondary)]">
          <span>
            Import your live FPL Team ID to track your exact GW{currentGw} live score, auto-subs, and rooting guide. Fixture scores, provisional bonus, and Safety Score are shown below.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onFocusImport ? (
              <button
                type="button"
                onClick={onFocusImport}
                className="inline-flex h-7 items-center rounded-lg bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Import Team ID
              </button>
            ) : null}
            {!baseline && onLoadDemo ? (
              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex h-7 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Load Demo XI
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {loadingLive && !livePayload ? (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start">
          <div className="surface-card space-y-2 rounded-xl p-4">
            <div className="h-4 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-7 w-full animate-pulse rounded bg-[var(--bg-subtle)]/80" />
            ))}
          </div>
          <div className="surface-card space-y-2 rounded-xl p-4">
            <div className="h-4 w-40 animate-pulse rounded bg-[var(--bg-subtle)]" />
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="h-12 w-full animate-pulse rounded bg-[var(--bg-subtle)]/80" />
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start">
          {/* Left: Live Squad Breakdown */}
          <div className="space-y-3">
            {teamScore && baseline ? (
              <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <span>Live Squad Breakdown (XI + Bench)</span>
                  <span className="font-mono text-[10px] font-normal normal-case text-[var(--text-muted)]">
                    vs {tier.toUpperCase()} Active EO
                  </span>
                </div>

                {teamScore.autoSubs.length > 0 ? (
                  <div className="border-b border-[var(--border-hairline)] bg-emerald-500/[0.06] px-3 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-200">
                    <strong>Simulated Auto-Subs:</strong>{' '}
                    {teamScore.autoSubs.map((s, idx) => (
                      <span key={`${s.outId}-${s.inId}`} className="inline-flex items-center gap-1 ml-1">
                        {idx > 0 ? '· ' : ''}
                        <span className="line-through opacity-75">
                          {elementsById.get(s.outId)?.web_name ?? s.outId}
                        </span>
                        <ArrowRight className="h-3 w-3" />
                        <strong className="font-semibold">
                          {elementsById.get(s.inId)?.web_name ?? s.inId}
                        </strong>
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="relative">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-xs tabular-nums">
                    <thead className="border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-3 py-1.5 text-left font-medium">Player</th>
                        <th className="px-2 py-1.5 text-center font-medium">Min / Status</th>
                        <th className="px-2 py-1.5 text-right font-medium">Pts</th>
                        <th className="px-2 py-1.5 text-right font-medium">EO%</th>
                        <th className="px-3 py-1.5 text-right font-medium">vs Field</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {squadOrder.map((id, idx) => {
                        const el = elementsById.get(id);
                        const team = el ? teamsById.get(el.team) : undefined;
                        const row = teamScore.breakdownByPlayer[id];
                        const comp = fieldComp?.byPlayer[id];
                        if (!el || !row) return null;
                        const isBenchStart = idx === 11;
                        return [
                          isBenchStart ? (
                            <tr key="bench-divider" className="bg-[var(--bg-subtle)]/70">
                              <td
                                colSpan={5}
                                className="px-3 py-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
                              >
                                Bench
                              </td>
                            </tr>
                          ) : null,
                          <tr
                            key={id}
                            className={[
                              row.subbedOut
                                ? 'bg-rose-500/[0.04] opacity-70'
                                : row.subbedIn
                                  ? 'bg-emerald-500/[0.06]'
                                  : idx >= 11 && row.multiplier === 0
                                    ? 'bg-[var(--bg-subtle)]/35 opacity-80'
                                    : 'hover:bg-[var(--bg-subtle)]/50',
                            ].join(' ')}
                          >
                            <td className="px-3 py-1.5">
                              <button
                                type="button"
                                onClick={() => onInspectPlayer(id)}
                                className="inline-flex items-center gap-1.5 text-left font-semibold text-[var(--text-primary)] hover:text-emerald-500 cursor-pointer"
                              >
                                <ClubCrestImg
                                  teamCode={team?.code ?? el.team_code}
                                  teamShort={team?.short_name ?? ''}
                                  size={16}
                                />
                                <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[8.5px] font-bold text-[var(--text-secondary)]">
                                  {idx >= 11 ? `B${idx - 10}` : POSITION_SHORT[el.element_type]}
                                </span>
                                <span className={row.subbedOut ? 'line-through' : ''}>
                                  {el.web_name}
                                </span>
                                {row.multiplier >= 2 ? (
                                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[8.5px] font-black text-zinc-950">
                                    {row.multiplier === 3 ? 'TC' : 'C'}
                                  </span>
                                ) : row.isViceCaptain ? (
                                  <span className="rounded-full bg-zinc-300 px-1.5 py-0.5 text-[8.5px] font-black text-zinc-950">
                                    VC
                                  </span>
                                ) : null}
                                {row.subbedIn ? (
                                  <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[8px] font-bold text-emerald-700 dark:text-emerald-300">
                                    IN
                                  </span>
                                ) : row.subbedOut ? (
                                  <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8px] font-bold text-rose-700 dark:text-rose-300">
                                    OUT
                                  </span>
                                ) : null}
                                {row.defConHit ? (
                                  <Tooltip content={`DefCon hit: ${row.defCon}`}>
                                    <span className="rounded border border-sky-500/40 bg-sky-500/12 px-1 py-0.5 text-[8px] font-bold text-sky-700 dark:text-sky-300">
                                      DC
                                    </span>
                                  </Tooltip>
                                ) : null}
                              </button>
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <span
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  row.matchState === 'playing'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : row.matchState === 'finished'
                                      ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                                      : 'bg-zinc-500/10 text-[var(--text-muted)]'
                                }`}
                              >
                                {row.matchState === 'playing' ? (
                                  <Activity className="h-2.5 w-2.5 animate-pulse" />
                                ) : null}
                                {row.matchState === 'yet_to_play'
                                  ? 'Yet to play'
                                  : `${row.minutes}'`}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold">
                              <span className="text-[var(--text-primary)]">
                                {row.livePts * (row.multiplier > 0 ? row.multiplier : 1)}
                              </span>
                              {row.provisionalBonus > 0 ? (
                                <Tooltip content="Includes provisional BPS bonus">
                                  <span className="ml-1 text-[9.5px] font-semibold text-amber-600 dark:text-amber-400">
                                    (+{row.provisionalBonus * (row.multiplier > 0 ? row.multiplier : 1)})
                                  </span>
                                </Tooltip>
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono text-[10.5px] text-[var(--text-secondary)]">
                              {comp ? `${comp.eoPct.toFixed(0)}%` : '—'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono text-[11px] font-bold">
                              {comp ? (() => {
                                const net =
                                  Math.abs(comp.netPtsVsField) < 0.05
                                    ? 0
                                    : comp.netPtsVsField;
                                return (
                                  <span
                                    className={
                                      net > 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : net < 0
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-[var(--text-muted)]'
                                    }
                                  >
                                    {net > 0 ? '+' : ''}
                                    {net.toFixed(1)}
                                  </span>
                                );
                              })() : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ];
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--bg-surface)] to-transparent md:hidden" />
                </div>
              </div>
            ) : null}

            {/* Stars & Killers */}
            {fieldComp && (fieldComp.stars.length > 0 || fieldComp.killers.length > 0) ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="overflow-hidden rounded-xl border border-emerald-500/30 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-1.5 border-b border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    <TrendingUp className="h-3.5 w-3.5" />
                    Stars (Biggest Gainers)
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {fieldComp.stars.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-[var(--text-muted)]">No major gainers yet.</div>
                    ) : (
                      fieldComp.stars.map((p) => {
                        const el = elementsById.get(p.playerId);
                        return (
                          <button
                            key={p.playerId}
                            type="button"
                            onClick={() => onInspectPlayer(p.playerId)}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            <div>
                              <div className="font-semibold text-[var(--text-primary)]">
                                {el?.web_name ?? `#${p.playerId}`}
                              </div>
                              <div className="font-mono text-[10px] text-[var(--text-muted)]">
                                {p.livePts} pts · +{Math.round(p.netEoPct)}% Net EO
                              </div>
                            </div>
                            <span className="font-mono text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                              +{p.netPtsVsField.toFixed(1)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-rose-500/30 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-1.5 border-b border-rose-500/20 bg-rose-500/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    <TrendingDown className="h-3.5 w-3.5" />
                    Killers (Biggest Threats)
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {fieldComp.killers.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-[var(--text-muted)]">No major threats yet.</div>
                    ) : (
                      fieldComp.killers.map((p) => {
                        const el = elementsById.get(p.playerId);
                        return (
                          <button
                            key={p.playerId}
                            type="button"
                            onClick={() => onInspectPlayer(p.playerId)}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            <div>
                              <div className="font-semibold text-[var(--text-primary)]">
                                {el?.web_name ?? `#${p.playerId}`}
                              </div>
                              <div className="font-mono text-[10px] text-[var(--text-muted)]">
                                {p.livePts} pts · {Math.round(p.netEoPct)}% Net EO
                              </div>
                            </div>
                            <span className="font-mono text-xs font-extrabold text-rose-600 dark:text-rose-400">
                              {p.netPtsVsField.toFixed(1)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right: "Who to Root For" & All GW Fixtures */}
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="flex items-center gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <Target className="h-3.5 w-3.5 text-emerald-500" />
                Who to Root For (Live &amp; Remaining)
              </div>
              <div className="divide-y divide-[var(--border-hairline)]">
                {fieldComp && fieldComp.rootingFixtures.length > 0 ? (
                  fieldComp.rootingFixtures.map((rf) => {
                    const home = teamsById.get(rf.homeTeamId);
                    const away = teamsById.get(rf.awayTeamId);
                    return (
                      <div key={rf.fixtureId} className="p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                            <ClubCrestImg teamCode={home?.code ?? 0} teamShort={home?.short_name ?? ''} size={18} />
                            <span>{home?.short_name ?? rf.homeTeamId}</span>
                            <span className="rounded bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-2 py-0.5 font-mono text-[11px] tabular-nums">
                              {rf.matchState === 'yet_to_play'
                                ? 'vs'
                                : `${rf.homeScore ?? 0} - ${rf.awayScore ?? 0}`}
                            </span>
                            <span>{away?.short_name ?? rf.awayTeamId}</span>
                            <ClubCrestImg teamCode={away?.code ?? 0} teamShort={away?.short_name ?? ''} size={18} />
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              rf.matchState === 'playing'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                            }`}
                          >
                            {rf.matchState === 'playing'
                              ? `${rf.minutes}' LIVE`
                              : rf.kickoffTime
                                ? new Date(rf.kickoffTime).toLocaleString(undefined, {
                                    weekday: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'TBD'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {rf.directives.map((d, idx) => (
                            <span
                              key={idx}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${
                                d.startsWith('Root for')
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                  : d.startsWith('Root against')
                                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                              }`}
                            >
                              {d.startsWith('Root for') ? (
                                <Flame className="h-3 w-3 shrink-0" />
                              ) : d.startsWith('Root against') ? (
                                <ShieldAlert className="h-3 w-3 shrink-0" />
                              ) : null}
                              {d}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="px-3 py-4 text-xs text-[var(--text-muted)]">
                    All GW{currentGw} fixtures are finished.
                  </div>
                )}
              </div>
            </div>

            {/* Completed GW Fixtures & Bonus Summary */}
            {gwFixtures.some((f) => f.finished || f.finished_provisional) ? (
              <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Completed GW{currentGw} Results
                </div>
                <div className="divide-y divide-[var(--border-hairline)]">
                  {gwFixtures
                    .filter((f) => f.finished || f.finished_provisional)
                    .map((f) => {
                      const home = teamsById.get(f.team_h);
                      const away = teamsById.get(f.team_a);
                      return (
                        <div
                          key={f.id}
                          className="flex items-center justify-between px-3 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <ClubCrestImg teamCode={home?.code ?? 0} teamShort={home?.short_name ?? ''} size={16} />
                            <span>{home?.short_name}</span>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                              {f.team_h_score ?? 0} - {f.team_a_score ?? 0}
                            </span>
                            <span>{away?.short_name}</span>
                            <ClubCrestImg teamCode={away?.code ?? 0} teamShort={away?.short_name ?? ''} size={16} />
                          </div>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            FT
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
