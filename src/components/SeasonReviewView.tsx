'use client';

import { useMemo, useState, useEffect } from 'react';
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

function RankCurveSvg({ rows }: { rows: ReviewGwRow[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const rankRows = rows.filter((r) => r.overallRank !== null && r.overallRank > 0);
  if (rankRows.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-xs text-[var(--text-muted)]">
        No rank history available yet.
      </div>
    );
  }

  const W = 760;
  const H = 240;
  const padL = 56;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const ranks = rankRows.map((r) => r.overallRank as number);
  const minR = Math.min(...ranks);
  const maxR = Math.max(...ranks);
  const span = Math.max(1, maxR - minR);
  // Add small padding so dots never clip border
  const yMin = Math.max(1, minR - span * 0.08);
  const yMax = maxR + span * 0.08;

  const xOf = (i: number) =>
    rankRows.length === 1 ? padL + innerW / 2 : padL + (i / (rankRows.length - 1)) * innerW;
  // Inverted Y-axis: lower rank (better) sits higher up
  const yOf = (rank: number) => padT + ((rank - yMin) / Math.max(1, yMax - yMin)) * innerH;

  const linePath = rankRows
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(r.overallRank as number).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${xOf(rankRows.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xOf(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const hovered = hoverIdx !== null ? rankRows[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Overall Rank Curve across Gameweeks"
      >
        <defs>
          <linearGradient id="rankAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((val, idx) => {
          const y = yOf(val);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                className="stroke-[var(--border-hairline)]"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[var(--text-muted)] font-mono text-[11px]"
              >
                {formatRank(Math.round(val))}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#rankAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#10b981"
          strokeWidth={2.2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {rankRows.map((r, i) => {
          const x = xOf(i);
          const y = yOf(r.overallRank as number);
          const color =
            r.rankArrow === 'up'
              ? '#10b981'
              : r.rankArrow === 'down'
                ? '#f43f5e'
                : '#94a3b8';
          const isHovered = hoverIdx === i;
          return (
            <g
              key={r.gw}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {/* Wider invisible hit target */}
              <rect
                x={x - Math.max(10, innerW / Math.max(2, rankRows.length) / 2)}
                y={padT}
                width={Math.max(20, innerW / Math.max(1, rankRows.length))}
                height={innerH + padB}
                fill="transparent"
              />
              {r.chipUsed ? (
                <g transform={`translate(${x}, ${Math.max(12, y - 16)})`}>
                  <rect
                    x={-11}
                    y={-8}
                    width={22}
                    height={13}
                    rx={3}
                    className="fill-indigo-600"
                  />
                  <text
                    x={0}
                    y={1.5}
                    textAnchor="middle"
                    className="fill-white font-mono text-[8px] font-bold"
                  >
                    {CHIP_LABELS[r.chipUsed].short}
                  </text>
                </g>
              ) : null}
              <circle
                cx={x}
                cy={y}
                r={isHovered ? 5.5 : 3.6}
                fill={color}
                className="stroke-[var(--bg-surface)]"
                strokeWidth={1.5}
              />
              <text
                x={x}
                y={H - 11}
                textAnchor="middle"
                className="fill-[var(--text-muted)] font-mono text-[10.5px]"
              >
                {r.gw}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && hoverIdx !== null ? (
        <div
          className={`pointer-events-none absolute top-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur-sm ${
            hoverIdx >= Math.floor(rankRows.length / 2) ? 'left-14' : 'right-3'
          }`}
        >
          <div className="flex items-center gap-2 font-mono font-bold text-[var(--text-primary)]">
            <span>GW {hovered.gw}</span>
            {hovered.chipUsed ? (
              <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] text-indigo-600 dark:text-indigo-300">
                {CHIP_LABELS[hovered.chipUsed].short}
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
            Rank: <strong className="text-[var(--text-primary)]">{hovered.overallRank?.toLocaleString()}</strong> · Net: <strong className="text-[var(--text-primary)]">{hovered.netPoints}</strong>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PointsBarSvg({
  rows,
  showXPtsLine,
}: {
  rows: ReviewGwRow[];
  showXPtsLine: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (rows.length === 0) return null;

  const W = 760;
  const H = 240;
  const padL = 44;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const maxVal = Math.max(
    60,
    ...rows.map((r) => Math.max(r.netPoints, r.overallAvg, showXPtsLine ? r.expectedPts : 0))
  );
  // Add ~15% ceiling headroom so tall bars and chip badges never crowd the top line
  const yMax = Math.ceil((maxVal * 1.15) / 10) * 10;

  const slotW = innerW / rows.length;
  const barW = Math.min(28, Math.max(8, slotW * 0.56));
  const xCenter = (i: number) => padL + slotW * i + slotW / 2;
  const yOf = (v: number) => padT + (1 - Math.max(0, v) / Math.max(1, yMax)) * innerH;

  const avgPath = rows
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${xCenter(i).toFixed(1)} ${yOf(r.overallAvg).toFixed(1)}`)
    .join(' ');
  const xpPath = rows
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${xCenter(i).toFixed(1)} ${yOf(r.expectedPts).toFixed(1)}`)
    .join(' ');

  const yTicks = [0, Math.round(yMax / 2), yMax];
  const hovered = hoverIdx !== null ? rows[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Gameweek Net Points compared with Overall Average and Expected Points"
      >
        {yTicks.map((val, idx) => {
          const y = yOf(val);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                className="stroke-[var(--border-hairline)]"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[var(--text-muted)] font-mono text-[11px]"
              >
                {val}
              </text>
            </g>
          );
        })}

        {rows.map((r, i) => {
          const cx = xCenter(i);
          const y = yOf(r.netPoints);
          const h = Math.max(2, padT + innerH - y);
          const beatAvg = r.netPoints >= r.overallAvg;
          const isHovered = hoverIdx === i;
          return (
            <g
              key={r.gw}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <rect
                x={cx - slotW / 2}
                y={padT}
                width={slotW}
                height={innerH + padB}
                fill="transparent"
              />
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx={3}
                className={
                  beatAvg
                    ? isHovered
                      ? 'fill-emerald-400'
                      : 'fill-emerald-500/80'
                    : isHovered
                      ? 'fill-rose-400'
                      : 'fill-rose-500/70'
                }
              />
              {r.chipUsed ? (
                <g transform={`translate(${cx}, ${Math.max(12, y - 10)})`}>
                  <rect
                    x={-11}
                    y={-8}
                    width={22}
                    height={13}
                    rx={3}
                    className="fill-indigo-600"
                  />
                  <text
                    x={0}
                    y={1.5}
                    textAnchor="middle"
                    className="fill-white font-mono text-[8px] font-bold"
                  >
                    {CHIP_LABELS[r.chipUsed].short}
                  </text>
                </g>
              ) : null}
              <text
                x={cx}
                y={H - 11}
                textAnchor="middle"
                className="fill-[var(--text-muted)] font-mono text-[10.5px]"
              >
                {r.gw}
              </text>
            </g>
          );
        })}

        <path
          d={avgPath}
          fill="none"
          stroke="#94a3b8"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        {showXPtsLine ? (
          <path
            d={xpPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={2}
            strokeDasharray="5 3"
            strokeLinejoin="round"
          />
        ) : null}
      </svg>

      {hovered && hoverIdx !== null ? (
        <div
          className={`pointer-events-none absolute top-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur-sm ${
            hoverIdx >= Math.floor(rows.length / 2) ? 'left-12' : 'right-3'
          }`}
        >
          <div className="font-mono font-bold text-[var(--text-primary)]">
            GW {hovered.gw}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
            Net: <strong className="text-[var(--text-primary)]">{hovered.netPoints}</strong> · Avg: {hovered.overallAvg}
            {showXPtsLine ? (
              <>
                {' '}· xPts: <strong className="text-amber-500">{hovered.expectedPts.toFixed(1)}</strong>{' '}
                ({formatSigned(hovered.luckDelta, 1)})
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SeasonReviewView({
  baseline,
  events,
  fixtures,
  elementsById,
  onInspectPlayer,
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
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Inspect your overall rank trajectory, captaincy efficiency, transfer ROI,
          hit payback, bench regrets, and Lucky vs. Unlucky realized xPts.
        </p>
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

  return (
    <div className="space-y-3">
      {/* Header / Progress Strip */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Season &amp; GW Review
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {s.gwsLoaded} / {targetGws.length} finished Gameweeks audited · cached locally per Team ID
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

        <div
          className="surface-card col-span-2 lg:col-span-1 rounded-xl p-3"
          title="Compares actual points against realized underlying expected points using match xG, xA, xCS (exp(-xGC)), and exact Poisson xGC penalty. Saves, DefCon, bonus, cards, and penalties use actual values."
        >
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

        {chartMode === 'rank' ? (
          <RankCurveSvg rows={review.rows} />
        ) : (
          <PointsBarSvg rows={review.rows} showXPtsLine={showXPtsLine} />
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
              {sortedRows.map((row) => {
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
