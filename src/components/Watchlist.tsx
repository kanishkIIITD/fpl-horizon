'use client';

import { useMemo } from 'react';
import { Star, Trash2 } from 'lucide-react';
import {
  formatMoney,
  MAX_PLAYERS_PER_CLUB,
  POSITION_SHORT,
} from '@/engine/constants';
import { getFdrClasses, getStatusMeta } from '@/lib/fplVisuals';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  FplElement,
  FplTeam,
  ManualOverrides,
  PlayerFixturePill,
  ResolvedGameweek,
} from '@/types/fpl';

interface WatchlistProps {
  watchlistIds: number[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  gwData: ResolvedGameweek;
  overrides: ManualOverrides;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  pendingTransferOutId: number | null;
  onToggleWatchlist: (playerId: number) => void;
  onTransferIn: (outPlayerId: number, inPlayerId: number) => void;
}

export function Watchlist({
  watchlistIds,
  elementsById,
  teamsById,
  gwData,
  overrides,
  fixtureIndex,
  pendingTransferOutId,
  onToggleWatchlist,
  onTransferIn,
}: WatchlistProps) {
  const pendingOutEl = pendingTransferOutId
    ? elementsById.get(pendingTransferOutId)
    : undefined;
  const ownedSet = useMemo(() => new Set(gwData.squadIds), [gwData.squadIds]);
  const clubCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const id of gwData.squadIds) {
      const el = elementsById.get(id);
      if (el) map.set(el.team, (map.get(el.team) ?? 0) + 1);
    }
    return map;
  }, [gwData.squadIds, elementsById]);

  const gwCols = useMemo(
    () =>
      [0, 1, 2, 3, 4]
        .map((offset) => gwData.gw + offset)
        .filter((g) => g <= 38),
    [gwData.gw]
  );

  if (watchlistIds.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-hairline)] p-6 text-center">
        <Star className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
        <p className="text-xs font-medium text-[var(--text-primary)]">
          No players watched yet
        </p>
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
          Click the star icon on any player in the Transfer Market to track their price and fixtures here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-1.5 overflow-y-auto pr-0.5">
      {watchlistIds.map((id) => {
        const el = elementsById.get(id);
        if (!el) return null;
        const team = teamsById.get(el.team);
        const status = getStatusMeta(el.status);
        const price = Math.max(
          10,
          el.now_cost + (overrides.futurePriceDeltasByPlayerId[el.id] ?? 0)
        );
        const byGw = fixtureIndex.get(el.team);
        const isOwned = ownedSet.has(el.id);
        const countAfterSwap =
          (clubCounts.get(el.team) ?? 0) -
          (pendingOutEl && pendingOutEl.team === el.team ? 1 : 0);
        const canBringIn =
          pendingOutEl !== undefined &&
          pendingOutEl.element_type === el.element_type &&
          !isOwned &&
          countAfterSwap < MAX_PLAYERS_PER_CLUB;

        return (
          <div
            key={id}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                    {POSITION_SHORT[el.element_type]}
                  </span>
                  <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {el.web_name}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {team?.short_name}
                  </span>
                  {status ? (
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${status.dotClass}`}
                      title={el.news || status.label}
                    />
                  ) : null}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[10px] tabular-nums text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {formatMoney(price)}
                  </span>
                  <span>Form {el.form}</span>
                  <span>xGI {el.expected_goal_involvements}</span>
                  <span>Pts {el.total_points}</span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {pendingOutEl ? (
                  <button
                    type="button"
                    disabled={!canBringIn}
                    onClick={() => onTransferIn(pendingOutEl.id, el.id)}
                    className="inline-flex h-6 items-center rounded bg-emerald-600 px-2 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isOwned ? 'Owned' : 'In'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(el.id)}
                  title="Remove from watchlist"
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] text-[var(--text-muted)] hover:border-rose-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="mt-1.5 grid grid-cols-5 gap-1">
              {gwCols.map((g) => {
                const pills = byGw?.get(g) ?? [];
                if (pills.length === 0) {
                  return (
                    <div
                      key={g}
                      className="flex h-4 items-center justify-center rounded border border-zinc-500/40 bg-zinc-500/15 text-[8px] font-semibold text-[var(--text-muted)]"
                    >
                      BGW
                    </div>
                  );
                }
                const p = pills[0];
                if (pills.length > 1) {
                  const dgwLabel = pills
                    .map(
                      (m) =>
                        `${m.opponentShort} (${m.isHome ? 'H' : 'A'} · FDR ${m.difficulty})`
                    )
                    .join(' · ');
                  return (
                    <Tooltip key={g} content={`GW${g} DGW: ${dgwLabel}`}>
                      <div
                        className={`flex h-4 items-center justify-center rounded border text-[8px] font-bold leading-none cursor-help ${getFdrClasses(p.difficulty)}`}
                      >
                        DGW
                      </div>
                    </Tooltip>
                  );
                }
                return (
                  <div
                    key={g}
                    className={`flex h-4 items-center justify-center rounded border text-[8px] font-bold leading-none ${getFdrClasses(p.difficulty)}`}
                  >
                    {`${p.opponentShort}(${p.isHome ? 'H' : 'A'})`}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
