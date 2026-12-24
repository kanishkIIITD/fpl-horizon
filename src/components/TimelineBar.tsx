'use client';

import { CHIP_LABELS } from '@/engine/constants';
import { formatDeadlineLocal } from '@/lib/fplVisuals';
import type { FplEvent, ResolvedGameweek } from '@/types/fpl';

interface TimelineBarProps {
  timeline: ResolvedGameweek[];
  eventsById: Map<number, FplEvent>;
  activeGw: number;
  horizonLength: 5 | 8;
  onSelectGw: (gw: number) => void;
  onChangeHorizon: (len: 5 | 8) => void;
}

export function TimelineBar({
  timeline,
  eventsById,
  activeGw,
  horizonLength,
  onSelectGw,
  onChangeHorizon,
}: TimelineBarProps) {
  return (
    <div className="sticky top-[89px] sm:top-[49px] z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1680px] items-center gap-2 px-4 py-2 lg:px-6">
        {/* Scrollable GW tabs */}
        <div className="flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
          {timeline.map((gwData) => {
            const ev = eventsById.get(gwData.gw);
            const isSelected = gwData.gw === activeGw;
            const hasWarning =
              gwData.conflicts.length > 0 || gwData.validationErrors.length > 0;
            const chipShort = gwData.activeChip
              ? CHIP_LABELS[gwData.activeChip].short
              : null;

            return (
              <button
                key={gwData.gw}
                type="button"
                onClick={() => onSelectGw(gwData.gw)}
                className={[
                  'relative flex min-w-[116px] shrink-0 flex-col rounded-md border px-2.5 py-1.5 text-left transition-all cursor-pointer',
                  isSelected
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-zinc-400 dark:hover:border-zinc-600',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      isSelected
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    GW {gwData.gw}
                  </span>

                  <div className="flex items-center gap-1">
                    {chipShort ? (
                      <span className="rounded bg-indigo-500/20 px-1 py-[1px] text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                        {chipShort}
                      </span>
                    ) : null}
                    {gwData.transfersUsed > 0 ? (
                      <span className="rounded bg-zinc-200 dark:bg-zinc-700 px-1 py-[1px] text-[9px] font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                        {gwData.transfersUsed}T
                      </span>
                    ) : null}
                    {gwData.hitPoints > 0 ? (
                      <span className="rounded bg-rose-500/20 px-1 py-[1px] text-[9px] font-bold tabular-nums text-rose-600 dark:text-rose-300">
                        -{gwData.hitPoints}
                      </span>
                    ) : null}
                    {hasWarning ? (
                      <span
                        className="h-2 w-2 rounded-full bg-rose-500"
                        title="Conflicts or validation errors in this Gameweek"
                      />
                    ) : null}
                  </div>
                </div>

                <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] tabular-nums">
                  <span className="truncate">
                    {ev ? formatDeadlineLocal(ev.deadline_time) : 'TBD'}
                  </span>
                  <span className="shrink-0 font-medium text-[var(--text-secondary)]">
                    {gwData.freeTransfers}FT
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* 5 / 8 GW toggle */}
        <div
          className="flex shrink-0 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
          role="group"
          aria-label="Planning horizon length"
        >
          {([5, 8] as const).map((len) => (
            <button
              key={len}
              type="button"
              onClick={() => onChangeHorizon(len)}
              className={[
                'rounded px-2 py-1 text-[11px] font-medium tabular-nums transition-colors cursor-pointer',
                horizonLength === len
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              {len} GWs
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
