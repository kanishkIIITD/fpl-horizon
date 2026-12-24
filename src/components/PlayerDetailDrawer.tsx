'use client';

import { useEffect } from 'react';
import { Ban, Lock, RotateCcw, TrendingDown, TrendingUp, X } from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import { getStatusMeta } from '@/lib/fplVisuals';
import { ClubCrestImg, PlayerPhotoImg } from '@/components/FplAssets';
import type {
  FplElement,
  FplTeam,
  ProjectionBreakdown,
  TemplatePlayerStat,
} from '@/types/fpl';

interface PlayerDetailDrawerProps {
  element: FplElement | null;
  team: FplTeam | undefined;
  breakdownsByGw: Map<number, ProjectionBreakdown> | undefined;
  gws: number[];
  templateStat?: TemplatePlayerStat;
  isLocked: boolean;
  isExcluded: boolean;
  minutesOverride: number | undefined;
  onClose: () => void;
  onToggleLock: (id: number) => void;
  onToggleExclude: (id: number) => void;
  onSetMinutesOverride: (id: number, mins: number | undefined) => void;
}

export function PlayerDetailDrawer({
  element,
  team,
  breakdownsByGw,
  gws,
  templateStat,
  isLocked,
  isExcluded,
  minutesOverride,
  onClose,
  onToggleLock,
  onToggleExclude,
  onSetMinutesOverride,
}: PlayerDetailDrawerProps) {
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
  const netTr = element.transfers_in_event - element.transfers_out_event;
  const horizonTotal = gws.reduce(
    (s, gw) => s + (breakdownsByGw?.get(gw)?.totalXPts ?? 0),
    0
  );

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
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-300">
                    PEN #1
                  </span>
                ) : null}
                {element.corners_and_indirect_freekicks_order === 1 ? (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-600 dark:text-sky-300">
                    CK #1
                  </span>
                ) : null}
                {element.direct_freekicks_order === 1 ? (
                  <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[9px] font-bold text-purple-600 dark:text-purple-300">
                    FK #1
                  </span>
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

          {/* Co-Pilot Controls */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Optimizer Co-Pilot Controls
            </div>
            <div className="flex flex-wrap gap-2">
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
                {isLocked ? 'Locked in Optimizer' : 'Lock in Optimizer'}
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
                {isExcluded ? 'Excluded' : 'Exclude from Optimizer'}
              </button>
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
                    className="inline-flex items-center gap-1 text-[10px] text-amber-500 hover:underline cursor-pointer"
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
                { label: 'xGI / 90', value: xgi90.toFixed(2) },
                { label: 'xGC', value: xgc.toFixed(2) },
                { label: 'DefCon / 90', value: defcon90.toFixed(1) },
                { label: 'BPS / 90', value: bps90.toFixed(1) },
                {
                  label: 'G − xG',
                  value: `${gDelta >= 0 ? '+' : ''}${gDelta.toFixed(2)}`,
                  tone:
                    gDelta > 0.5
                      ? 'text-emerald-500'
                      : gDelta < -0.5
                        ? 'text-rose-500'
                        : '',
                },
                {
                  label: 'Net Tr. GW',
                  value: `${netTr >= 0 ? '+' : ''}${(netTr / 1000).toFixed(1)}k`,
                  tone: netTr >= 0 ? 'text-emerald-500' : 'text-rose-500',
                  icon: netTr >= 0 ? TrendingUp : TrendingDown,
                },
                { label: 'Horizon xPts', value: horizonTotal.toFixed(1), tone: 'text-emerald-500' },
              ].map((stat) => (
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
              ))}
            </div>
          </div>

          {/* Transparent Per-GW xPts Breakdown */}
          <div>
            <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Per-GW xPts Breakdown (Poisson Model)
            </h3>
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
                    <th className="px-1.5 py-1.5 text-right font-semibold">DC</th>
                    <th className="px-1.5 py-1.5 text-right font-semibold">Bon</th>
                    <th className="px-2 py-1.5 text-right font-bold text-[var(--text-primary)]">
                      xPts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                  {gws.map((gw) => {
                    const b = breakdownsByGw?.get(gw);
                    if (!b) return null;
                    return (
                      <tr key={gw}>
                        <td className="px-2 py-1.5 font-bold text-[var(--text-primary)]">
                          GW{gw}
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
                        <td className="px-1.5 py-1.5 text-right text-rose-500">
                          {b.goalsConcededPenalty !== 0 ? b.goalsConcededPenalty.toFixed(1) : '0.0'}
                        </td>
                        <td className="px-1.5 py-1.5 text-right">{b.defConPts.toFixed(1)}</td>
                        <td className="px-1.5 py-1.5 text-right">{b.bonusPts.toFixed(1)}</td>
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
