'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Repeat2, ShieldAlert, Sparkles, Star } from 'lucide-react';
import {
  formatMoney,
  MAX_PLAYERS_PER_CLUB,
  POSITION_SHORT,
  SQUAD_POSITION_COUNTS,
} from '@/engine/constants';
import { ClubJerseyImg } from '@/components/FplAssets';
import { StadiumPitchMarkings } from '@/components/PitchView';
import type {
  FplElement,
  FplTeam,
  PositionId,
  ResolvedGameweek,
  TemplateSnapshot,
  TemplateTier,
} from '@/types/fpl';

interface TemplateViewProps {
  currentGw: number;
  gwData: ResolvedGameweek;
  elements: FplElement[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  templateSnapshot: TemplateSnapshot | null;
  watchlistIds: number[];
  onLoadedSnapshot: (snap: TemplateSnapshot) => void;
  onInspectPlayer: (id: number) => void;
  onToggleWatchlist: (id: number) => void;
  onTargetPlayer: (playerName: string) => void;
}

const TIERS: Array<{ id: TemplateTier; label: string }> = [
  { id: 'overall', label: 'Overall' },
  { id: '1k', label: 'Top 1K' },
  { id: '10k', label: 'Top 10K' },
  { id: '100k', label: 'Top 100K' },
];

export function TemplateView({
  currentGw,
  gwData,
  elements,
  elementsById,
  teamsById,
  templateSnapshot,
  watchlistIds,
  onLoadedSnapshot,
  onInspectPlayer,
  onToggleWatchlist,
  onTargetPlayer,
}: TemplateViewProps) {
  const [loadingTier, setLoadingTier] = useState<TemplateTier | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ownedSet = useMemo(() => new Set(gwData.squadIds), [gwData.squadIds]);
  const watchSet = useMemo(() => new Set(watchlistIds), [watchlistIds]);

  const loadTier = async (tier: TemplateTier) => {
    setLoadingTier(tier);
    setError(null);
    try {
      const res = await fetch(`/api/fpl/template?tier=${tier}&gw=${currentGw}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || `Failed to load ${tier} template.`);
      }
      onLoadedSnapshot(body as TemplateSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template sampling failed.');
    } finally {
      setLoadingTier(null);
    }
  };

  // Build legal 15-man template squad sorted by EO% per position (<= 3 per club)
  const templateSquad = useMemo(() => {
    if (!templateSnapshot) return null;
    const byPos: Record<PositionId, FplElement[]> = { 1: [], 2: [], 3: [], 4: [] };
    const clubCounts = new Map<number, number>();
    const chosen: FplElement[] = [];

    const ranked = elements
      .filter((e) => !e.removed && e.can_select)
      .map((el) => ({
        el,
        stat: templateSnapshot.players[el.id],
        eo: templateSnapshot.players[el.id]?.effectiveOwnershipPct ?? 0,
      }))
      .sort((a, b) => b.eo - a.eo || b.el.total_points - a.el.total_points);

    for (const pos of [1, 2, 3, 4] as PositionId[]) {
      const needed = SQUAD_POSITION_COUNTS[pos];
      for (const item of ranked) {
        if (byPos[pos].length >= needed) break;
        if (item.el.element_type !== pos) continue;
        if ((clubCounts.get(item.el.team) ?? 0) >= MAX_PLAYERS_PER_CLUB) continue;
        byPos[pos].push(item.el);
        chosen.push(item.el);
        clubCounts.set(item.el.team, (clubCounts.get(item.el.team) ?? 0) + 1);
      }
    }

    return { byPos, chosen };
  }, [templateSnapshot, elements]);

  const diffAnalysis = useMemo(() => {
    if (!templateSnapshot || !templateSquad) return null;
    const templateIds = new Set(templateSquad.chosen.map((e) => e.id));
    const matchCount = gwData.squadIds.filter((id) => templateIds.has(id)).length;

    const missingThreats = Object.values(templateSnapshot.players)
      .filter((s) => !ownedSet.has(s.playerId))
      .sort((a, b) => b.effectiveOwnershipPct - a.effectiveOwnershipPct)
      .slice(0, 6)
      .map((stat) => ({ stat, el: elementsById.get(stat.playerId) }))
      .filter((x): x is { stat: typeof x.stat; el: FplElement } => Boolean(x.el));

    const differentials = gwData.squadIds
      .map((id) => ({
        el: elementsById.get(id),
        eo: templateSnapshot.players[id]?.effectiveOwnershipPct ?? 0,
        own: templateSnapshot.players[id]?.ownershipPct ?? 0,
      }))
      .filter((x): x is { el: FplElement; eo: number; own: number } => Boolean(x.el))
      .sort((a, b) => a.eo - b.eo)
      .slice(0, 5);

    return { matchCount, missingThreats, differentials };
  }, [templateSnapshot, templateSquad, gwData.squadIds, ownedSet, elementsById]);

  return (
    <div className="space-y-3">
      {/* Tier Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {TIERS.map((t) => {
            const isActive = templateSnapshot?.tier === t.id;
            const isBusy = loadingTier === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={loadingTier !== null}
                onClick={() => loadTier(t.id)}
                className={[
                  'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium cursor-pointer transition-colors disabled:opacity-60',
                  isActive
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-indigo-400',
                ].join(' ')}
              >
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
          {loadingTier ? (
            <span className="inline-flex items-center gap-1.5 text-indigo-400">
              <Loader2 className="h-3 w-3 animate-spin" />
              Stratified sampling ~120–140 managers across {loadingTier.toUpperCase()}…
            </span>
          ) : templateSnapshot ? (
            templateSnapshot.exact && templateSnapshot.tier !== 'overall' ? (
              <span>
                <strong className="text-emerald-700 dark:text-emerald-400">Exact</strong> ·{' '}
                <strong className="text-[var(--text-primary)]">
                  {templateSnapshot.sampleSize.toLocaleString()}
                </strong>{' '}
                managers · Top {templateSnapshot.tier.toUpperCase()} · GW{templateSnapshot.gw}
              </span>
            ) : templateSnapshot.isSampled ? (
              <span>
                Sampled{' '}
                <strong className="text-[var(--text-primary)]">
                  {templateSnapshot.sampleSize.toLocaleString()}
                </strong>
                {templateSnapshot.marginOfError
                  ? ` · ±${templateSnapshot.marginOfError.toFixed(1)}%`
                  : ''}{' '}
                · Top {templateSnapshot.tier.toUpperCase()} · GW{templateSnapshot.gw}
              </span>
            ) : (
              <span>
                Global ownership ({templateSnapshot.sampleSize.toLocaleString()} teams) · GW{templateSnapshot.gw}
              </span>
            )
          ) : (
            <span>Select a tier to load live Ownership &amp; EO%</span>
          )}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {!templateSnapshot || !templateSquad || !diffAnalysis ? (
        <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center">
          <Sparkles className="mx-auto mb-2 h-7 w-7 text-indigo-400" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Compare your squad against live FPL Template &amp; EO%
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Choose <strong>Overall</strong> (instant), <strong>Top 1K</strong>, <strong>Top 10K</strong>, or <strong>Top 100K</strong> above. Loaded EO% syncs directly to Pitch Cards, Captaincy Hub, and the Optimizer Risk Slider.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
          {/* Template 15-Man Pitch */}
          <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-[0_12px_36px_rgba(0,0,0,0.22)]">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
              <span className="font-bold text-[var(--text-primary)]">
                {templateSnapshot.tier === 'overall'
                  ? 'Overall'
                  : `Top ${templateSnapshot.tier.toUpperCase()}`}{' '}
                Template Squad (Top EO per Position)
              </span>
              <div className="flex items-center gap-3 text-[10px] font-medium text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full ring-2 ring-emerald-400" /> Owned
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full ring-2 ring-amber-400" /> Missing
                </span>
              </div>
            </div>
            <div className="pitch-surface relative flex flex-col gap-3.5 px-2 py-5 sm:gap-5 sm:px-6 sm:py-6">
              <StadiumPitchMarkings />
              {([1, 2, 3, 4] as PositionId[]).map((pos) => (
                <div key={pos} className="relative z-10 flex flex-wrap items-start justify-center gap-1.5 sm:gap-3.5 md:gap-4">
                  {templateSquad.byPos[pos].map((el) => {
                    const team = teamsById.get(el.team);
                    const stat = templateSnapshot.players[el.id];
                    const isOwned = ownedSet.has(el.id);
                    return (
                      <button
                        key={el.id}
                        type="button"
                        onClick={() => onInspectPlayer(el.id)}
                        className={[
                          'flex w-[68px] sm:w-[114px] md:w-[122px] flex-col overflow-hidden rounded-xl border bg-[#131926]/92 text-slate-100 shadow-[0_8px_18px_rgba(0,0,0,0.34)] backdrop-blur-md cursor-pointer transition-transform hover:-translate-y-0.5',
                          isOwned
                            ? 'border-emerald-400/90 ring-2 ring-emerald-400/55'
                            : 'border-amber-400/90 ring-2 ring-amber-400/55',
                        ].join(' ')}
                      >
                        <div className="relative flex h-[54px] sm:h-[62px] w-full items-end justify-center pt-1.5">
                          <ClubJerseyImg
                            teamCode={team?.code ?? el.team_code}
                            teamShort={team?.short_name ?? ''}
                            isGoalkeeper={pos === 1}
                            className="h-[46px] sm:h-[54px] w-auto object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)]"
                          />
                          <span
                            className={`absolute right-1 top-1 rounded px-1 py-[1px] font-mono text-[8px] font-bold leading-none ${
                              isOwned
                                ? 'bg-emerald-500/90 text-zinc-950'
                                : 'bg-amber-400/95 text-zinc-950'
                            }`}
                          >
                            {isOwned ? 'OWN' : 'MISS'}
                          </span>
                        </div>
                        <div className="w-full border-t border-white/10 bg-[#1A2233] px-1 py-1.5 text-center">
                          <div className="truncate text-[9.5px] sm:text-[11.5px] font-bold text-slate-50">
                            {el.web_name}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between px-1 font-mono text-[8px] sm:text-[9.5px] tabular-nums">
                            <span className="text-slate-300">
                              {(stat?.ownershipPct ?? 0).toFixed(0)}%
                            </span>
                            <span className="font-bold text-indigo-300">
                              EO {(stat?.effectiveOwnershipPct ?? 0).toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Diff Panel */}
          <div className="space-y-3">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Template Match Score
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                  {diffAnalysis.matchCount} / 15
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  players match {templateSnapshot.tier.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                Biggest Missing Threats
              </div>
              <div className="space-y-1.5">
                {diffAnalysis.missingThreats.map(({ el, stat }) => {
                  const isWatched = watchSet.has(el.id);
                  return (
                    <div
                      key={el.id}
                      className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onInspectPlayer(el.id)}
                        className="min-w-0 text-left cursor-pointer hover:text-emerald-500"
                      >
                        <div className="truncate font-semibold text-[var(--text-primary)]">
                          {el.web_name}{' '}
                          <span className="text-[10px] font-normal text-[var(--text-muted)]">
                            {POSITION_SHORT[el.element_type]} · {formatMoney(el.now_cost)}
                          </span>
                        </div>
                        <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                          EO {stat.effectiveOwnershipPct.toFixed(1)}% · Own {stat.ownershipPct.toFixed(1)}%
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onTargetPlayer(el.web_name)}
                          title="Find in Transfer Market"
                          className="inline-flex h-6 items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          <Repeat2 className="h-2.5 w-2.5" />
                          Target
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWatchlist(el.id)}
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border cursor-pointer ${
                            isWatched
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-500'
                              : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-amber-500'
                          }`}
                          title={isWatched ? 'Watching' : 'Add to watchlist'}
                        >
                          <Star className={`h-3 w-3 ${isWatched ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Your Biggest Differentials
              </div>
              <div className="space-y-1.5">
                {diffAnalysis.differentials.map(({ el, eo, own }) => (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => onInspectPlayer(el.id)}
                    className="flex w-full items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-left text-xs hover:border-emerald-500/40 cursor-pointer"
                  >
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {el.web_name}
                      <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                        {POSITION_SHORT[el.element_type]}
                      </span>
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      EO {eo.toFixed(1)}% ({own.toFixed(1)}%)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
