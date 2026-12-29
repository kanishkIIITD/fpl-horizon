'use client';

import { useEffect } from 'react';
import { BarChart3, Cpu, LineChart, X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';

interface ModelInfoModalProps {
  open: boolean;
  onClose: () => void;
}

const BACKTEST_ROWS = [
  {
    stage: 'PPG Baseline',
    bias: '—',
    mae: '2.246',
    rmse: '3.018',
    rho: '—',
    csBrier: '—',
    bss: '—',
    cap: '3.42*',
  },
  {
    stage: 'Phase 1 (Season xG)',
    bias: '+0.32',
    mae: '2.233',
    rmse: '2.888',
    rho: '0.287',
    csBrier: '0.1931',
    bss: '+0.0024',
    cap: '5.42',
  },
  {
    stage: 'Phase 2b (6-GW EWM + Decomp.)',
    bias: '+0.04',
    mae: '2.093',
    rmse: '2.830',
    rho: '0.336',
    csBrier: '0.1925',
    bss: '+0.0057',
    cap: '7.50',
  },
  {
    stage: 'Phase 4 (Dixon-Coles 0.75 + λ)',
    bias: '+0.06',
    mae: '2.093',
    rmse: '2.826',
    rho: '0.336',
    csBrier: '0.1876',
    bss: '+0.0310',
    cap: '7.50',
    highlight: true,
  },
];

export function ModelInfoModal({ open, onClose }: ModelInfoModalProps) {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Model and Backtest methodology"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Model &amp; Backtest Methodology
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model info modal"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Projection Pipeline */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
              <LineChart className="h-3.5 w-3.5 text-indigo-500" />
              Projection Pipeline
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)] leading-relaxed">
              <li>
                <strong className="text-[var(--text-primary)]">Dixon-Coles Market Odds Blend:</strong>{' '}
                Power-method de-vigged bookmaker 1X2 &amp; O/U 2.5 odds inverted into goal lambdas and clean sheets, decaying across the horizon (<span className="font-mono text-[11px]">75%</span> GW+1 / <span className="font-mono text-[11px]">45%</span> GW+2 / <span className="font-mono text-[11px]">25%</span> GW+3+).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Decomposed Minutes &amp; Shrinkage:</strong>{' '}
                6-GW exponentially weighted <span className="font-mono text-[11px]">ewmPlayRate × ewmMinsWhenPlayed</span> (eliminating Jensen&apos;s Inequality on nonlinear thresholds) paired with Bayesian per-90 shrinkage.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Exact 2026/27 Scoring:</strong>{' '}
                Poisson GK saves (<span className="font-mono text-[11px]">E[floor(S/3)]</span>), on-pitch GC penalty (<span className="font-mono text-[11px]">E[-floor(G/2)]</span>), opponent-scaled DefCon tail probabilities, fantasy assist multiplier, position-aware attacking bonus, and expected yellow/red card deductions.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Team-λ Share &amp; Penalty Promotion:</strong>{' '}
                Healthy clubs stay strictly at <span className="font-mono text-[11px]">1.00</span>; unavailable or overridden starters renormalize attacking shares hierarchically (FWD &gt; MID &gt; DEF) and promote the #2/#3 penalty taker when #1 is out or doubtful.
              </li>
            </ul>
          </section>

          {/* HiGHS MILP Solver */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
              <Cpu className="h-3.5 w-3.5 text-emerald-500" />
              HiGHS MILP Solver
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)] leading-relaxed">
              <li>
                Joint multi-GW optimization for transfers, exact <span className="font-mono text-[11px]">-4</span> hits (enforcing free transfers spent before hits), bank, club caps, valid formations, WC/FH FT retention, and consecutive-FH blocks.
              </li>
              <li>
                Differentiated reserve GKP vs. outfield bench weights, capped 5-FT end-horizon rollover (<span className="font-mono text-[11px]">ft_end</span>), unified <span className="font-mono text-[11px]">scorePlanWeightedObj</span> Hold-Baseline Dominance Guard, and multiplier-based Active EO weighting.
              </li>
            </ul>
          </section>

          {/* Walk-Forward Backtest Summary */}
          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Walk-Forward Backtest (GW 6–17 · 12 GWs · 120/120 Closing Odds)
              </h3>
              <span className="text-[10px] text-[var(--text-muted)]">
                All Active cohort · vs. Season PPG
              </span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
              <table className="w-full min-w-[520px] border-collapse font-mono text-[11px] tabular-nums">
                <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-sans text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Model Stage</th>
                    <th className="px-2 py-2 text-right font-semibold">Bias</th>
                    <th className="px-2 py-2 text-right font-semibold">MAE</th>
                    <th className="px-2 py-2 text-right font-semibold">RMSE</th>
                    <th className="px-2 py-2 text-right font-semibold">Rho</th>
                    <th className="px-2 py-2 text-right font-semibold">CS Brier</th>
                    <th className="px-2 py-2 text-right font-semibold">BSS</th>
                    <th className="px-3 py-2 text-right font-semibold">Cap #1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                  {BACKTEST_ROWS.map((row) => (
                    <tr
                      key={row.stage}
                      className={
                        row.highlight
                          ? 'bg-emerald-500/[0.08] font-bold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }
                    >
                      <td className="px-3 py-1.5 font-sans text-[11px]">{row.stage}</td>
                      <td className="px-2 py-1.5 text-right">{row.bias}</td>
                      <td className="px-2 py-1.5 text-right">{row.mae}</td>
                      <td className="px-2 py-1.5 text-right">{row.rmse}</td>
                      <td className="px-2 py-1.5 text-right">{row.rho}</td>
                      <td className="px-2 py-1.5 text-right">{row.csBrier}</td>
                      <td
                        className={`px-2 py-1.5 text-right ${
                          row.highlight ? 'text-emerald-600 dark:text-emerald-400' : ''
                        }`}
                      >
                        {row.bss}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right ${
                          row.highlight ? 'text-emerald-600 dark:text-emerald-400' : ''
                        }`}
                      >
                        {row.cap}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[10.5px] leading-relaxed text-[var(--text-muted)]">
              *Captaincy baseline compares against naive 4-GW Form #1 pick (<span className="font-mono">3.42</span> pts/GW avg vs. <span className="font-mono">7.50</span> for Phase 4). CS BSS improved ~13× vs. Phase 1 (<span className="font-mono">+0.0024 → +0.0310</span>). Limitation: historical pre-deadline injury flags and team-strength snapshots are unavailable from the public FPL API, so walk-forward replay sets <span className="font-mono">status=&quot;a&quot;</span>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
