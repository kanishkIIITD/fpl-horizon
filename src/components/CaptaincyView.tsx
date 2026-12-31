'use client';

import { useMemo } from 'react';
import { AlertTriangle, Crown, Info, Repeat2, Shield, Sparkles, Star } from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import { ClubCrestImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type { ClubProjectionsResult } from '@/engine/projections';
import type {
  FplElement,
  FplTeam,
  ProjectionBreakdown,
  ResolvedGameweek,
  TemplateSnapshot,
} from '@/types/fpl';

interface CaptaincyViewProps {
  gwData: ResolvedGameweek;
  elements: FplElement[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  playerBreakdowns: Map<number, Map<number, ProjectionBreakdown>>;
  clubProjections: ClubProjectionsResult;
  templateSnapshot: TemplateSnapshot | null;
  watchlistIds: number[];
  onSetCaptain: (playerId: number) => void;
  onSetViceCaptain: (playerId: number) => void;
  onInspectPlayer: (playerId: number) => void;
  onToggleWatchlist: (playerId: number) => void;
  onTargetPlayer: (playerName: string) => void;
}

export function CaptaincyView({
  gwData,
  elements,
  elementsById,
  teamsById,
  playerBreakdowns,
  clubProjections,
  templateSnapshot,
  watchlistIds,
  onSetCaptain,
  onSetViceCaptain,
  onInspectPlayer,
  onToggleWatchlist,
  onTargetPlayer,
}: CaptaincyViewProps) {
  const isTC = gwData.activeChip === '3xc';
  const mult = isTC ? 3 : 2;
  const watchSet = useMemo(() => new Set(watchlistIds), [watchlistIds]);
  const ownedSet = useMemo(() => new Set(gwData.squadIds), [gwData.squadIds]);

  const inTeamTop5 = useMemo(() => {
    return gwData.startingIds
      .map((id) => {
        const el = elementsById.get(id);
        const br = playerBreakdowns.get(id)?.get(gwData.gw);
        if (!el || !br) return null;
        const matches = clubProjections.byTeamGw.get(el.team)?.get(gwData.gw) ?? [];
        const oppInfo = matches[0];
        return { el, br, oppInfo, team: teamsById.get(el.team) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.br.totalXPts - a.br.totalXPts)
      .slice(0, 5);
  }, [gwData, elementsById, playerBreakdowns, clubProjections, teamsById]);

  const globalTop15 = useMemo(() => {
    return elements
      .filter((el) => !el.removed && el.can_select)
      .map((el) => {
        const br = playerBreakdowns.get(el.id)?.get(gwData.gw);
        if (!br) return null;
        const own = Number.parseFloat(el.selected_by_percent) || 0;
        const eo = templateSnapshot?.players[el.id]?.effectiveOwnershipPct ?? own;
        const isShield = eo >= 35 || own >= 30;
        return { el, br, own, eo, isShield, team: teamsById.get(el.team) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.br.totalXPts - a.br.totalXPts)
      .slice(0, 15);
  }, [elements, playerBreakdowns, gwData.gw, templateSnapshot, teamsById]);

  const bestInTeam = inTeamTop5[0];
  const currentCapBr = playerBreakdowns.get(gwData.captainId)?.get(gwData.gw);
  const currentCapEl = elementsById.get(gwData.captainId);
  const globalNo1 = globalTop15[0];
  const gapVsBest =
    bestInTeam && currentCapBr
      ? bestInTeam.br.totalXPts - currentCapBr.totalXPts
      : 0;

  return (
    <div className="space-y-3">
      {/* Top Comparison Summary */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Your Best Starter (GW {gwData.gw} · {mult}×)
          </div>
          {bestInTeam ? (
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <div className="text-sm font-bold text-[var(--text-primary)]">
                {bestInTeam.el.web_name}{' '}
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  ({bestInTeam.br.opponentsLabel})
                </span>
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                {(bestInTeam.br.totalXPts * mult).toFixed(1)} xPts
              </div>
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Global #1 Captain (GW {gwData.gw} · {mult}×)
          </div>
          {globalNo1 ? (
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                <span>{globalNo1.el.web_name}</span>
                {ownedSet.has(globalNo1.el.id) ? (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
                    Owned
                  </span>
                ) : (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-300">
                    Unowned
                  </span>
                )}
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-indigo-600 dark:text-indigo-400">
                {(globalNo1.br.totalXPts * mult).toFixed(1)} xPts
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Alert if current captain is suboptimal */}
      {bestInTeam && currentCapEl && bestInTeam.el.id !== currentCapEl.id && gapVsBest > 0.05 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>{bestInTeam.el.web_name}</strong> projects{' '}
              <strong>+{(gapVsBest * mult).toFixed(1)} {mult}× xPts</strong> higher than current captain{' '}
              <strong>{currentCapEl.web_name}</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSetCaptain(bestInTeam.el.id)}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-500 px-2.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
          >
            <Crown className="h-3 w-3" />
            Switch to {bestInTeam.el.web_name}
          </button>
        </div>
      ) : null}

      {/* In-Team Top 5 */}
      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          In-Team Captaincy Ranking (Active XI · Top 5)
        </div>
        <div className="divide-y divide-[var(--border-hairline)]">
          {inTeamTop5.map(({ el, br, oppInfo, team }, idx) => {
            const isC = gwData.captainId === el.id;
            const isVC = gwData.viceCaptainId === el.id;
            return (
              <div
                key={el.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${
                  isC ? 'bg-amber-500/[0.06]' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-5 font-mono text-xs font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                        {POSITION_SHORT[el.element_type]}
                      </span>
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {el.web_name}
                      </span>
                      <ClubCrestImg
                        teamCode={team?.code ?? el.team_code}
                        teamShort={team?.short_name ?? ''}
                        size={16}
                      />
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {team?.short_name}
                      </span>
                      {isC ? (
                        <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-zinc-950">
                          C
                        </span>
                      ) : isVC ? (
                        <span className="rounded-full bg-zinc-300 px-1.5 py-0.5 text-[9px] font-black text-zinc-950">
                          VC
                        </span>
                      ) : null}
                      {br.promotedPenaltyTaker ? (
                        <Tooltip content={`GW${gwData.gw}: Promoted to penalty duty (listed #1 unavailable or reduced).`}>
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 text-[8.5px] font-bold text-amber-700 dark:text-amber-300 leading-none">
                            PEN↑
                          </span>
                        </Tooltip>
                      ) : null}
                      {br.xgShareMult !== undefined && Math.abs(br.xgShareMult - 1) >= 0.02 ? (
                        <Tooltip content={`GW${gwData.gw}: Team-λ active xG share renormalization from unavailable or overridden teammates.`}>
                          <span
                            className={`rounded border px-1 py-0.5 font-mono text-[8.5px] font-bold tabular-nums leading-none ${
                              br.xgShareMult > 1
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {br.xgShareMult > 1
                              ? `+${Math.round((br.xgShareMult - 1) * 100)}%`
                              : `${Math.round((br.xgShareMult - 1) * 100)}%`}{' '}
                            xG
                          </span>
                        </Tooltip>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)] tabular-nums">
                      {br.opponentsLabel}
                      {oppInfo
                        ? ` · Opp xGA ${oppInfo.projectedGoalsFor.toFixed(1)} · CS ${Math.round(oppInfo.cleanSheetProb * 100)}%`
                        : ''}{' '}
                      · Att {br.attackPts.toFixed(1)} · CS {br.cleanSheetPts.toFixed(1)} · DC {br.defConPts.toFixed(1)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right tabular-nums">
                    <div className="font-mono text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                      {(br.totalXPts * mult).toFixed(1)} ({mult}×)
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {br.totalXPts.toFixed(2)} base
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectPlayer(el.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-emerald-500 cursor-pointer"
                    title="Inspect breakdown"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isC}
                    onClick={() => onSetCaptain(el.id)}
                    className="inline-flex h-7 items-center rounded bg-amber-500 px-2 text-[10px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                  >
                    Set C
                  </button>
                  <button
                    type="button"
                    disabled={isVC}
                    onClick={() => onSetViceCaptain(el.id)}
                    className="inline-flex h-7 items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[10px] font-semibold text-[var(--text-primary)] hover:border-zinc-400 disabled:opacity-40 cursor-pointer"
                  >
                    VC
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Global Top 15 */}
      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <span>Global Captaincy Ranking (Premier League Top 15)</span>
          <span className="text-[10px] font-normal normal-case text-[var(--text-muted)]">
            {templateSnapshot
              ? `Using ${templateSnapshot.tier.toUpperCase()} EO%`
              : 'Using overall ownership %'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-xs tabular-nums">
            <thead className="border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="px-3 py-1.5 text-left font-medium">#</th>
                <th className="px-2 py-1.5 text-left font-medium">Player</th>
                <th className="px-2 py-1.5 text-left font-medium">Fixture</th>
                <th className="px-2 py-1.5 text-right font-medium">Price</th>
                <th className="px-2 py-1.5 text-right font-medium">Own / EO</th>
                <th className="px-2 py-1.5 text-center font-medium">Profile</th>
                <th className="px-2 py-1.5 text-right font-medium">{mult}× xPts</th>
                <th className="px-3 py-1.5 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {globalTop15.map(({ el, br, own, eo, isShield, team }, idx) => {
                const isOwned = ownedSet.has(el.id);
                const isWatched = watchSet.has(el.id);
                return (
                  <tr
                    key={el.id}
                    className="hover:bg-[var(--bg-subtle)]/60"
                  >
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectPlayer(el.id)}
                        className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] hover:text-emerald-500 cursor-pointer"
                      >
                        <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                          {POSITION_SHORT[el.element_type]}
                        </span>
                        {el.web_name}
                        <ClubCrestImg
                          teamCode={team?.code ?? el.team_code}
                          teamShort={team?.short_name ?? ''}
                          size={16}
                        />
                        <span className="font-mono text-[10px] font-normal text-[var(--text-muted)]">
                          {team?.short_name}
                        </span>
                        {br.promotedPenaltyTaker ? (
                          <Tooltip content={`GW${gwData.gw}: Promoted to penalty duty (listed #1 unavailable or reduced).`}>
                            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 text-[8px] font-bold text-amber-700 dark:text-amber-300 leading-none">
                              PEN↑
                            </span>
                          </Tooltip>
                        ) : null}
                        {br.xgShareMult !== undefined && Math.abs(br.xgShareMult - 1) >= 0.02 ? (
                          <Tooltip content={`GW${gwData.gw}: Team-λ active xG share renormalization from unavailable or overridden teammates.`}>
                            <span
                              className={`rounded border px-1 py-0.5 font-mono text-[8px] font-bold tabular-nums leading-none ${
                                br.xgShareMult > 1
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {br.xgShareMult > 1
                                ? `+${Math.round((br.xgShareMult - 1) * 100)}%`
                                : `${Math.round((br.xgShareMult - 1) * 100)}%`}{' '}
                              xG
                            </span>
                          </Tooltip>
                        ) : null}
                      </button>
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                      {br.opponentsLabel}
                    </td>
                    <td className="px-2 py-1.5 text-right text-[var(--text-secondary)]">
                      {formatMoney(el.now_cost)}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <span className="text-[var(--text-secondary)]">{own.toFixed(1)}%</span>
                      {templateSnapshot ? (
                        <span className="ml-1 font-semibold text-indigo-500 dark:text-indigo-300">
                          / {eo.toFixed(0)}%
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      {isShield ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold text-sky-600 dark:text-sky-300">
                          <Shield className="h-2.5 w-2.5" />
                          Shield
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded bg-purple-500/15 px-1.5 py-0.5 text-[9px] font-bold text-purple-600 dark:text-purple-300">
                          <Sparkles className="h-2.5 w-2.5" />
                          Upside
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {(br.totalXPts * mult).toFixed(1)}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {isOwned ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
                          Owned
                        </span>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onTargetPlayer(el.web_name)}
                            className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <Repeat2 className="h-2.5 w-2.5" />
                            Target
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleWatchlist(el.id)}
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer ${
                              isWatched
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-500'
                                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-amber-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`h-2.5 w-2.5 ${isWatched ? 'fill-current' : ''}`} />
                            {isWatched ? 'Watching' : 'Watch'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
