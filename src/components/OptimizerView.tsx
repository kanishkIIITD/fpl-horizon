'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  GitFork,
  LayoutGrid,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  CHIP_LABELS,
  formatChipReason,
  formatMoney,
  POSITION_SHORT,
} from '@/engine/constants';
import { PlayerCard } from '@/components/PlayerCard';
import { StadiumPitchMarkings } from '@/components/PitchView';
import type { OptimizerPrefs } from '@/store/plannerStore';
import type {
  BaselineState,
  FplElement,
  FplTeam,
  GameweekMutations,
  ManualOverrides,
  OptimizerCandidateOption,
  OptimizerGwPlan,
  OptimizerMode,
  OptimizerResponse,
  PlayerFixturePill,
  PositionId,
  ResolvedGameweek,
  RiskMode,
  TemplateSnapshot,
} from '@/types/fpl';

interface OptimizerViewProps {
  planId: string;
  activeGw: number;
  horizonLength: 5 | 8;
  baseline: BaselineState;
  overrides: ManualOverrides;
  mutationsByGw: Record<number, GameweekMutations | undefined>;
  timeline: ResolvedGameweek[];
  elements: FplElement[];
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  playerXPts: Map<number, Map<number, number>>;
  prefs: OptimizerPrefs;
  templateSnapshot: TemplateSnapshot | null;
  onUpdatePrefs: (patch: Partial<OptimizerPrefs>) => void;
  onToggleLock: (id: number) => void;
  onToggleExclude: (id: number) => void;
  onClearMinutesOverride: (id: number) => void;
  onInspectPlayer: (id: number) => void;
  onApplyOption: (params: {
    option: OptimizerCandidateOption;
    mode: OptimizerMode;
    forkName?: string;
  }) => void;
}

const MODES: Array<{ id: Exclude<OptimizerMode, 'lineup'>; label: string }> = [
  { id: 'suggest_transfers', label: 'Suggest Moves' },
  { id: 'multi_gw_path', label: '5-GW Path' },
  { id: 'wildcard', label: 'Wildcard Builder' },
  { id: 'free_hit', label: 'Free Hit Builder' },
  { id: 'chip_advisor', label: 'Chip Advisor' },
];

interface CachedModeResult {
  result: OptimizerResponse;
  inputKey: string;
}

interface SquadPreviewPitchProps {
  gwPlan: OptimizerGwPlan;
  newSigningIds: Set<number>;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  playerXPts: Map<number, Map<number, number>>;
  templateSnapshot: TemplateSnapshot | null;
  onInspectPlayer: (id: number) => void;
}

function SquadPreviewPitch({
  gwPlan,
  newSigningIds,
  elementsById,
  teamsById,
  fixtureIndex,
  playerXPts,
  templateSnapshot,
  onInspectPlayer,
}: SquadPreviewPitchProps) {
  const rowsByPos: Record<PositionId, number[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const id of gwPlan.startingIds) {
    const el = elementsById.get(id);
    if (el) rowsByPos[el.element_type].push(id);
  }
  const formation = `${rowsByPos[2].length}-${rowsByPos[3].length}-${rowsByPos[4].length}`;

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] shadow-sm">
      <div className="pitch-surface px-1.5 py-4 sm:px-4 sm:py-5">
        <StadiumPitchMarkings />
        <div className="relative z-10 mb-2.5 flex items-center justify-between px-1.5">
          <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-100 backdrop-blur-sm">
            GW {gwPlan.gw} Preview · {formation}
          </span>
          <span className="rounded-full border border-emerald-400/35 bg-black/30 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 backdrop-blur-sm">
            {gwPlan.projectedPointsNet.toFixed(1)} xPts
          </span>
        </div>

        <div className="relative z-10 flex flex-col gap-3">
          {([1, 2, 3, 4] as PositionId[]).map((pos) => (
            <div key={pos} className="flex flex-wrap items-start justify-center gap-1.5 sm:gap-2.5">
              {rowsByPos[pos].map((id) => {
                const el = elementsById.get(id);
                if (!el) return null;
                return (
                  <PlayerCard
                    key={id}
                    element={el}
                    team={teamsById.get(el.team)}
                    activeGw={gwPlan.gw}
                    xPts={playerXPts.get(id)?.get(gwPlan.gw) ?? 0}
                    priceTenths={el.now_cost}
                    isCaptain={gwPlan.captainId === id}
                    isViceCaptain={gwPlan.viceCaptainId === id}
                    eoPct={templateSnapshot?.players[id]?.effectiveOwnershipPct}
                    isNewSigning={newSigningIds.has(id)}
                    fixtureIndex={fixtureIndex}
                    readOnly
                    onClick={() => onInspectPlayer(id)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-2 py-2.5 sm:px-4">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <span>Bench Priority</span>
          <span className="font-mono">Bank {formatMoney(gwPlan.bankAfterTenths)}</span>
        </div>
        <div className="flex flex-wrap items-start justify-center gap-1.5 sm:gap-3">
          {gwPlan.benchIds.map((id, idx) => {
            const el = elementsById.get(id);
            if (!el) return null;
            return (
              <PlayerCard
                key={id}
                element={el}
                team={teamsById.get(el.team)}
                activeGw={gwPlan.gw}
                xPts={playerXPts.get(id)?.get(gwPlan.gw) ?? 0}
                priceTenths={el.now_cost}
                eoPct={templateSnapshot?.players[id]?.effectiveOwnershipPct}
                isNewSigning={newSigningIds.has(id)}
                fixtureIndex={fixtureIndex}
                benchTag={idx === 0 ? 'GKP' : String(idx)}
                readOnly
                onClick={() => onInspectPlayer(id)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function OptimizerView({
  planId,
  activeGw,
  horizonLength,
  baseline,
  overrides,
  mutationsByGw,
  timeline,
  elements,
  elementsById,
  teamsById,
  fixtureIndex,
  playerXPts,
  prefs,
  templateSnapshot,
  onUpdatePrefs,
  onToggleLock,
  onToggleExclude,
  onClearMinutesOverride,
  onInspectPlayer,
  onApplyOption,
}: OptimizerViewProps) {
  const [selectedMode, setSelectedMode] =
    useState<Exclude<OptimizerMode, 'lineup'>>('suggest_transfers');
  const [runningMode, setRunningMode] = useState<OptimizerMode | null>(null);
  const [errorByMode, setErrorByMode] = useState<Partial<Record<OptimizerMode, string>>>({});
  const [resultsByMode, setResultsByMode] = useState<
    Partial<Record<OptimizerMode, CachedModeResult>>
  >({});
  const [constraintQuery, setConstraintQuery] = useState('');
  const constraintInputRef = useRef<HTMLInputElement>(null);
  const [previewGwByOpt, setPreviewGwByOpt] = useState<Record<string, number>>({});
  const [expandedPitchOpt, setExpandedPitchOpt] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const eoByPlayerId = useMemo(() => {
    if (!templateSnapshot) return undefined;
    const map: Record<number, number> = {};
    for (const [idStr, stat] of Object.entries(templateSnapshot.players)) {
      map[Number(idStr)] = stat.effectiveOwnershipPct;
    }
    return map;
  }, [templateSnapshot]);

  // Deterministic input signature per mode so stale diffs are flagged and never silently applied
  const buildInputKey = useMemo(() => {
    const baseSig = JSON.stringify({
      planId,
      activeGw,
      horizonLength,
      muts: mutationsByGw,
      ovr: overrides,
      risk: prefs.riskMode,
      eoTier: templateSnapshot?.tier ?? 'none',
      lk: [...prefs.lockedPlayerIds].sort(),
      ex: [...prefs.excludedPlayerIds].sort(),
      mn: prefs.minutesOverrides,
    });
    return (mode: OptimizerMode) => {
      const extra =
        mode === 'suggest_transfers' || mode === 'multi_gw_path'
          ? `|ft=${prefs.ftRollValue}`
          : mode === 'free_hit'
            ? `|bc=${prefs.playingBenchCover}`
            : '';
      return `${mode}|${baseSig}${extra}`;
    };
  }, [
    planId,
    activeGw,
    horizonLength,
    mutationsByGw,
    overrides,
    prefs,
    templateSnapshot?.tier,
  ]);

  const currentModeEntry = resultsByMode[selectedMode];
  const currentInputKey = buildInputKey(selectedMode);
  const activeResult = currentModeEntry?.result ?? null;
  const isStale =
    currentModeEntry !== undefined && currentModeEntry.inputKey !== currentInputKey;
  const activeError = errorByMode[selectedMode] ?? null;
  const running = runningMode !== null;

  const lineupEntry = resultsByMode.lineup;
  const lineupStale =
    lineupEntry !== undefined && lineupEntry.inputKey !== buildInputKey('lineup');

  const searchHits = useMemo(() => {
    const q = constraintQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return elements
      .filter(
        (e) =>
          !e.removed &&
          e.can_select &&
          (e.web_name.toLowerCase().includes(q) ||
            e.second_name.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [elements, constraintQuery]);

  const runSolver = async (mode: OptimizerMode, opts?: { allGws?: boolean }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setRunningMode(mode);
    setErrorByMode((prev) => {
      const next = { ...prev };
      delete next[mode];
      return next;
    });
    const keyAtRun = buildInputKey(mode);
    if (mode !== 'lineup') setSelectedMode(mode);

    try {
      const res = await fetch('/api/fpl/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          mode,
          baseline,
          overrides,
          mutationsByGw,
          horizonLength,
          constraints: {
            lockedPlayerIds: prefs.lockedPlayerIds,
            excludedPlayerIds: prefs.excludedPlayerIds,
            minutesOverrides: prefs.minutesOverrides,
            riskMode: prefs.riskMode,
            ftRollValue: prefs.ftRollValue,
            horizonDecay: 0.92,
            benchWeights: [0.05, 0.15, 0.05, 0.02],
            playingBenchCover: prefs.playingBenchCover,
            targetGw: activeGw,
            allGws: opts?.allGws ?? false,
          },
          eoByPlayerId,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as OptimizerResponse & {
        error?: string;
      };
      if (reqId !== reqIdRef.current) return;
      if (!res.ok) {
        throw new Error(body.error || `Optimizer failed (HTTP ${res.status})`);
      }
      if (body.status === 'Error') {
        throw new Error(body.error || 'HiGHS solver encountered an error.');
      }
      setResultsByMode((prev) => ({
        ...prev,
        [mode]: { result: body, inputKey: keyAtRun },
      }));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof Error && err.name === 'AbortError') return;
      if (reqId !== reqIdRef.current) return;
      setErrorByMode((prev) => ({
        ...prev,
        [mode]: err instanceof Error ? err.message : 'Failed to run optimizer.',
      }));
    } finally {
      if (reqId === reqIdRef.current) {
        setRunningMode(null);
      }
    }
  };

  const minsEntries = Object.entries(prefs.minutesOverrides);

  const chipAdvisorByGw = useMemo(() => {
    if (!activeResult?.chipAdvisor) return [];
    const map = new Map<number, typeof activeResult.chipAdvisor>();
    for (const e of activeResult.chipAdvisor) {
      const arr = map.get(e.gw);
      if (arr) arr.push(e);
      else map.set(e.gw, [e]);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [activeResult]);

  const showFtRollSlider =
    selectedMode === 'suggest_transfers' || selectedMode === 'multi_gw_path';
  const showBenchCoverToggle = selectedMode === 'free_hit';
  const isPitchPrimary =
    activeResult?.mode === 'wildcard' || activeResult?.mode === 'free_hit';

  return (
    <div className="space-y-3">
      {/* Control Panel */}
      <div className="surface-card space-y-3 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
            {MODES.map((m) => {
              const hasCached = Boolean(resultsByMode[m.id]);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMode(m.id)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    selectedMode === m.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {m.label}
                  {hasCached && selectedMode !== m.id ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="Cached result" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={running}
            onClick={() => runSolver('lineup', { allGws: true })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[11px] font-semibold text-[var(--text-primary)] hover:border-emerald-500 disabled:opacity-50 cursor-pointer"
          >
            {runningMode === 'lineup' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-emerald-500" />
            )}
            Auto-Pick XI (All GWs)
          </button>
        </div>

        {/* Mode-aware sliders & Run button (zero overlap) */}
        <div
          className={[
            'grid grid-cols-1 gap-3 items-end',
            showFtRollSlider || showBenchCoverToggle
              ? 'md:grid-cols-[1fr_1fr_auto]'
              : 'md:grid-cols-[1fr_auto]',
          ].join(' ')}
        >
          <div>
            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Risk / Differential Mode</span>
              <span className="text-indigo-600 dark:text-indigo-400">
                {templateSnapshot ? `Top ${templateSnapshot.tier.toUpperCase()} EO` : 'Overall Own%'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
              {(['shield', 'balanced', 'chase'] as RiskMode[]).map((rm) => (
                <button
                  key={rm}
                  type="button"
                  onClick={() => onUpdatePrefs({ riskMode: rm })}
                  className={[
                    'rounded-md py-1 text-[11px] font-semibold capitalize cursor-pointer transition-colors',
                    prefs.riskMode === rm
                      ? 'bg-indigo-600 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {rm}
                </button>
              ))}
            </div>
          </div>

          {showFtRollSlider ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <span>FT Roll Value</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {prefs.ftRollValue.toFixed(1)} xPts
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3}
                step={0.1}
                value={prefs.ftRollValue}
                onChange={(e) =>
                  onUpdatePrefs({ ftRollValue: Number(e.target.value) })
                }
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          ) : null}

          {showBenchCoverToggle ? (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Bench Strategy
              </div>
              <label className="flex h-8 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={prefs.playingBenchCover}
                  onChange={(e) =>
                    onUpdatePrefs({ playingBenchCover: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                Playing Bench Cover
              </label>
            </div>
          ) : null}

          <button
            type="button"
            disabled={running}
            onClick={() => runSolver(selectedMode)}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer shrink-0 transition-colors"
          >
            {runningMode === selectedMode ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cpu className="h-3.5 w-3.5" />
            )}
            {runningMode === selectedMode
              ? 'Solving MILP…'
              : `Run ${MODES.find((m) => m.id === selectedMode)?.label}`}
          </button>
        </div>

        {/* Co-Pilot Constraints */}
        <div className="border-t border-[var(--border-hairline)] pt-2.5 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Constraints:
          </span>
          <div className="relative">
            <input
              ref={constraintInputRef}
              type="text"
              value={constraintQuery}
              onChange={(e) => setConstraintQuery(e.target.value)}
              placeholder="Lock / exclude player…"
              aria-label="Search player to lock or exclude"
              className="h-7 w-48 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-2.5 pr-8 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500 focus:outline-none"
            />
            {constraintQuery.length > 0 ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setConstraintQuery('');
                  constraintInputRef.current?.focus();
                }}
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {searchHits.length > 0 ? (
              <div className="absolute left-0 top-8 z-30 w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1 shadow-2xl">
                {searchHits.map((el) => (
                  <div
                    key={el.id}
                    className="flex items-center justify-between gap-2 rounded px-2 py-1 text-[11px] hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="truncate font-medium">
                      {el.web_name}{' '}
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {teamsById.get(el.team)?.short_name}
                      </span>
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onToggleLock(el.id);
                          setConstraintQuery('');
                        }}
                        className="rounded bg-emerald-600/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                      >
                        Lock
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onToggleExclude(el.id);
                          setConstraintQuery('');
                        }}
                        className="rounded bg-rose-600/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white cursor-pointer"
                      >
                        Excl
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {prefs.lockedPlayerIds.map((id) => (
            <button
              key={`lk-${id}`}
              type="button"
              onClick={() => onToggleLock(id)}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
            >
              <Lock className="h-2.5 w-2.5" />
              {elementsById.get(id)?.web_name ?? `#${id}`}
              <X className="h-2.5 w-2.5" />
            </button>
          ))}
          {prefs.excludedPlayerIds.map((id) => (
            <button
              key={`ex-${id}`}
              type="button"
              onClick={() => onToggleExclude(id)}
              className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/12 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
            >
              <Ban className="h-2.5 w-2.5" />
              {elementsById.get(id)?.web_name ?? `#${id}`}
              <X className="h-2.5 w-2.5" />
            </button>
          ))}
          {minsEntries.map(([idStr, mins]) => (
            <button
              key={`mn-${idStr}`}
              type="button"
              onClick={() => onClearMinutesOverride(Number(idStr))}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
            >
              {elementsById.get(Number(idStr))?.web_name ?? `#${idStr}`}: {mins}m
              <X className="h-2.5 w-2.5" />
            </button>
          ))}
          {prefs.lockedPlayerIds.length === 0 &&
          prefs.excludedPlayerIds.length === 0 &&
          minsEntries.length === 0 ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              Add constraints here or inside any Player Detail Drawer.
            </span>
          ) : null}
        </div>
      </div>

      {/* Dedicated All-GWs Auto-XI preview banner (isolated from the 5 mode tabs) */}
      {lineupEntry?.result.options[0] ? (
        <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl border-emerald-500/40 px-3.5 py-2.5 text-xs">
          <div>
            <div className="font-bold text-[var(--text-primary)]">
              {lineupEntry.result.options[0].label}{' '}
              <span className="ml-1.5 font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {lineupEntry.result.options[0].gainXPts >= 0 ? '+' : ''}
                {lineupEntry.result.options[0].gainXPts.toFixed(1)} xPts
              </span>
              {lineupStale ? (
                <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Stale
                </span>
              ) : null}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Solved in {lineupEntry.result.solveTimeMs}ms ({lineupEntry.result.status}).
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={lineupStale}
              onClick={() =>
                onApplyOption({
                  option: lineupEntry.result.options[0],
                  mode: 'lineup',
                })
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-45 cursor-pointer"
            >
              <Check className="h-3 w-3" />
              Apply All GWs
            </button>
            <button
              type="button"
              onClick={() =>
                setResultsByMode((prev) => {
                  const next = { ...prev };
                  delete next.lineup;
                  return next;
                })
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Dismiss Auto-Pick XI banner"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Chip availability notice for WC/FH simulations */}
      {(selectedMode === 'wildcard' || selectedMode === 'free_hit') &&
        (() => {
          const chipKey = selectedMode === 'wildcard' ? 'wildcard' : 'freehit';
          const avail = timeline.find((g) => g.gw === activeGw)?.chipAvailability[chipKey];
          if (!avail || avail.available) return null;
          return (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
              <span>
                <strong>{CHIP_LABELS[chipKey].full}</strong> is unavailable in GW {activeGw} (
                {formatChipReason(avail.status, avail.usedEvent, avail.half)}). You can still preview the optimal draft here; switch to an eligible GW (e.g., GW 20+) to apply without a chip conflict.
              </span>
            </div>
          );
        })()}

      {/* Stale Cached Result Banner */}
      {isStale ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/12 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Inputs changed</strong> — this cached{' '}
              {MODES.find((m) => m.id === selectedMode)?.label} result reflects earlier settings. Refresh to apply.
            </span>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => runSolver(selectedMode)}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>
      ) : null}

      {activeError ? (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{activeError}</span>
        </div>
      ) : null}

      {/* Clean per-mode empty state */}
      {!activeResult && runningMode !== selectedMode ? (
        <div className="surface-card rounded-2xl border-dashed p-12 text-center">
          <Sparkles className="mx-auto mb-2.5 h-8 w-8 text-emerald-500" />
          <p className="text-sm font-bold text-[var(--text-primary)]">
            Ready to run {MODES.find((m) => m.id === selectedMode)?.label}
          </p>
          <p className="mx-auto mt-1 max-w-lg text-xs text-[var(--text-muted)]">
            Click{' '}
            <strong>Run {MODES.find((m) => m.id === selectedMode)?.label}</strong> above to solve with exact 2026/27 rules via HiGHS MILP.
          </p>
        </div>
      ) : null}

      {/* Chip Timing Advisor Matrix */}
      {activeResult?.mode === 'chip_advisor' &&
      activeResult.chipAdvisor &&
      activeResult.chipAdvisor.length > 0 ? (
        <div className="surface-card overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs">
            <span className="font-bold text-[var(--text-primary)]">
              Chip Timing Advisor (TC · BB · Free Hit · Wildcard)
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {activeResult.status} · {activeResult.solveTimeMs}ms · pool {activeResult.poolSize}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse font-mono text-xs tabular-nums">
              <thead className="border-b border-[var(--border-hairline)] font-sans text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-3.5 py-2 text-left font-semibold">GW</th>
                  <th className="px-2 py-2 text-left font-semibold">Chip</th>
                  <th className="px-2 py-2 text-right font-semibold">Base xPts</th>
                  <th className="px-2 py-2 text-right font-semibold">Chip xPts</th>
                  <th className="px-2 py-2 text-right font-semibold">Gain</th>
                  <th className="px-3.5 py-2 text-left font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {chipAdvisorByGw.map(([, items]) =>
                  items.map((entry) => (
                    <tr
                      key={`${entry.gw}-${entry.chip}`}
                      className={
                        entry.available
                          ? 'hover:bg-[var(--bg-subtle)]/50'
                          : 'bg-[var(--bg-subtle)]/30 dark:bg-transparent opacity-80 dark:opacity-60'
                      }
                    >
                      <td className="px-3.5 py-2 font-bold text-[var(--text-primary)]">
                        GW {entry.gw}
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${
                            entry.chip === 'wildcard'
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
                          }`}
                        >
                          {CHIP_LABELS[entry.chip].full}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right text-[var(--text-secondary)]">
                        {entry.available ? entry.baselineXPts.toFixed(1) : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-semibold text-[var(--text-primary)]">
                        {entry.available ? entry.chipXPts.toFixed(1) : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        {entry.available ? `+${entry.gainXPts.toFixed(1)}` : '—'}
                      </td>
                      <td className="px-3.5 py-2 font-sans text-[11px] text-[var(--text-secondary)]">
                        {entry.reason}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Solver Result Cards */}
      {activeResult && activeResult.options.length > 0 ? (
        <div
          className={`space-y-3 transition-opacity ${
            runningMode === selectedMode
              ? 'opacity-55 pointer-events-none'
              : isStale
                ? 'opacity-70'
                : ''
          }`}
        >
          <div className="flex items-center justify-between px-0.5 text-[11px] text-[var(--text-muted)]">
            <span>
              <strong className="text-[var(--text-primary)]">{activeResult.options.length}</strong>{' '}
              ranked {activeResult.options.length === 1 ? 'solution' : 'options'} — review before applying
            </span>
            <span className="font-mono text-[10px]">
              HiGHS: {activeResult.status} · {activeResult.solveTimeMs}ms · pool {activeResult.poolSize}
            </span>
          </div>

          {activeResult.options.map((opt, idx) => {
            const firstMoves = opt.gwPlans[0]?.moves ?? [];
            const newSigningIds = new Set(
              opt.gwPlans.flatMap((gp) => gp.moves.map((m) => m.inPlayerId))
            );
            const selectedPreviewGw =
              previewGwByOpt[opt.id] ?? opt.gwPlans[0]?.gw ?? activeGw;
            const previewPlan =
              opt.gwPlans.find((gp) => gp.gw === selectedPreviewGw) ??
              opt.gwPlans[0];
            const showPitch = isPitchPrimary || Boolean(expandedPitchOpt[opt.id]);

            return (
              <div
                key={opt.id}
                className={[
                  'surface-card rounded-2xl p-4',
                  idx === 0 ? 'border-emerald-500/45 ring-1 ring-emerald-500/20' : '',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {idx === 0 ? (
                        <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-white">
                          Best
                        </span>
                      ) : null}
                      <h3 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                        {opt.label}
                      </h3>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {opt.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    <div className="text-right">
                      <div className="font-sans text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Net Gain
                      </div>
                      <div
                        className={`text-sm font-extrabold ${
                          opt.gainXPts >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                        title={opt.objectiveNote ?? 'Exact net horizon xPts vs. Hold baseline'}
                      >
                        {opt.gainXPts >= 0 ? '+' : ''}
                        {opt.gainXPts.toFixed(1)} xPts
                      </div>
                      {opt.objectiveNote ? (
                        <div className="font-sans text-[8.5px] text-[var(--text-muted)] max-w-[145px] truncate" title={opt.objectiveNote}>
                          {opt.objectiveNote}
                        </div>
                      ) : null}
                    </div>
                    <div className="h-7 w-px bg-[var(--border-hairline)]" />
                    <div className="text-right">
                      <div className="font-sans text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Hits / Moves
                      </div>
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        <span className={opt.totalHits > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>
                          {opt.totalHits > 0 ? `-${opt.totalHits}` : '0'}
                        </span>{' '}
                        / {opt.totalMoves}
                      </div>
                    </div>
                    <div className="h-7 w-px bg-[var(--border-hairline)]" />
                    <div className="text-right">
                      <div className="font-sans text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Bank Left
                      </div>
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        {formatMoney(opt.remainingBankTenths)}
                      </div>
                    </div>
                  </div>
                </div>

                {isPitchPrimary && previewPlan ? (
                  <div className="mt-3.5 grid grid-cols-1 items-start gap-3.5 xl:grid-cols-[minmax(0,1fr)_340px]">
                    <div className="space-y-2">
                      {opt.gwPlans.length > 1 ? (
                        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1">
                          {opt.gwPlans.map((gp) => (
                            <button
                              key={gp.gw}
                              type="button"
                              onClick={() =>
                                setPreviewGwByOpt((prev) => ({
                                  ...prev,
                                  [opt.id]: gp.gw,
                                }))
                              }
                              className={[
                                'rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold cursor-pointer transition-colors',
                                selectedPreviewGw === gp.gw
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                              ].join(' ')}
                            >
                              GW{gp.gw}{' '}
                              <span className="opacity-80">
                                {gp.projectedPointsNet.toFixed(1)}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : null}

                      <SquadPreviewPitch
                        gwPlan={previewPlan}
                        newSigningIds={newSigningIds}
                        elementsById={elementsById}
                        teamsById={teamsById}
                        fixtureIndex={fixtureIndex}
                        playerXPts={playerXPts}
                        templateSnapshot={templateSnapshot}
                        onInspectPlayer={onInspectPlayer}
                      />
                    </div>

                    <div className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                          Transfer Checklist ({firstMoves.length} Out → {firstMoves.length} In)
                        </h4>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-700 dark:text-emerald-400">
                          NEW Tagged
                        </span>
                      </div>
                      <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[540px] pr-0.5">
                        {firstMoves.length === 0 ? (
                          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                            No changes required from your current squad.
                          </div>
                        ) : (
                          firstMoves.map((m, mi) => {
                            const outEl = elementsById.get(m.outPlayerId);
                            const inEl = elementsById.get(m.inPlayerId);
                            return (
                              <div
                                key={`${m.outPlayerId}-${m.inPlayerId}-${mi}`}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] tabular-nums"
                              >
                                <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[9px] font-bold text-[var(--text-secondary)]">
                                  {outEl ? POSITION_SHORT[outEl.element_type] : ''}
                                </span>
                                <div className="flex flex-1 min-w-0 items-center justify-between gap-1.5">
                                  <span className="truncate font-semibold text-rose-600 dark:text-rose-400">
                                    {outEl?.web_name}{' '}
                                    <span className="font-mono text-[9px] text-[var(--text-muted)]">
                                      {formatMoney(m.outPriceTenths)}
                                    </span>
                                  </span>
                                  <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                                  <span className="truncate font-semibold text-emerald-600 dark:text-emerald-400">
                                    {inEl?.web_name}{' '}
                                    <span className="font-mono text-[9px] text-[var(--text-muted)]">
                                      {formatMoney(m.inPriceTenths)}
                                    </span>
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    <div className="space-y-1.5">
                      {opt.gwPlans.map((gp) => {
                        const curGw = timeline.find((g) => g.gw === gp.gw);
                        const capName =
                          elementsById.get(gp.captainId)?.web_name ?? `#${gp.captainId}`;
                        const vcName =
                          elementsById.get(gp.viceCaptainId)?.web_name ?? `#${gp.viceCaptainId}`;
                        return (
                          <div
                            key={gp.gw}
                            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-[var(--text-primary)]">
                                  GW {gp.gw}
                                </span>
                                {gp.activeChip ? (
                                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-300">
                                    {CHIP_LABELS[gp.activeChip].short}
                                  </span>
                                ) : null}
                                <span className="text-[11px] text-[var(--text-secondary)]">
                                  C: <strong className="text-[var(--text-primary)]">{capName}</strong> · VC: {vcName}
                                </span>
                                {curGw && gp.captainId !== curGw.captainId ? (
                                  <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                                    Captain change
                                  </span>
                                ) : null}
                              </div>
                              <span className="font-mono text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                                {gp.projectedPointsNet.toFixed(1)} net xPts
                                {gp.hitPoints > 0 ? ` (-${gp.hitPoints})` : ''}
                              </span>
                            </div>

                            {gp.moves.length > 0 ? (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {gp.moves.map((m, mi) => {
                                  const outEl = elementsById.get(m.outPlayerId);
                                  const inEl = elementsById.get(m.inPlayerId);
                                  return (
                                    <div
                                      key={`${m.outPlayerId}-${m.inPlayerId}-${mi}`}
                                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] tabular-nums"
                                    >
                                      <span className="font-mono text-[9px] font-bold text-[var(--text-muted)]">
                                        {outEl ? POSITION_SHORT[outEl.element_type] : ''}
                                      </span>
                                      <span className="font-semibold text-rose-600 dark:text-rose-400">
                                        {outEl?.web_name}
                                      </span>
                                      <span className="font-mono text-[9px] text-[var(--text-muted)]">
                                        {formatMoney(m.outPriceTenths)}
                                      </span>
                                      <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
                                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                        {inEl?.web_name}
                                      </span>
                                      <span className="font-mono text-[9px] text-[var(--text-muted)]">
                                        {formatMoney(m.inPriceTenths)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                                No transfers — optimize lineup &amp; captaincy.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {showPitch && previewPlan ? (
                      <div className="mt-2 space-y-2">
                        {opt.gwPlans.length > 1 ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {opt.gwPlans.map((gp) => (
                              <button
                                key={gp.gw}
                                type="button"
                                onClick={() =>
                                  setPreviewGwByOpt((prev) => ({
                                    ...prev,
                                    [opt.id]: gp.gw,
                                  }))
                                }
                                className={[
                                  'rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold cursor-pointer',
                                  selectedPreviewGw === gp.gw
                                    ? 'border-emerald-500 bg-emerald-600 text-white'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                                ].join(' ')}
                              >
                                GW{gp.gw}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        <SquadPreviewPitch
                          gwPlan={previewPlan}
                          newSigningIds={newSigningIds}
                          elementsById={elementsById}
                          teamsById={teamsById}
                          fixtureIndex={fixtureIndex}
                          playerXPts={playerXPts}
                          templateSnapshot={templateSnapshot}
                          onInspectPlayer={onInspectPlayer}
                        />
                      </div>
                    ) : null}
                  </div>
                )}

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
                  <div>
                    {!isPitchPrimary ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPitchOpt((prev) => ({
                            ...prev,
                            [opt.id]: !prev[opt.id],
                          }))
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-emerald-500/50 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <LayoutGrid className="h-3 w-3 text-emerald-500" />
                        {showPitch ? 'Hide Squad Pitch' : 'Preview Squad Pitch'}
                        {showPitch ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isStale}
                    onClick={() =>
                      onApplyOption({
                        option: opt,
                        mode: activeResult.mode,
                        forkName: `Solver — ${opt.label}`,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-indigo-400 hover:bg-indigo-500/10 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <GitFork className="h-3.5 w-3.5 text-indigo-500" />
                    Fork as New Draft
                  </button>
                  <button
                    type="button"
                    disabled={isStale}
                    onClick={() =>
                      onApplyOption({
                        option: opt,
                        mode: activeResult.mode,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Apply to Current Plan
                  </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
