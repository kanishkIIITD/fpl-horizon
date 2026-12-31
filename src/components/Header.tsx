'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardCopy,
  Clock,
  Copy,
  Download,
  GitCompareArrows,
  Info,
  Loader2,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractEntryId, formatDeadlineLocal } from '@/lib/fplVisuals';
import { Tooltip } from '@/components/ui/Tooltip';
import { usePlannerStore } from '@/store/plannerStore';
import type { FplEvent, SavedPlan } from '@/types/fpl';

interface HeaderProps {
  activePlan: SavedPlan | null;
  nextEvent: FplEvent | undefined;
  loadingEntry: boolean;
  onLoadTeamId: (entryId: number) => void;
  onLoadDemo: () => void;
  onPlanContextChange?: () => void;
  onComparePlans?: () => void;
  onCopySummary?: () => void;
  onOpenModelInfo?: () => void;
  onOpenCommandPalette?: () => void;
  onFeedback: (msg: string, kind: 'ok' | 'err') => void;
}

function formatCountdown(msLeft: number): {
  text: string;
  urgency: 'normal' | 'amber' | 'red' | 'closed';
} {
  if (msLeft <= 0) return { text: 'Closed', urgency: 'closed' };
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
  return {
    text,
    urgency: hoursTotal < 2 ? 'red' : hoursTotal < 24 ? 'amber' : 'normal',
  };
}

export function Header({
  activePlan,
  nextEvent,
  loadingEntry,
  onLoadTeamId,
  onLoadDemo,
  onPlanContextChange,
  onComparePlans,
  onCopySummary,
  onOpenModelInfo,
  onOpenCommandPalette,
  onFeedback,
}: HeaderProps) {
  const theme = usePlannerStore((s) => s.theme);
  const toggleTheme = usePlannerStore((s) => s.toggleTheme);
  const plans = usePlannerStore((s) => s.plans);
  const recentTeams = usePlannerStore((s) => s.recentTeams);
  const switchPlan = usePlannerStore((s) => s.switchPlan);
  const createNewPlan = usePlannerStore((s) => s.createNewPlan);
  const duplicatePlan = usePlannerStore((s) => s.duplicatePlan);
  const renamePlan = usePlannerStore((s) => s.renamePlan);
  const deletePlan = usePlannerStore((s) => s.deletePlan);
  const importPlanJson = usePlannerStore((s) => s.importPlanJson);

  const [teamInput, setTeamInput] = useState('');
  const [planMenuOpen, setPlanMenuOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [recentOpen, setRecentOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const recentRef = useRef<HTMLDivElement>(null);
  const teamInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const init = setTimeout(sync, 0);
    const id = setInterval(sync, 1000);
    return () => {
      clearTimeout(init);
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPlanMenuOpen(false);
        setRenamingId(null);
      }
      if (recentRef.current && !recentRef.current.contains(e.target as Node)) {
        setRecentOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const deadlineMs = nextEvent ? Date.parse(nextEvent.deadline_time) : Number.NaN;
  const countdown =
    nowMs !== null && Number.isFinite(deadlineMs)
      ? formatCountdown(deadlineMs - nowMs)
      : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractEntryId(teamInput);
    if (!id) {
      onFeedback('Enter a valid FPL Team ID or paste a fantasy.premierleague.com entry URL.', 'err');
      return;
    }
    setRecentOpen(false);
    onLoadTeamId(id);
    setTeamInput(String(id));
  };

  const handleExport = () => {
    if (!activePlan) return;
    const json = JSON.stringify(activePlan, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fpl-horizon-${activePlan.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onFeedback('Exported plan JSON.', 'ok');
    setPlanMenuOpen(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = importPlanJson(text);
    if (res.ok) {
      onPlanContextChange?.();
      onFeedback(`Imported "${res.planName}".`, 'ok');
      setPlanMenuOpen(false);
    } else {
      onFeedback(res.error, 'err');
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1920px] flex-wrap items-center justify-between gap-2 px-4 py-2 xl:px-8">
        {/* Brand */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 text-zinc-950 font-extrabold text-[11px] tracking-tighter shadow-sm">
            FH
          </div>
          <div className="leading-none">
            <h1 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
              FPL Horizon
            </h1>
            <p className="hidden sm:block text-[10px] font-medium text-[var(--text-muted)]">
              2026/27 Transfer Planner
            </p>
          </div>
        </div>

        {/* Team ID Input + Demo */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 min-w-[230px] max-w-md items-center gap-1.5 order-3 md:order-2"
        >
          <div className="relative flex-1" ref={recentRef}>
            <input
              ref={teamInputRef}
              type="text"
              value={teamInput}
              onChange={(e) => setTeamInput(e.target.value)}
              onFocus={() => recentTeams.length > 0 && setRecentOpen(true)}
              placeholder="Team ID or FPL entry URL..."
              aria-label="FPL Team ID or URL"
              className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-2.5 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/70 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            {teamInput.length > 0 ? (
              <button
                type="button"
                aria-label="Clear team input"
                onClick={() => {
                  setTeamInput('');
                  teamInputRef.current?.focus();
                }}
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {recentOpen && recentTeams.length > 0 ? (
              <div className="absolute left-0 top-9 z-50 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 shadow-2xl">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Recent Teams
                </div>
                {recentTeams.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTeamInput(String(t.id));
                      setRecentOpen(false);
                      onLoadTeamId(t.id);
                    }}
                    className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {t.name}
                    </span>
                    <span className="ml-2 font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                      #{t.id}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={loadingEntry}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer shrink-0 transition-colors"
          >
            {loadingEntry ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Load
          </button>

          <Tooltip content="Build a legal £100.0m squad from live top-owned players">
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              <span className="hidden sm:inline">Demo</span>
            </button>
          </Tooltip>
        </form>

        {/* Right Group: ⌘K Trigger, Plan Switcher, Live Deadline Pill, Theme Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 order-2 md:order-3 shrink-0">
          {onOpenCommandPalette ? (
            <Tooltip content="Quick jump to views, actions, or players (⌘K / Ctrl+K)">
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Open command palette"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-[11px] font-semibold text-[var(--text-secondary)] hover:border-emerald-500/50 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0 transition-colors"
              >
                <span>⌘K</span>
              </button>
            </Tooltip>
          ) : null}

          {nextEvent ? (
            <Tooltip content={`GW${nextEvent.id} deadline: ${formatDeadlineLocal(nextEvent.deadline_time)}`}>
              <div
                className={[
                  'hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium tabular-nums shrink-0',
                  countdown?.urgency === 'red'
                    ? 'border-rose-500/50 bg-rose-500/12 text-rose-500 dark:text-rose-300 animate-pulse'
                    : countdown?.urgency === 'amber'
                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                ].join(' ')}
              >
                <Clock className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span className="font-semibold text-[var(--text-primary)]">
                  GW{nextEvent.id}
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {countdown ? countdown.text : '—'}
                </span>
              </div>
            </Tooltip>
          ) : null}

          {plans.length > 0 && activePlan ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setPlanMenuOpen((o) => !o)}
                className="inline-flex h-8 max-w-[165px] sm:max-w-[220px] items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <span className="truncate">{activePlan.name}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              </button>

              {planMenuOpen ? (
                <div className="absolute right-0 top-9 z-50 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-2xl">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Saved Plans ({plans.length})
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {plans.map((p) => {
                      const isActive = p.id === activePlan.id;
                      return (
                        <div
                          key={p.id}
                          className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs ${
                            isActive
                              ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                              : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                          }`}
                        >
                          {renamingId === p.id ? (
                            <form
                              className="flex flex-1 items-center gap-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                renamePlan(p.id, renameText);
                                setRenamingId(null);
                              }}
                            >
                              <input
                                autoFocus
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                className="h-6 flex-1 rounded border border-emerald-500 bg-[var(--bg-canvas)] px-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white"
                              >
                                Save
                              </button>
                            </form>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  switchPlan(p.id);
                                  onPlanContextChange?.();
                                  setPlanMenuOpen(false);
                                }}
                                className="flex-1 truncate text-left font-medium cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <button
                                type="button"
                                title="Rename"
                                onClick={() => {
                                  setRenamingId(p.id);
                                  setRenameText(p.name);
                                }}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                title="Duplicate"
                                onClick={() => {
                                  duplicatePlan(p.id);
                                  onPlanContextChange?.();
                                  setPlanMenuOpen(false);
                                }}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                title="Delete"
                                onClick={() => {
                                  deletePlan(p.id);
                                  onPlanContextChange?.();
                                }}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="my-1.5 border-t border-[var(--border-hairline)]" />

                  <div className="grid grid-cols-1 gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        createNewPlan();
                        onPlanContextChange?.();
                        setPlanMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 text-emerald-500" />
                      New Blank Plan (Same Squad)
                    </button>
                    {onComparePlans ? (
                      <button
                        type="button"
                        onClick={() => {
                          onComparePlans();
                          setPlanMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <GitCompareArrows className="h-3.5 w-3.5 text-indigo-500" />
                        Compare Plans ({plans.length})
                      </button>
                    ) : null}
                    {onCopySummary ? (
                      <button
                        type="button"
                        onClick={() => {
                          onCopySummary();
                          setPlanMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5 text-emerald-500" />
                        Copy Plan Summary
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleExport}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      Export Active Plan JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      Import Plan JSON
                    </button>
                  </div>
                </div>
              ) : null}

              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          ) : null}

          {onOpenModelInfo ? (
            <Tooltip content="Model & Backtest Methodology">
              <button
                type="button"
                onClick={onOpenModelInfo}
                aria-label="Model and backtest methodology"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                <Info className="h-3.5 w-3.5 text-emerald-500" />
                <span className="hidden sm:inline">Model</span>
              </button>
            </Tooltip>
          ) : null}

          <Tooltip content={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
