'use client';

import { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Columns2,
  Crown,
  Edit3,
  Lock,
  Minus,
  Plus,
  Repeat2,
  RotateCcw,
  Star,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import {
  getTransferMomentum,
  getYellowCardRisk,
  isDefConStandout,
} from '@/engine/signals';
import { getStatusMeta, isPer90Qualified } from '@/lib/fplVisuals';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { ClubCrestImg, PlayerPhotoImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type { ClubProjectionsResult } from '@/engine/projections';
import type {
  FplElement,
  FplTeam,
  ProjectionBreakdown,
  TemplatePlayerStat,
} from '@/types/fpl';

export interface DrawerOwnedContext {
  sellingPriceTenths: number;
  bankTenths: number;
  isStarter: boolean;
  isCaptain: boolean;
  isViceCaptain: boolean;
  benchIndex: number | null;
  onTransferOut: () => void;
  onStartSwap: () => void;
  onMoveBench: (direction: 'left' | 'right') => void;
  onSetCaptain: () => void;
  onSetViceCaptain: () => void;
  onAdjustSellingPrice: (nextTenths: number) => void;
  onOpenOverrides: () => void;
}

interface PlayerDetailDrawerProps {
  element: FplElement | null;
  team: FplTeam | undefined;
  breakdownsByGw: Map<number, ProjectionBreakdown> | undefined;
  gws: number[];
  activeGw?: number;
  clubProjections?: ClubProjectionsResult;
  templateStat?: TemplatePlayerStat;
  isWatched: boolean;
  isLocked: boolean;
  isExcluded: boolean;
  isCompared?: boolean;
  teamMatchesPlayed?: number;
  totalPlayers?: number;
  minutesOverride: number | undefined;
  ownedContext?: DrawerOwnedContext;
  onClose: () => void;
  onToggleWatchlist: (id: number) => void;
  onToggleLock: (id: number) => void;
  onToggleExclude: (id: number) => void;
  onToggleCompare?: (id: number) => void;
  onSetMinutesOverride: (id: number, mins: number | undefined) => void;
}

export function PlayerDetailDrawer({
  element,
  team,
  breakdownsByGw,
  gws,
  activeGw,
  clubProjections,
  templateStat,
  isWatched,
  isLocked,
  isExcluded,
  isCompared = false,
  teamMatchesPlayed,
  totalPlayers,
  minutesOverride,
  ownedContext,
  onClose,
  onToggleWatchlist,
  onToggleLock,
  onToggleExclude,
  onToggleCompare,
  onSetMinutesOverride,
}: PlayerDetailDrawerProps) {
  useBodyScrollLock(Boolean(element));

  useEffect(() => {
    if (!element) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [element, onClose]);

  if (!element) return null;

  const status = getStatusMeta(element.status);
  const xg = Number.parseFloat(element.expected_goals) || 0;
  const xa = Number.parseFloat(element.expected_assists) || 0;
  const xgi = Number.parseFloat(element.expected_goal_involvements) || 0;
  const xgc = Number.parseFloat(element.expected_goals_conceded) || 0;
  const gDelta = element.goals_scored - xg;
  const bps90 =
    element.minutes > 0 && element.bps !== undefined
      ? (element.bps / element.minutes) * 90
      : 0;
  const xgi90 =
    element.expected_goal_involvements_per_90 !== undefined
      ? element.expected_goal_involvements_per_90
      : element.minutes > 0
        ? (xgi / element.minutes) * 90
        : 0;
  const defcon90 = element.defensive_contribution_per_90 ?? 0;
  const per90Qualified = isPer90Qualified(element);
  const netTr = (element.transfers_in_event ?? 0) - (element.transfers_out_event ?? 0);
  const mp =
    teamMatchesPlayed ??
    clubProjections?.matchesPlayedByTeam.get(element.team) ??
    0;
  const ycRisk = getYellowCardRisk(element, mp);
  const momentum = getTransferMomentum(element, totalPlayers);
  const dcStandout = isDefConStandout(element);
  const horizonTotal = gws.reduce(
    (s, gw) => s + (breakdownsByGw?.get(gw)?.totalXPts ?? 0),
    0
  );
  const showSavesCol = gws.some(
    (gw) => (breakdownsByGw?.get(gw)?.savePts ?? 0) > 0
  );
  const showCardsCol = gws.some(
    (gw) => (breakdownsByGw?.get(gw)?.cardPenalty ?? 0) < 0
  );
  const displayGw = activeGw ?? gws[0];
  const activeBr = displayGw !== undefined ? breakdownsByGw?.get(displayGw) : undefined;
  const activeShareDeltaPct =
    activeBr?.xgShareMult !== undefined && Math.abs(activeBr.xgShareMult - 1) >= 0.02
      ? Math.round((activeBr.xgShareMult - 1) * 100)
      : null;
  const isBenchOutfield =
    ownedContext !== undefined &&
    !ownedContext.isStarter &&
    (ownedContext.benchIndex ?? 0) >= 1;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${element.web_name} analytics drawer`}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col overflow-hidden border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hero Header with Real Player Cutout & Crest */}
        <div className="relative flex items-end justify-between gap-3 border-b border-[var(--border-hairline)] bg-gradient-to-br from-[var(--bg-subtle)] via-[var(--bg-surface)] to-[var(--bg-surface)] px-4 pt-4 pb-0">
          <div className="flex items-end gap-3 min-w-0">
            <PlayerPhotoImg
              playerCode={element.code}
              name={`${element.first_name} ${element.second_name}`}
              className="h-24 w-24 shrink-0 object-contain object-bottom drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
            />
            <div className="pb-3 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
                  {POSITION_SHORT[element.element_type]}
                </span>
                <ClubCrestImg
                  teamCode={team?.code ?? element.team_code}
                  teamShort={team?.short_name ?? ''}
                  size={18}
                />
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {team?.name}
                </span>
              </div>
              <h2 className="mt-1 truncate text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                {element.first_name} {element.second_name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                <span className="font-bold text-[var(--text-primary)]">
                  {formatMoney(element.now_cost)}
                </span>
                <span className="text-[var(--text-muted)]">
                  Own {element.selected_by_percent}%
                </span>
                {templateStat ? (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                    EO {templateStat.effectiveOwnershipPct.toFixed(1)}%
                  </span>
                ) : null}
                {element.penalties_order === 1 ? (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                    PEN #1
                  </span>
                ) : null}
                {element.corners_and_indirect_freekicks_order === 1 ? (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                    CK #1
                  </span>
                ) : null}
                {element.direct_freekicks_order === 1 ? (
                  <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[9px] font-bold text-purple-700 dark:text-purple-300">
                    FK #1
                  </span>
                ) : null}
                {ycRisk.level ? (
                  <Tooltip content={ycRisk.tooltip}>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${
                        ycRisk.level === 'ban_imminent'
                          ? 'border-amber-500/55 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {ycRisk.label}
                    </span>
                  </Tooltip>
                ) : null}
                {momentum.direction !== 'neutral' ? (
                  <Tooltip content={momentum.tooltip}>
                    <span
                      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-bold ${
                        momentum.direction === 'rising_fast'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {momentum.direction === 'rising_fast' ? (
                        <TrendingUp className="h-2.5 w-2.5" />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5" />
                      )}
                      {momentum.label}
                    </span>
                  </Tooltip>
                ) : null}
                {dcStandout ? (
                  <Tooltip content={`DefCon standout (${defcon90.toFixed(1)}/90)`}>
                    <span className="rounded border border-sky-500/40 bg-sky-500/12 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                      DefCon Watch
                    </span>
                  </Tooltip>
                ) : null}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player drawer"
            className="mb-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {status ? (
            <div className={`rounded-lg border px-3 py-2 text-xs font-medium ${status.badgeClass}`}>
              <strong>{status.label}</strong>
              {element.news ? ` — ${element.news}` : ''}
            </div>
          ) : null}

          {/* Squad Actions Bar (only for players owned in active GW) */}
          {ownedContext ? (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <span>Squad Actions</span>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  Sell <strong className="text-[var(--text-primary)]">{formatMoney(ownedContext.sellingPriceTenths)}</strong> · Max{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatMoney(ownedContext.bankTenths + ownedContext.sellingPriceTenths)}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={ownedContext.onTransferOut}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer transition-colors"
                >
                  <Repeat2 className="h-3.5 w-3.5" />
                  Transfer Out
                </button>
                <button
                  type="button"
                  onClick={ownedContext.onStartSwap}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-emerald-500/15 cursor-pointer transition-colors"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-500" />
                  Swap / Bench
                </button>

                {isBenchOutfield ? (
                  <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <button
                      type="button"
                      disabled={ownedContext.benchIndex === 1}
                      onClick={() => ownedContext.onMoveBench('left')}
                      className="inline-flex h-8 w-8 items-center justify-center hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
                      title="Move earlier in bench order"
                      aria-label="Move earlier in bench order"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <div className="h-8 w-px bg-[var(--border-hairline)]" />
                    <button
                      type="button"
                      disabled={ownedContext.benchIndex === 3}
                      onClick={() => ownedContext.onMoveBench('right')}
                      className="inline-flex h-8 w-8 items-center justify-center hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
                      title="Move later in bench order"
                      aria-label="Move later in bench order"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                {ownedContext.isStarter ? (
                  <>
                    <button
                      type="button"
                      disabled={ownedContext.isCaptain}
                      onClick={ownedContext.onSetCaptain}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-amber-400 disabled:border-[var(--border-strong)]/60 disabled:bg-[var(--bg-subtle)] disabled:text-slate-600 dark:disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Crown className="h-3.5 w-3.5 text-amber-500" />
                      {ownedContext.isCaptain ? 'Captain' : 'Make Captain'}
                    </button>
                    <button
                      type="button"
                      disabled={ownedContext.isViceCaptain}
                      onClick={ownedContext.onSetViceCaptain}
                      className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-slate-400 disabled:opacity-45 cursor-pointer"
                    >
                      {ownedContext.isViceCaptain ? 'Vice-Capt' : 'Make VC'}
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/20 pt-2">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Edit Selling Price
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <button
                      type="button"
                      onClick={() =>
                        ownedContext.onAdjustSellingPrice(
                          Math.max(10, ownedContext.sellingPriceTenths - 1)
                        )
                      }
                      aria-label="Decrease selling price by 0.1m"
                      className="inline-flex h-7 w-7 items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="min-w-[54px] px-2 text-center font-mono text-[11px] font-bold tabular-nums text-[var(--text-primary)]">
                      {formatMoney(ownedContext.sellingPriceTenths)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        ownedContext.onAdjustSellingPrice(ownedContext.sellingPriceTenths + 1)
                      }
                      aria-label="Increase selling price by 0.1m"
                      className="inline-flex h-7 w-7 items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={ownedContext.onOpenOverrides}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" />
                    Overrides
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Co-Pilot Controls + Watchlist Star */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Watchlist &amp; Optimizer Co-Pilot
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onToggleWatchlist(element.id)}
                className={[
                  'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer transition-colors',
                  isWatched
                    ? 'border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-amber-400',
                ].join(' ')}
              >
                <Star className={`h-3.5 w-3.5 ${isWatched ? 'fill-current' : ''}`} />
                {isWatched ? 'Watching' : 'Watch'}
              </button>
              <button
                type="button"
                onClick={() => onToggleLock(element.id)}
                className={[
                  'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer transition-colors',
                  isLocked
                    ? 'border-emerald-500 bg-emerald-600 text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-emerald-500',
                ].join(' ')}
              >
                <Lock className="h-3.5 w-3.5" />
                {isLocked ? 'Locked' : 'Lock'}
              </button>
              <button
                type="button"
                onClick={() => onToggleExclude(element.id)}
                className={[
                  'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer transition-colors',
                  isExcluded
                    ? 'border-rose-500 bg-rose-600 text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-rose-500',
                ].join(' ')}
              >
                <Ban className="h-3.5 w-3.5" />
                {isExcluded ? 'Excluded' : 'Exclude'}
              </button>
              {onToggleCompare ? (
                <button
                  type="button"
                  onClick={() => onToggleCompare(element.id)}
                  className={[
                    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer transition-colors',
                    isCompared
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-indigo-400',
                  ].join(' ')}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  {isCompared ? 'Comparing' : 'Compare'}
                </button>
              ) : null}
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Override Expected Minutes:{' '}
                  <strong className="font-mono text-[var(--text-primary)] tabular-nums">
                    {minutesOverride !== undefined ? `${minutesOverride} min` : 'Auto'}
                  </strong>
                </span>
                {minutesOverride !== undefined ? (
                  <button
                    type="button"
                    onClick={() => onSetMinutesOverride(element.id, undefined)}
                    className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Reset
                  </button>
                ) : null}
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={
                  minutesOverride !== undefined
                    ? minutesOverride
                    : breakdownsByGw?.get(gws[0])?.xMins ?? 0
                }
                onChange={(e) =>
                  onSetMinutesOverride(element.id, Number(e.target.value))
                }
                className="mt-1.5 w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          </div>

          {/* Season Stats Grid */}
          <div>
            <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Underlying Season Stats ({element.minutes} mins · {element.starts} starts)
            </h3>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-center">
              {[
                { label: 'Pts', value: String(element.total_points) },
                { label: 'Form', value: element.form },
                { label: 'xG', value: xg.toFixed(2) },
                { label: 'xA', value: xa.toFixed(2) },
                { label: 'xGI', value: xgi.toFixed(2) },
                {
                  label: 'xGI / 90',
                  value: per90Qualified ? xgi90.toFixed(2) : '—',
                  tone: per90Qualified ? '' : 'text-[var(--text-muted)]',
                  title:
                    !per90Qualified && element.minutes > 0
                      ? `Low sample (${element.minutes} season mins, ${xgi90.toFixed(2)} raw/90)`
                      : undefined,
                },
                { label: 'xGC', value: xgc.toFixed(2) },
                {
                  label: 'DefCon / 90',
                  value: per90Qualified ? defcon90.toFixed(1) : '—',
                  tone: per90Qualified ? '' : 'text-[var(--text-muted)]',
                  title:
                    !per90Qualified && element.minutes > 0
                      ? `Low sample (${element.minutes} season mins, ${defcon90.toFixed(1)} raw/90)`
                      : undefined,
                },
                {
                  label: 'BPS / 90',
                  value: per90Qualified ? bps90.toFixed(1) : '—',
                  tone: per90Qualified ? '' : 'text-[var(--text-muted)]',
                  title:
                    !per90Qualified && element.minutes > 0
                      ? `Low sample (${element.minutes} season mins, ${bps90.toFixed(1)} raw/90)`
                      : undefined,
                },
                {
                  label: 'G − xG',
                  value: `${gDelta >= 0 ? '+' : ''}${gDelta.toFixed(2)}`,
                  tone:
                    gDelta > 0.5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : gDelta < -0.5
                        ? 'text-rose-600 dark:text-rose-400'
                        : '',
                },
                {
                  label: 'Net Tr. GW',
                  value: `${netTr >= 0 ? '+' : ''}${(netTr / 1000).toFixed(1)}k`,
                  tone:
                    netTr >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400',
                  icon: netTr >= 0 ? TrendingUp : TrendingDown,
                },
                {
                  label: 'Horizon xPts',
                  value: horizonTotal.toFixed(1),
                  tone: 'text-emerald-600 dark:text-emerald-400',
                },
                ...(element.recentForm
                  ? [
                      {
                        label: '6-GW Play',
                        value:
                          element.recentForm.ewmPlayRate !== undefined &&
                          element.recentForm.ewmMinsWhenPlayed !== undefined
                            ? `${Math.round(element.recentForm.ewmPlayRate * 100)}% · ${Math.round(element.recentForm.ewmMinsWhenPlayed)}m`
                            : `${Math.round(element.recentForm.ewmMins)}m`,
                        title: `Last ${element.recentForm.gwsIncluded} GWs (EWM): ${Math.round((element.recentForm.ewmPlayRate ?? 0) * 100)}% play rate, ${Math.round(element.recentForm.ewmMinsWhenPlayed ?? element.recentForm.ewmMins)} mins when played (${element.recentForm.recentMinutes} total mins).`,
                      },
                    ]
                  : []),
              ].map((stat) => {
                const card = (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5"
                  >
                    <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                      {stat.label}
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-xs font-bold tabular-nums text-[var(--text-primary)] ${stat.tone ?? ''}`}
                    >
                      {stat.value}
                    </div>
                  </div>
                );
                return 'title' in stat && stat.title ? (
                  <Tooltip key={stat.label} content={stat.title}>
                    {card}
                  </Tooltip>
                ) : (
                  card
                );
              })}
            </div>
          </div>

          {/* Transparent Per-GW xPts Breakdown */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Per-GW xPts Breakdown (Poisson / Dixon-Coles)
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                {activeBr?.promotedPenaltyTaker ? (
                  <Tooltip content={`GW${displayGw}: Listed #1 penalty taker is unavailable or reduced — inherits backup penalty duty.`}>
                    <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                      Promoted Pen Taker
                    </span>
                  </Tooltip>
                ) : null}
                {activeShareDeltaPct !== null ? (
                  <Tooltip content={`GW${displayGw}: Team-λ active attacking share renormalization from unavailable or overridden teammates.`}>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums ${
                        activeShareDeltaPct > 0
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {activeShareDeltaPct > 0 ? `+${activeShareDeltaPct}%` : `${activeShareDeltaPct}%`} xG Share
                    </span>
                  </Tooltip>
                ) : null}
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
              <table className="w-full min-w-[420px] border-collapse font-mono text-[11px] tabular-nums">
                <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-sans text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-2 py-1.5 text-left font-semibold">GW</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Opp</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">xM</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">App</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">Att</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">CS</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">GC</th>
                    {showSavesCol ? (
                      <th className="px-1.5 py-1.5 text-right font-semibold">Sav</th>
                    ) : null}
                    <th className="px-1.5 py-1.5 text-right font-semibold">DC</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">Bon</th>
                    {showCardsCol ? (
                      <th className="px-1.5 py-1.5 text-right font-semibold">Crd</th>
                    ) : null}
                    <th className="px-2 py-1.5 text-right font-bold text-[var(--text-primary)]">
                      xPts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                  {gws.map((gw) => {
                    const b = breakdownsByGw?.get(gw);
                    if (!b) return null;
                    const isOddsBlended =
                      clubProjections?.byTeamGw
                        .get(element.team)
                        ?.get(gw)
                        ?.some((m) => Boolean(m.oddsBlended)) ?? false;
                    return (
                      <tr key={gw}>
                        <td className="px-2 py-1.5 font-bold text-[var(--text-primary)] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            GW{gw}
                            {isOddsBlended ? (
                              <Tooltip content="Blended with Dixon-Coles bookmaker implied goals & clean sheets">
                                <span className="rounded bg-indigo-500/18 px-1 py-0.5 font-sans text-[8px] font-bold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                                  Odds
                                </span>
                              </Tooltip>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-[10px] text-[var(--text-secondary)]">
                          {b.opponentsLabel}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[var(--text-secondary)]">
                          {b.xMins}
                        </td>
                        <td className="px-1.5 py-1.5 text-right">{b.appearancePts.toFixed(1)}</td>
                        <td className="px-1.5 py-1.5 text-right">{b.attackPts.toFixed(1)}</td>
                        <td className="px-1.5 py-1.5 text-right">{b.cleanSheetPts.toFixed(1)}</td>
                        <td
                          className={`px-1.5 py-1.5 text-right ${
                            Math.abs(b.goalsConcededPenalty) >= 0.05
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {Math.abs(b.goalsConcededPenalty) >= 0.05
                            ? b.goalsConcededPenalty.toFixed(1)
                            : '0.0'}
                        </td>
                        {showSavesCol ? (
                          <td className="px-1.5 py-1.5 text-right">{b.savePts.toFixed(1)}</td>
                        ) : null}
                        <td className="px-1.5 py-1.5 text-right">{b.defConPts.toFixed(1)}</td>
                        <td className="px-1.5 py-1.5 text-right">{b.bonusPts.toFixed(1)}</td>
                        {showCardsCol ? (
                          <td
                            className={`px-1.5 py-1.5 text-right ${
                              Math.abs(b.cardPenalty) >= 0.05
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {Math.abs(b.cardPenalty) >= 0.05
                              ? b.cardPenalty.toFixed(1)
                              : '0.0'}
                          </td>
                        ) : null}
                        <td className="px-2 py-1.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {b.totalXPts.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
