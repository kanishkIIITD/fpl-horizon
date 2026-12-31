'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Command } from 'cmdk';
import {
  Activity,
  BarChart3,
  CalendarRange,
  ClipboardCopy,
  Columns2,
  Cpu,
  Crown,
  GitCompareArrows,
  Info,
  LayoutGrid,
  List,
  Moon,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Swords,
  User,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import type { MainViewMode, ThemeMode } from '@/store/plannerStore';
import type { FplElement, FplTeam } from '@/types/fpl';

interface CommandPaletteProps {
  open: boolean;
  hasActivePlan: boolean;
  planCount: number;
  compareCount: number;
  theme: ThemeMode;
  activeGw: number;
  elements: FplElement[];
  teamsById: Map<number, FplTeam>;
  playerXPts: Map<number, Map<number, number>>;
  onClose: () => void;
  onSelectView: (view: MainViewMode) => void;
  onInspectPlayer: (playerId: number) => void;
  onAutoPickXi: () => void;
  onComparePlans: () => void;
  onOpenPlayerCompare: () => void;
  onCopySummary: () => void;
  onOpenModelInfo: () => void;
  onOpenOverrides: () => void;
  onToggleTheme: () => void;
  onLoadDemo: () => void;
}

const VIEW_ITEMS: Array<{
  id: MainViewMode;
  label: string;
  group: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'pitch', label: 'Pitch', group: 'Plan', icon: LayoutGrid },
  { id: 'list', label: 'List', group: 'Plan', icon: List },
  { id: 'ticker', label: 'Fixtures', group: 'Plan', icon: CalendarRange },
  { id: 'captaincy', label: 'Captaincy', group: 'Plan', icon: Crown },
  { id: 'template', label: 'Template & EO', group: 'Plan', icon: Users },
  { id: 'optimizer', label: 'Optimizer', group: 'Plan', icon: Cpu },
  { id: 'live', label: 'Live', group: 'Matchday & Review', icon: Activity },
  { id: 'review', label: 'Review', group: 'Matchday & Review', icon: BarChart3 },
  { id: 'leagues', label: 'Leagues', group: 'Matchday & Review', icon: Swords },
];

export function CommandPalette({
  open,
  hasActivePlan,
  planCount,
  compareCount,
  theme,
  activeGw,
  elements,
  teamsById,
  playerXPts,
  onClose,
  onSelectView,
  onInspectPlayer,
  onAutoPickXi,
  onComparePlans,
  onOpenPlayerCompare,
  onCopySummary,
  onOpenModelInfo,
  onOpenOverrides,
  onToggleTheme,
  onLoadDemo,
}: CommandPaletteProps) {
  const [search, setSearch] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const query = search.trim().toLowerCase();

  const matchingViews = useMemo(() => {
    if (!hasActivePlan) return [];
    if (!query) return VIEW_ITEMS;
    return VIEW_ITEMS.filter(
      (v) =>
        v.label.toLowerCase().includes(query) ||
        v.group.toLowerCase().includes(query)
    );
  }, [hasActivePlan, query]);

  const actions = useMemo(() => {
    const list: Array<{
      id: string;
      label: string;
      hint?: string;
      icon: typeof Wand2;
      run: () => void;
    }> = [];
    if (hasActivePlan) {
      list.push({
        id: 'autopick',
        label: 'Auto-Pick XI',
        hint: `GW${activeGw}`,
        icon: Wand2,
        run: onAutoPickXi,
      });
    }
    if (planCount >= 2) {
      list.push({
        id: 'compare-plans',
        label: 'Compare Plans',
        hint: `${planCount} saved`,
        icon: GitCompareArrows,
        run: onComparePlans,
      });
    }
    if (compareCount >= 2) {
      list.push({
        id: 'compare-players',
        label: 'Compare Players',
        hint: `${compareCount} queued`,
        icon: Columns2,
        run: onOpenPlayerCompare,
      });
    }
    if (hasActivePlan) {
      list.push({
        id: 'copy-summary',
        label: 'Copy Plan Summary',
        icon: ClipboardCopy,
        run: onCopySummary,
      });
      list.push({
        id: 'overrides',
        label: 'Overrides',
        hint: 'Bank / FT / Prices',
        icon: SlidersHorizontal,
        run: onOpenOverrides,
      });
    }
    list.push({
      id: 'model-info',
      label: 'Model & Backtest Methodology',
      icon: Info,
      run: onOpenModelInfo,
    });
    list.push({
      id: 'toggle-theme',
      label: `Toggle Theme (${theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'})`,
      icon: theme === 'dark' ? Sun : Moon,
      run: onToggleTheme,
    });
    list.push({
      id: 'load-demo',
      label: 'Load Demo XI',
      hint: '£100.0m template',
      icon: Sparkles,
      run: onLoadDemo,
    });

    if (!query) return list;
    return list.filter(
      (a) =>
        a.label.toLowerCase().includes(query) ||
        (a.hint?.toLowerCase().includes(query) ?? false)
    );
  }, [
    hasActivePlan,
    planCount,
    compareCount,
    theme,
    activeGw,
    query,
    onAutoPickXi,
    onComparePlans,
    onOpenPlayerCompare,
    onCopySummary,
    onOpenOverrides,
    onOpenModelInfo,
    onToggleTheme,
    onLoadDemo,
  ]);

  const matchingPlayers = useMemo(() => {
    const active = elements.filter((el) => !el.removed && el.can_select);
    const ranked = query
      ? active.filter((el) => {
          const team = teamsById.get(el.team);
          const hay = `${el.web_name} ${el.first_name} ${el.second_name} ${team?.short_name ?? ''} ${team?.name ?? ''}`.toLowerCase();
          return hay.includes(query);
        })
      : active;

    return ranked
      .map((el) => ({
        el,
        xPts: playerXPts.get(el.id)?.get(activeGw) ?? 0,
      }))
      .sort(
        (a, b) =>
          b.xPts - a.xPts || b.el.total_points - a.el.total_points
      )
      .slice(0, query ? 12 : 8);
  }, [elements, teamsById, playerXPts, activeGw, query]);

  if (!open) return null;

  const runAndClose = (fn: () => void) => {
    setSearch('');
    onClose();
    fn();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => {
        setSearch('');
        onClose();
      }}
    >
      <div
        className="fh-modal-enter w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Command shouldFilter={false} label="FPL Horizon Command Palette">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <div className="relative flex-1">
              <Command.Input
                ref={inputRef}
                autoFocus
                value={search}
                onValueChange={setSearch}
                placeholder="Jump to view, action, or player..."
                className="w-full bg-transparent pr-8 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {search.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch('');
                    inputRef.current?.focus();
                  }}
                  className="absolute right-0 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                onClose();
              }}
              className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              ESC
            </button>
          </div>

          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            {matchingViews.length === 0 &&
            actions.length === 0 &&
            matchingPlayers.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                No views, actions, or players match &ldquo;{search}&rdquo;.
              </div>
            ) : null}

            {matchingViews.length > 0 ? (
              <Command.Group
                heading="Switch View"
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-muted)]"
              >
                {matchingViews.map(({ id, label, group, icon: Icon }) => (
                  <Command.Item
                    key={id}
                    value={`view-${id}`}
                    onSelect={() => runAndClose(() => onSelectView(id))}
                    className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] aria-selected:bg-emerald-500/15 aria-selected:text-emerald-700 dark:aria-selected:text-emerald-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      {label}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">{group}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}

            {actions.length > 0 ? (
              <Command.Group
                heading="Quick Actions"
                className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-muted)]"
              >
                {actions.map(({ id, label, hint, icon: Icon, run }) => (
                  <Command.Item
                    key={id}
                    value={`action-${id}`}
                    onSelect={() => runAndClose(run)}
                    className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] aria-selected:bg-emerald-500/15 aria-selected:text-emerald-700 dark:aria-selected:text-emerald-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      {label}
                    </span>
                    {hint ? (
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {hint}
                      </span>
                    ) : null}
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}

            {matchingPlayers.length > 0 ? (
              <Command.Group
                heading="Jump to Player"
                className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-muted)]"
              >
                {matchingPlayers.map(({ el, xPts }) => {
                  const team = teamsById.get(el.team);
                  return (
                    <Command.Item
                      key={el.id}
                      value={`player-${el.id}`}
                      onSelect={() => runAndClose(() => onInspectPlayer(el.id))}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] aria-selected:bg-emerald-500/15 aria-selected:text-emerald-700 dark:aria-selected:text-emerald-300 cursor-pointer"
                    >
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <User className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[9px] font-bold text-[var(--text-secondary)]">
                          {POSITION_SHORT[el.element_type]}
                        </span>
                        <span className="truncate font-semibold">{el.web_name}</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {team?.short_name}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {formatMoney(el.now_cost)}
                        <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          {xPts.toFixed(1)} xP
                        </span>
                      </span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
