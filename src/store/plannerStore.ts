'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { validateFormation } from '@/engine/rules';
import { createId } from '@/lib/fplVisuals';
import type {
  BaselineState,
  ChipName,
  FplElement,
  GameweekMutations,
  LineupSwap,
  ManualOverrides,
  OptimizerCandidateOption,
  OptimizerMode,
  RecentTeamEntry,
  RiskMode,
  SavedPlan,
  TemplateSnapshot,
} from '@/types/fpl';

export type ThemeMode = 'dark' | 'light';
export type MainViewMode =
  | 'pitch'
  | 'list'
  | 'ticker'
  | 'captaincy'
  | 'template'
  | 'optimizer'
  | 'live'
  | 'review'
  | 'leagues';
export type RightTabMode = 'market' | 'log' | 'watchlist';
export type MobileTabMode =
  | 'squad'
  | 'market'
  | 'fixtures'
  | 'captaincy'
  | 'template'
  | 'optimizer'
  | 'live'
  | 'review'
  | 'leagues'
  | 'log';

export interface OptimizerPrefs {
  lockedPlayerIds: number[];
  excludedPlayerIds: number[];
  minutesOverrides: Record<number, number>;
  riskMode: RiskMode;
  ftRollValue: number;
  playingBenchCover: boolean;
}

export function defaultOptimizerPrefs(): OptimizerPrefs {
  return {
    lockedPlayerIds: [],
    excludedPlayerIds: [],
    minutesOverrides: {},
    riskMode: 'balanced',
    ftRollValue: 1.5,
    playingBenchCover: false,
  };
}

export interface ExtendedSavedPlan extends SavedPlan {
  optimizerPrefs?: OptimizerPrefs;
}

export interface UndoSnapshot {
  planId: string;
  label: string;
  mutationsByGw: Record<number, GameweekMutations>;
  activeGw: number | null;
  createdAt: number;
}

function emptyOverrides(): ManualOverrides {
  return {
    sellingPriceByPlayerId: {},
    futurePriceDeltasByPlayerId: {},
  };
}

function emptyGwMutations(): GameweekMutations {
  return { transfers: [] };
}

function createPlanFromBaseline(
  baseline: BaselineState,
  name?: string
): ExtendedSavedPlan {
  const now = Date.now();
  return {
    id: createId('plan'),
    name: name ?? `${baseline.teamName} — Plan 1`,
    entryId: baseline.entryId,
    isDemo: Boolean(baseline.isDemo),
    createdAt: now,
    updatedAt: now,
    horizonLength: 5,
    baseline,
    overrides: emptyOverrides(),
    mutationsByGw: {},
    watchlistIds: [],
    optimizerPrefs: defaultOptimizerPrefs(),
  };
}

function isValidSavedPlan(candidate: unknown): candidate is ExtendedSavedPlan {
  if (!candidate || typeof candidate !== 'object') return false;
  const p = candidate as Record<string, unknown>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string') return false;
  if (!p.baseline || typeof p.baseline !== 'object') return false;
  const b = p.baseline as Record<string, unknown>;
  return (
    Array.isArray(b.startingIds) &&
    b.startingIds.length === 11 &&
    Array.isArray(b.benchIds) &&
    b.benchIds.length === 4 &&
    typeof b.nextGw === 'number' &&
    typeof b.bankTenths === 'number'
  );
}

function findValidSwapOrder(
  remOut: number[],
  remIn: number[],
  workingStarting: number[],
  elementsById: Map<number, FplElement>
): LineupSwap[] | null {
  if (remOut.length === 0 || remIn.length === 0) {
    return [];
  }
  const outId = remOut[0];
  const sIdx = workingStarting.indexOf(outId);
  if (sIdx === -1) return null;

  for (let ii = 0; ii < remIn.length; ii++) {
    const inId = remIn[ii];
    const prev = workingStarting[sIdx];
    workingStarting[sIdx] = inId;
    if (validateFormation(workingStarting, elementsById).length === 0) {
      const rest = findValidSwapOrder(
        remOut.slice(1),
        remIn.filter((_, idx) => idx !== ii),
        workingStarting,
        elementsById
      );
      if (rest) {
        workingStarting[sIdx] = prev;
        return [{ id: createId('sw'), starterId: outId, benchId: inId }, ...rest];
      }
    }
    workingStarting[sIdx] = prev;
  }

  return null;
}

/**
 * Computes formation-safe starter<->bench swaps to transition from currentStarting/currentBench
 * to targetStarting. When elementsById is provided:
 * 1. Partitions GKP vs. outfield so a goalkeeper is never paired with an outfield player.
 * 2. Emits any GKP<->GKP swap first.
 * 3. Pairs same-position outfield swaps first, then picks remaining cross-position pairs such
 *    that every intermediate formation passes validateFormation.
 */
export function computeLineupSwaps(
  currentStarting: number[],
  currentBench: number[],
  targetStarting: number[],
  elementsById?: Map<number, FplElement>
): LineupSwap[] {
  const targetStartSet = new Set(targetStarting);
  const toBench = currentStarting.filter((id) => !targetStartSet.has(id));
  const toStart = currentBench.filter((id) => targetStartSet.has(id));
  const swaps: LineupSwap[] = [];

  if (!elementsById || elementsById.size === 0) {
    const count = Math.min(toBench.length, toStart.length);
    for (let i = 0; i < count; i++) {
      swaps.push({
        id: createId('sw'),
        starterId: toBench[i],
        benchId: toStart[i],
      });
    }
    return swaps;
  }

  const isGkp = (id: number) => elementsById.get(id)?.element_type === 1;
  const gkpOut = toBench.filter(isGkp);
  const gkpIn = toStart.filter(isGkp);
  const remOut = toBench.filter((id) => !isGkp(id));
  const remIn = toStart.filter((id) => !isGkp(id));

  const workingStarting = [...currentStarting];

  // 1. Emit any GKP<->GKP swap first
  const gkpCount = Math.min(gkpOut.length, gkpIn.length);
  for (let i = 0; i < gkpCount; i++) {
    const outId = gkpOut[i];
    const inId = gkpIn[i];
    const sIdx = workingStarting.indexOf(outId);
    if (sIdx !== -1) workingStarting[sIdx] = inId;
    swaps.push({ id: createId('sw'), starterId: outId, benchId: inId });
  }

  // 2. Greedily pair same-position outfield swaps first (keeps formation invariant)
  for (let i = remOut.length - 1; i >= 0; i--) {
    const outId = remOut[i];
    const outPos = elementsById.get(outId)?.element_type;
    const matchIdx = remIn.findIndex(
      (inId) => elementsById.get(inId)?.element_type === outPos
    );
    if (matchIdx !== -1) {
      const inId = remIn[matchIdx];
      remOut.splice(i, 1);
      remIn.splice(matchIdx, 1);
      const sIdx = workingStarting.indexOf(outId);
      if (sIdx !== -1) workingStarting[sIdx] = inId;
      swaps.push({ id: createId('sw'), starterId: outId, benchId: inId });
    }
  }

  // 3. Pair remaining cross-position swaps keeping every intermediate formation valid
  while (remOut.length > 0 && remIn.length > 0) {
    let pickedOutIdx = -1;
    let pickedInIdx = -1;

    for (let oi = 0; oi < remOut.length; oi++) {
      const outId = remOut[oi];
      const sIdx = workingStarting.indexOf(outId);
      if (sIdx === -1) continue;

      for (let ii = 0; ii < remIn.length; ii++) {
        const inId = remIn[ii];
        const prev = workingStarting[sIdx];
        workingStarting[sIdx] = inId;
        const valid =
          validateFormation(workingStarting, elementsById).length === 0;
        workingStarting[sIdx] = prev;
        if (valid) {
          pickedOutIdx = oi;
          pickedInIdx = ii;
          break;
        }
      }
      if (pickedOutIdx !== -1) break;
    }

    if (pickedOutIdx === -1) {
      const solved = findValidSwapOrder(
        remOut,
        remIn,
        workingStarting,
        elementsById
      );
      if (solved) {
        swaps.push(...solved);
        break;
      }
      // Defensive fallback if neither greedy nor backtracking found a legal sequence
      swaps.push({
        id: createId('sw'),
        starterId: remOut[0],
        benchId: remIn[0],
      });
      remOut.shift();
      remIn.shift();
      continue;
    }

    const outId = remOut.splice(pickedOutIdx, 1)[0];
    const inId = remIn.splice(pickedInIdx, 1)[0];
    const sIdx = workingStarting.indexOf(outId);
    if (sIdx !== -1) workingStarting[sIdx] = inId;
    swaps.push({ id: createId('sw'), starterId: outId, benchId: inId });
  }

  return swaps;
}

export interface PlannerStoreState {
  // Persisted state
  theme: ThemeMode;
  plans: ExtendedSavedPlan[];
  activePlanId: string | null;
  recentTeams: RecentTeamEntry[];

  // Transient UI state
  hasHydrated: boolean;
  activeGw: number | null;
  mainView: MainViewMode;
  rightTab: RightTabMode;
  mobileTab: MobileTabMode;
  selectedPlayerId: number | null;
  inspectPlayerId: number | null;
  pendingTransferOutId: number | null;
  overridesOpen: boolean;
  templateSnapshot: TemplateSnapshot | null;
  undoSnapshot: UndoSnapshot | null;

  // Hydration & Theme
  setHasHydrated: (v: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;

  // Undo
  undoLastMutation: () => string | null;
  clearUndo: () => void;

  // Navigation & Selection
  setActiveGw: (gw: number) => void;
  setMainView: (view: MainViewMode) => void;
  setRightTab: (tab: RightTabMode) => void;
  setMobileTab: (tab: MobileTabMode) => void;
  setSelectedPlayerId: (id: number | null) => void;
  setInspectPlayerId: (id: number | null) => void;
  startTransferOut: (playerId: number) => void;
  cancelTransferOut: () => void;
  setOverridesOpen: (open: boolean) => void;
  setTemplateSnapshot: (snapshot: TemplateSnapshot | null) => void;

  // Plans CRUD & Import/Export
  loadBaselineAsPlan: (baseline: BaselineState, label?: string) => void;
  switchPlan: (planId: string) => void;
  createNewPlan: (name?: string) => void;
  duplicatePlan: (planId: string) => void;
  renamePlan: (planId: string, name: string) => void;
  deletePlan: (planId: string) => void;
  importPlanJson: (
    rawJson: string
  ) => { ok: true; planName: string } | { ok: false; error: string };
  setHorizonLength: (len: 5 | 8) => void;

  // Mutations on Active GW
  addTransfer: (gw: number, outPlayerId: number, inPlayerId: number) => void;
  removeTransfer: (gw: number, transferId: string) => void;
  swapLineupPlayers: (gw: number, idA: number, idB: number) => void;
  moveBenchOutfield: (
    gw: number,
    playerId: number,
    direction: 'left' | 'right',
    currentOutfieldOrder: number[]
  ) => void;
  setCaptain: (gw: number, playerId: number) => void;
  setViceCaptain: (gw: number, playerId: number) => void;
  toggleChip: (gw: number, chip: ChipName) => void;
  resetGw: (gw: number) => void;

  // Watchlist
  toggleWatchlist: (playerId: number) => void;

  // Manual Overrides
  setOverrideBank: (bankTenths: number | undefined) => void;
  setOverrideFreeTransfers: (ft: number | undefined) => void;
  setOverrideSellingPrice: (
    playerId: number,
    sellingTenths: number | undefined
  ) => void;
  adjustFuturePriceDelta: (playerId: number, deltaStep: number) => void;
  setFuturePriceDelta: (playerId: number, deltaTenths: number) => void;
  resetAllOverrides: () => void;

  // V2 Optimizer Co-Pilot Prefs & Non-Destructive Apply/Fork
  toggleLockPlayer: (playerId: number) => void;
  toggleExcludePlayer: (playerId: number) => void;
  setMinutesOverride: (playerId: number, mins: number | undefined) => void;
  setOptimizerPrefs: (patch: Partial<OptimizerPrefs>) => void;
  applyOptimizerOption: (params: {
    option: OptimizerCandidateOption;
    mode: OptimizerMode;
    currentSquadByGw: Record<number, { startingIds: number[]; benchIds: number[] }>;
    elementsById?: Map<number, FplElement>;
    forkName?: string;
  }) => void;
}

function updateActivePlan(
  state: PlannerStoreState,
  updater: (plan: ExtendedSavedPlan) => ExtendedSavedPlan
): Partial<PlannerStoreState> {
  if (!state.activePlanId) return {};
  const idx = state.plans.findIndex((p) => p.id === state.activePlanId);
  if (idx === -1) return {};
  const updated = { ...updater(state.plans[idx]), updatedAt: Date.now() };
  const nextPlans = [...state.plans];
  nextPlans[idx] = updated;
  return { plans: nextPlans };
}

function updateGwMutations(
  plan: ExtendedSavedPlan,
  gw: number,
  updater: (mut: GameweekMutations) => GameweekMutations
): ExtendedSavedPlan {
  const existing = plan.mutationsByGw[gw] ?? emptyGwMutations();
  const nextMut = updater({
    ...existing,
    transfers: [...existing.transfers],
    swaps: existing.swaps ? [...existing.swaps] : undefined,
    benchOutfieldOrder: existing.benchOutfieldOrder
      ? [...existing.benchOutfieldOrder]
      : undefined,
  });
  return {
    ...plan,
    mutationsByGw: {
      ...plan.mutationsByGw,
      [gw]: nextMut,
    },
  };
}

function getPrefs(plan: ExtendedSavedPlan): OptimizerPrefs {
  return {
    ...defaultOptimizerPrefs(),
    ...(plan.optimizerPrefs ?? {}),
    lockedPlayerIds: [...(plan.optimizerPrefs?.lockedPlayerIds ?? [])],
    excludedPlayerIds: [...(plan.optimizerPrefs?.excludedPlayerIds ?? [])],
    minutesOverrides: { ...(plan.optimizerPrefs?.minutesOverrides ?? {}) },
  };
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem('fpl-horizon-theme', theme);
  } catch {
    // ignore storage quota errors
  }
}

export const usePlannerStore = create<PlannerStoreState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      plans: [],
      activePlanId: null,
      recentTeams: [],

      hasHydrated: false,
      activeGw: null,
      mainView: 'pitch',
      rightTab: 'market',
      mobileTab: 'squad',
      selectedPlayerId: null,
      inspectPlayerId: null,
      pendingTransferOutId: null,
      overridesOpen: false,
      templateSnapshot: null,
      undoSnapshot: null,

      setHasHydrated: (v) => set({ hasHydrated: v }),

      clearUndo: () => set({ undoSnapshot: null }),

      undoLastMutation: () => {
        const snap = get().undoSnapshot;
        if (!snap) return null;
        const planExists = get().plans.some((p) => p.id === snap.planId);
        if (!planExists) {
          set({ undoSnapshot: null });
          return null;
        }
        set((state) => ({
          plans: state.plans.map((p) =>
            p.id === snap.planId
              ? {
                  ...p,
                  mutationsByGw: JSON.parse(JSON.stringify(snap.mutationsByGw)),
                  updatedAt: Date.now(),
                }
              : p
          ),
          activePlanId: snap.planId,
          activeGw: snap.activeGw ?? state.activeGw,
          undoSnapshot: null,
          selectedPlayerId: null,
          pendingTransferOutId: null,
        }));
        return snap.label;
      },

      setTheme: (theme) => {
        applyThemeToDom(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        applyThemeToDom(next);
        set({ theme: next });
      },

      setActiveGw: (gw) =>
        set({
          activeGw: gw,
          selectedPlayerId: null,
          pendingTransferOutId: null,
        }),

      setMainView: (mainView) =>
        set((state) => ({
          mainView,
          pendingTransferOutId:
            mainView === 'live' || mainView === 'review' || mainView === 'leagues'
              ? null
              : state.pendingTransferOutId,
        })),
      setRightTab: (rightTab) => set({ rightTab }),
      setMobileTab: (mobileTab) =>
        set((state) => ({
          mobileTab,
          rightTab:
            mobileTab === 'log'
              ? 'log'
              : mobileTab === 'market' && state.rightTab === 'log'
                ? 'market'
                : state.rightTab,
          mainView:
            mobileTab === 'fixtures'
              ? 'ticker'
              : mobileTab === 'captaincy'
                ? 'captaincy'
                : mobileTab === 'template'
                  ? 'template'
                  : mobileTab === 'optimizer'
                    ? 'optimizer'
                    : mobileTab === 'live'
                      ? 'live'
                      : mobileTab === 'review'
                        ? 'review'
                        : mobileTab === 'leagues'
                          ? 'leagues'
                          : mobileTab === 'squad' &&
                              (state.mainView === 'ticker' ||
                                state.mainView === 'captaincy' ||
                                state.mainView === 'template' ||
                                state.mainView === 'optimizer' ||
                                state.mainView === 'live' ||
                                state.mainView === 'review' ||
                                state.mainView === 'leagues')
                            ? 'pitch'
                            : state.mainView,
        })),
      setSelectedPlayerId: (selectedPlayerId) => set({ selectedPlayerId }),
      setInspectPlayerId: (inspectPlayerId) => set({ inspectPlayerId }),

      startTransferOut: (playerId) =>
        set({
          selectedPlayerId: playerId,
          pendingTransferOutId: playerId,
          rightTab: 'market',
          mobileTab: 'market',
        }),

      cancelTransferOut: () => set({ pendingTransferOutId: null }),
      setOverridesOpen: (overridesOpen) => set({ overridesOpen }),
      setTemplateSnapshot: (templateSnapshot) => set({ templateSnapshot }),

      loadBaselineAsPlan: (baseline, label) =>
        set((state) => {
          const sameTeamCount = state.plans.filter(
            (p) =>
              p.entryId === baseline.entryId &&
              Boolean(p.isDemo) === Boolean(baseline.isDemo)
          ).length;
          const defaultName =
            label ??
            `${baseline.teamName}${sameTeamCount > 0 ? ` — Draft ${sameTeamCount + 1}` : ' — Plan 1'}`;
          const newPlan = createPlanFromBaseline(baseline, defaultName);

          const nextRecents = baseline.isDemo
            ? state.recentTeams
            : [
                {
                  id: baseline.entryId,
                  name: baseline.teamName,
                  managerName: baseline.managerName,
                  lastLoadedAt: Date.now(),
                },
                ...state.recentTeams.filter((t) => t.id !== baseline.entryId),
              ].slice(0, 8);

          return {
            plans: [newPlan, ...state.plans],
            activePlanId: newPlan.id,
            activeGw: baseline.nextGw,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
            undoSnapshot: null,
            recentTeams: nextRecents,
            mobileTab: 'squad',
            mainView: 'pitch',
          };
        }),

      switchPlan: (planId) =>
        set((state) => {
          const target = state.plans.find((p) => p.id === planId);
          if (!target) return {};
          return {
            activePlanId: planId,
            activeGw: target.baseline.nextGw,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
            undoSnapshot: null,
          };
        }),

      createNewPlan: (name) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          if (!active) return {};
          const fresh: ExtendedSavedPlan = {
            ...createPlanFromBaseline(
              active.baseline,
              name?.trim() ||
                `${active.baseline.teamName} — Draft ${state.plans.length + 1}`
            ),
            horizonLength: active.horizonLength,
          };
          return {
            plans: [fresh, ...state.plans],
            activePlanId: fresh.id,
            activeGw: fresh.baseline.nextGw,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
          };
        }),

      duplicatePlan: (planId) =>
        set((state) => {
          const source = state.plans.find((p) => p.id === planId);
          if (!source) return {};
          const now = Date.now();
          const copy: ExtendedSavedPlan = {
            ...JSON.parse(JSON.stringify(source)),
            id: createId('plan'),
            name: `${source.name} (Copy)`,
            createdAt: now,
            updatedAt: now,
          };
          return {
            plans: [copy, ...state.plans],
            activePlanId: copy.id,
            activeGw: copy.baseline.nextGw,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
          };
        }),

      renamePlan: (planId, name) =>
        set((state) => {
          const trimmed = name.trim();
          if (!trimmed) return {};
          return {
            plans: state.plans.map((p) =>
              p.id === planId ? { ...p, name: trimmed, updatedAt: Date.now() } : p
            ),
          };
        }),

      deletePlan: (planId) =>
        set((state) => {
          const nextPlans = state.plans.filter((p) => p.id !== planId);
          const nextActive =
            state.activePlanId === planId
              ? nextPlans[0]?.id ?? null
              : state.activePlanId;
          const activeObj = nextPlans.find((p) => p.id === nextActive);
          return {
            plans: nextPlans,
            activePlanId: nextActive,
            activeGw: activeObj?.baseline.nextGw ?? null,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
            undoSnapshot: null,
          };
        }),

      importPlanJson: (rawJson) => {
        try {
          const parsed: unknown = JSON.parse(rawJson);
          if (!isValidSavedPlan(parsed)) {
            return { ok: false, error: 'Invalid FPL Horizon plan JSON format.' };
          }
          const now = Date.now();
          const imported: ExtendedSavedPlan = {
            ...parsed,
            id: createId('plan'),
            name: `${parsed.name} (Imported)`,
            createdAt: now,
            updatedAt: now,
            horizonLength: parsed.horizonLength === 8 ? 8 : 5,
            overrides: {
              bankTenths: parsed.overrides?.bankTenths,
              freeTransfers: parsed.overrides?.freeTransfers,
              sellingPriceByPlayerId:
                parsed.overrides?.sellingPriceByPlayerId ?? {},
              futurePriceDeltasByPlayerId:
                parsed.overrides?.futurePriceDeltasByPlayerId ?? {},
            },
            mutationsByGw: parsed.mutationsByGw ?? {},
            watchlistIds: Array.isArray(parsed.watchlistIds)
              ? parsed.watchlistIds
              : [],
            optimizerPrefs: {
              ...defaultOptimizerPrefs(),
              ...(parsed.optimizerPrefs ?? {}),
            },
          };
          set((state) => ({
            plans: [imported, ...state.plans],
            activePlanId: imported.id,
            activeGw: imported.baseline.nextGw,
            selectedPlayerId: null,
            inspectPlayerId: null,
            pendingTransferOutId: null,
          }));
          return { ok: true, planName: imported.name };
        } catch {
          return { ok: false, error: 'Could not parse JSON file.' };
        }
      },

      setHorizonLength: (horizonLength) =>
        set((state) =>
          updateActivePlan(state, (plan) => ({
            ...plan,
            horizonLength,
          }))
        ),

      addTransfer: (gw, outPlayerId, inPlayerId) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Transfer added',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                transfers: [
                  ...mut.transfers,
                  { id: createId('tr'), outPlayerId, inPlayerId },
                ],
              }))
            ),
            pendingTransferOutId: null,
            selectedPlayerId: null,
            mobileTab: 'squad',
            undoSnapshot,
          };
        }),

      removeTransfer: (gw, transferId) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Transfer removed',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                transfers: mut.transfers.filter((t) => t.id !== transferId),
              }))
            ),
            undoSnapshot,
          };
        }),

      swapLineupPlayers: (gw, idA, idB) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Lineup swap',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                swaps: [
                  ...(mut.swaps ?? []),
                  { id: createId('sw'), starterId: idA, benchId: idB },
                ],
              }))
            ),
            selectedPlayerId: null,
            undoSnapshot,
          };
        }),

      moveBenchOutfield: (gw, playerId, direction, currentOutfieldOrder) =>
        set((state) =>
          updateActivePlan(state, (plan) =>
            updateGwMutations(plan, gw, (mut) => {
              const order = [...currentOutfieldOrder];
              const idx = order.indexOf(playerId);
              if (idx === -1) return mut;
              const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
              if (targetIdx < 0 || targetIdx >= order.length) return mut;
              const tmp = order[idx];
              order[idx] = order[targetIdx];
              order[targetIdx] = tmp;
              return { ...mut, benchOutfieldOrder: order };
            })
          )
        ),

      setCaptain: (gw, playerId) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Captain changed',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                captainId: playerId,
              }))
            ),
            undoSnapshot,
          };
        }),

      setViceCaptain: (gw, playerId) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Vice-Captain changed',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                viceCaptainId: playerId,
              }))
            ),
            undoSnapshot,
          };
        }),

      toggleChip: (gw, chip) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Chip updated',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          return {
            ...updateActivePlan(state, (plan) =>
              updateGwMutations(plan, gw, (mut) => ({
                ...mut,
                chip: mut.chip === chip ? null : chip,
              }))
            ),
            undoSnapshot,
          };
        }),

      resetGw: (gw) =>
        set((state) => {
          const active = state.plans.find((p) => p.id === state.activePlanId);
          const undoSnapshot: UndoSnapshot | null = active
            ? {
                planId: active.id,
                label: 'Gameweek reset',
                mutationsByGw: JSON.parse(JSON.stringify(active.mutationsByGw)),
                activeGw: state.activeGw,
                createdAt: Date.now(),
              }
            : null;
          const updated = updateActivePlan(state, (plan) => {
            const next = { ...plan.mutationsByGw };
            delete next[gw];
            return { ...plan, mutationsByGw: next };
          });
          return {
            ...updated,
            selectedPlayerId: null,
            pendingTransferOutId: null,
            undoSnapshot,
          };
        }),

      toggleWatchlist: (playerId) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const exists = plan.watchlistIds.includes(playerId);
            return {
              ...plan,
              watchlistIds: exists
                ? plan.watchlistIds.filter((id) => id !== playerId)
                : [playerId, ...plan.watchlistIds],
            };
          })
        ),

      setOverrideBank: (bankTenths) =>
        set((state) =>
          updateActivePlan(state, (plan) => ({
            ...plan,
            overrides: {
              ...plan.overrides,
              bankTenths:
                bankTenths === undefined ? undefined : Math.max(0, bankTenths),
            },
          }))
        ),

      setOverrideFreeTransfers: (freeTransfers) =>
        set((state) =>
          updateActivePlan(state, (plan) => ({
            ...plan,
            overrides: {
              ...plan.overrides,
              freeTransfers,
            },
          }))
        ),

      setOverrideSellingPrice: (playerId, sellingTenths) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const nextMap = { ...plan.overrides.sellingPriceByPlayerId };
            if (sellingTenths === undefined) {
              delete nextMap[playerId];
            } else {
              nextMap[playerId] = Math.max(0, sellingTenths);
            }
            return {
              ...plan,
              overrides: {
                ...plan.overrides,
                sellingPriceByPlayerId: nextMap,
              },
            };
          })
        ),

      adjustFuturePriceDelta: (playerId, deltaStep) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const current =
              plan.overrides.futurePriceDeltasByPlayerId[playerId] ?? 0;
            const next = current + deltaStep;
            const nextMap = { ...plan.overrides.futurePriceDeltasByPlayerId };
            if (next === 0) {
              delete nextMap[playerId];
            } else {
              nextMap[playerId] = next;
            }
            return {
              ...plan,
              overrides: {
                ...plan.overrides,
                futurePriceDeltasByPlayerId: nextMap,
              },
            };
          })
        ),

      setFuturePriceDelta: (playerId, deltaTenths) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const nextMap = { ...plan.overrides.futurePriceDeltasByPlayerId };
            if (deltaTenths === 0) {
              delete nextMap[playerId];
            } else {
              nextMap[playerId] = deltaTenths;
            }
            return {
              ...plan,
              overrides: {
                ...plan.overrides,
                futurePriceDeltasByPlayerId: nextMap,
              },
            };
          })
        ),

      resetAllOverrides: () =>
        set((state) =>
          updateActivePlan(state, (plan) => ({
            ...plan,
            overrides: emptyOverrides(),
          }))
        ),

      toggleLockPlayer: (playerId) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const prefs = getPrefs(plan);
            const has = prefs.lockedPlayerIds.includes(playerId);
            prefs.lockedPlayerIds = has
              ? prefs.lockedPlayerIds.filter((id) => id !== playerId)
              : [...prefs.lockedPlayerIds, playerId];
            prefs.excludedPlayerIds = prefs.excludedPlayerIds.filter(
              (id) => id !== playerId
            );
            return { ...plan, optimizerPrefs: prefs };
          })
        ),

      toggleExcludePlayer: (playerId) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const prefs = getPrefs(plan);
            const has = prefs.excludedPlayerIds.includes(playerId);
            prefs.excludedPlayerIds = has
              ? prefs.excludedPlayerIds.filter((id) => id !== playerId)
              : [...prefs.excludedPlayerIds, playerId];
            prefs.lockedPlayerIds = prefs.lockedPlayerIds.filter(
              (id) => id !== playerId
            );
            return { ...plan, optimizerPrefs: prefs };
          })
        ),

      setMinutesOverride: (playerId, mins) =>
        set((state) =>
          updateActivePlan(state, (plan) => {
            const prefs = getPrefs(plan);
            if (mins === undefined) {
              delete prefs.minutesOverrides[playerId];
            } else {
              prefs.minutesOverrides[playerId] = Math.max(
                0,
                Math.min(90, Math.round(mins))
              );
            }
            return { ...plan, optimizerPrefs: prefs };
          })
        ),

      setOptimizerPrefs: (patch) =>
        set((state) =>
          updateActivePlan(state, (plan) => ({
            ...plan,
            optimizerPrefs: {
              ...getPrefs(plan),
              ...patch,
            },
          }))
        ),

      applyOptimizerOption: ({
        option,
        mode,
        currentSquadByGw,
        elementsById,
        forkName,
      }) =>
        set((state) => {
          const source = state.plans.find((p) => p.id === state.activePlanId);
          if (!source || option.gwPlans.length === 0) return {};

          let targetPlan: ExtendedSavedPlan;
          let nextPlans = [...state.plans];
          let nextActiveId = source.id;
          let undoSnapshot: UndoSnapshot | null = null;

          if (forkName) {
            const now = Date.now();
            targetPlan = {
              ...JSON.parse(JSON.stringify(source)),
              id: createId('plan'),
              name: forkName,
              createdAt: now,
              updatedAt: now,
            };
            nextPlans = [targetPlan, ...nextPlans];
            nextActiveId = targetPlan.id;
          } else {
            undoSnapshot = {
              planId: source.id,
              label: mode === 'lineup' ? 'Auto-Pick XI' : 'Optimizer apply',
              mutationsByGw: JSON.parse(JSON.stringify(source.mutationsByGw)),
              activeGw: state.activeGw,
              createdAt: Date.now(),
            };
            targetPlan = {
              ...source,
              mutationsByGw: { ...source.mutationsByGw },
            };
            const idx = nextPlans.findIndex((p) => p.id === source.id);
            nextPlans[idx] = targetPlan;
          }

          const nextMuts = { ...targetPlan.mutationsByGw };

          if (mode === 'lineup') {
            for (const gp of option.gwPlans) {
              const cur = currentSquadByGw[gp.gw];
              const existing = nextMuts[gp.gw] ?? emptyGwMutations();
              const swaps = cur
                ? computeLineupSwaps(
                    cur.startingIds,
                    cur.benchIds,
                    gp.startingIds,
                    elementsById
                  )
                : [];
              nextMuts[gp.gw] = {
                ...existing,
                swaps: [...(existing.swaps ?? []), ...swaps],
                benchOutfieldOrder: gp.benchIds.slice(1),
                captainId: gp.captainId,
                viceCaptainId: gp.viceCaptainId,
              };
            }
          } else if (mode === 'free_hit' || mode === 'wildcard' || mode === 'suggest_transfers') {
            const first = option.gwPlans[0];
            const prevChip =
              mode === 'free_hit'
                ? 'freehit'
                : mode === 'wildcard'
                  ? 'wildcard'
                  : nextMuts[first.gw]?.chip ?? null;

            // Replace transfers on target GW cleanly and set post-transfer lineup/C/VC
            const transfers = first.moves.map((m) => ({
              id: createId('tr'),
              outPlayerId: m.outPlayerId,
              inPlayerId: m.inPlayerId,
            }));

            // Compute swaps relative to post-transfer slot order: each out keeps its starter/bench slot
            const cur = currentSquadByGw[first.gw];
            const postStart = cur ? [...cur.startingIds] : [];
            const postBench = cur ? [...cur.benchIds] : [];
            for (const m of first.moves) {
              const sIdx = postStart.indexOf(m.outPlayerId);
              if (sIdx >= 0) postStart[sIdx] = m.inPlayerId;
              else {
                const bIdx = postBench.indexOf(m.outPlayerId);
                if (bIdx >= 0) postBench[bIdx] = m.inPlayerId;
              }
            }
            const swaps = computeLineupSwaps(
              postStart,
              postBench,
              first.startingIds,
              elementsById
            );

            nextMuts[first.gw] = {
              transfers,
              swaps,
              benchOutfieldOrder: first.benchIds.slice(1),
              captainId: first.captainId,
              viceCaptainId: first.viceCaptainId,
              chip: prevChip,
            };

            // Also update lineup/captaincy for subsequent horizon GWs returned by wildcard/suggest
            if (mode !== 'free_hit') {
              let carryStart = [...first.startingIds];
              let carryBench = [...first.benchIds];
              for (let i = 1; i < option.gwPlans.length; i++) {
                const gp = option.gwPlans[i];
                const gwSwaps = computeLineupSwaps(
                  carryStart,
                  carryBench,
                  gp.startingIds,
                  elementsById
                );
                const prevMut = nextMuts[gp.gw] ?? emptyGwMutations();
                nextMuts[gp.gw] = {
                  ...prevMut,
                  swaps: gwSwaps,
                  benchOutfieldOrder: gp.benchIds.slice(1),
                  captainId: gp.captainId,
                  viceCaptainId: gp.viceCaptainId,
                };
                carryStart = [...gp.startingIds];
                carryBench = [...gp.benchIds];
              }
            }
          } else if (mode === 'multi_gw_path') {
            const firstGw = option.gwPlans[0].gw;
            const curFirst = currentSquadByGw[firstGw];
            let permStart = curFirst ? [...curFirst.startingIds] : [];
            let permBench = curFirst ? [...curFirst.benchIds] : [];

            for (const gp of option.gwPlans) {
              const transfers = gp.moves.map((m) => ({
                id: createId('tr'),
                outPlayerId: m.outPlayerId,
                inPlayerId: m.inPlayerId,
              }));
              const startAfterTr = [...permStart];
              const benchAfterTr = [...permBench];
              for (const m of gp.moves) {
                const sIdx = startAfterTr.indexOf(m.outPlayerId);
                if (sIdx >= 0) startAfterTr[sIdx] = m.inPlayerId;
                else {
                  const bIdx = benchAfterTr.indexOf(m.outPlayerId);
                  if (bIdx >= 0) benchAfterTr[bIdx] = m.inPlayerId;
                }
              }
              const swaps = computeLineupSwaps(
                startAfterTr,
                benchAfterTr,
                gp.startingIds,
                elementsById
              );
              const existingChip = nextMuts[gp.gw]?.chip ?? gp.activeChip ?? null;
              nextMuts[gp.gw] = {
                transfers,
                swaps,
                benchOutfieldOrder: gp.benchIds.slice(1),
                captainId: gp.captainId,
                viceCaptainId: gp.viceCaptainId,
                chip: existingChip,
              };
              if (gp.activeChip !== 'freehit') {
                permStart = [...gp.startingIds];
                permBench = [...gp.benchIds];
              }
            }
          }

          targetPlan.mutationsByGw = nextMuts;
          targetPlan.updatedAt = Date.now();

          return {
            plans: nextPlans,
            activePlanId: nextActiveId,
            activeGw: option.gwPlans[0].gw,
            mainView: 'pitch',
            mobileTab: 'squad',
            selectedPlayerId: null,
            pendingTransferOutId: null,
            undoSnapshot: forkName ? null : undoSnapshot,
          };
        }),
    }),
    {
      name: 'fpl-horizon-store-v1',
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window !== 'undefined'
          ? {
              getItem: (key) => {
                try {
                  return window.localStorage.getItem(key);
                } catch {
                  return null;
                }
              },
              setItem: (key, value) => {
                try {
                  window.localStorage.setItem(key, value);
                } catch {
                  // Gracefully ignore QuotaExceededError / storage errors
                }
              },
              removeItem: (key) => {
                try {
                  window.localStorage.removeItem(key);
                } catch {
                  // ignore storage errors
                }
              },
            }
          : {
              getItem: () => null,
              setItem: () => {},
              removeItem: () => {},
            }
      ),
      partialize: (state) => ({
        theme: state.theme,
        plans: state.plans,
        activePlanId: state.activePlanId,
        recentTeams: state.recentTeams,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyThemeToDom(state.theme);
          state.setHasHydrated(true);
        }
      },
    }
  )
);
