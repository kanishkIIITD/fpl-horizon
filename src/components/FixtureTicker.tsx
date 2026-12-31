'use client';

import { useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp } from 'lucide-react';
import { getAverageDifficulty } from '@/engine/rules';
import { getFdrClasses } from '@/lib/fplVisuals';
import { ClubCrestImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type { ClubProjectionsResult } from '@/engine/projections';
import type {
  FplElement,
  FplTeam,
  PlayerFixturePill,
  ResolvedGameweek,
} from '@/types/fpl';

type TickerMode = 'overall' | 'attack' | 'defense' | 'xg_cs';
type SortKey = 'name' | 'metric' | 'avgCs';

interface FixtureTickerProps {
  teams: FplTeam[];
  gwData: ResolvedGameweek;
  startGw: number;
  endGw: number;
  elementsById: Map<number, FplElement>;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  clubProjections: ClubProjectionsResult;
  onSelectClub?: (teamId: number) => void;
}

function SortIcon({ active, asc }: { active: boolean; asc: boolean }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
  return asc ? (
    <ChevronUp className="h-3.5 w-3.5 text-emerald-500" />
  ) : (
    <ChevronDown className="h-3.5 w-3.5 text-emerald-500" />
  );
}

export function FixtureTicker({
  teams,
  gwData,
  startGw,
  endGw,
  elementsById,
  fixtureIndex,
  clubProjections,
  onSelectClub,
}: FixtureTickerProps) {
  const [mode, setMode] = useState<TickerMode>('overall');
  const [onlyMyClubs, setOnlyMyClubs] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('metric');
  const [sortAsc, setSortAsc] = useState(true);

  const gwCols = useMemo(() => {
    const arr: number[] = [];
    for (let g = startGw; g <= endGw; g++) arr.push(g);
    return arr;
  }, [startGw, endGw]);

  const squadCountByTeam = useMemo(() => {
    const map = new Map<number, number>();
    for (const id of gwData.squadIds) {
      const el = elementsById.get(id);
      if (el) map.set(el.team, (map.get(el.team) ?? 0) + 1);
    }
    return map;
  }, [gwData.squadIds, elementsById]);

  const rows = useMemo(() => {
    const list = teams
      .filter((t) => !onlyMyClubs || (squadCountByTeam.get(t.id) ?? 0) > 0)
      .map((t) => {
        const projByGw = clubProjections.byTeamGw.get(t.id);
        let attFdrSum = 0;
        let defFdrSum = 0;
        let xgSum = 0;
        let csSum = 0;
        let fxCount = 0;

        for (const gw of gwCols) {
          const ms = projByGw?.get(gw) ?? [];
          for (const m of ms) {
            attFdrSum += m.attackFdr;
            defFdrSum += m.defenseFdr;
            xgSum += m.projectedGoalsFor;
            csSum += m.cleanSheetProb;
            fxCount += 1;
          }
        }

        const avgOverall = getAverageDifficulty(t.id, startGw, endGw, fixtureIndex);
        const avgAtt = fxCount > 0 ? attFdrSum / fxCount : 99;
        const avgDef = fxCount > 0 ? defFdrSum / fxCount : 99;
        const avgCs = fxCount > 0 ? (csSum / fxCount) * 100 : 0;

        return {
          team: t,
          owned: squadCountByTeam.get(t.id) ?? 0,
          avgOverall,
          avgAtt,
          avgDef,
          xgTotal: xgSum,
          avgCs,
        };
      });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = a.team.name.localeCompare(b.team.name);
      } else if (sortBy === 'avgCs') {
        cmp = a.avgCs - b.avgCs;
      } else if (mode === 'overall') {
        cmp = a.avgOverall - b.avgOverall;
      } else if (mode === 'attack') {
        cmp = a.avgAtt - b.avgAtt;
      } else if (mode === 'defense') {
        cmp = a.avgDef - b.avgDef;
      } else {
        cmp = a.xgTotal - b.xgTotal;
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [
    teams,
    onlyMyClubs,
    squadCountByTeam,
    clubProjections,
    gwCols,
    startGw,
    endGw,
    fixtureIndex,
    sortBy,
    sortAsc,
    mode,
  ]);

  const toggleSort = (key: SortKey, defaultAsc: boolean) => {
    if (sortBy === key) setSortAsc((a) => !a);
    else {
      setSortBy(key);
      setSortAsc(defaultAsc);
    }
  };

  const metricHeader =
    mode === 'overall'
      ? 'Avg FDR'
      : mode === 'attack'
        ? 'Att FDR'
        : mode === 'defense'
          ? 'Def FDR'
          : 'Total xG';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
            {(
              [
                { id: 'overall', label: 'Overall FDR' },
                { id: 'attack', label: 'Attack FDR' },
                { id: 'defense', label: 'Defense FDR' },
                { id: 'xg_cs', label: 'xG & CS%' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMode(opt.id);
                  setSortBy('metric');
                  setSortAsc(opt.id !== 'xg_cs');
                }}
                className={[
                  'rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                  mode === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyMyClubs}
              onChange={(e) => setOnlyMyClubs(e.target.checked)}
              className="accent-emerald-600"
            />
            My Squad Clubs Only
          </label>

          {onlyMyClubs ||
          sortBy !== 'metric' ||
          sortAsc !== (mode !== 'xg_cs') ? (
            <button
              type="button"
              onClick={() => {
                setOnlyMyClubs(false);
                setSortBy('metric');
                setSortAsc(mode !== 'xg_cs');
              }}
              className="text-[11px] font-semibold text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
            >
              Reset
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <span className="inline-flex items-center gap-1 rounded bg-indigo-500/12 px-1.5 py-0.5 font-sans text-[9.5px] font-medium text-indigo-700 dark:text-indigo-300 mr-1">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            Odds blended
          </span>
          <span className="mr-0.5 text-[var(--text-muted)] font-normal">
            {mode === 'xg_cs' ? 'Click club to filter Market ·' : 'Click club to filter · FDR:'}
          </span>
          {mode === 'xg_cs' ? (
            <span className="text-[var(--text-secondary)] font-normal">
              xG For &amp; CS Prob
            </span>
          ) : (
            [1, 2, 3, 4, 5].map((d) => (
              <span
                key={d}
                className={`inline-flex h-4 w-5 items-center justify-center rounded border ${getFdrClasses(d)}`}
              >
                {d}
              </span>
            ))
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-xs">
            <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="px-3 py-2 text-left font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('name', true)}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Club
                    <SortIcon active={sortBy === 'name'} asc={sortAsc} />
                  </button>
                </th>
                <th className="px-2 py-2 text-center font-medium">Own</th>
                <th className="px-2 py-2 text-center font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('metric', mode !== 'xg_cs')}
                    className={`inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer ${
                      sortBy === 'metric' ? 'text-[var(--text-primary)] font-semibold' : ''
                    }`}
                  >
                    {metricHeader}
                    <SortIcon active={sortBy === 'metric'} asc={sortAsc} />
                  </button>
                </th>
                {mode === 'xg_cs' ? (
                  <th className="px-2 py-2 text-center font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('avgCs', false)}
                      className={`inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer ${
                        sortBy === 'avgCs' ? 'text-[var(--text-primary)] font-semibold' : ''
                      }`}
                    >
                      Avg CS%
                      <SortIcon active={sortBy === 'avgCs'} asc={sortAsc} />
                    </button>
                  </th>
                ) : null}
                {gwCols.map((g) => (
                  <th key={g} className="px-1.5 py-2 text-center font-medium tabular-nums">
                    GW {g}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {rows.map(({ team, owned, avgOverall, avgAtt, avgDef, xgTotal, avgCs }) => {
                const projByGw = clubProjections.byTeamGw.get(team.id);
                const summaryVal =
                  mode === 'overall'
                    ? avgOverall >= 99 ? '—' : avgOverall.toFixed(2)
                    : mode === 'attack'
                      ? avgAtt >= 99 ? '—' : avgAtt.toFixed(2)
                      : mode === 'defense'
                        ? avgDef >= 99 ? '—' : avgDef.toFixed(2)
                        : xgTotal.toFixed(1);

                return (
                  <tr
                    key={team.id}
                    onClick={() => onSelectClub?.(team.id)}
                    title={onSelectClub ? `Filter Transfer Market to ${team.name}` : undefined}
                    className={[
                      onSelectClub ? 'cursor-pointer' : '',
                      owned > 0
                        ? 'bg-emerald-500/[0.04] hover:bg-emerald-500/[0.10]'
                        : 'hover:bg-[var(--bg-subtle)]/70',
                    ].join(' ')}
                  >
                    <td className="px-3 py-1.5 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <ClubCrestImg teamCode={team.code} teamShort={team.short_name} size={20} />
                        <span className="group-hover:text-emerald-500">{team.name}</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {team.short_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-center tabular-nums">
                      {owned > 0 ? (
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            owned >= 3
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {owned}/3
                        </span>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {summaryVal}
                    </td>
                    {mode === 'xg_cs' ? (
                      <td className="px-2 py-1.5 text-center font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {avgCs.toFixed(0)}%
                      </td>
                    ) : null}
                    {gwCols.map((g) => {
                      const matches = projByGw?.get(g) ?? [];
                      if (matches.length === 0) {
                        return (
                          <td key={g} className="px-1 py-1 text-center">
                            <div className="mx-auto flex h-8 w-full min-w-[66px] items-center justify-center rounded border border-zinc-500/40 bg-zinc-500/15 text-[10px] font-semibold text-[var(--text-muted)]">
                              BGW
                            </div>
                          </td>
                        );
                      }

                      if (mode === 'xg_cs') {
                        return (
                          <td key={g} className="px-1 py-1 text-center">
                            <div className="flex flex-col gap-0.5">
                              {matches.slice(0, 2).map((m) => (
                                <Tooltip
                                  key={m.fixtureId}
                                  content={
                                    m.oddsBlended
                                      ? `GW${g}: ${m.opponentShort} (${m.isHome ? 'H' : 'A'}) · Blended with Dixon-Coles bookmaker implied goals & clean sheets`
                                      : `GW${g}: ${m.opponentShort} (${m.isHome ? 'H' : 'A'}) · xG Poisson projection`
                                  }
                                >
                                  <div
                                    className={`mx-auto flex w-full min-w-[74px] flex-col items-center justify-center rounded border px-1 py-0.5 text-[9px] leading-tight tabular-nums ${
                                      m.cleanSheetProb >= 0.35 || m.projectedGoalsFor >= 1.85
                                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                                        : m.projectedGoalsFor <= 1.0 && m.cleanSheetProb <= 0.2
                                          ? 'border-rose-500/45 bg-rose-500/12 text-rose-800 dark:text-rose-200'
                                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-1 font-bold">
                                      {m.opponentShort} ({m.isHome ? 'H' : 'A'})
                                      {m.oddsBlended ? (
                                        <span className="rounded bg-indigo-500/20 px-1 py-[0.5px] font-sans text-[7.5px] font-bold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                                          Odds
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className="text-[8.5px] opacity-90">
                                      xG {m.projectedGoalsFor.toFixed(1)} · CS {Math.round(m.cleanSheetProb * 100)}%
                                    </span>
                                  </div>
                                </Tooltip>
                              ))}
                            </div>
                          </td>
                        );
                      }

                      return (
                        <td key={g} className="px-1 py-1 text-center">
                          <div className="flex flex-col gap-0.5">
                            {matches.slice(0, 2).map((m) => {
                              const diff =
                                mode === 'attack'
                                  ? m.attackFdr
                                  : mode === 'defense'
                                    ? m.defenseFdr
                                    : m.difficulty;
                              return (
                                <Tooltip
                                  key={m.fixtureId}
                                  content={`GW${g}: ${m.opponentShort} (${m.isHome ? 'H' : 'A'}) · xG ${m.projectedGoalsFor.toFixed(2)} · xGA ${m.projectedGoalsAgainst.toFixed(2)} · CS ${Math.round(m.cleanSheetProb * 100)}%${m.oddsBlended ? ' · Market Odds (Dixon-Coles)' : ''}`}
                                >
                                  <div
                                    className={`relative mx-auto flex ${matches.length > 1 ? 'h-4 text-[8.5px]' : 'h-8 text-[10px]'} w-full min-w-[66px] items-center justify-center rounded border font-bold tracking-tight ${getFdrClasses(diff)}`}
                                  >
                                    {m.opponentShort} ({m.isHome ? 'H' : 'A'})
                                    {m.oddsBlended ? (
                                      <span
                                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-indigo-400"
                                        aria-label="Market Odds blended"
                                      />
                                    ) : null}
                                  </div>
                                </Tooltip>
                              );
                            })}
                          </div>
                        </td>
                      );
                    })}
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
