'use client';

import { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, X } from 'lucide-react';
import { CHIP_LABELS, formatMoney, POSITION_SHORT } from '@/engine/constants';
import { resolveTimeline } from '@/engine/timeline';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import type { ExtendedSavedPlan } from '@/store/plannerStore';
import type {
  ChipName,
  FplElement,
  FplFixture,
  FplTeam,
} from '@/types/fpl';

interface ComparePlansModalProps {
  open: boolean;
  plans: ExtendedSavedPlan[];
  activePlanId: string | null;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtures: FplFixture[];
  playerXPts: Map<number, Map<number, number>>;
  onClose: () => void;
}

function summarizePlan(
  plan: ExtendedSavedPlan,
  elementsById: Map<number, FplElement>,
  teamsById: Map<number, FplTeam>,
  fixtures: FplFixture[],
  playerXPts: Map<number, Map<number, number>>
) {
  const tl = resolveTimeline({
    baseline: plan.baseline,
    overrides: plan.overrides,
    mutationsByGw: plan.mutationsByGw,
    elements: elementsById,
    fixtures,
    teamsById,
    horizonLength: 5,
    playerXPts,
  });
  let totalXPts = 0;
  let totalHits = 0;
  const chips: Array<{ gw: number; chip: ChipName }> = [];
  for (const gw of tl) {
    const isTC = gw.activeChip === '3xc';
    const isBB = gw.activeChip === 'bboost';
    let gwRaw = 0;
    for (const id of gw.startingIds) {
      const p = playerXPts.get(id)?.get(gw.gw) ?? 0;
      gwRaw += id === gw.captainId ? p * (isTC ? 3 : 2) : p;
    }
    if (isBB) {
      for (const id of gw.benchIds) {
        gwRaw += playerXPts.get(id)?.get(gw.gw) ?? 0;
      }
    }
    totalXPts += gwRaw - gw.hitPoints;
    totalHits += gw.hitPoints;
    if (gw.activeChip) chips.push({ gw: gw.gw, chip: gw.activeChip });
  }
  const lastGw = tl[tl.length - 1];
  const squadIds = new Set(lastGw?.squadIds ?? []);
  return {
    totalXPts: Math.round(totalXPts * 10) / 10,
    totalHits,
    chips,
    remainingBankTenths: lastGw?.bankTenths ?? plan.baseline.bankTenths,
    squadIds,
    totalMoves: tl.reduce((s, g) => s + g.transfersUsed, 0),
  };
}

export function ComparePlansModal({
  open,
  plans,
  activePlanId,
  elementsById,
  teamsById,
  fixtures,
  playerXPts,
  onClose,
}: ComparePlansModalProps) {
  const [planAId, setPlanAId] = useState<string>(() => activePlanId ?? plans[0]?.id ?? '');
  const [planBId, setPlanBId] = useState<string>(
    () => plans.find((p) => p.id !== (activePlanId ?? plans[0]?.id))?.id ?? plans[0]?.id ?? ''
  );

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const effectiveAId = plans.some((p) => p.id === planAId)
    ? planAId
    : activePlanId ?? plans[0]?.id ?? '';
  const effectiveBId =
    plans.length >= 2 && (planBId === effectiveAId || !plans.some((p) => p.id === planBId))
      ? plans.find((p) => p.id !== effectiveAId)?.id ?? effectiveAId
      : plans.some((p) => p.id === planBId)
        ? planBId
        : effectiveAId;

  const planA = plans.find((p) => p.id === effectiveAId);
  const planB = plans.find((p) => p.id === effectiveBId);

  const summaryA = useMemo(
    () =>
      planA ? summarizePlan(planA, elementsById, teamsById, fixtures, playerXPts) : null,
    [planA, elementsById, teamsById, fixtures, playerXPts]
  );
  const summaryB = useMemo(
    () =>
      planB ? summarizePlan(planB, elementsById, teamsById, fixtures, playerXPts) : null,
    [planB, elementsById, teamsById, fixtures, playerXPts]
  );

  if (!open) return null;

  const onlyInA =
    summaryA && summaryB
      ? [...summaryA.squadIds].filter((id) => !summaryB.squadIds.has(id))
      : [];
  const onlyInB =
    summaryA && summaryB
      ? [...summaryB.squadIds].filter((id) => !summaryA.squadIds.has(id))
      : [];
  const deltaBvsA =
    summaryA && summaryB
      ? Math.round((summaryB.totalXPts - summaryA.totalXPts) * 10) / 10
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-plans-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4 w-4 text-emerald-500" />
            <div>
              <h2
                id="compare-plans-title"
                className="text-sm font-bold text-[var(--text-primary)]"
              >
                Compare Saved Plans
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Side-by-side 5-Gameweek xPts, hits, chips, bank, and squad differences.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compare modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {plans.length < 2 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-muted)]">
              Create or duplicate a second draft in the Plan Switcher to compare plans side by side.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Plan A (Baseline)
                  </label>
                  <select
                    value={effectiveAId}
                    onChange={(e) => setPlanAId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500 focus:outline-none"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Plan B (Draft)
                  </label>
                  <select
                    value={effectiveBId}
                    onChange={(e) => setPlanBId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500 focus:outline-none"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {summaryA && summaryB ? (
                <>
                  <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)]">
                    <table className="w-full border-collapse text-xs">
                      <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold">Metric</th>
                          <th className="px-3 py-2 text-right font-semibold">Plan A</th>
                          <th className="px-3 py-2 text-right font-semibold">Plan B</th>
                          <th className="px-3 py-2 text-right font-semibold">Δ (B − A)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
                        <tr>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--text-secondary)]">
                            5W Est. xPts (Net)
                          </td>
                          <td className="px-3 py-2 text-right font-bold">{summaryA.totalXPts.toFixed(1)}</td>
                          <td className="px-3 py-2 text-right font-bold">{summaryB.totalXPts.toFixed(1)}</td>
                          <td
                            className={`px-3 py-2 text-right font-extrabold ${
                              deltaBvsA > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : deltaBvsA < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {deltaBvsA > 0 ? '+' : ''}
                            {deltaBvsA.toFixed(1)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--text-secondary)]">
                            Total Hits
                          </td>
                          <td className="px-3 py-2 text-right">
                            {summaryA.totalHits > 0 ? `-${summaryA.totalHits}` : '0'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {summaryB.totalHits > 0 ? `-${summaryB.totalHits}` : '0'}
                          </td>
                          <td className="px-3 py-2 text-right text-[var(--text-muted)]">
                            {summaryA.totalHits - summaryB.totalHits >= 0 ? '+' : ''}
                            {summaryA.totalHits - summaryB.totalHits}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--text-secondary)]">
                            Total Moves
                          </td>
                          <td className="px-3 py-2 text-right">{summaryA.totalMoves}</td>
                          <td className="px-3 py-2 text-right">{summaryB.totalMoves}</td>
                          <td className="px-3 py-2 text-right text-[var(--text-muted)]">
                            {summaryB.totalMoves - summaryA.totalMoves >= 0 ? '+' : ''}
                            {summaryB.totalMoves - summaryA.totalMoves}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--text-secondary)]">
                            Remaining Bank
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMoney(summaryA.remainingBankTenths)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatMoney(summaryB.remainingBankTenths)}
                          </td>
                          <td className="px-3 py-2 text-right text-[var(--text-muted)]">
                            {formatMoney(
                              summaryB.remainingBankTenths - summaryA.remainingBankTenths
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--text-secondary)]">
                            Chips Used
                          </td>
                          <td className="px-3 py-2 text-right font-sans text-[11px]">
                            {summaryA.chips.length > 0
                              ? summaryA.chips
                                  .map((c) => `${CHIP_LABELS[c.chip].short} GW${c.gw}`)
                                  .join(', ')
                              : 'None'}
                          </td>
                          <td className="px-3 py-2 text-right font-sans text-[11px]">
                            {summaryB.chips.length > 0
                              ? summaryB.chips
                                  .map((c) => `${CHIP_LABELS[c.chip].short} GW${c.gw}`)
                                  .join(', ')
                              : 'None'}
                          </td>
                          <td className="px-3 py-2 text-right text-[var(--text-muted)]">—</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        Only in Plan A ({onlyInA.length})
                      </div>
                      {onlyInA.length === 0 ? (
                        <div className="text-xs text-[var(--text-muted)]">Identical squad</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {onlyInA.map((id) => {
                            const el = elementsById.get(id);
                            return (
                              <span
                                key={id}
                                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                              >
                                {el?.web_name ?? `#${id}`}{' '}
                                <span className="font-mono text-[9.5px] opacity-75">
                                  {el ? POSITION_SHORT[el.element_type] : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Only in Plan B ({onlyInB.length})
                      </div>
                      {onlyInB.length === 0 ? (
                        <div className="text-xs text-[var(--text-muted)]">Identical squad</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {onlyInB.map((id) => {
                            const el = elementsById.get(id);
                            return (
                              <span
                                key={id}
                                className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                              >
                                {el?.web_name ?? `#${id}`}{' '}
                                <span className="font-mono text-[9.5px] opacity-75">
                                  {el ? POSITION_SHORT[el.element_type] : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
