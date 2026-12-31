'use client';

import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarRange,
  Cpu,
  Crown,
  LayoutGrid,
  List,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Swords,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  CHIP_LABELS,
  CHIP_NAMES,
  formatChipReason,
  formatMoney,
} from '@/engine/constants';
import { formatDeadlineLocal } from '@/lib/fplVisuals';
import { Tooltip } from '@/components/ui/Tooltip';
import type { MainViewMode } from '@/store/plannerStore';
import type {
  BaselineState,
  ChipAvailability,
  ChipName,
  FplEvent,
  ResolvedGameweek,
} from '@/types/fpl';

interface CommandLayersProps {
  baseline: BaselineState;
  totalPlayers?: number;
  timeline: ResolvedGameweek[];
  gwData: ResolvedGameweek;
  gwProjectedXPts: number;
  hasMinutesOverrides: boolean;
  eventsById: Map<number, FplEvent>;
  horizonLength: 5 | 8;
  mainView: MainViewMode;
  hasOverrides: boolean;
  autoPicking: boolean;
  hasLiveMatchInPlay?: boolean;
  onSelectView: (view: MainViewMode) => void;
  onSelectGw: (gw: number) => void;
  onChangeHorizon: (len: 5 | 8) => void;
  onToggleChip: (chip: ChipName) => void;
  onAutoPickXi: () => void;
  onOpenOverrides: () => void;
  onResetGw: () => void;
  onRemoveStaleTransfer: (transferId: string) => void;
}

function describeChipReason(avail: ChipAvailability): string {
  return avail.status === 'active'
    ? `${formatChipReason(avail.status, avail.usedEvent, avail.half)} (click to deactivate)`
    : formatChipReason(avail.status, avail.usedEvent, avail.half);
}

const PLAN_TABS: Array<{ id: MainViewMode; label: string; icon: typeof LayoutGrid }> = [
  { id: 'pitch', label: 'Pitch', icon: LayoutGrid },
  { id: 'list', label: 'List', icon: List },
  { id: 'ticker', label: 'Fixtures', icon: CalendarRange },
  { id: 'captaincy', label: 'Captaincy', icon: Crown },
  { id: 'template', label: 'Template & EO', icon: Users },
  { id: 'optimizer', label: 'Optimizer', icon: Cpu },
];

const MATCHDAY_TABS: Array<{ id: MainViewMode; label: string; icon: typeof LayoutGrid }> = [
  { id: 'live', label: 'Live', icon: Activity },
  { id: 'review', label: 'Review', icon: BarChart3 },
  { id: 'leagues', label: 'Leagues', icon: Swords },
];

const PLANNING_VIEWS = new Set<MainViewMode>([
  'pitch',
  'list',
  'ticker',
  'captaincy',
  'template',
  'optimizer',
]);

export function CommandLayers({
  baseline,
  totalPlayers,
  timeline,
  gwData,
  gwProjectedXPts,
  hasMinutesOverrides,
  eventsById,
  horizonLength,
  mainView,
  hasOverrides,
  autoPicking,
  hasLiveMatchInPlay = false,
  onSelectView,
  onSelectGw,
  onChangeHorizon,
  onToggleChip,
  onAutoPickXi,
  onOpenOverrides,
  onResetGw,
  onRemoveStaleTransfer,
}: CommandLayersProps) {
  const topPct =
    baseline.overallRank && totalPlayers && totalPlayers > 0
      ? Math.max(0.01, (baseline.overallRank / totalPlayers) * 100)
      : null;
  const tvPlusBank = gwData.squadValueTenths + gwData.bankTenths;
  const showCommandBar = PLANNING_VIEWS.has(mainView);

  const renderTabButton = ({ id, label, icon: Icon }: { id: MainViewMode; label: string; icon: typeof LayoutGrid }) => {
    const active = mainView === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelectView(id)}
        className={[
          'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
          active
            ? 'bg-emerald-600 text-white shadow-sm'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
        ].join(' ')}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
        {id === 'live' && hasLiveMatchInPlay ? (
          <span
            className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"
            aria-label="Matches in play"
          />
        ) : null}
      </button>
    );
  };

  return (
    <>
      {/* Layer 2 — Unified Navigation & Manager Identity Strip */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex w-full max-w-[1920px] flex-wrap items-center justify-between gap-3 px-4 py-2 xl:px-8">
          {/* Segmented View Tabs (desktop only; Mobile Quick Switcher owns < lg) */}
          <nav
            aria-label="Primary views"
            className="hidden lg:flex items-center gap-0.5 overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
          >
            {PLAN_TABS.map(renderTabButton)}
            <span
              aria-hidden="true"
              className="mx-1 h-4 w-px shrink-0 bg-[var(--border-strong)]"
            />
            {MATCHDAY_TABS.map(renderTabButton)}
          </nav>

          {/* Manager Identity Block */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                {baseline.teamName}
              </span>
              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                {baseline.managerName}
              </span>
            </div>

            <div className="hidden sm:block h-4 w-px bg-[var(--border-hairline)]" />

            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                #{baseline.overallRank ? baseline.overallRank.toLocaleString() : '—'}
              </span>
              {topPct !== null ? (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                  Top {topPct < 1 ? topPct.toFixed(2) : topPct.toFixed(1)}%
                </span>
              ) : null}
            </div>

            <div className="hidden md:block h-4 w-px bg-[var(--border-hairline)]" />

            <div className="hidden md:flex items-center gap-3 font-mono text-xs tabular-nums">
              <span>
                <span className="font-sans text-[10px] uppercase tracking-wider text-[var(--text-muted)] mr-1">
                  Pts
                </span>
                <strong className="text-[var(--text-primary)]">
                  {baseline.overallPoints.toLocaleString()}
                </strong>
              </span>
              <span>
                <span className="font-sans text-[10px] uppercase tracking-wider text-[var(--text-muted)] mr-1">
                  TV
                </span>
                <strong className="text-[var(--text-primary)]">
                  {formatMoney(tvPlusBank)}
                </strong>
                <span className="mx-1 text-[var(--text-muted)]">/</span>
                <strong
                  className={
                    gwData.bankTenths < 0
                      ? 'text-rose-500'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {formatMoney(gwData.bankTenths)}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Layer 3 — Integrated Planner Command Bar (planning views only) */}
      {showCommandBar ? (
      <div className="mx-auto w-full max-w-[1920px] px-4 pt-3 xl:px-8">
        <div className="surface-card flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3 py-2">
          {/* Left: GW Timeline Pills + 5W/8W toggle (wrap cleanly without clipping 5W/8W) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {timeline.map((g) => {
                const ev = eventsById.get(g.gw);
                const selected = g.gw === gwData.gw;
                const hasWarn =
                  g.conflicts.length > 0 || g.validationErrors.length > 0;
                const chipShort = g.activeChip ? CHIP_LABELS[g.activeChip].short : null;

                return (
                  <Tooltip
                    key={g.gw}
                    content={ev ? `GW${g.gw} deadline: ${formatDeadlineLocal(ev.deadline_time)}` : ''}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectGw(g.gw)}
                      className={[
                        'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 font-mono text-xs font-semibold tabular-nums transition-all cursor-pointer',
                        selected
                          ? 'border-emerald-500/70 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/25'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      <span>GW{g.gw}</span>
                      {chipShort ? (
                        <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] font-bold text-indigo-600 dark:text-indigo-300 leading-none">
                          {chipShort}
                        </span>
                      ) : null}
                      {g.transfersUsed > 0 ? (
                        <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] text-[var(--text-primary)] leading-none">
                          {g.transfersUsed}T
                        </span>
                      ) : null}
                      {g.hitPoints > 0 ? (
                        <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold text-rose-500 leading-none">
                          -{g.hitPoints}
                        </span>
                      ) : null}
                      {hasWarn ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                      ) : null}
                    </button>
                  </Tooltip>
                );
              })}
            </div>

            <div className="inline-flex shrink-0 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
              {([5, 8] as const).map((len) => (
                <button
                  key={len}
                  type="button"
                  onClick={() => onChangeHorizon(len)}
                  className={[
                    'rounded px-2 py-1 font-mono text-[10px] font-semibold tabular-nums cursor-pointer',
                    horizonLength === len
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {len}W
                </button>
              ))}
            </div>
          </div>

          {/* Right: Inline KPI Pills + Chips + Auto-Pick XI + Overrides + Reset */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Inline KPIs */}
            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1">
                <span className="font-sans text-[10px] text-[var(--text-muted)] mr-1">ITB</span>
                <strong className={gwData.bankTenths < 0 ? 'text-rose-500' : 'text-[var(--text-primary)]'}>
                  {formatMoney(gwData.bankTenths)}
                </strong>
              </span>
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1">
                <strong className="text-[var(--text-primary)]">{gwData.freeTransfers}FT</strong>
                <span className="text-[var(--text-muted)]">→{gwData.freeTransfersNextGw}</span>
              </span>
              {gwData.hitPoints > 0 ? (
                <span className="rounded-md border border-rose-500/35 bg-rose-500/12 px-2 py-1 font-bold text-rose-500">
                  -{gwData.hitPoints}
                </span>
              ) : null}
              <Tooltip
                content={
                  hasMinutesOverrides
                    ? 'Net Poisson xPts (includes manual minutes overrides)'
                    : 'Net Poisson xPts after hits'
                }
              >
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-bold text-emerald-700 dark:text-emerald-300">
                  {gwProjectedXPts.toFixed(1)} xP
                  {hasMinutesOverrides ? (
                    <span className="ml-0.5 text-amber-600 dark:text-amber-300">*</span>
                  ) : null}
                </span>
              </Tooltip>
            </div>

            <div className="hidden xl:block h-5 w-px bg-[var(--border-hairline)]" />

            {/* Chips */}
            <div className="flex items-center gap-1">
              {CHIP_NAMES.map((chip) => {
                const avail = gwData.chipAvailability[chip];
                const isActive = avail.status === 'active';
                const disabled = !avail.available && !isActive;
                return (
                  <Tooltip key={chip} content={describeChipReason(avail)}>
                    <span className="inline-flex">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onToggleChip(chip)}
                        className={[
                          'inline-flex h-7 items-center gap-1 rounded-md border px-2 font-mono text-[10.5px] font-semibold transition-colors',
                          isActive
                            ? 'border-indigo-500 bg-indigo-600 text-white cursor-pointer'
                            : avail.available
                              ? 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-indigo-400 hover:bg-indigo-500/10 cursor-pointer'
                              : 'border-[var(--border-strong)]/70 bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300 opacity-90 cursor-not-allowed line-through',
                        ].join(' ')}
                      >
                        {CHIP_LABELS[chip].short}
                        {avail.status === 'used_history' || avail.status === 'used_plan' ? (
                          <span className="no-underline text-[8.5px] opacity-85">
                            {avail.usedEvent}
                          </span>
                        ) : avail.status === 'consecutive_freehit' ? (
                          <span className="no-underline text-[8.5px]">BLK</span>
                        ) : null}
                      </button>
                    </span>
                  </Tooltip>
                );
              })}
            </div>

            {/* 1-Click Auto-Pick XI */}
            <Tooltip content={`Solve optimal Starting XI, Captain & Bench order for GW ${gwData.gw}`}>
              <span className="inline-flex">
                <button
                  type="button"
                  disabled={autoPicking}
                  onClick={onAutoPickXi}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/12 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-55 cursor-pointer transition-colors"
                >
                  {autoPicking ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Wand2 className="h-3 w-3" />
                  )}
                  Auto-Pick XI
                </button>
              </span>
            </Tooltip>

            <button
              type="button"
              onClick={onOpenOverrides}
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                hasOverrides
                  ? 'border-amber-500/50 bg-amber-500/12 text-amber-600 dark:text-amber-300'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span className="hidden sm:inline">Overrides</span>
            </button>

            <Tooltip content={`Reset GW ${gwData.gw} mutations`}>
              <button
                type="button"
                onClick={onResetGw}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:border-rose-400/50 hover:text-rose-500 cursor-pointer transition-colors"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Inline Alerts (FH revert, validation errors, stale conflicts) */}
        {(gwData.revertedFromFreeHit ||
          gwData.validationErrors.length > 0 ||
          gwData.conflicts.length > 0) ? (
          <div className="mt-2 space-y-1.5">
            {gwData.revertedFromFreeHit ? (
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs text-indigo-700 dark:text-indigo-200">
                <strong className="font-semibold">Free Hit Reverted:</strong>{' '}
                Squad, bank, lineup, and captaincy reverted to the pre-GW{gwData.gw - 1} state.
              </div>
            ) : null}

            {gwData.validationErrors.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-200">
                {gwData.validationErrors.map((err, i) => (
                  <div key={`${err.code}-${i}`} className="flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                    <span>{err.message}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {gwData.conflicts.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                {gwData.conflicts.map((c) => (
                  <div key={c.transferId} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span>
                        <strong className="font-semibold">Conflict:</strong> {c.message}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveStaleTransfer(c.transferId)}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      Remove Stale
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      ) : null}
    </>
  );
}
