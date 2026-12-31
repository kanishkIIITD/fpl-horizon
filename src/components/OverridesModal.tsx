'use client';

import { useEffect } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { formatMoney, MAX_FREE_TRANSFERS, POSITION_SHORT } from '@/engine/constants';
import { calculateSellingPrice } from '@/engine/rules';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import type {
  BaselineState,
  FplElement,
  FplTeam,
  ManualOverrides,
} from '@/types/fpl';

interface OverridesModalProps {
  open: boolean;
  baseline: BaselineState;
  overrides: ManualOverrides;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  onClose: () => void;
  onSetBank: (bankTenths: number | undefined) => void;
  onSetFreeTransfers: (ft: number | undefined) => void;
  onSetSellingPrice: (playerId: number, sellingTenths: number | undefined) => void;
  onAdjustPriceDelta: (playerId: number, step: number) => void;
  onResetAll: () => void;
}

export function OverridesModal({
  open,
  baseline,
  overrides,
  elementsById,
  teamsById,
  onClose,
  onSetBank,
  onSetFreeTransfers,
  onSetSellingPrice,
  onAdjustPriceDelta,
  onResetAll,
}: OverridesModalProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const currentBank =
    overrides.bankTenths !== undefined
      ? overrides.bankTenths
      : baseline.bankTenths;
  const currentFt =
    overrides.freeTransfers !== undefined
      ? overrides.freeTransfers
      : baseline.freeTransfers;
  const baselineIds = [...baseline.startingIds, ...baseline.benchIds];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="overrides-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
          <div>
            <h2
              id="overrides-modal-title"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              Manual Overrides &amp; Price Projections
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Correct mid-week unconfirmed transfers, estimated selling prices, or simulate £0.1m price rises/falls.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close overrides modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Bank & FTs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  Starting Bank (GW {baseline.nextGw})
                </label>
                {overrides.bankTenths !== undefined ? (
                  <button
                    type="button"
                    onClick={() => onSetBank(undefined)}
                    className="text-[10px] text-amber-500 hover:underline cursor-pointer"
                  >
                    Reset ({formatMoney(baseline.bankTenths)})
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSetBank(Math.max(0, currentBank - 1))}
                  disabled={currentBank <= 0}
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Decrease bank by 0.1m"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 text-center font-mono text-sm font-semibold tabular-nums">
                  {formatMoney(currentBank)}
                </div>
                <button
                  type="button"
                  onClick={() => onSetBank(currentBank + 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  aria-label="Increase bank by 0.1m"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  Starting Free Transfers
                </label>
                {overrides.freeTransfers !== undefined ? (
                  <button
                    type="button"
                    onClick={() => onSetFreeTransfers(undefined)}
                    className="text-[10px] text-amber-500 hover:underline cursor-pointer"
                  >
                    Reset ({baseline.freeTransfers})
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex items-center gap-1">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() =>
                      onSetFreeTransfers(n === baseline.freeTransfers ? undefined : n)
                    }
                    className={`h-8 flex-1 rounded border text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                      currentFt === n
                        ? 'border-emerald-500 bg-emerald-600 text-white'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                    disabled={n > MAX_FREE_TRANSFERS}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Per-Player Selling Prices & Future Price Changes */}
          <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)]">
            <table className="w-full border-collapse text-xs">
              <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Player</th>
                  <th className="px-2 py-2 text-right font-medium">Now</th>
                  <th className="px-2 py-2 text-center font-medium">Selling Price</th>
                  <th className="px-2 py-2 text-center font-medium">Proj. Δ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                {baselineIds.map((id) => {
                  const el = elementsById.get(id);
                  if (!el) return null;
                  const team = teamsById.get(el.team);
                  const reconstructed = baseline.pricesByPlayerId[id];
                  const delta = overrides.futurePriceDeltasByPlayerId[id] ?? 0;
                  const effNow = Math.max(10, el.now_cost + delta);
                  const baseSell = reconstructed
                    ? calculateSellingPrice(reconstructed.purchasePriceTenths, effNow)
                    : effNow;
                  const overrideSell = overrides.sellingPriceByPlayerId[id];
                  const displaySell = overrideSell !== undefined ? overrideSell : baseSell;

                  return (
                    <tr key={id}>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                            {POSITION_SHORT[el.element_type]}
                          </span>
                          <span className="font-medium text-[var(--text-primary)]">
                            {el.web_name}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {team?.short_name}
                          </span>
                          {reconstructed?.priceEstimated ? (
                            <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-300">
                              Est.
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {formatMoney(effNow)}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSetSellingPrice(id, Math.max(10, displaySell - 1))
                            }
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                            aria-label={`Decrease selling price for ${el.web_name}`}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span
                            className={`w-14 text-center font-mono text-[11px] font-semibold tabular-nums ${
                              overrideSell !== undefined
                                ? 'text-indigo-500'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {formatMoney(displaySell)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onSetSellingPrice(id, displaySell + 1)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                            aria-label={`Increase selling price for ${el.web_name}`}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          {overrideSell !== undefined ? (
                            <button
                              type="button"
                              onClick={() => onSetSellingPrice(id, undefined)}
                              className="ml-0.5 text-[9px] text-amber-500 hover:underline cursor-pointer"
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                        {displaySell > effNow ? (
                          <div className="mt-0.5 text-center text-[9px] text-[var(--text-muted)]">
                            Exceeds current price
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustPriceDelta(id, -1)}
                            className="inline-flex h-6 w-7 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            -0.1
                          </button>
                          <span
                            className={`w-10 text-center font-mono text-[10px] tabular-nums ${
                              delta > 0
                                ? 'text-emerald-500 font-semibold'
                                : delta < 0
                                  ? 'text-rose-500 font-semibold'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {delta > 0
                              ? `+${(delta / 10).toFixed(1)}`
                              : delta < 0
                                ? `${(delta / 10).toFixed(1)}`
                                : '0.0'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustPriceDelta(id, 1)}
                            className="inline-flex h-6 w-7 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/10 cursor-pointer"
                          >
                            +0.1
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2.5">
          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:border-rose-400 hover:text-rose-500 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset All Overrides
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md bg-emerald-600 px-4 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
