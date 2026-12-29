'use client';

import { AlertTriangle, ArrowRight, ClipboardCopy, RotateCcw, Undo2, X } from 'lucide-react';
import { CHIP_LABELS, formatMoney } from '@/engine/constants';
import type { FplElement, ResolvedGameweek } from '@/types/fpl';

interface TransferLogProps {
  timeline: ResolvedGameweek[];
  elementsById: Map<number, FplElement>;
  onSelectGw: (gw: number) => void;
  onUndoTransfer: (gw: number, transferId: string) => void;
  onCopySummary?: () => void;
}

export function TransferLog({
  timeline,
  elementsById,
  onSelectGw,
  onUndoTransfer,
  onCopySummary,
}: TransferLogProps) {
  const totalTransfers = timeline.reduce((s, g) => s + g.transfersUsed, 0);
  const totalHits = timeline.reduce((s, g) => s + g.hitPoints, 0);
  const totalConflicts = timeline.reduce((s, g) => s + g.conflicts.length, 0);

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Summary Header */}
      <div className="flex items-center gap-1.5">
        <div className="grid flex-1 grid-cols-3 gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 text-center">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
              Transfers
            </div>
            <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {totalTransfers}
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
              Total Hits
            </div>
            <div
              className={`text-sm font-semibold tabular-nums ${
                totalHits > 0 ? 'text-rose-500' : 'text-[var(--text-primary)]'
              }`}
            >
              {totalHits > 0 ? `-${totalHits}` : '0'}
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
              Conflicts
            </div>
            <div
              className={`text-sm font-semibold tabular-nums ${
                totalConflicts > 0 ? 'text-amber-500' : 'text-emerald-500'
              }`}
            >
              {totalConflicts}
            </div>
          </div>
        </div>
        {onCopySummary ? (
          <button
            type="button"
            onClick={onCopySummary}
            title="Copy plan summary"
            aria-label="Copy plan summary"
            className="inline-flex h-full min-h-[52px] w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-emerald-500/50 hover:text-emerald-500 cursor-pointer transition-colors"
          >
            <ClipboardCopy className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Per-GW Log */}
      <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
        {timeline.map((gwData) => {
          const hasActivity =
            gwData.appliedTransfers.length > 0 ||
            gwData.conflicts.length > 0 ||
            gwData.activeChip !== null ||
            gwData.revertedFromFreeHit;

          return (
            <div
              key={gwData.gw}
              className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectGw(gwData.gw)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] hover:text-emerald-500 cursor-pointer"
                >
                  <span>GW {gwData.gw}</span>
                  {gwData.activeChip ? (
                    <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                      {CHIP_LABELS[gwData.activeChip].short}
                    </span>
                  ) : null}
                  {gwData.hitPoints > 0 ? (
                    <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold text-rose-600 dark:text-rose-300 tabular-nums">
                      -{gwData.hitPoints}
                    </span>
                  ) : null}
                </button>

                <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                  Bank {formatMoney(gwData.bankTenths)} · {gwData.freeTransfers}→{gwData.freeTransfersNextGw}FT
                </span>
              </div>

              {gwData.revertedFromFreeHit ? (
                <div className="mt-1.5 flex items-center gap-1.5 rounded bg-indigo-500/10 px-2 py-1 text-[10px] text-indigo-600 dark:text-indigo-300">
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  Reverted from GW{gwData.gw - 1} Free Hit
                </div>
              ) : null}

              {!hasActivity ? (
                <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                  Rolling transfer ({gwData.freeTransfers}FT → {gwData.freeTransfersNextGw}FT)
                </div>
              ) : null}

              {gwData.appliedTransfers.length > 0 ? (
                <div className="mt-1.5 space-y-1">
                  {gwData.appliedTransfers.map((tr) => {
                    const outEl = elementsById.get(tr.outPlayerId);
                    const inEl = elementsById.get(tr.inPlayerId);
                    return (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                          <span className="truncate font-medium text-rose-600 dark:text-rose-300">
                            {outEl?.web_name ?? `#${tr.outPlayerId}`}
                          </span>
                          <span className="text-[9px] tabular-nums text-[var(--text-muted)]">
                            {formatMoney(tr.outSellingPriceTenths)}
                          </span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate font-medium text-emerald-600 dark:text-emerald-300">
                            {inEl?.web_name ?? `#${tr.inPlayerId}`}
                          </span>
                          <span className="text-[9px] tabular-nums text-[var(--text-muted)]">
                            {formatMoney(tr.inPriceTenths)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUndoTransfer(gwData.gw, tr.id)}
                          title="Undo transfer"
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-500 cursor-pointer"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {gwData.conflicts.length > 0 ? (
                <div className="mt-1.5 space-y-1">
                  {gwData.conflicts.map((c) => (
                    <div
                      key={c.transferId}
                      className="flex items-center justify-between gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-200"
                    >
                      <div className="flex min-w-0 items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
                        <span className="truncate">{c.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUndoTransfer(gwData.gw, c.transferId)}
                        title="Remove stale transfer"
                        className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded bg-[var(--bg-surface)] px-1.5 text-[9px] font-medium text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                      >
                        <X className="h-2.5 w-2.5" />
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
