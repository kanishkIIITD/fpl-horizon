'use client';

import { useEffect } from 'react';
import { Columns2, X } from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import {
  getTransferMomentum,
  getYellowCardRisk,
  isDefConStandout,
} from '@/engine/signals';
import { getFdrClasses, getStatusMeta, isPer90Qualified } from '@/lib/fplVisuals';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { ClubCrestImg, PlayerPhotoImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type { ClubProjectionsResult } from '@/engine/projections';
import type {
  FplElement,
  FplTeam,
  ProjectionBreakdown,
  TemplateSnapshot,
} from '@/types/fpl';

interface PlayerCompareModalProps {
  open: boolean;
  playerIds: number[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  playerBreakdowns: Map<number, Map<number, ProjectionBreakdown>>;
  clubProjections: ClubProjectionsResult;
  templateSnapshot: TemplateSnapshot | null;
  activeGw: number;
  horizonGws: number[];
  totalPlayers?: number;
  onRemovePlayer: (id: number) => void;
  onClose: () => void;
}

function bestIndexes(
  values: number[],
  higherIsBetter = true,
  eligible?: boolean[]
): Set<number> {
  const winners = new Set<number>();
  const validIndices = values
    .map((_, idx) => idx)
    .filter((idx) => (eligible ? eligible[idx] : true));
  if (validIndices.length < 2) {
    if (validIndices.length === 1 && eligible && values.length >= 2) {
      winners.add(validIndices[0]);
    }
    return winners;
  }
  const validVals = validIndices.map((idx) => values[idx]);
  const target = higherIsBetter ? Math.max(...validVals) : Math.min(...validVals);
  const allEqual = validVals.every((v) => Math.abs(v - target) < 1e-6);
  if (allEqual) return winners;
  validIndices.forEach((idx) => {
    if (Math.abs(values[idx] - target) < 1e-6) winners.add(idx);
  });
  return winners;
}

export function PlayerCompareModal({
  open,
  playerIds,
  elementsById,
  teamsById,
  playerBreakdowns,
  clubProjections,
  templateSnapshot,
  activeGw,
  horizonGws,
  totalPlayers,
  onRemovePlayer,
  onClose,
}: PlayerCompareModalProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const players = playerIds
    .map((id) => elementsById.get(id))
    .filter((el): el is FplElement => el !== undefined);

  if (players.length < 2) return null;

  const hasGkp = players.some((p) => p.element_type === 1);
  const rows = players.map((el) => {
    const team = teamsById.get(el.team);
    const bMap = playerBreakdowns.get(el.id);
    const nextBr = bMap?.get(activeGw);
    const nextXPts = nextBr?.totalXPts ?? 0;
    const horizonXPts = horizonGws.reduce(
      (s, gw) => s + (bMap?.get(gw)?.totalXPts ?? 0),
      0
    );
    const priceM = el.now_cost / 10;
    const value = priceM > 0 ? horizonXPts / priceM : 0;
    const own = Number.parseFloat(el.selected_by_percent) || 0;
    const eo = templateSnapshot?.players[el.id]?.effectiveOwnershipPct;
    const xg90 =
      el.expected_goals_per_90 !== undefined
        ? el.expected_goals_per_90
        : el.minutes > 0
          ? ((Number.parseFloat(el.expected_goals) || 0) / el.minutes) * 90
          : 0;
    const xa90 =
      el.expected_assists_per_90 !== undefined
        ? el.expected_assists_per_90
        : el.minutes > 0
          ? ((Number.parseFloat(el.expected_assists) || 0) / el.minutes) * 90
          : 0;
    const dc90 = el.defensive_contribution_per_90 ?? 0;
    const bps90 = el.minutes > 0 && el.bps !== undefined ? (el.bps / el.minutes) * 90 : 0;
    const saves90 = el.saves_per_90 ?? 0;
    const mp = clubProjections.matchesPlayedByTeam.get(el.team) ?? 0;
    const ycRisk = getYellowCardRisk(el, mp);
    const momentum = getTransferMomentum(el, totalPlayers);
    const defConWatch = isDefConStandout(el);
    const status = getStatusMeta(el.status);

    return {
      el,
      team,
      nextBr,
      nextXPts,
      horizonXPts,
      value,
      own,
      eo,
      xg90,
      xa90,
      dc90,
      bps90,
      saves90,
      ycRisk,
      momentum,
      defConWatch,
      status,
    };
  });

  const bestPrice = bestIndexes(rows.map((r) => r.el.now_cost), false);
  const bestNext = bestIndexes(rows.map((r) => r.nextXPts));
  const bestHorizon = bestIndexes(rows.map((r) => r.horizonXPts));
  const bestVal = bestIndexes(rows.map((r) => r.value));
  const bestXMins = bestIndexes(rows.map((r) => r.nextBr?.xMins ?? 0));
  const qualifiedFlags = rows.map((r) => isPer90Qualified(r.el));
  const bestXg90 = bestIndexes(
    rows.map((r) => r.xg90),
    true,
    qualifiedFlags
  );
  const bestXa90 = bestIndexes(
    rows.map((r) => r.xa90),
    true,
    qualifiedFlags
  );
  const bestDc90 = bestIndexes(
    rows.map((r) => r.dc90),
    true,
    qualifiedFlags
  );
  const bestBps90 = bestIndexes(
    rows.map((r) => r.bps90),
    true,
    qualifiedFlags
  );
  const bestSaves90 = bestIndexes(
    rows.map((r) => r.saves90),
    true,
    rows.map((r) => r.el.element_type === 1 && isPer90Qualified(r.el))
  );

  const renderPer90Cell = (
    el: FplElement,
    val: number,
    decimals: number,
    isQualified: boolean
  ) => {
    if (isQualified) return val.toFixed(decimals);
    if (el.minutes > 0) {
      return (
        <Tooltip
          content={`Low sample (${el.minutes} season mins, ${val.toFixed(decimals)} raw/90)`}
        >
          <span className="cursor-help text-[var(--text-muted)]">—</span>
        </Tooltip>
      );
    }
    return <span className="text-[var(--text-muted)]">—</span>;
  };

  const cellClass = (isBest: boolean) =>
    isBest
      ? 'bg-emerald-500/12 font-bold text-emerald-700 dark:text-emerald-300'
      : 'text-[var(--text-primary)]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Compare players side by side"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Columns2 className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Side-by-Side Player Comparison ({players.length} players · GW {activeGw}–
              {horizonGws[horizonGws.length - 1]})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player comparison modal"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
            <table className="w-full min-w-[580px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70">
                  <th className="w-36 px-3 py-3 text-left text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Metric
                  </th>
                  {rows.map(({ el, team }) => (
                    <th key={el.id} className="px-3 py-3 text-center align-top">
                      <div className="relative flex flex-col items-center gap-1">
                        {players.length > 2 ? (
                          <button
                            type="button"
                            onClick={() => onRemovePlayer(el.id)}
                            title={`Remove ${el.web_name}`}
                            className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        ) : null}
                        <PlayerPhotoImg
                          playerCode={el.code}
                          name={el.web_name}
                          className="h-14 w-14 object-contain object-bottom drop-shadow"
                        />
                        <div className="flex items-center gap-1">
                          <ClubCrestImg
                            teamCode={team?.code ?? el.team_code}
                            teamShort={team?.short_name ?? ''}
                            size={16}
                          />
                          <span className="font-bold text-[var(--text-primary)]">
                            {el.web_name}
                          </span>
                        </div>
                        <span className="rounded bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--text-secondary)]">
                          {POSITION_SHORT[el.element_type]} · {team?.short_name}
                        </span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-[11.5px] tabular-nums">
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">Price</td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestPrice.has(i))}`}>
                      {formatMoney(r.el.now_cost)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    Own / Active EO
                  </td>
                  {rows.map((r) => (
                    <td key={r.el.id} className="px-3 py-2 text-center text-[var(--text-primary)]">
                      {r.own.toFixed(1)}%
                      {r.eo !== undefined ? (
                        <span className="ml-1 font-semibold text-indigo-600 dark:text-indigo-300">
                          / {r.eo.toFixed(1)}%
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    GW {activeGw} xPts
                  </td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestNext.has(i))}`}>
                      {r.nextXPts.toFixed(2)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    {horizonGws.length}-GW xPts
                  </td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestHorizon.has(i))}`}>
                      {r.horizonXPts.toFixed(1)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    Value (xPts / £m)
                  </td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestVal.has(i))}`}>
                      {r.value.toFixed(2)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    Projected xMins
                  </td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestXMins.has(i))}`}>
                      {r.nextBr?.xMins ?? 0}m
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    6-GW Play Profile
                  </td>
                  {rows.map((r) => {
                    const rf = r.el.recentForm;
                    return (
                      <td key={r.el.id} className="px-3 py-2 text-center text-[var(--text-secondary)]">
                        {rf
                          ? rf.ewmPlayRate !== undefined && rf.ewmMinsWhenPlayed !== undefined
                            ? `${Math.round(rf.ewmPlayRate * 100)}% · ${Math.round(rf.ewmMinsWhenPlayed)}m`
                            : `${Math.round(rf.ewmMins)}m`
                          : 'Season avg'}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">xG / 90</td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestXg90.has(i))}`}>
                      {renderPer90Cell(r.el, r.xg90, 2, qualifiedFlags[i])}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">xA / 90</td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestXa90.has(i))}`}>
                      {renderPer90Cell(r.el, r.xa90, 2, qualifiedFlags[i])}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">DefCon / 90</td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestDc90.has(i))}`}>
                      {renderPer90Cell(r.el, r.dc90, 1, qualifiedFlags[i])}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">BPS / 90</td>
                  {rows.map((r, i) => (
                    <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestBps90.has(i))}`}>
                      {renderPer90Cell(r.el, r.bps90, 1, qualifiedFlags[i])}
                    </td>
                  ))}
                </tr>
                {hasGkp ? (
                  <tr>
                    <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">Saves / 90</td>
                    {rows.map((r, i) => (
                      <td key={r.el.id} className={`px-3 py-2 text-center ${cellClass(bestSaves90.has(i))}`}>
                        {r.el.element_type === 1
                          ? renderPer90Cell(r.el, r.saves90, 2, qualifiedFlags[i])
                          : '—'}
                      </td>
                    ))}
                  </tr>
                ) : null}
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    Signals &amp; Flags
                  </td>
                  {rows.map((r) => {
                    const sharePct =
                      r.nextBr?.xgShareMult !== undefined &&
                      Math.abs(r.nextBr.xgShareMult - 1) >= 0.02
                        ? Math.round((r.nextBr.xgShareMult - 1) * 100)
                        : null;
                    return (
                      <td key={r.el.id} className="px-2 py-2 text-center font-sans">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {r.status ? (
                            <span className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${r.status.badgeClass}`}>
                              {r.status.label}
                            </span>
                          ) : null}
                          {r.ycRisk.level ? (
                            <span
                              title={r.ycRisk.tooltip}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                r.ycRisk.level === 'ban_imminent'
                                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                  : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {r.ycRisk.label}
                            </span>
                          ) : null}
                          {r.momentum.direction !== 'neutral' ? (
                            <span
                              title={r.momentum.tooltip}
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                                r.momentum.direction === 'rising_fast'
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {r.momentum.direction === 'rising_fast' ? '↑ Rising' : '↓ Falling'}
                            </span>
                          ) : null}
                          {r.defConWatch ? (
                            <span className="rounded border border-sky-500/40 bg-sky-500/12 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                              DefCon
                            </span>
                          ) : null}
                          {r.nextBr?.promotedPenaltyTaker ? (
                            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                              Promoted Pen
                            </span>
                          ) : null}
                          {sharePct !== null ? (
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                sharePct > 0
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {sharePct > 0 ? `+${sharePct}%` : `${sharePct}%`} xG
                            </span>
                          ) : null}
                          {!r.status &&
                          !r.ycRisk.level &&
                          r.momentum.direction === 'neutral' &&
                          !r.defConWatch &&
                          !r.nextBr?.promotedPenaltyTaker &&
                          sharePct === null ? (
                            <span className="text-[10px] text-[var(--text-muted)]">Clean</span>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                    Fixture Run
                  </td>
                  {rows.map((r) => (
                    <td key={r.el.id} className="px-2 py-2">
                      <div className="flex flex-wrap justify-center gap-1">
                        {horizonGws.map((gw) => {
                          const ms = clubProjections.byTeamGw.get(r.el.team)?.get(gw) ?? [];
                          if (ms.length === 0) {
                            return (
                              <span
                                key={gw}
                                className="rounded border border-zinc-500/40 bg-zinc-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-[var(--text-muted)]"
                              >
                                BGW
                              </span>
                            );
                          }
                          return ms.slice(0, 2).map((m) => (
                            <span
                              key={`${gw}-${m.fixtureId}`}
                              title={`GW${gw}: ${m.opponentShort} (${m.isHome ? 'H' : 'A'}) · xG ${m.projectedGoalsFor.toFixed(1)} · CS ${Math.round(m.cleanSheetProb * 100)}%${m.oddsBlended ? ' · Odds' : ''}`}
                              className={`relative inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-bold leading-none ${getFdrClasses(m.difficulty)}`}
                            >
                              {m.opponentShort}({m.isHome ? 'H' : 'A'})
                              {m.oddsBlended ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                              ) : null}
                            </span>
                          ));
                        })}
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
