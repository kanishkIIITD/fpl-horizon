'use client';

import { useMemo, useState, useEffect, useSyncExternalStore } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Loader2,
  Minus,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { CHIP_LABELS } from '@/engine/constants';
import { buildSeasonReview, type ReviewGwRow } from '@/engine/seasonReview';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  BaselineState,
  FplElement,
  FplEntryHistory,
  FplEvent,
  FplFixture,
  FplTransferRecord,
  ReviewApiPayload,
  ReviewGwBundle,
} from '@/types/fpl';

interface SeasonReviewViewProps {
  baseline: BaselineState;
  events: FplEvent[];
  fixtures: FplFixture[];
  elementsById: Map<number, FplElement>;
  onInspectPlayer: (id: number) => void;
  onFocusImport?: () => void;
}

interface ReviewCacheShape {
  bundles: Record<number, ReviewGwBundle>;
  history?: FplEntryHistory;
  transfers?: FplTransferRecord[];
}

type SortKey = 'gw' | 'netPoints' | 'overallRank' | 'luckDelta' | 'benchPointsLeft' | 'transferRoi3Gw';
type ChartMode = 'rank' | 'points';

const CHUNK_SIZE = 6;

function readReviewCache(entryId: number): ReviewCacheShape {
  try {
    const raw = window.localStorage.getItem(`fpl-horizon-review-v1:${entryId}`);
    if (!raw) return { bundles: {} };
    const parsed = JSON.parse(raw) as Partial<ReviewCacheShape>;
    if (!parsed || typeof parsed !== 'object') return { bundles: {} };
    return {
      bundles: parsed.bundles && typeof parsed.bundles === 'object' ? parsed.bundles : {},
      history: parsed.history,
      transfers: Array.isArray(parsed.transfers) ? parsed.transfers : undefined,
    };
  } catch {
    return { bundles: {} };
  }
}

function writeReviewCache(entryId: number, cache: ReviewCacheShape): void {
  try {
    window.localStorage.setItem(
      `fpl-horizon-review-v1:${entryId}`,
      JSON.stringify(cache)
    );
  } catch {
    // Gracefully ignore localStorage quota errors
  }
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function formatRank(rank: number | null): string {
  if (!rank) return '—';
  if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(2)}m`;
  if (rank >= 10_000) return `${Math.round(rank / 1_000)}k`;
  return rank.toLocaleString();
}

function formatSigned(val: number, decimals = 0): string {
  const fixed = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
  return val > 0 ? `+${fixed}` : fixed;
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function RankTooltipCard({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ReviewGwRow }>;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] shadow-lg">
      <div className="flex items-center gap-2 font-mono font-bold text-[var(--text-primary)]">
        <span>GW {row.gw}</span>
        {row.chipUsed ? (
          <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] text-indigo-600 dark:text-indigo-300">
            {CHIP_LABELS[row.chipUsed].short}
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
        Rank: <strong className="text-[var(--text-primary)]">{row.overallRank?.toLocaleString() ?? '—'}</strong> · Net: <strong className="text-[var(--text-primary)]">{row.netPoints}</strong>
      </div>
    </div>
  );
}

function PointsTooltipCard({
  active,
  payload,
  showXPtsLine,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ReviewGwRow }>;
  showXPtsLine: boolean;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] shadow-lg">
      <div className="flex items-center gap-2 font-mono font-bold text-[var(--text-primary)]">
        <span>GW {row.gw}</span>
        {row.chipUsed ? (
          <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] text-indigo-600 dark:text-indigo-300">
            {CHIP_LABELS[row.chipUsed].short}
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
        Net: <strong className="text-[var(--text-primary)]">{row.netPoints}</strong> · Avg: {row.overallAvg}
        {showXPtsLine ? (
          <>
            {' '}· xPts: <strong className="text-amber-500">{row.expectedPts.toFixed(1)}</strong>{' '}
            ({formatSigned(row.luckDelta, 1)})
          </>
        ) : null}
      </div>
    </div>
  );
}

function RankCurveChart({ rows }: { rows: ReviewGwRow[] }) {
  const isClient = useIsClient();
  const rankRows = rows.filter((r) => r.overallRank !== null && r.overallRank > 0);
  if (rankRows.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-[var(--text-muted)]">
        No rank history available yet.
      </div>
    );
  }

  const ranks = rankRows.map((r) => r.overallRank as number);
  const minR = Math.min(...ranks);
  const maxR = Math.max(...ranks);
  const span = Math.max(1, maxR - minR);
  const domainMin = Math.max(1, Math.floor(minR - span * 0.1));
  const domainMax = Math.ceil(maxR + span * 0.1);

  return (
    <div className="h-64 w-full min-w-0" role="img" aria-label="Overall Rank Curve across Gameweeks">
      {isClient ? (
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
          <AreaChart data={rankRows} margin={{ top: 24, right: 16, left: 4, bottom: 8 }}>
            <defs>
              <linearGradient id="fhRankAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
            <XAxis
              dataKey="gw"
              tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-jetbrains-mono), monospace' }}
              axisLine={{ stroke: 'var(--border-hairline)' }}
              tickLine={false}
            />
            <YAxis
              reversed
              domain={[domainMin, domainMax]}
              tickFormatter={(v) => formatRank(Number(v))}
              width={52}
              tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-jetbrains-mono), monospace' }}
              axisLine={false}
              tickLine={false}
            />
            <RechartsTooltip
              content={<RankTooltipCard />}
              cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '3 3' }}
            />
            <Area
              type="monotone"
              dataKey="overallRank"
              stroke="#10b981"
              strokeWidth={2.2}
              fill="url(#fhRankAreaGrad)"
              isAnimationActive={false}
              dot={(props) => {
                const { cx, cy, payload } = props as {
                  cx?: number;
                  cy?: number;
                  payload?: ReviewGwRow;
                };
                if (cx === undefined || cy === undefined || !payload) {
                  return <g key="empty" />;
                }
                const fill =
                  payload.rankArrow === 'up'
                    ? '#10b981'
                    : payload.rankArrow === 'down'
                      ? '#f43f5e'
                      : '#94a3b8';
                return (
                  <circle
                    key={`rank-dot-${payload.gw}`}
                    cx={cx}
                    cy={cy}
                    r={3.8}
                    fill={fill}
                    stroke="var(--bg-surface)"
                    strokeWidth={1.5}
                  />
                );
              }}
              activeDot={{ r: 5.5, stroke: 'var(--bg-surface)', strokeWidth: 2, fill: '#10b981' }}
            />
            {rankRows
              .filter((r) => Boolean(r.chipUsed) && r.overallRank !== null)
              .map((r) => (
                <ReferenceDot
                  key={`chip-${r.gw}`}
                  x={r.gw}
                  y={r.overallRank as number}
                  r={0}
                  label={{
                    value: r.chipUsed ? CHIP_LABELS[r.chipUsed].short : '',
                    position: 'top',
                    offset: 10,
                    fill: '#818cf8',
                    fontSize: 9,
                    fontWeight: 800,
                    fontFamily: 'var(--font-jetbrains-mono), monospace',
                  }}
                />
              ))}
          </AreaChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-full w-full animate-pulse rounded-lg bg-[var(--bg-subtle)]/60" />
      )}
    </div>
  );
}

function PointsBarChart({
  rows,
  showXPtsLine,
}: {
  rows: ReviewGwRow[];
  showXPtsLine: boolean;
}) {
  const isClient = useIsClient();
  if (rows.length === 0) return null;

  const maxVal = Math.max(
    60,
    ...rows.map((r) => Math.max(r.netPoints, r.overallAvg, showXPtsLine ? r.expectedPts : 0))
  );
  const yMax = Math.ceil((maxVal * 1.15) / 10) * 10;

  return (
    <div
      className="h-64 w-full min-w-0"
      role="img"
      aria-label="Gameweek Net Points compared with Overall Average and Expected Points"
    >
      {isClient ? (
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
          <ComposedChart data={rows} margin={{ top: 24, right: 16, left: -6, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
            <XAxis
              dataKey="gw"
              tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-jetbrains-mono), monospace' }}
              axisLine={{ stroke: 'var(--border-hairline)' }}
              tickLine={false}
            />
            <YAxis
              domain={[0, yMax]}
              width={44}
              tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-jetbrains-mono), monospace' }}
              axisLine={false}
              tickLine={false}
            />
            <RechartsTooltip
              content={<PointsTooltipCard showXPtsLine={showXPtsLine} />}
              cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            />
            <Bar
              dataKey="netPoints"
              radius={[3, 3, 0, 0]}
              maxBarSize={30}
              isAnimationActive={false}
            >
              {rows.map((r) => (
                <Cell
                  key={`bar-${r.gw}`}
                  fill={r.netPoints >= r.overallAvg ? '#10b981' : '#f43f5e'}
                  fillOpacity={0.82}
                />
              ))}
            </Bar>
            <Line
              type="monotone"
              dataKey="overallAvg"
              stroke="#94a3b8"
              strokeWidth={1.8}
              dot={false}
              isAnimationActive={false}
            />
            {showXPtsLine ? (
              <Line
                type="monotone"
                dataKey="expectedPts"
                stroke="#f59e0b"
                strokeWidth={2}
                strokeDasharray="5 3"
                dot={false}
                isAnimationActive={false}
              />
            ) : null}
            {rows
              .filter((r) => Boolean(r.chipUsed))
              .map((r) => (
                <ReferenceDot
                  key={`pt-chip-${r.gw}`}
                  x={r.gw}
                  y={Math.max(0, r.netPoints)}
                  r={0}
                  label={{
                    value: r.chipUsed ? CHIP_LABELS[r.chipUsed].short : '',
                    position: 'top',
                    offset: 6,
                    fill: '#818cf8',
                    fontSize: 9,
                    fontWeight: 800,
                    fontFamily: 'var(--font-jetbrains-mono), monospace',
                  }}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-full w-full animate-pulse rounded-lg bg-[var(--bg-subtle)]/60" />
      )}
    </div>
  );
}

export function SeasonReviewView({
  baseline,
  events,
  fixtures,
  elementsById,
  onInspectPlayer,
  onFocusImport,
}: SeasonReviewViewProps) {
  const [cacheState, setCacheState] = useState<ReviewCacheShape>({ bundles: {} });
  const [loading, setLoading] = useState(!baseline.isDemo);
  const [progressText, setProgressText] = useState<string>('');
  const [failedGws, setFailedGws] = useState<number[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryGws, setRetryGws] = useState<number[] | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const [chartMode, setChartMode] = useState<ChartMode>('rank');
  const [showXPtsLine, setShowXPtsLine] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('gw');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const lastFinishedGw = useMemo(() => {
    let max = 0;
    for (const e of events) {
      if (e.finished && e.id > max) max = e.id;
    }
    return max;
  }, [events]);

  const finishedGwSet = useMemo(() => {
    const s = new Set<number>();
    for (const e of events) {
      if (e.finished) s.add(e.id);
    }
    return s;
  }, [events]);

  const targetGws = useMemo(() => {
    if (baseline.isDemo || lastFinishedGw < 1) return [];
    const start = Math.max(1, baseline.startedEvent || 1);
    const out: number[] = [];
    for (let g = start; g <= lastFinishedGw; g++) out.push(g);
    return out;
  }, [baseline.isDemo, baseline.startedEvent, lastFinishedGw]);

  useEffect(() => {
    if (baseline.isDemo || targetGws.length === 0) return;

    let cancelled = false;
    const entryId = baseline.entryId;

    (async () => {
      const local = readReviewCache(entryId);
      if (!cancelled) setCacheState(local);

      const gwsToFetch =
        retryGws && retryGws.length > 0
          ? retryGws
          : targetGws.filter((gw) => !local.bundles[gw]);

      const needMeta = !local.history || !local.transfers;

      if (gwsToFetch.length === 0 && !needMeta) {
        if (!cancelled) {
          setLoading(false);
          setProgressText('');
          setFailedGws([]);
          setErrorMsg(null);
        }
        return;
      }

      const chunks =
        gwsToFetch.length > 0
          ? chunkArray(gwsToFetch, CHUNK_SIZE)
          : [[targetGws[targetGws.length - 1]]];

      let working: ReviewCacheShape = {
        bundles: { ...local.bundles },
        history: local.history,
        transfers: local.transfers,
      };
      const nextFailed = new Set<number>();

      try {
        for (let i = 0; i < chunks.length; i++) {
          if (cancelled) return;
          const chunk = chunks[i];
          const label =
            chunk.length > 1
              ? `Loading GW ${chunk[0]}–${chunk[chunk.length - 1]}…`
              : `Loading GW ${chunk[0]}…`;
          setProgressText(label);

          const includeMetaParam = i === 0 && needMeta ? '&includeMeta=1' : '';
          const res = await fetch(
            `/api/fpl/review/${entryId}?gws=${chunk.join(',')}${includeMetaParam}`
          );
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            if (chunks.length === 1 && Object.keys(working.bundles).length === 0) {
              throw new Error(body.error || `Review API failed (HTTP ${res.status})`);
            }
            for (const g of chunk) nextFailed.add(g);
            continue;
          }

          const payload = (await res.json()) as ReviewApiPayload;
          const updatedBundles = { ...working.bundles };
          for (const b of payload.bundles) {
            if (finishedGwSet.has(b.gw)) {
              updatedBundles[b.gw] = b;
            }
          }
          working = {
            bundles: updatedBundles,
            history: payload.history ?? working.history,
            transfers: payload.transfers ?? working.transfers,
          };

          for (const fg of payload.failedGws ?? []) nextFailed.add(fg);

          // Persist only completed GWs cleanly
          writeReviewCache(entryId, working);
          if (!cancelled) {
            setCacheState({
              bundles: { ...working.bundles },
              history: working.history,
              transfers: working.transfers,
            });
          }
        }

        if (!cancelled) {
          setFailedGws([...nextFailed].sort((a, b) => a - b));
          setErrorMsg(null);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load season review.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setProgressText('');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [baseline.entryId, baseline.isDemo, targetGws, finishedGwSet, retryGws, retryNonce]);

  const historyCurrent = cacheState.history?.current;
  const historyChips = cacheState.history?.chips;

  const review = useMemo(() => {
    const bundleList = Object.values(cacheState.bundles).sort((a, b) => a.gw - b.gw);
    return buildSeasonReview({
      historyCurrent: historyCurrent ?? [],
      chipsUsed: historyChips ?? baseline.usedChips,
      transfers: cacheState.transfers ?? [],
      gwBundles: bundleList,
      events,
      fixtures,
      elementsById,
    });
  }, [
    cacheState.bundles,
    historyCurrent,
    historyChips,
    cacheState.transfers,
    baseline.usedChips,
    events,
    fixtures,
    elementsById,
  ]);

  const sortedRows = useMemo(() => {
    const copy = [...review.rows];
    copy.sort((a, b) => {
      let av = 0;
      let bv = 0;
      switch (sortKey) {
        case 'gw':
          av = a.gw;
          bv = b.gw;
          break;
        case 'netPoints':
          av = a.netPoints;
          bv = b.netPoints;
          break;
        case 'overallRank':
          av = a.overallRank ?? Number.MAX_SAFE_INTEGER;
          bv = b.overallRank ?? Number.MAX_SAFE_INTEGER;
          break;
        case 'luckDelta':
          av = a.luckDelta;
          bv = b.luckDelta;
          break;
        case 'benchPointsLeft':
          av = a.benchPointsLeft;
          bv = b.benchPointsLeft;
          break;
        case 'transferRoi3Gw':
          av = a.transferRoi3Gw;
          bv = b.transferRoi3Gw;
          break;
      }
      return sortDir === 'asc' ? av - bv : bv - av;
    });
    return copy;
  }, [review.rows, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'overallRank' ? 'asc' : 'desc');
    }
  };

  if (baseline.isDemo) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center">
        <BarChart3 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          Import your live FPL Team ID to unlock Season Review
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Inspect your overall rank trajectory, captaincy efficiency, transfer ROI,
          hit payback, bench regrets, and Lucky vs. Unlucky realized xPts.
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

  if (lastFinishedGw < 1) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center text-xs text-[var(--text-secondary)]">
        No finished Gameweeks yet — Season Review unlocks once GW1 finishes.
      </div>
    );
  }

  const s = review.summary;
  const loadedTargetCount = targetGws.filter((g) => Boolean(cacheState.bundles[g])).length;

  return (
    <div className="space-y-3">
      {/* Header / Progress Strip */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Season &amp; GW Review
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {loadedTargetCount} / {targetGws.length} finished Gameweeks audited · cached locally per Team ID
          </p>
        </div>

        <div className="flex items-center gap-2">
          {loading ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              {progressText || 'Syncing…'}
            </span>
          ) : null}

          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRetryGws(targetGws);
              setRetryNonce((n) => n + 1);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-55 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-emerald-500" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      {failedGws.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span>
              Could not load GW {failedGws.join(', ')} (available GWs are shown below).
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRetryGws(failedGws);
              setRetryNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold hover:bg-amber-500/20 cursor-pointer"
          >
            Retry missing GWs
          </button>
        </div>
      ) : null}

      {/* 5 Decision Audit KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <div className="surface-card rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Transfer ROI (3-GW)
          </div>
          <div
            className={`mt-1 font-mono text-xl font-extrabold tabular-nums ${
              s.transferRoi3Gw >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-500'
            }`}
          >
            {formatSigned(s.transferRoi3Gw)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            1-GW: {formatSigned(s.transferRoi1Gw)} · {s.regularTransferCount} moves (ex. WC/FH)
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Hit Payback
          </div>
          <div
            className={`mt-1 font-mono text-xl font-extrabold tabular-nums ${
              s.hitPayback.totalHitCost === 0
                ? 'text-[var(--text-primary)]'
                : s.hitPayback.netHitPayback3Gw >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-500'
            }`}
          >
            {s.hitPayback.totalHitCost === 0
              ? 'No Hits'
              : formatSigned(s.hitPayback.netHitPayback3Gw)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            {s.hitPayback.totalHitCost === 0
              ? '0 hits taken'
              : `Cost -${s.hitPayback.totalHitCost} · 1-GW net ${formatSigned(s.hitPayback.netHitPayback1Gw)}`}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Captaincy Efficiency
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[var(--text-primary)]">
            {s.captainEfficiencyPct.toFixed(1)}%
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            {s.actualCaptainPts}/{s.optimalCaptainPts} pts · {s.captainPtsMissed} missed
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Bench Left Behind
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
            {s.totalBenchPointsLeft}
          </div>
          <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            Auto-subs &amp; BB excluded
          </div>
        </div>

        <Tooltip content="Compares actual points against realized underlying expected points using match xG, xA, xCS (exp(-xGC)), and exact Poisson xGC penalty. Saves, DefCon, bonus, cards, and penalties use actual values.">
          <div className="surface-card col-span-2 lg:col-span-1 rounded-xl p-3 cursor-help">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Luck Delta (vs xPts)
            </div>
            <div
              className={`mt-1 flex items-baseline gap-1.5 font-mono text-xl font-extrabold tabular-nums ${
                s.seasonLuckDelta >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-500'
              }`}
            >
              <span>{formatSigned(s.seasonLuckDelta, 1)}</span>
              <span className="font-sans text-[10px] font-semibold uppercase">
                {s.seasonLuckDelta >= 2 ? 'Hot' : s.seasonLuckDelta <= -2 ? 'Unlucky' : 'Fair'}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {s.totalActualPts.toFixed(0)} act vs {s.totalExpectedPts.toFixed(1)} xP
            </div>
          </div>
        </Tooltip>
      </div>

      {/* Toggleable Season SVG Chart */}
      <div className="surface-card rounded-xl p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setChartMode('rank')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                chartMode === 'rank'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Overall Rank
            </button>
            <button
              type="button"
              onClick={() => setChartMode('points')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                chartMode === 'points'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              GW Points
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
            {chartMode === 'points' ? (
              <>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-emerald-500" /> ≥ Avg
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-rose-500" /> &lt; Avg
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-3 bg-slate-400" /> Overall Avg
                </span>
                <button
                  type="button"
                  onClick={() => setShowXPtsLine((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer ${
                    showXPtsLine
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                  }`}
                >
                  xPts Line
                </button>
              </>
            ) : (
              <>
                {s.biggestLuckyGw ? (
                  <span className="rounded bg-emerald-500/12 px-2 py-0.5 font-mono text-emerald-700 dark:text-emerald-300">
                    Luckiest: GW{s.biggestLuckyGw.gw} ({formatSigned(s.biggestLuckyGw.delta, 1)})
                  </span>
                ) : null}
                {s.biggestUnluckyGw ? (
                  <span className="rounded bg-rose-500/12 px-2 py-0.5 font-mono text-rose-600 dark:text-rose-300">
                    Unluckiest: GW{s.biggestUnluckyGw.gw} ({formatSigned(s.biggestUnluckyGw.delta, 1)})
                  </span>
                ) : null}
              </>
            )}
          </div>
        </div>

        {loading && s.gwsLoaded === 0 ? (
          <div className="h-64 w-full animate-pulse rounded-lg bg-[var(--bg-subtle)]/60" />
        ) : chartMode === 'rank' ? (
          <RankCurveChart rows={review.rows} />
        ) : (
          <PointsBarChart rows={review.rows} showXPtsLine={showXPtsLine} />
        )}
      </div>

      {/* GW-by-GW Audit Table */}
      <div className="surface-card overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <span>GW-by-GW Decision Audit</span>
          <span className="font-mono text-[10px] font-normal normal-case text-[var(--text-muted)]">
            Click headers to sort
          </span>
        </div>

        <div className="relative">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                {(
                  [
                    { key: 'gw', label: 'GW' },
                    { key: 'netPoints', label: 'Pts (Net)' },
                    { key: 'overallRank', label: 'Rank' },
                  ] as const
                ).map(({ key, label }) => (
                  <th key={key} className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => handleSort(key)}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {label}
                      <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                    </button>
                  </th>
                ))}
                <th className="px-2 py-2">Chip</th>
                <th className="px-2 py-2">Captain (Act / Best)</th>
                <th className="px-2 py-2">
                  <button
                    type="button"
                    onClick={() => handleSort('benchPointsLeft')}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Bench
                    <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                  </button>
                </th>
                <th className="px-2 py-2">
                  <button
                    type="button"
                    onClick={() => handleSort('transferRoi3Gw')}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Transfers (1G / 3G)
                    <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                  </button>
                </th>
                <th className="px-3 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('luckDelta')}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Act vs xPts (Luck)
                    <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {loading && sortedRows.length === 0
                ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={`sk-${i}`}>
                      <td colSpan={8} className="px-3 py-2.5">
                        <div className="h-4 w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
                      </td>
                    </tr>
                  ))
                : sortedRows.map((row) => {
                const capEl = elementsById.get(row.captainId);
                const bestEl = elementsById.get(row.optimalCaptainId);
                return (
                  <tr
                    key={row.gw}
                    className="hover:bg-[var(--bg-subtle)]/60 transition-colors"
                  >
                    <td className="px-3 py-2 font-mono font-bold tabular-nums">
                      GW{row.gw}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      <span className="font-bold text-[var(--text-primary)]">
                        {row.netPoints}
                      </span>
                      {row.transferCost > 0 ? (
                        <span className="ml-1 text-[10px] text-rose-500">
                          ({row.points}-{row.transferCost})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        {row.rankArrow === 'up' ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-emerald-500" />
                        ) : row.rankArrow === 'down' ? (
                          <ArrowDownRight className="h-3.5 w-3.5 text-rose-500" />
                        ) : (
                          <Minus className="h-3 w-3 text-[var(--text-muted)]" />
                        )}
                        {row.overallRank ? row.overallRank.toLocaleString() : '—'}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      {row.chipUsed ? (
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                          {CHIP_LABELS[row.chipUsed].short}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => capEl && onInspectPlayer(capEl.id)}
                          className="font-semibold text-[var(--text-primary)] hover:underline cursor-pointer"
                        >
                          {capEl?.web_name ?? `#${row.captainId}`}
                        </button>
                        <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                          {row.actualCaptainPts}
                        </span>
                        {row.captainPtsMissed > 0 ? (
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            / {bestEl?.web_name ?? `#${row.optimalCaptainId}`} {row.optimalCaptainPts}
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-bold text-emerald-600 dark:text-emerald-300">
                            BEST
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2 font-mono tabular-nums text-[var(--text-secondary)]">
                      {row.benchPointsLeft}
                    </td>
                    <td className="px-2 py-2">
                      {row.transfers.length === 0 ? (
                        <span className="text-[var(--text-muted)]">Roll</span>
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          {row.transfers.slice(0, 2).map((tr, i) => (
                            <div key={i} className="text-[10.5px]">
                              <span className="text-[var(--text-muted)]">
                                {elementsById.get(tr.outPlayerId)?.web_name ?? tr.outPlayerId}
                              </span>
                              {' → '}
                              <span className="font-semibold text-[var(--text-primary)]">
                                {elementsById.get(tr.inPlayerId)?.web_name ?? tr.inPlayerId}
                              </span>
                              {tr.excludedChip ? (
                                <span className="ml-1 text-[9px] text-indigo-500">
                                  ({CHIP_LABELS[tr.excludedChip].short})
                                </span>
                              ) : null}
                            </div>
                          ))}
                          {row.transfers.length > 2 ? (
                            <span className="text-[9.5px] text-[var(--text-muted)]">
                              +{row.transfers.length - 2} more
                            </span>
                          ) : null}
                          {row.transfers.some((t) => t.excludedChip === null) ? (
                            <span className="font-mono text-[10px] tabular-nums">
                              <span
                                className={
                                  row.transferRoi1Gw >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-500'
                                }
                              >
                                {formatSigned(row.transferRoi1Gw)}
                              </span>
                              {' / '}
                              <span
                                className={
                                  row.transferRoi3Gw >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-500'
                                }
                              >
                                {formatSigned(row.transferRoi3Gw)}
                              </span>
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      <span className="text-[var(--text-primary)]">{row.actualPts}</span>
                      <span className="text-[var(--text-muted)]">
                        {' '}vs {row.expectedPts.toFixed(1)}
                      </span>
                      <span
                        className={`ml-1.5 inline-block min-w-[42px] rounded px-1 py-0.5 text-center text-[10px] font-bold ${
                          row.luckDelta >= 0
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                        }`}
                      >
                        {formatSigned(row.luckDelta, 1)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--bg-surface)] to-transparent md:hidden" />
        </div>
      </div>
    </div>
  );
}
