'use client';

import { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Info,
  Search,
  Star,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  formatMoney,
  MAX_PLAYERS_PER_CLUB,
  POSITION_SHORT,
} from '@/engine/constants';
import { getAverageDifficulty } from '@/engine/rules';
import {
  getTransferMomentum,
  getYellowCardRisk,
  isDefConStandout,
} from '@/engine/signals';
import {
  comparePer90Desc,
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
  ManualOverrides,
  PlayerFixturePill,
  PositionId,
  ProjectionBreakdown,
  ResolvedGameweek,
  TemplateSnapshot,
} from '@/types/fpl';

type MarketSort =
  | 'xpts5'
  | 'total_points'
  | 'form'
  | 'defcon90'
  | 'price_desc'
  | 'price_asc'
  | 'ownership'
  | 'xgi'
  | 'fdr5';

const PAGE_SIZE = 30;

interface TransferMarketProps {
  elements: FplElement[];
  teams: FplTeam[];
  teamsById: Map<number, FplTeam>;
  elementsById: Map<number, FplElement>;
  gwData: ResolvedGameweek;
  overrides: ManualOverrides;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  playerXPts: Map<number, Map<number, number>>;
  playerBreakdowns?: Map<number, Map<number, ProjectionBreakdown>>;
  matchesPlayedByTeam?: Map<number, number>;
  totalPlayers?: number;
  compareIds?: number[];
  templateSnapshot: TemplateSnapshot | null;
  pendingTransferOutId: number | null;
  watchlistIds: number[];
  initialQuery?: string;
  initialClubId?: number | 'all';
  onCancelTransferOut: () => void;
  onInspectPlayer: (id: number) => void;
  onToggleCompare?: (id: number) => void;
  onOpenCompare?: () => void;
  onTransferIn: (outPlayerId: number, inPlayerId: number) => void;
  onToggleWatchlist: (playerId: number) => void;
}

export function TransferMarket({
  elements,
  teams,
  teamsById,
  elementsById,
  gwData,
  overrides,
  fixtureIndex,
  playerXPts,
  playerBreakdowns,
  matchesPlayedByTeam,
  totalPlayers,
  compareIds = [],
  templateSnapshot,
  pendingTransferOutId,
  watchlistIds,
  initialQuery = '',
  initialClubId = 'all',
  onCancelTransferOut,
  onInspectPlayer,
  onToggleCompare,
  onOpenCompare,
  onTransferIn,
  onToggleWatchlist,
}: TransferMarketProps) {
  const [query, setQuery] = useState(initialQuery);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [posOverride, setPosOverride] = useState<{
    token: number | null;
    value: PositionId | 'all';
  } | null>(null);
  const [clubFilter, setClubFilter] = useState<number | 'all'>(initialClubId);
  const [affordableOverride, setAffordableOverride] = useState<{
    token: number | null;
    value: boolean;
  } | null>(null);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState<MarketSort>('xpts5');
  const [page, setPage] = useState(0);

  const pendingOutEl = pendingTransferOutId
    ? elementsById.get(pendingTransferOutId)
    : undefined;
  const pendingOutResolved = pendingTransferOutId
    ? gwData.players[pendingTransferOutId]
    : undefined;

  const budgetTenths =
    pendingOutResolved !== undefined
      ? gwData.bankTenths + pendingOutResolved.sellingPriceTenths
      : gwData.bankTenths;

  const positionFilter: PositionId | 'all' =
    posOverride && posOverride.token === pendingTransferOutId
      ? posOverride.value
      : pendingOutEl
        ? pendingOutEl.element_type
        : 'all';

  const affordableOnly: boolean =
    affordableOverride && affordableOverride.token === pendingTransferOutId
      ? affordableOverride.value
      : pendingTransferOutId !== null;

  const ownedSet = useMemo(() => new Set(gwData.squadIds), [gwData.squadIds]);
  const watchSet = useMemo(() => new Set(watchlistIds), [watchlistIds]);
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

  const fdrEndGw = Math.min(38, gwData.gw + 4);

  const avgFdrByTeam = useMemo(() => {
    const map = new Map<number, number>();
    for (const t of teams) {
      map.set(t.id, getAverageDifficulty(t.id, gwData.gw, fdrEndGw, fixtureIndex));
    }
    return map;
  }, [teams, gwData.gw, fdrEndGw, fixtureIndex]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{ el: FplElement; price: number; xPtsGw: number; xPts5: number }> = [];
    const activePos: PositionId | 'all' =
      posOverride && posOverride.token === pendingTransferOutId
        ? posOverride.value
        : pendingOutEl
          ? pendingOutEl.element_type
          : 'all';
    const activeAffordable =
      affordableOverride && affordableOverride.token === pendingTransferOutId
        ? affordableOverride.value
        : pendingTransferOutId !== null;

    for (const el of elements) {
      if (el.removed || !el.can_select) continue;
      if (activePos !== 'all' && el.element_type !== activePos) continue;
      if (clubFilter !== 'all' && el.team !== clubFilter) continue;
      if (onlyAvailable && el.status !== 'a') continue;

      const price = Math.max(
        10,
        el.now_cost + (overrides.futurePriceDeltasByPlayerId[el.id] ?? 0)
      );
      if (activeAffordable && price > budgetTenths) continue;

      if (q) {
        const team = teamsById.get(el.team);
        const hay = `${el.web_name} ${el.first_name} ${el.second_name} ${team?.name ?? ''} ${team?.short_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const pMap = playerXPts.get(el.id);
      const xPtsGw = pMap?.get(gwData.gw) ?? 0;
      const xPts5 = gwCols.reduce((s, g) => s + (pMap?.get(g) ?? 0), 0);
      list.push({ el, price, xPtsGw, xPts5 });
    }

    list.sort((a, b) => {
      switch (sortBy) {
        case 'xpts5':
          return b.xPts5 - a.xPts5 || b.el.total_points - a.el.total_points;
        case 'total_points':
          return b.el.total_points - a.el.total_points || a.price - b.price;
        case 'form':
          return (
            (Number.parseFloat(b.el.form) || 0) -
            (Number.parseFloat(a.el.form) || 0)
          );
        case 'defcon90':
          return comparePer90Desc(
            a.el,
            b.el,
            a.el.defensive_contribution_per_90 ?? 0,
            b.el.defensive_contribution_per_90 ?? 0
          );
        case 'price_desc':
          return b.price - a.price || b.el.total_points - a.el.total_points;
        case 'price_asc':
          return a.price - b.price || b.el.total_points - a.el.total_points;
        case 'ownership':
          return (
            (Number.parseFloat(b.el.selected_by_percent) || 0) -
            (Number.parseFloat(a.el.selected_by_percent) || 0)
          );
        case 'xgi':
          return (
            (Number.parseFloat(b.el.expected_goal_involvements) || 0) -
            (Number.parseFloat(a.el.expected_goal_involvements) || 0)
          );
        case 'fdr5':
          return (
            (avgFdrByTeam.get(a.el.team) ?? 99) -
              (avgFdrByTeam.get(b.el.team) ?? 99) ||
            b.xPts5 - a.xPts5
          );
      }
    });
    return list;
  }, [
    elements,
    posOverride,
    affordableOverride,
    pendingTransferOutId,
    pendingOutEl,
    clubFilter,
    onlyAvailable,
    budgetTenths,
    query,
    teamsById,
    overrides.futurePriceDeltasByPlayerId,
    playerXPts,
    gwData.gw,
    gwCols,
    sortBy,
    avgFdrByTeam,
  ]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    positionFilter !== 'all' ||
    clubFilter !== 'all' ||
    affordableOnly ||
    onlyAvailable;

  const resetAllFilters = () => {
    setQuery('');
    setPosOverride({ token: pendingTransferOutId, value: 'all' });
    setClubFilter('all');
    setAffordableOverride({ token: pendingTransferOutId, value: false });
    setOnlyAvailable(false);
    setPage(0);
  };

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE
  );

  return (
    <div className="flex h-full flex-col gap-2">
      {pendingOutEl && pendingOutResolved ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-xs">
          <div className="min-w-0">
            <div className="font-semibold text-rose-700 dark:text-rose-300 truncate">
              Replacing: {pendingOutEl.web_name} ({formatMoney(pendingOutResolved.sellingPriceTenths)}) · Max {formatMoney(budgetTenths)}
            </div>
            <div className="text-[10px] text-[var(--text-secondary)] tabular-nums">
              {POSITION_SHORT[pendingOutEl.element_type]} · Bank {formatMoney(gwData.bankTenths)} + Sell {formatMoney(pendingOutResolved.sellingPriceTenths)}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelTransferOut}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-rose-500/40 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
            title="Cancel transfer out"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <div className="space-y-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search player or club..."
            aria-label="Search transfer market"
            className="h-7 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-7 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500 focus:outline-none"
          />
          {query.length > 0 ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                setPage(0);
                searchInputRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {(['all', 1, 2, 3, 4] as const).map((pos) => (
            <button
              key={String(pos)}
              type="button"
              onClick={() => {
                setPosOverride({ token: pendingTransferOutId, value: pos });
                setPage(0);
              }}
              className={[
                'flex-1 rounded border py-1 text-[10px] font-semibold transition-colors cursor-pointer',
                positionFilter === pos
                  ? 'border-emerald-500 bg-emerald-600 text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              {pos === 'all' ? 'ALL' : POSITION_SHORT[pos]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={clubFilter === 'all' ? 'all' : String(clubFilter)}
            onChange={(e) => {
              setClubFilter(e.target.value === 'all' ? 'all' : Number(e.target.value));
              setPage(0);
            }}
            aria-label="Filter by club"
            className="h-7 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-primary)] focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">All Clubs</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.short_name} — {t.name}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as MarketSort);
              setPage(0);
            }}
            aria-label="Sort players"
            className="h-7 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-primary)] focus:border-emerald-500 focus:outline-none"
          >
            <option value="xpts5">Sort: xPts (5 GW)</option>
            <option value="total_points">Sort: Total Pts</option>
            <option value="form">Sort: Form</option>
            <option value="defcon90">Sort: DefCon/90</option>
            <option value="xgi">Sort: xGI</option>
            <option value="price_desc">Sort: Price High</option>
            <option value="price_asc">Sort: Price Low</option>
            <option value="ownership">Sort: Ownership %</option>
            <option value="fdr5">Sort: Next 5 FDR</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-start gap-4 pt-0.5 text-[10px] text-[var(--text-secondary)]">
          <label className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={affordableOnly}
              onChange={(e) => {
                setAffordableOverride({
                  token: pendingTransferOutId,
                  value: e.target.checked,
                });
                setPage(0);
              }}
              className="accent-emerald-600"
            />
            Affordable ({formatMoney(budgetTenths)})
          </label>

          <label className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => {
                setOnlyAvailable(e.target.checked);
                setPage(0);
              }}
              className="accent-emerald-600"
            />
            Available only
          </label>
        </div>

        {hasActiveFilters ? (
          <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-hairline)] pt-1.5">
            {query.trim().length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setPage(0);
                }}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span className="max-w-[100px] truncate">&ldquo;{query.trim()}&rdquo;</span>
                <X className="h-2.5 w-2.5" />
              </button>
            ) : null}
            {positionFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setPosOverride({ token: pendingTransferOutId, value: 'all' });
                  setPage(0);
                }}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Pos: {POSITION_SHORT[positionFilter]}
                <X className="h-2.5 w-2.5" />
              </button>
            ) : null}
            {clubFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setClubFilter('all');
                  setPage(0);
                }}
                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                Club: {teamsById.get(clubFilter)?.short_name ?? `#${clubFilter}`}
                <X className="h-2.5 w-2.5" />
              </button>
            ) : null}
            {affordableOnly ? (
              <button
                type="button"
                onClick={() => {
                  setAffordableOverride({ token: pendingTransferOutId, value: false });
                  setPage(0);
                }}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Affordable
                <X className="h-2.5 w-2.5" />
              </button>
            ) : null}
            {onlyAvailable ? (
              <button
                type="button"
                onClick={() => {
                  setOnlyAvailable(false);
                  setPage(0);
                }}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Available
                <X className="h-2.5 w-2.5" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={resetAllFilters}
              className="ml-auto text-[9.5px] font-semibold text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between px-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
        <span>{filtered.length} {filtered.length === 1 ? 'player' : 'players'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <span>
            {safePage + 1} / {pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {pageItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-hairline)] p-6 text-center text-xs text-[var(--text-muted)]">
            {hasActiveFilters ? (
              <>
                No matches under current filters —{' '}
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="font-semibold text-emerald-600 underline underline-offset-2 hover:text-emerald-500 dark:text-emerald-400 cursor-pointer"
                >
                  Clear filters
                </button>
              </>
            ) : (
              'No players match the current filters.'
            )}
          </div>
        ) : (
          pageItems.map(({ el, price, xPtsGw, xPts5 }) => {
            const team = teamsById.get(el.team);
            const status = getStatusMeta(el.status);
            const isOwned = ownedSet.has(el.id);
            const isWatched = watchSet.has(el.id);
            const byGw = fixtureIndex.get(el.team);
            const eoPct = templateSnapshot?.players[el.id]?.effectiveOwnershipPct;
            const netTr = (el.transfers_in_event ?? 0) - (el.transfers_out_event ?? 0);
            const netTrFmt = formatNetTransfers(netTr);
            const isDimmed =
              el.status === 'i' ||
              el.status === 's' ||
              el.status === 'u' ||
              el.status === 'n';
            const defcon90 = el.defensive_contribution_per_90 ?? 0;
            const ycRisk = getYellowCardRisk(el, matchesPlayedByTeam?.get(el.team) ?? 0);
            const momentum = getTransferMomentum(el, totalPlayers);
            const dcStandout = isDefConStandout(el);
            const isCompared = compareIds.includes(el.id);
            const sp = [
              el.penalties_order === 1 ? 'P' : '',
              el.corners_and_indirect_freekicks_order === 1 ? 'C' : '',
              el.direct_freekicks_order === 1 ? 'F' : '',
            ].filter(Boolean);
            const br = playerBreakdowns?.get(el.id)?.get(gwData.gw);
            const xgDeltaPct =
              br?.xgShareMult !== undefined && Math.abs(br.xgShareMult - 1) >= 0.02
                ? Math.round((br.xgShareMult - 1) * 100)
                : null;

            const countAfterSwap =
              (clubCounts.get(el.team) ?? 0) -
              (pendingOutEl && pendingOutEl.team === el.team ? 1 : 0);
            const wouldExceedClubCap =
              pendingOutEl !== undefined && countAfterSwap >= MAX_PLAYERS_PER_CLUB;
            const posMatches =
              pendingOutEl !== undefined &&
              pendingOutEl.element_type === el.element_type;
            const canTransferIn =
              pendingOutEl !== undefined &&
              posMatches &&
              !isOwned &&
              !wouldExceedClubCap;

            return (
              <div
                key={el.id}
                className={`rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 transition-colors hover:border-zinc-400 dark:hover:border-zinc-600 ${
                  isDimmed ? 'opacity-75' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <ClubCrestImg
                        teamCode={team?.code ?? el.team_code}
                        teamShort={team?.short_name ?? ''}
                        size={16}
                      />
                      <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                        {POSITION_SHORT[el.element_type]}
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {el.web_name}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {team?.short_name}
                      </span>
                      {sp.length > 0 ? (
                        <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[8px] font-bold text-amber-600 dark:text-amber-300 leading-none">
                          {sp.join('')}
                        </span>
                      ) : null}
                      {br?.promotedPenaltyTaker ? (
                        <Tooltip content={`GW${gwData.gw}: Promoted to penalty duty (listed #1 unavailable or reduced).`}>
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 text-[8px] font-bold text-amber-700 dark:text-amber-300 leading-none">
                            PEN↑
                          </span>
                        </Tooltip>
                      ) : null}
                      {xgDeltaPct !== null ? (
                        <Tooltip content={`GW${gwData.gw}: Team-λ active xG share renormalization from unavailable or overridden teammates.`}>
                          <span
                            className={`rounded border px-1 py-0.5 font-mono text-[8px] font-bold tabular-nums leading-none ${
                              xgDeltaPct > 0
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {xgDeltaPct > 0 ? `+${xgDeltaPct}%` : `${xgDeltaPct}%`} xG
                          </span>
                        </Tooltip>
                      ) : null}
                      {ycRisk.level ? (
                        <Tooltip content={ycRisk.tooltip}>
                          <span
                            className={`rounded border px-1 py-0.5 font-mono text-[8px] font-bold leading-none ${
                              ycRisk.level === 'ban_imminent'
                                ? 'border-amber-500/55 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {ycRisk.label}
                          </span>
                        </Tooltip>
                      ) : null}
                      {momentum.direction === 'rising_fast' ? (
                        <Tooltip content={momentum.tooltip}>
                          <span className="inline-flex text-emerald-500">
                            <TrendingUp className="h-3 w-3" />
                          </span>
                        </Tooltip>
                      ) : momentum.direction === 'falling_fast' ? (
                        <Tooltip content={momentum.tooltip}>
                          <span className="inline-flex text-rose-500">
                            <TrendingDown className="h-3 w-3" />
                          </span>
                        </Tooltip>
                      ) : null}
                      {dcStandout ? (
                        <Tooltip content={`DefCon standout (${defcon90.toFixed(1)}/90)`}>
                          <span className="rounded border border-sky-500/40 bg-sky-500/12 px-1 py-0.5 text-[7.5px] font-bold text-sky-700 dark:text-sky-300 leading-none">
                            DC
                          </span>
                        </Tooltip>
                      ) : null}
                      {status ? (
                        <Tooltip content={`${status.label}${el.news ? `: ${el.news}` : ''}`}>
                          <span className={`h-2 w-2 rounded-full shrink-0 ${status.dotClass}`} />
                        </Tooltip>
                      ) : null}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-secondary)] tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {formatMoney(price)}
                      </span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        xP {xPtsGw.toFixed(1)} · 5G {xPts5.toFixed(1)}
                      </span>
                      {isPer90Qualified(el) ? (
                        <span>DC {defcon90.toFixed(1)}</span>
                      ) : el.minutes > 0 ? (
                        <Tooltip
                          content={`Low sample (${el.minutes} season mins, ${defcon90.toFixed(1)} raw/90)`}
                        >
                          <span className="cursor-help text-[var(--text-muted)]">
                            DC —
                          </span>
                        </Tooltip>
                      ) : (
                        <span className="text-[var(--text-muted)]">DC —</span>
                      )}
                      <span
                        className={
                          netTrFmt.tone === 'positive'
                            ? 'text-emerald-500'
                            : netTrFmt.tone === 'negative'
                              ? 'text-rose-500'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        {netTrFmt.text}
                      </span>
                      {eoPct !== undefined ? (
                        <span className="text-indigo-500 dark:text-indigo-300">
                          EO {eoPct.toFixed(0)}%
                        </span>
                      ) : (
                        <span>{el.selected_by_percent}%</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onInspectPlayer(el.id)}
                      title="Inspect xPts breakdown"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-emerald-400 hover:text-emerald-500 cursor-pointer"
                    >
                      <Info className="h-3 w-3" />
                    </button>

                    {onToggleCompare ? (
                      <button
                        type="button"
                        onClick={() => onToggleCompare(el.id)}
                        title={
                          isCompared
                            ? 'Remove from comparison'
                            : compareIds.length >= 3
                              ? 'Max 3 players in comparison'
                              : 'Add to side-by-side comparison'
                        }
                        disabled={!isCompared && compareIds.length >= 3}
                        className={`inline-flex h-6 w-6 items-center justify-center rounded border cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                          isCompared
                            ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-indigo-400 hover:text-indigo-500'
                        }`}
                      >
                        <Columns2 className="h-3 w-3" />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(el.id)}
                      title={isWatched ? 'Remove from watchlist' : 'Add to watchlist'}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded border cursor-pointer transition-colors ${
                        isWatched
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-500'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-amber-500'
                      }`}
                    >
                      <Star className={`h-3 w-3 ${isWatched ? 'fill-current' : ''}`} />
                    </button>

                    {pendingOutEl ? (
                      <button
                        type="button"
                        disabled={!canTransferIn}
                        onClick={() => onTransferIn(pendingOutEl.id, el.id)}
                        className={[
                          'inline-flex h-6 items-center rounded px-2 text-[10px] font-semibold transition-colors',
                          canTransferIn
                            ? price > budgetTenths
                              ? 'bg-amber-600 text-white hover:bg-amber-500 cursor-pointer'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] cursor-not-allowed',
                        ].join(' ')}
                      >
                        {isOwned ? 'Owned' : wouldExceedClubCap ? '3/3' : 'In'}
                      </button>
                    ) : isOwned ? (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
                        Owned
                      </span>
                    ) : null}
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
                    if (pills.length === 1) {
                      const p = pills[0];
                      return (
                        <div
                          key={g}
                          className={`flex h-4 items-center justify-center rounded border text-[8px] font-bold leading-none ${getFdrClasses(p.difficulty)}`}
                        >
                          {p.opponentShort}({p.isHome ? 'H' : 'A'})
                        </div>
                      );
                    }
                    return (
                      <div key={g} className="flex h-4 flex-col gap-[1px]">
                        {pills.slice(0, 2).map((p) => (
                          <div
                            key={p.fixtureId}
                            className={`flex h-[7.5px] items-center justify-center rounded border text-[6px] font-extrabold leading-none ${getFdrClasses(p.difficulty)}`}
                          >
                            {p.opponentShort}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {onOpenCompare && compareIds.length > 0 ? (
        <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-indigo-500/40 bg-indigo-500/12 px-2.5 py-1.5 text-[11px] shrink-0">
          <div className="min-w-0 truncate text-[var(--text-primary)]">
            <strong className="font-semibold">Compare ({compareIds.length}/3):</strong>{' '}
            <span className="text-[var(--text-secondary)]">
              {compareIds.map((id) => elementsById.get(id)?.web_name ?? `#${id}`).join(', ')}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={compareIds.length < 2}
              onClick={onOpenCompare}
              className="inline-flex h-6 items-center gap-1 rounded bg-indigo-600 px-2 text-[10.5px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-45 cursor-pointer"
            >
              <Columns2 className="h-3 w-3" />
              Compare
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
