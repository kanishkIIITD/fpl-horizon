'use client';

import { useMemo, useState } from 'react';
import { ArrowUpDown, Crown, Info, Repeat2 } from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import {
  formatNetTransfers,
  getFdrClasses,
  getStatusMeta,
  isPer90Qualified,
} from '@/lib/fplVisuals';
import { ClubCrestImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  FplElement,
  FplTeam,
  PlayerFixturePill,
  ResolvedGameweek,
} from '@/types/fpl';

type ListSortKey =
  | 'pos'
  | 'name'
  | 'sell'
  | 'now'
  | 'xpts_gw'
  | 'xpts_5'
  | 'xgi90'
  | 'defcon90'
  | 'net_tr'
  | 'pts';

interface ListViewProps {
  gwData: ResolvedGameweek;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  playerXPts: Map<number, Map<number, number>>;
  selectedPlayerId: number | null;
  onSelectPlayer: (id: number) => void;
  onInspectPlayer: (id: number) => void;
  onStartTransferOut: (id: number) => void;
  onSetCaptain: (id: number) => void;
  onSetViceCaptain: (id: number) => void;
}

export function ListView({
  gwData,
  elementsById,
  teamsById,
  fixtureIndex,
  playerXPts,
  selectedPlayerId,
  onSelectPlayer,
  onInspectPlayer,
  onStartTransferOut,
  onSetCaptain,
  onSetViceCaptain,
}: ListViewProps) {
  const [sortKey, setSortKey] = useState<ListSortKey>('pos');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const gwCols = useMemo(
    () =>
      [0, 1, 2, 3, 4]
        .map((offset) => gwData.gw + offset)
        .filter((g) => g <= 38),
    [gwData.gw]
  );

  const toggleSort = (key: ListSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'pos' || key === 'name' ? 'asc' : 'desc');
    }
  };

  const rows = useMemo(() => {
    const items = gwData.squadIds
      .map((id) => {
        const el = elementsById.get(id);
        const resolved = gwData.players[id];
        if (!el || !resolved) return null;
        const pMap = playerXPts.get(id);
        const xPtsGw = pMap?.get(gwData.gw) ?? 0;
        const xPts5 = gwCols.reduce((s, g) => s + (pMap?.get(g) ?? 0), 0);
        const xgi90 =
          el.expected_goal_involvements_per_90 !== undefined
            ? el.expected_goal_involvements_per_90
            : el.minutes > 0
              ? ((Number.parseFloat(el.expected_goal_involvements) || 0) / el.minutes) * 90
              : 0;
        const defcon90 = el.defensive_contribution_per_90 ?? 0;
        const netTr = (el.transfers_in_event ?? 0) - (el.transfers_out_event ?? 0);
        return {
          el,
          resolved,
          team: teamsById.get(el.team),
          xPtsGw,
          xPts5,
          xgi90,
          defcon90,
          netTr,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    items.sort((a, b) => {
      if (sortKey === 'xgi90' || sortKey === 'defcon90') {
        const qa = isPer90Qualified(a.el) ? 1 : 0;
        const qb = isPer90Qualified(b.el) ? 1 : 0;
        if (qa !== qb) return qb - qa;
        const rateA = sortKey === 'xgi90' ? a.xgi90 : a.defcon90;
        const rateB = sortKey === 'xgi90' ? b.xgi90 : b.defcon90;
        const diff = sortDir === 'asc' ? rateA - rateB : rateB - rateA;
        return diff !== 0 ? diff : b.el.minutes - a.el.minutes;
      }
      let cmp = 0;
      switch (sortKey) {
        case 'pos':
          cmp =
            (a.resolved.isStarter ? 0 : 1) - (b.resolved.isStarter ? 0 : 1) ||
            a.el.element_type - b.el.element_type ||
            (a.resolved.benchIndex ?? 0) - (b.resolved.benchIndex ?? 0);
          break;
        case 'name':
          cmp = a.el.web_name.localeCompare(b.el.web_name);
          break;
        case 'sell':
          cmp = a.resolved.sellingPriceTenths - b.resolved.sellingPriceTenths;
          break;
        case 'now':
          cmp = a.resolved.currentPriceTenths - b.resolved.currentPriceTenths;
          break;
        case 'xpts_gw':
          cmp = a.xPtsGw - b.xPtsGw;
          break;
        case 'xpts_5':
          cmp = a.xPts5 - b.xPts5;
          break;
        case 'net_tr':
          cmp = a.netTr - b.netTr;
          break;
        case 'pts':
          cmp = a.el.total_points - b.el.total_points;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return items;
  }, [gwData, elementsById, teamsById, playerXPts, gwCols, sortKey, sortDir]);

  const sortHeader = (key: ListSortKey, label: string, align = 'text-left') => (
    <th className={`px-2 py-2 font-medium whitespace-nowrap ${align}`}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className="inline-flex items-center gap-0.5 hover:text-[var(--text-primary)] cursor-pointer"
      >
        {label}
        <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
      </button>
    </th>
  );

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="relative">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-xs">
          <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <tr>
              {sortHeader('pos', 'Pos')}
              {sortHeader('name', 'Player')}
              <th className="px-2 py-2 text-left font-medium">Club</th>
              {sortHeader('sell', 'Sell', 'text-right')}
              {sortHeader('now', 'Now', 'text-right')}
              {sortHeader('xpts_gw', `xP ${gwData.gw}`, 'text-right')}
              {sortHeader('xpts_5', 'xP 5GW', 'text-right')}
              {sortHeader('xgi90', 'xGI/90', 'text-right')}
              {sortHeader('defcon90', 'DC/90', 'text-right')}
              <th className="px-1.5 py-2 text-center font-medium">SP</th>
              {sortHeader('net_tr', 'Net Tr.', 'text-right')}
              {sortHeader('pts', 'Pts', 'text-right')}
              <th className="px-1.5 py-2 text-center font-medium">St</th>
              {gwCols.map((g) => (
                <th key={g} className="px-1 py-2 text-center font-medium tabular-nums">
                  GW{g}
                </th>
              ))}
              <th className="px-2 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {rows.map(({ el, resolved, team, xPtsGw, xPts5, xgi90, defcon90, netTr }) => {
              const status = getStatusMeta(el.status);
              const netTrFmt = formatNetTransfers(netTr);
              const isSelected = selectedPlayerId === el.id;
              const byGw = fixtureIndex.get(el.team);
              const sp = [
                el.penalties_order === 1 ? 'P' : '',
                el.corners_and_indirect_freekicks_order === 1 ? 'C' : '',
                el.direct_freekicks_order === 1 ? 'F' : '',
              ].filter(Boolean);

              return (
                <tr
                  key={el.id}
                  onClick={() => onSelectPlayer(el.id)}
                  className={[
                    'transition-colors cursor-pointer',
                    isSelected
                      ? 'bg-emerald-500/10'
                      : !resolved.isStarter
                        ? 'bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]'
                        : 'hover:bg-[var(--bg-subtle)]/70',
                  ].join(' ')}
                >
                  <td className="px-2 py-1.5 font-mono text-[10px] text-[var(--text-secondary)]">
                    <span className="font-semibold">{POSITION_SHORT[el.element_type]}</span>
                    {!resolved.isStarter ? (
                      <span className="ml-1 rounded bg-zinc-500/20 px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                        {resolved.benchIndex === 0 ? 'B0' : `B${resolved.benchIndex}`}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {el.web_name}
                    {resolved.isCaptain ? (
                      <span className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-zinc-950">
                        C
                      </span>
                    ) : resolved.isViceCaptain ? (
                      <span className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-300 text-[9px] font-black text-zinc-950">
                        V
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                    <div className="flex items-center gap-1.5">
                      <ClubCrestImg
                        teamCode={team?.code ?? el.team_code}
                        teamShort={team?.short_name ?? ''}
                        size={18}
                      />
                      <span>{team?.short_name}</span>
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatMoney(resolved.sellingPriceTenths)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                    {formatMoney(resolved.currentPriceTenths)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {xPtsGw.toFixed(1)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                    {xPts5.toFixed(1)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                    {isPer90Qualified(el) ? (
                      xgi90.toFixed(2)
                    ) : el.minutes > 0 ? (
                      <Tooltip
                        content={`Low sample (${el.minutes} season mins, ${xgi90.toFixed(2)} raw/90)`}
                      >
                        <span className="cursor-help text-[var(--text-muted)]">—</span>
                      </Tooltip>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                    {isPer90Qualified(el) ? (
                      defcon90.toFixed(1)
                    ) : el.minutes > 0 ? (
                      <Tooltip
                        content={`Low sample (${el.minutes} season mins, ${defcon90.toFixed(1)} raw/90)`}
                      >
                        <span className="cursor-help text-[var(--text-muted)]">—</span>
                      </Tooltip>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-1.5 py-1.5 text-center">
                    {sp.length > 0 ? (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-300">
                        {sp.join('')}
                      </span>
                    ) : (
                      <span className="text-[10px] text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td
                    className={`px-2 py-1.5 text-right text-[10.5px] font-medium tabular-nums ${
                      netTrFmt.tone === 'positive'
                        ? 'text-emerald-500'
                        : netTrFmt.tone === 'negative'
                          ? 'text-rose-500'
                          : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {netTrFmt.text}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-primary)]">
                    {el.total_points}
                  </td>
                  <td className="px-1.5 py-1.5 text-center">
                    {status ? (
                      <span
                        title={el.news || status.label}
                        className={`inline-block h-2.5 w-2.5 rounded-full ${status.dotClass}`}
                      />
                    ) : (
                      <span className="inline-block h-2 w-2 rounded-full bg-emerald-500/70" />
                    )}
                  </td>
                  {gwCols.map((g) => {
                    const pills = byGw?.get(g) ?? [];
                    if (pills.length === 0) {
                      return (
                        <td key={g} className="px-1 py-1.5 text-center">
                          <span className="inline-flex h-5 w-11 items-center justify-center rounded border border-zinc-500/40 bg-zinc-500/15 text-[8.5px] font-semibold text-[var(--text-muted)]">
                            BGW
                          </span>
                        </td>
                      );
                    }
                    return (
                      <td key={g} className="px-1 py-1.5 text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          {pills.slice(0, 2).map((p) => (
                            <span
                              key={p.fixtureId}
                              className={`inline-flex h-4 w-11 items-center justify-center rounded border text-[8.5px] font-bold leading-none ${getFdrClasses(p.difficulty)}`}
                            >
                              {p.opponentShort}({p.isHome ? 'H' : 'A'})
                            </span>
                          ))}
                        </div>
                      </td>
                    );
                  })}
                  <td
                    className="px-2 py-1.5 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onInspectPlayer(el.id)}
                        title="Inspect xPts breakdown"
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-emerald-400 hover:text-emerald-500 cursor-pointer"
                      >
                        <Info className="h-3 w-3" />
                      </button>
                      {resolved.isStarter ? (
                        <>
                          <button
                            type="button"
                            disabled={resolved.isCaptain}
                            onClick={() => onSetCaptain(el.id)}
                            title="Make Captain"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-amber-400 disabled:opacity-40 cursor-pointer"
                          >
                            <Crown className="h-3 w-3 text-amber-500" />
                          </button>
                          <button
                            type="button"
                            disabled={resolved.isViceCaptain}
                            onClick={() => onSetViceCaptain(el.id)}
                            title="Make Vice-Captain"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[10px] font-bold text-[var(--text-secondary)] hover:border-zinc-400 disabled:opacity-40 cursor-pointer"
                          >
                            V
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onStartTransferOut(el.id)}
                        title="Transfer Out"
                        className="inline-flex h-6 items-center gap-1 rounded bg-rose-600/90 px-1.5 text-[10px] font-medium text-white hover:bg-rose-500 cursor-pointer"
                      >
                        <Repeat2 className="h-3 w-3" />
                        Out
                      </button>
                    </div>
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
  );
}
