'use client';

import {
  AlertTriangle,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  CHIP_LABELS,
  CHIP_NAMES,
  formatChipReason,
  formatMoney,
} from '@/engine/constants';
import type { ChipAvailability, ChipName, ResolvedGameweek } from '@/types/fpl';

interface ChipBarProps {
  gwData: ResolvedGameweek;
  hasOverrides: boolean;
  onToggleChip: (chip: ChipName) => void;
  onOpenOverrides: () => void;
  onResetGw: () => void;
  onRemoveStaleTransfer: (transferId: string) => void;
}

function describeChipReason(avail: ChipAvailability): string {
  return avail.status === 'active'
    ? `${formatChipReason(avail.status, avail.usedEvent, avail.half)} (click to deactivate)`
    : formatChipReason(avail.status, avail.usedEvent, avail.half);
}

export function ChipBar({
  gwData,
  hasOverrides,
  onToggleChip,
  onOpenOverrides,
  onResetGw,
  onRemoveStaleTransfer,
}: ChipBarProps) {
  return (
    <div className="space-y-2">
      {/* KPI & Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2">
        {/* KPIs */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Bank
            </div>
            <div
              className={`text-sm font-semibold tabular-nums ${
                gwData.bankTenths < 0
                  ? 'text-rose-500'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {formatMoney(gwData.bankTenths)}
            </div>
          </div>

          <div className="h-6 w-px bg-[var(--border-hairline)]" />

          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Free Transfers
            </div>
            <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {gwData.freeTransfers} FT
              <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                → {gwData.freeTransfersNextGw}
              </span>
            </div>
          </div>

          <div className="h-6 w-px bg-[var(--border-hairline)]" />

          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Hits
            </div>
            <div
              className={`text-sm font-semibold tabular-nums ${
                gwData.hitPoints > 0
                  ? 'text-rose-500'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {gwData.hitPoints > 0 ? `-${gwData.hitPoints}` : '0'}
            </div>
          </div>

          <div className="h-6 w-px bg-[var(--border-hairline)]" />

          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Est. GW Pts
            </div>
            <div className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {gwData.projectedPointsNet.toFixed(1)}
              <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                Est.
              </span>
            </div>
          </div>
        </div>

        {/* Chips + Action buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {CHIP_NAMES.map((chip) => {
            const avail = gwData.chipAvailability[chip];
            const isActive = avail.status === 'active';
            const disabled = !avail.available && !isActive;

            return (
              <button
                key={chip}
                type="button"
                disabled={disabled}
                onClick={() => onToggleChip(chip)}
                title={describeChipReason(avail)}
                className={[
                  'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors',
                  isActive
                    ? 'border-indigo-500 bg-indigo-600 text-white cursor-pointer'
                    : avail.available
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-indigo-400 hover:bg-indigo-500/10 cursor-pointer'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-muted)] opacity-60 cursor-not-allowed line-through',
                ].join(' ')}
              >
                <span>{CHIP_LABELS[chip].short}</span>
                {avail.status === 'used_history' || avail.status === 'used_plan' ? (
                  <span className="no-underline text-[9px] font-normal opacity-90">
                    GW{avail.usedEvent}
                  </span>
                ) : avail.status === 'consecutive_freehit' ? (
                  <span className="no-underline text-[9px] font-normal">BLK</span>
                ) : null}
              </button>
            );
          })}

          <div className="mx-0.5 h-5 w-px bg-[var(--border-hairline)] hidden sm:block" />

          <button
            type="button"
            onClick={onOpenOverrides}
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
              hasOverrides
                ? 'border-amber-500/60 bg-amber-500/12 text-amber-600 dark:text-amber-300'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            Overrides
          </button>

          <button
            type="button"
            onClick={onResetGw}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:border-rose-400/50 hover:text-rose-500 cursor-pointer transition-colors"
            title={`Reset all planned changes in GW ${gwData.gw}`}
          >
            <RotateCcw className="h-3 w-3" />
            Reset GW
          </button>
        </div>
      </div>

      {/* Free Hit Revert Notice */}
      {gwData.revertedFromFreeHit ? (
        <div className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs leading-snug text-indigo-700 dark:text-indigo-200">
          <strong className="font-semibold">Free Hit Reverted:</strong>{' '}
          Squad, bank, lineup, and captaincy reverted to the pre-GW{gwData.gw - 1} state.
        </div>
      ) : null}

      {/* Validation Errors */}
      {gwData.validationErrors.length > 0 ? (
        <div className="space-y-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          {gwData.validationErrors.map((err, i) => (
            <div key={`${err.code}-${i}`} className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
              <span>{err.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Stale Transfer Conflicts */}
      {gwData.conflicts.length > 0 ? (
        <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          {gwData.conflicts.map((c) => (
            <div
              key={c.transferId}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span>
                  <strong className="font-semibold">Conflict:</strong> {c.message}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveStaleTransfer(c.transferId)}
                className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <X className="h-3 w-3" />
                Remove Stale Transfer
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
