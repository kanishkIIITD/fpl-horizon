'use client';

import { useEffect, useState } from 'react';
import { Clock, Trophy, Wallet } from 'lucide-react';
import { formatMoney } from '@/engine/constants';
import { formatDeadlineLocal } from '@/lib/fplVisuals';
import type { BaselineState, FplEvent } from '@/types/fpl';

interface ManagerBannerProps {
  baseline: BaselineState;
  totalPlayers?: number;
  currentBankTenths: number;
  squadValueTenths: number;
  nextEvent: FplEvent | undefined;
}

function formatCountdown(msLeft: number): {
  text: string;
  urgency: 'normal' | 'amber' | 'red' | 'closed';
} {
  if (msLeft <= 0) {
    return { text: 'Deadline passed', urgency: 'closed' };
  }
  const totalSec = Math.floor(msLeft / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const text =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`
      : `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;

  const hoursTotal = msLeft / 3_600_000;
  const urgency =
    hoursTotal < 2 ? 'red' : hoursTotal < 24 ? 'amber' : 'normal';
  return { text, urgency };
}

export function ManagerBanner({
  baseline,
  totalPlayers,
  currentBankTenths,
  squadValueTenths,
  nextEvent,
}: ManagerBannerProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const init = setTimeout(sync, 0);
    const id = setInterval(sync, 1000);
    return () => {
      clearTimeout(init);
      clearInterval(id);
    };
  }, []);

  const topPct =
    baseline.overallRank && totalPlayers && totalPlayers > 0
      ? Math.max(0.01, (baseline.overallRank / totalPlayers) * 100)
      : null;

  const deadlineMs = nextEvent ? Date.parse(nextEvent.deadline_time) : Number.NaN;
  const countdown =
    nowMs !== null && Number.isFinite(deadlineMs)
      ? formatCountdown(deadlineMs - nowMs)
      : null;

  const tvPlusBank = squadValueTenths + currentBankTenths;

  return (
    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
        {/* Identity & Rank Block */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
                {baseline.teamName}
              </span>
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {baseline.isDemo ? 'DEMO' : `#${baseline.entryId}`}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {baseline.managerName}
            </div>
          </div>

          <div className="hidden sm:block h-8 w-px bg-[var(--border-hairline)]" />

          {/* Overall Rank + Top % */}
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500 shrink-0 hidden sm:block" />
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Overall Rank
              </div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
                  {baseline.overallRank
                    ? baseline.overallRank.toLocaleString()
                    : '—'}
                </span>
                {topPct !== null ? (
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                    Top {topPct < 1 ? topPct.toFixed(2) : topPct.toFixed(1)}%
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="hidden md:block h-8 w-px bg-[var(--border-hairline)]" />

          {/* Overall Points */}
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Total Pts
            </div>
            <div className="text-base font-bold leading-none tabular-nums text-[var(--text-primary)]">
              {baseline.overallPoints.toLocaleString()}
            </div>
          </div>

          <div className="hidden md:block h-8 w-px bg-[var(--border-hairline)]" />

          {/* Squad Value / ITB */}
          <div className="flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-emerald-500 shrink-0 hidden sm:block" />
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                TV / ITB
              </div>
              <div className="text-sm font-bold leading-none tabular-nums text-[var(--text-primary)]">
                {formatMoney(tvPlusBank)}{' '}
                <span className="text-[var(--text-muted)] font-normal">/</span>{' '}
                <span
                  className={
                    currentBankTenths < 0
                      ? 'text-rose-500'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {formatMoney(currentBankTenths)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Deadline Countdown Block */}
        {nextEvent ? (
          <div
            className={[
              'flex items-center gap-2.5 rounded-lg border px-3 py-1.5 shrink-0',
              countdown?.urgency === 'red'
                ? 'border-rose-500/60 bg-rose-500/12 text-rose-600 dark:text-rose-300 animate-pulse'
                : countdown?.urgency === 'amber'
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]',
            ].join(' ')}
          >
            <Clock
              className={`h-4 w-4 shrink-0 ${
                countdown?.urgency === 'red'
                  ? 'text-rose-500'
                  : countdown?.urgency === 'amber'
                    ? 'text-amber-500'
                    : 'text-emerald-500'
              }`}
            />
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
                  GW {nextEvent.id} Deadline
                </span>
              </div>
              <div className="font-mono text-sm font-bold tabular-nums">
                {countdown ? countdown.text : '—'}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                {formatDeadlineLocal(nextEvent.deadline_time)}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
