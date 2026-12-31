'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast as sonnerToast } from 'sonner';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Crown,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { buildDemoBaseline } from '@/engine/demo';
import { buildHorizonProjections } from '@/engine/projections';
import { indexTeamFixtures } from '@/engine/rules';
import { resolveTimeline } from '@/engine/timeline';
import { extractEntryId } from '@/lib/fplVisuals';
import { formatPlanSummary } from '@/lib/planSummary';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { defaultOptimizerPrefs, usePlannerStore } from '@/store/plannerStore';
import { Header } from '@/components/Header';
import { CommandLayers } from '@/components/CommandStrip';
import { PitchView } from '@/components/PitchView';
import { ListView } from '@/components/ListView';
import { FixtureTicker } from '@/components/FixtureTicker';
import { CaptaincyView } from '@/components/CaptaincyView';
import { TemplateView } from '@/components/TemplateView';
import { OptimizerView } from '@/components/OptimizerView';
import { TransferMarket } from '@/components/TransferMarket';
import { TransferLog } from '@/components/TransferLog';
import { Watchlist } from '@/components/Watchlist';
import { OverridesModal } from '@/components/OverridesModal';
import { ComparePlansModal } from '@/components/ComparePlansModal';
import { ModelInfoModal } from '@/components/ModelInfoModal';
import { PlayerCompareModal } from '@/components/PlayerCompareModal';
import { LiveMatchdayView } from '@/components/LiveMatchdayView';
import { SeasonReviewView } from '@/components/SeasonReviewView';
import { MiniLeagueView } from '@/components/MiniLeagueView';
import { CommandPalette } from '@/components/CommandPalette';
import { TooltipProvider } from '@/components/ui/Tooltip';
import {
  PlayerDetailDrawer,
  type DrawerOwnedContext,
} from '@/components/PlayerDetailDrawer';
import type {
  FplBootstrapPayload,
  FplElement,
  FplEvent,
  FplFixturesPayload,
  FplTeam,
  HydratedManagerPayload,
  OptimizerCandidateOption,
  OptimizerMode,
  OptimizerResponse,
} from '@/types/fpl';

export function PlannerApp() {
  const [bootstrap, setBootstrap] = useState<FplBootstrapPayload | null>(null);
  const [fixturesData, setFixturesData] = useState<FplFixturesPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [autoPicking, setAutoPicking] = useState(false);
  const [marketDrawerOpen, setMarketDrawerOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [modelInfoOpen, setModelInfoOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [comparePlayerIds, setComparePlayerIds] = useState<number[]>([]);
  const [playerCompareOpen, setPlayerCompareOpen] = useState(false);
  const [swapSourcePlayerId, setSwapSourcePlayerId] = useState<number | null>(null);
  const [dismissedStalePlanIds, setDismissedStalePlanIds] = useState<
    Record<string, boolean>
  >({});
  const [marketSeed, setMarketSeed] = useState<{
    query: string;
    clubId: number | 'all';
    nonce: number;
    fromTicker?: boolean;
  }>({
    query: '',
    clubId: 'all',
    nonce: 0,
    fromTicker: false,
  });
  const [heroInput, setHeroInput] = useState('');
  const undoRef = useRef<() => void>(() => {});

  const theme = usePlannerStore((s) => s.theme);
  const hasHydrated = usePlannerStore((s) => s.hasHydrated);
  const plans = usePlannerStore((s) => s.plans);
  const activePlanId = usePlannerStore((s) => s.activePlanId);
  const activeGw = usePlannerStore((s) => s.activeGw);
  const recentTeams = usePlannerStore((s) => s.recentTeams);
  const mainView = usePlannerStore((s) => s.mainView);
  const rightTab = usePlannerStore((s) => s.rightTab);
  const mobileTab = usePlannerStore((s) => s.mobileTab);
  const selectedPlayerId = usePlannerStore((s) => s.selectedPlayerId);
  const inspectPlayerId = usePlannerStore((s) => s.inspectPlayerId);
  const pendingTransferOutId = usePlannerStore((s) => s.pendingTransferOutId);
  const overridesOpen = usePlannerStore((s) => s.overridesOpen);
  const templateSnapshot = usePlannerStore((s) => s.templateSnapshot);
  const undoSnapshot = usePlannerStore((s) => s.undoSnapshot);

  const setActiveGw = usePlannerStore((s) => s.setActiveGw);
  const setMainView = usePlannerStore((s) => s.setMainView);
  const setRightTab = usePlannerStore((s) => s.setRightTab);
  const setMobileTab = usePlannerStore((s) => s.setMobileTab);
  const setSelectedPlayerId = usePlannerStore((s) => s.setSelectedPlayerId);
  const setInspectPlayerId = usePlannerStore((s) => s.setInspectPlayerId);
  const startTransferOut = usePlannerStore((s) => s.startTransferOut);
  const cancelTransferOut = usePlannerStore((s) => s.cancelTransferOut);
  const setOverridesOpen = usePlannerStore((s) => s.setOverridesOpen);
  const setTemplateSnapshot = usePlannerStore((s) => s.setTemplateSnapshot);
  const loadBaselineAsPlan = usePlannerStore((s) => s.loadBaselineAsPlan);
  const setHorizonLength = usePlannerStore((s) => s.setHorizonLength);
  const addTransfer = usePlannerStore((s) => s.addTransfer);
  const removeTransfer = usePlannerStore((s) => s.removeTransfer);
  const swapLineupPlayers = usePlannerStore((s) => s.swapLineupPlayers);
  const moveBenchOutfield = usePlannerStore((s) => s.moveBenchOutfield);
  const setCaptain = usePlannerStore((s) => s.setCaptain);
  const setViceCaptain = usePlannerStore((s) => s.setViceCaptain);
  const toggleChip = usePlannerStore((s) => s.toggleChip);
  const resetGw = usePlannerStore((s) => s.resetGw);
  const toggleWatchlist = usePlannerStore((s) => s.toggleWatchlist);
  const setOverrideBank = usePlannerStore((s) => s.setOverrideBank);
  const setOverrideFreeTransfers = usePlannerStore((s) => s.setOverrideFreeTransfers);
  const setOverrideSellingPrice = usePlannerStore((s) => s.setOverrideSellingPrice);
  const adjustFuturePriceDelta = usePlannerStore((s) => s.adjustFuturePriceDelta);
  const resetAllOverrides = usePlannerStore((s) => s.resetAllOverrides);
  const toggleLockPlayer = usePlannerStore((s) => s.toggleLockPlayer);
  const toggleExcludePlayer = usePlannerStore((s) => s.toggleExcludePlayer);
  const setMinutesOverride = usePlannerStore((s) => s.setMinutesOverride);
  const setOptimizerPrefs = usePlannerStore((s) => s.setOptimizerPrefs);
  const applyOptimizerOption = usePlannerStore((s) => s.applyOptimizerOption);
  const toggleTheme = usePlannerStore((s) => s.toggleTheme);
  const undoLastMutation = usePlannerStore((s) => s.undoLastMutation);

  const showToast = useCallback(
    (msg: string, kind: 'ok' | 'err', canUndo = false) => {
      sonnerToast.custom(
        (id) => (
          <div
            role="status"
            className={[
              'pointer-events-none flex max-w-sm items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-2xl',
              kind === 'ok'
                ? 'border-emerald-500/40 bg-[var(--bg-elevated)] text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/40 bg-[var(--bg-elevated)] text-rose-700 dark:text-rose-300',
            ].join(' ')}
          >
            {kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">{msg}</span>
            {canUndo ? (
              <button
                type="button"
                onClick={() => {
                  sonnerToast.dismiss(id);
                  undoRef.current();
                }}
                className="pointer-events-auto ml-1 shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                title="Undo (Ctrl+Z)"
              >
                Undo
              </button>
            ) : null}
          </div>
        ),
        {
          id: 'fh-status-toast',
          duration: canUndo ? 5000 : 4000,
        }
      );
    },
    []
  );

  const handleUndo = useCallback(() => {
    const label = undoLastMutation();
    if (label) {
      setSwapSourcePlayerId(null);
      showToast(`Undid: ${label}`, 'ok', false);
    }
  }, [undoLastMutation, showToast]);

  useEffect(() => {
    undoRef.current = handleUndo;
  }, [handleUndo]);

  // Global Cmd+K / Ctrl+K command palette shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      setCommandPaletteOpen((open) => !open);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Global Ctrl+Z / Cmd+Z undo shortcut when not typing in an input
  useEffect(() => {
    if (!undoSnapshot) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (isEditable) return;
      e.preventDefault();
      handleUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoSnapshot, handleUndo]);

  useEffect(() => {
    usePlannerStore.persist.rehydrate();
  }, []);

  // Close slide-over Market Drawer on Escape & lock background scroll while open
  useBodyScrollLock(marketDrawerOpen);

  useEffect(() => {
    if (!marketDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMarketDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [marketDrawerOpen]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [bsRes, fxRes] = await Promise.all([
          fetch('/api/fpl/bootstrap'),
          fetch('/api/fpl/fixtures'),
        ]);
        if (!bsRes.ok) {
          const body = await bsRes.json().catch(() => ({}));
          throw new Error(body.error || `Bootstrap API failed (HTTP ${bsRes.status})`);
        }
        if (!fxRes.ok) {
          const body = await fxRes.json().catch(() => ({}));
          throw new Error(body.error || `Fixtures API failed (HTTP ${fxRes.status})`);
        }
        const [bs, fx] = await Promise.all([
          bsRes.json() as Promise<FplBootstrapPayload>,
          fxRes.json() as Promise<FplFixturesPayload>,
        ]);
        if (active) {
          setBootstrap(bs);
          setFixturesData(fx);
          setLoadError(null);
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load live FPL API data.'
          );
        }
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const activePlan = useMemo(
    () => plans.find((p) => p.id === activePlanId) ?? null,
    [plans, activePlanId]
  );

  const prefs = useMemo(
    () => activePlan?.optimizerPrefs ?? defaultOptimizerPrefs(),
    [activePlan]
  );

  const lockedSet = useMemo(() => new Set(prefs.lockedPlayerIds), [prefs.lockedPlayerIds]);
  const excludedSet = useMemo(() => new Set(prefs.excludedPlayerIds), [prefs.excludedPlayerIds]);

  const elementsById = useMemo(
    () => new Map<number, FplElement>((bootstrap?.elements ?? []).map((el) => [el.id, el])),
    [bootstrap]
  );
  const teamsById = useMemo(
    () => new Map<number, FplTeam>((bootstrap?.teams ?? []).map((t) => [t.id, t])),
    [bootstrap]
  );
  const eventsById = useMemo(
    () => new Map<number, FplEvent>((bootstrap?.events ?? []).map((ev) => [ev.id, ev])),
    [bootstrap]
  );
  const fixtureIndex = useMemo(
    () => indexTeamFixtures(fixturesData?.fixtures ?? [], teamsById),
    [fixturesData, teamsById]
  );

  const horizonStart = activePlan?.baseline.nextGw ?? bootstrap?.nextGw ?? 1;
  const horizonEnd = activePlan
    ? Math.min(38, activePlan.baseline.nextGw + activePlan.horizonLength - 1)
    : Math.min(38, horizonStart + 4);

  const horizonProjections = useMemo(() => {
    if (!bootstrap || !fixturesData) return null;
    return buildHorizonProjections(
      bootstrap.elements,
      bootstrap.teams,
      fixturesData.fixtures,
      horizonStart,
      horizonEnd,
      prefs.minutesOverrides,
      fixturesData.oddsByFixtureId
    );
  }, [bootstrap, fixturesData, horizonStart, horizonEnd, prefs.minutesOverrides]);

  const timeline = useMemo(() => {
    if (!activePlan || !bootstrap || !fixturesData) return [];
    return resolveTimeline({
      baseline: activePlan.baseline,
      overrides: activePlan.overrides,
      mutationsByGw: activePlan.mutationsByGw,
      elements: elementsById,
      fixtures: fixturesData.fixtures,
      teamsById,
      horizonLength: activePlan.horizonLength,
      playerXPts: horizonProjections?.playerXPts,
    });
  }, [activePlan, bootstrap, fixturesData, elementsById, teamsById, horizonProjections]);

  const horizonGws = useMemo(() => timeline.map((g) => g.gw), [timeline]);

  const currentGwData = useMemo(() => {
    if (timeline.length === 0) return null;
    return timeline.find((g) => g.gw === activeGw) ?? timeline[0];
  }, [timeline, activeGw]);

  const handleCopySummary = useCallback(async () => {
    if (!activePlan || timeline.length === 0) return;
    const text = formatPlanSummary({
      planName: activePlan.name,
      timeline,
      elementsById,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied plan summary to clipboard.', 'ok');
    } catch {
      showToast('Could not copy summary — clipboard access blocked.', 'err');
    }
  }, [activePlan, timeline, elementsById, showToast]);

  const handleToggleCompare = useCallback(
    (playerId: number) => {
      setComparePlayerIds((prev) => {
        if (prev.includes(playerId)) {
          const next = prev.filter((id) => id !== playerId);
          if (next.length < 2) setPlayerCompareOpen(false);
          return next;
        }
        if (prev.length >= 3) {
          showToast('You can compare up to 3 players at once.', 'err');
          return prev;
        }
        const next = [...prev, playerId];
        if (next.length === 2) {
          showToast('2 players queued — click Compare to view side-by-side.', 'ok');
        }
        return next;
      });
    },
    [showToast]
  );

  // Keyboard GW navigation ([ / ]) when no overlay is open and not typing
  useEffect(() => {
    if (
      timeline.length <= 1 ||
      inspectPlayerId !== null ||
      overridesOpen ||
      compareOpen ||
      modelInfoOpen ||
      commandPaletteOpen ||
      playerCompareOpen ||
      marketDrawerOpen
    ) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== '[' && e.key !== ']') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      const curIdx = timeline.findIndex((g) => g.gw === (currentGwData?.gw ?? activeGw));
      if (curIdx === -1) return;
      const nextIdx = e.key === '[' ? curIdx - 1 : curIdx + 1;
      if (nextIdx >= 0 && nextIdx < timeline.length) {
        e.preventDefault();
        setActiveGw(timeline[nextIdx].gw);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    timeline,
    inspectPlayerId,
    overridesOpen,
    compareOpen,
    modelInfoOpen,
    commandPaletteOpen,
    playerCompareOpen,
    marketDrawerOpen,
    currentGwData?.gw,
    activeGw,
    setActiveGw,
  ]);

  const nextDeadlineEvent = useMemo(() => {
    if (!bootstrap) return undefined;
    return (
      bootstrap.events.find((e) => e.is_next) ??
      bootstrap.events.find((e) => e.id === bootstrap.nextGw)
    );
  }, [bootstrap]);

  const hasOverrides = useMemo(() => {
    if (!activePlan) return false;
    const o = activePlan.overrides;
    return (
      o.bankTenths !== undefined ||
      o.freeTransfers !== undefined ||
      Object.keys(o.sellingPriceByPlayerId).length > 0 ||
      Object.keys(o.futurePriceDeltasByPlayerId).length > 0
    );
  }, [activePlan]);

  const totalConflicts = useMemo(
    () => timeline.reduce((s, g) => s + g.conflicts.length, 0),
    [timeline]
  );
  const totalTransfers = useMemo(
    () => timeline.reduce((s, g) => s + g.transfersUsed, 0),
    [timeline]
  );

  // Compute Command Bar xP directly from horizonProjections so minutes overrides update EVERY view identically
  const gwProjectedXPts = useMemo(() => {
    if (!currentGwData || !horizonProjections) return 0;
    const isTC = currentGwData.activeChip === '3xc';
    const isBB = currentGwData.activeChip === 'bboost';
    let raw = 0;
    for (const id of currentGwData.startingIds) {
      const p = horizonProjections.playerXPts.get(id)?.get(currentGwData.gw) ?? 0;
      raw += id === currentGwData.captainId ? p * (isTC ? 3 : 2) : p;
    }
    if (isBB) {
      for (const id of currentGwData.benchIds) {
        raw += horizonProjections.playerXPts.get(id)?.get(currentGwData.gw) ?? 0;
      }
    }
    return Math.round((raw - currentGwData.hitPoints) * 10) / 10;
  }, [currentGwData, horizonProjections]);

  const hasMinutesOverrides = useMemo(
    () => Object.keys(prefs.minutesOverrides).length > 0,
    [prefs.minutesOverrides]
  );

  const hasLiveMatchInPlay = useMemo(() => {
    if (!bootstrap || !fixturesData) return false;
    return fixturesData.fixtures.some(
      (f) =>
        f.event === bootstrap.currentGw &&
        Boolean(f.started) &&
        !f.finished &&
        !f.finished_provisional
    );
  }, [bootstrap, fixturesData]);

  const handleFocusTeamInput = useCallback(() => {
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="FPL Team ID or URL"], input[aria-label="Enter FPL Team ID"]'
    );
    input?.focus();
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  // Contextual sidebar: docked ONLY on Pitch & List views
  const showDockedSidebar = mainView === 'pitch' || mainView === 'list';

  const clearTickerClubSeed = useCallback(() => {
    setMarketSeed((s) =>
      s.fromTicker && s.clubId !== 'all'
        ? { query: '', clubId: 'all', nonce: s.nonce + 1, fromTicker: false }
        : s
    );
  }, []);

  const handleTargetPlayer = useCallback(
    (playerName: string) => {
      cancelTransferOut();
      setRightTab('market');
      setMarketSeed((s) => ({
        query: playerName,
        clubId: 'all',
        nonce: s.nonce + 1,
        fromTicker: false,
      }));
      if (!showDockedSidebar) {
        setMarketDrawerOpen(true);
      }
    },
    [cancelTransferOut, setRightTab, showDockedSidebar]
  );

  const handleSelectClub = useCallback(
    (teamId: number) => {
      cancelTransferOut();
      setRightTab('market');
      setMarketSeed((s) => ({
        query: '',
        clubId: teamId,
        nonce: s.nonce + 1,
        fromTicker: true,
      }));
      if (!showDockedSidebar) {
        setMarketDrawerOpen(true);
      }
    },
    [cancelTransferOut, setRightTab, showDockedSidebar]
  );

  const handleLoadTeamId = useCallback(
    async (entryId: number) => {
      setLoadingEntry(true);
      try {
        const res = await fetch(`/api/fpl/entry/${entryId}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `Failed to load Team ID ${entryId}`);
        const payload = body as HydratedManagerPayload;
        setMarketDrawerOpen(false);
        setPlayerCompareOpen(false);
        setComparePlayerIds((prev) =>
          bootstrap
            ? prev.filter((id) => bootstrap.elements.some((e) => e.id === id))
            : []
        );
        setSwapSourcePlayerId(null);
        setMarketSeed((s) => ({ query: '', clubId: 'all', nonce: s.nonce + 1, fromTicker: false }));
        loadBaselineAsPlan(payload);
        showToast(`Loaded ${payload.teamName} (${payload.freeTransfers} FT reconstructed).`, 'ok');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load FPL entry.', 'err');
      } finally {
        setLoadingEntry(false);
      }
    },
    [bootstrap, loadBaselineAsPlan, showToast]
  );

  const handleLoadDemo = useCallback(() => {
    if (!bootstrap) {
      showToast('Live player data is still loading.', 'err');
      return;
    }
    const validIds = new Set(bootstrap.elements.map((e) => e.id));
    setMarketDrawerOpen(false);
    setPlayerCompareOpen(false);
    setComparePlayerIds((prev) => prev.filter((id) => validIds.has(id)));
    setSwapSourcePlayerId(null);
    setMarketSeed((s) => ({ query: '', clubId: 'all', nonce: s.nonce + 1, fromTicker: false }));
    loadBaselineAsPlan(buildDemoBaseline(bootstrap), 'Demo Template XI');
    showToast('Loaded live £100.0m Demo Template XI.', 'ok');
  }, [bootstrap, loadBaselineAsPlan, showToast]);

  const handleApplyOption = useCallback(
    (params: {
      option: OptimizerCandidateOption;
      mode: OptimizerMode;
      forkName?: string;
    }) => {
      const currentSquadByGw: Record<number, { startingIds: number[]; benchIds: number[] }> = {};
      for (const g of timeline) {
        currentSquadByGw[g.gw] = { startingIds: g.startingIds, benchIds: g.benchIds };
      }
      applyOptimizerOption({ ...params, currentSquadByGw, elementsById });
      showToast(
        params.forkName
          ? `Forked draft "${params.forkName}".`
          : `Applied "${params.option.label}" to active plan.`,
        'ok',
        !params.forkName
      );
    },
    [timeline, elementsById, applyOptimizerOption, showToast]
  );

  const handleAutoPickXi = useCallback(async () => {
    if (!activePlan || !currentGwData) return;
    setAutoPicking(true);
    try {
      const eoMap: Record<number, number> = {};
      if (templateSnapshot) {
        for (const [idStr, stat] of Object.entries(templateSnapshot.players)) {
          eoMap[Number(idStr)] = stat.effectiveOwnershipPct;
        }
      }
      const res = await fetch('/api/fpl/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'lineup',
          baseline: activePlan.baseline,
          overrides: activePlan.overrides,
          mutationsByGw: activePlan.mutationsByGw,
          horizonLength: activePlan.horizonLength,
          constraints: {
            lockedPlayerIds: prefs.lockedPlayerIds,
            excludedPlayerIds: prefs.excludedPlayerIds,
            minutesOverrides: prefs.minutesOverrides,
            riskMode: prefs.riskMode,
            ftRollValue: prefs.ftRollValue,
            horizonDecay: 0.92,
            benchWeights: [0.05, 0.15, 0.05, 0.02],
            targetGw: currentGwData.gw,
            allGws: false,
          },
          eoByPlayerId: templateSnapshot ? eoMap : undefined,
        }),
      });
      const body = (await res.json()) as OptimizerResponse;
      if (!res.ok || !body.options?.[0]) {
        throw new Error(body.error || 'Auto-Pick XI failed.');
      }
      const opt = body.options[0];
      const currentSquadByGw: Record<number, { startingIds: number[]; benchIds: number[] }> = {
        [currentGwData.gw]: {
          startingIds: currentGwData.startingIds,
          benchIds: currentGwData.benchIds,
        },
      };
      applyOptimizerOption({
        option: opt,
        mode: 'lineup',
        currentSquadByGw,
        elementsById,
      });
      showToast(
        opt.gainXPts > 0.05
          ? `Optimal XI applied · +${opt.gainXPts.toFixed(1)} xPts`
          : 'Already optimal XI & captaincy',
        'ok',
        opt.gainXPts > 0.05
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auto-Pick XI failed.', 'err');
    } finally {
      setAutoPicking(false);
    }
  }, [activePlan, currentGwData, prefs, templateSnapshot, elementsById, applyOptimizerOption, showToast]);

  const handleStartTransferOut = useCallback(
    (id: number) => {
      startTransferOut(id);
      if (!showDockedSidebar) setMarketDrawerOpen(true);
    },
    [startTransferOut, showDockedSidebar]
  );

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractEntryId(heroInput);
    if (!id) {
      showToast('Enter a valid FPL Team ID or paste a full entry URL.', 'err');
      return;
    }
    handleLoadTeamId(id);
  };

  if (!bootstrap || !fixturesData || !horizonProjections || !hasHydrated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4">
        {loadError ? (
          <div className="surface-card max-w-md rounded-2xl border-rose-500/40 p-6 text-center">
            <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Could not reach the FPL API
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex h-8 items-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-sm font-extrabold text-zinc-950 shadow-lg">
              FH
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
              Loading live 2026/27 FPL players, kits &amp; Poisson models…
            </div>
          </div>
        )}
      </div>
    );
  }

  const inspectedEl = inspectPlayerId ? elementsById.get(inspectPlayerId) ?? null : null;
  const inspectedResolved =
    inspectedEl && currentGwData ? currentGwData.players[inspectedEl.id] : undefined;
  const inspectedOwnedContext: DrawerOwnedContext | undefined =
    inspectedEl && inspectedResolved && currentGwData
      ? {
          sellingPriceTenths: inspectedResolved.sellingPriceTenths,
          bankTenths: currentGwData.bankTenths,
          isStarter: inspectedResolved.isStarter,
          isCaptain: inspectedResolved.isCaptain,
          isViceCaptain: inspectedResolved.isViceCaptain,
          benchIndex: inspectedResolved.benchIndex,
          onTransferOut: () => {
            setInspectPlayerId(null);
            setSwapSourcePlayerId(null);
            handleStartTransferOut(inspectedEl.id);
          },
          onStartSwap: () => {
            setInspectPlayerId(null);
            setSwapSourcePlayerId(inspectedEl.id);
            setMainView('pitch');
            setMobileTab('squad');
          },
          onMoveBench: (dir) =>
            moveBenchOutfield(
              currentGwData.gw,
              inspectedEl.id,
              dir,
              currentGwData.benchIds.slice(1)
            ),
          onSetCaptain: () => {
            setCaptain(currentGwData.gw, inspectedEl.id);
            showToast(`Captain set to ${inspectedEl.web_name}`, 'ok', true);
          },
          onSetViceCaptain: () => {
            setViceCaptain(currentGwData.gw, inspectedEl.id);
            showToast(`Vice-Captain set to ${inspectedEl.web_name}`, 'ok', true);
          },
          onAdjustSellingPrice: (nextTenths) =>
            setOverrideSellingPrice(inspectedEl.id, nextTenths),
          onOpenOverrides: () => {
            setInspectPlayerId(null);
            setOverridesOpen(true);
          },
        }
      : undefined;

  const sidebarContent = activePlan && currentGwData ? (
    <>
      <div className="mb-2 hidden lg:grid grid-cols-3 gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setRightTab('market')}
          className={[
            'inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold cursor-pointer transition-colors',
            rightTab === 'market'
              ? 'bg-emerald-600 text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          ].join(' ')}
        >
          <Search className="h-3 w-3" />
          Market
        </button>
        <button
          type="button"
          onClick={() => setRightTab('log')}
          className={[
            'inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold cursor-pointer transition-colors',
            rightTab === 'log'
              ? 'bg-emerald-600 text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          ].join(' ')}
        >
          <ClipboardList className="h-3 w-3" />
          Log
          {totalTransfers > 0 ? (
            <span className="rounded bg-black/20 px-1 font-mono text-[9px] tabular-nums">
              {totalTransfers}
            </span>
          ) : null}
          {totalConflicts > 0 ? <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> : null}
        </button>
        <button
          type="button"
          onClick={() => setRightTab('watchlist')}
          className={[
            'inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold cursor-pointer transition-colors',
            rightTab === 'watchlist'
              ? 'bg-emerald-600 text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          ].join(' ')}
        >
          <Star className="h-3 w-3" />
          Watch
          {activePlan.watchlistIds.length > 0 ? (
            <span className="rounded bg-black/20 px-1 font-mono text-[9px] tabular-nums">
              {activePlan.watchlistIds.length}
            </span>
          ) : null}
        </button>
      </div>

      {mobileTab === 'market' ? (
        <div className="mb-2 grid lg:hidden grid-cols-2 gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setRightTab('market')}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold cursor-pointer ${
              rightTab !== 'watchlist' ? 'bg-emerald-600 text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Search className="h-3 w-3" />
            Market
          </button>
          <button
            type="button"
            onClick={() => setRightTab('watchlist')}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold cursor-pointer ${
              rightTab === 'watchlist' ? 'bg-emerald-600 text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Star className="h-3 w-3" />
            Watchlist
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-hidden">
        {rightTab === 'log' ? (
          <TransferLog
            timeline={timeline}
            elementsById={elementsById}
            onSelectGw={setActiveGw}
            onUndoTransfer={(gw, transferId) => {
              removeTransfer(gw, transferId);
              showToast('Transfer removed', 'ok', true);
            }}
            onCopySummary={handleCopySummary}
          />
        ) : rightTab === 'watchlist' ? (
          <Watchlist
            watchlistIds={activePlan.watchlistIds}
            elementsById={elementsById}
            teamsById={teamsById}
            gwData={currentGwData}
            overrides={activePlan.overrides}
            fixtureIndex={fixtureIndex}
            pendingTransferOutId={pendingTransferOutId}
            onToggleWatchlist={toggleWatchlist}
            onTransferIn={(outId, inId) => {
              addTransfer(currentGwData.gw, outId, inId);
              setMarketDrawerOpen(false);
            }}
          />
        ) : (
          <TransferMarket
            key={`mkt-${activePlan.id}-${marketSeed.nonce}`}
            elements={bootstrap.elements}
            teams={bootstrap.teams}
            teamsById={teamsById}
            elementsById={elementsById}
            gwData={currentGwData}
            overrides={activePlan.overrides}
            fixtureIndex={fixtureIndex}
            playerXPts={horizonProjections.playerXPts}
            playerBreakdowns={horizonProjections.playerBreakdowns}
            matchesPlayedByTeam={horizonProjections.clubProjections.matchesPlayedByTeam}
            totalPlayers={bootstrap.totalPlayers ?? bootstrap.total_players}
            compareIds={comparePlayerIds}
            templateSnapshot={templateSnapshot}
            pendingTransferOutId={pendingTransferOutId}
            watchlistIds={activePlan.watchlistIds}
            initialQuery={marketSeed.query}
            initialClubId={marketSeed.clubId}
            onCancelTransferOut={cancelTransferOut}
            onInspectPlayer={setInspectPlayerId}
            onToggleCompare={handleToggleCompare}
            onOpenCompare={() => setPlayerCompareOpen(true)}
            onTransferIn={(outId, inId) => {
              const outName = elementsById.get(outId)?.web_name ?? '';
              const inName = elementsById.get(inId)?.web_name ?? '';
              addTransfer(currentGwData.gw, outId, inId);
              setMarketDrawerOpen(false);
              clearTickerClubSeed();
              showToast(`${outName} → ${inName}`, 'ok', true);
            }}
            onToggleWatchlist={toggleWatchlist}
          />
        )}
      </div>
    </>
  ) : null;

  return (
    <TooltipProvider>
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Toaster
        position="top-right"
        offset={68}
        theme={theme}
        visibleToasts={3}
        toastOptions={{ unstyled: true }}
      />

      {/* Layer 1 — Slim Top App Bar */}
      <Header
        activePlan={activePlan}
        nextEvent={nextDeadlineEvent}
        loadingEntry={loadingEntry}
        onLoadTeamId={handleLoadTeamId}
        onLoadDemo={handleLoadDemo}
        onPlanContextChange={() => {
          setMarketDrawerOpen(false);
          setSwapSourcePlayerId(null);
          setComparePlayerIds([]);
          setPlayerCompareOpen(false);
          setMarketSeed((s) => ({ query: '', clubId: 'all', nonce: s.nonce + 1 }));
        }}
        onComparePlans={() => setCompareOpen(true)}
        onCopySummary={handleCopySummary}
        onOpenModelInfo={() => setModelInfoOpen(true)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onFeedback={showToast}
      />

      {!activePlan || !currentGwData ? (
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-16">
          <div className="surface-card w-full rounded-2xl p-6 sm:p-8">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-300 tabular-nums">
              Live 2026/27 · GW{bootstrap.currentGw} → GW{bootstrap.nextGw}–
              {Math.min(38, bootstrap.nextGw + 4)}
            </div>

            <h2 className="mt-4 text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
              Plan your next 5–8 Gameweeks with exact FPL rules.
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">
              Real club jerseys, Poisson xPts &amp; DefCon modeling, Captaincy Hub, Top 1K/10K/100K Template EO%,
              and an exact HiGHS MILP Transfer &amp; Chip Optimizer — no login required.
            </p>

            <form onSubmit={handleHeroSubmit} className="mt-6 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={heroInput}
                onChange={(e) => setHeroInput(e.target.value)}
                placeholder="Enter Team ID or paste fantasy.premierleague.com/entry/..."
                aria-label="Enter FPL Team ID"
                className="h-10 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
              />
              <button
                type="submit"
                disabled={loadingEntry}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer shrink-0"
              >
                {loadingEntry ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Import Squad
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadDemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:border-emerald-500/50 hover:bg-emerald-500/10 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                Load Demo Squad (£100.0m live template)
              </button>
            </div>

            {recentTeams.length > 0 ? (
              <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Recently Loaded
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recentTeams.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleLoadTeamId(t.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs hover:border-emerald-500 cursor-pointer"
                    >
                      <span className="font-semibold">{t.name}</span>
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        #{t.id}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </main>
      ) : (
        <>
          {/* Layers 2 & 3 — Navigation + Manager Identity + Command Bar */}
          <CommandLayers
            baseline={activePlan.baseline}
            totalPlayers={bootstrap.total_players}
            timeline={timeline}
            gwData={currentGwData}
            gwProjectedXPts={gwProjectedXPts}
            hasMinutesOverrides={hasMinutesOverrides}
            eventsById={eventsById}
            horizonLength={activePlan.horizonLength}
            mainView={mainView}
            hasOverrides={hasOverrides}
            autoPicking={autoPicking}
            hasLiveMatchInPlay={hasLiveMatchInPlay}
            onSelectView={(v) => {
              if (v !== 'ticker') clearTickerClubSeed();
              setMainView(v);
              setMobileTab(
                v === 'ticker'
                  ? 'fixtures'
                  : v === 'captaincy'
                    ? 'captaincy'
                    : v === 'template'
                      ? 'template'
                      : v === 'optimizer'
                        ? 'optimizer'
                        : v === 'live'
                          ? 'live'
                          : v === 'review'
                            ? 'review'
                            : v === 'leagues'
                              ? 'leagues'
                              : 'squad'
              );
            }}
            onSelectGw={setActiveGw}
            onChangeHorizon={setHorizonLength}
            onToggleChip={(chip) => {
              toggleChip(currentGwData.gw, chip);
              showToast('Chip updated', 'ok', true);
            }}
            onAutoPickXi={handleAutoPickXi}
            onOpenOverrides={() => setOverridesOpen(true)}
            onResetGw={() => {
              resetGw(currentGwData.gw);
              showToast(`GW ${currentGwData.gw} reset`, 'ok', true);
            }}
            onRemoveStaleTransfer={(id) => {
              removeTransfer(currentGwData.gw, id);
              showToast('Stale transfer removed', 'ok', true);
            }}
          />

          {/* Stale-Gameweek Refresh Banner */}
          {bootstrap.nextGw > activePlan.baseline.nextGw &&
          !dismissedStalePlanIds[activePlan.id] ? (
            <div className="mx-auto mt-2 w-full max-w-[1920px] px-4 xl:px-8">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong>GW {bootstrap.nextGw}</strong> is now live — this plan is anchored to{' '}
                    <strong>GW {activePlan.baseline.nextGw}</strong>.
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!activePlan.isDemo && loadingEntry}
                    onClick={() =>
                      activePlan.isDemo
                        ? handleLoadDemo()
                        : handleLoadTeamId(activePlan.entryId)
                    }
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-amber-500/50 bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 disabled:opacity-60 cursor-pointer"
                  >
                    {!activePlan.isDemo && loadingEntry ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {activePlan.isDemo ? 'Refresh Demo XI' : 'Refresh Live Squad'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedStalePlanIds((prev) => ({
                        ...prev,
                        [activePlan.id]: true,
                      }))
                    }
                    aria-label="Dismiss stale gameweek banner"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Mobile Quick Switcher (< lg) */}
          <div className="mt-2 flex overflow-x-auto border-y border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 lg:hidden">
            {(
              [
                { id: 'squad', label: 'Squad', icon: LayoutGrid },
                { id: 'market', label: 'Market', icon: Search },
                { id: 'fixtures', label: 'Ticker', icon: CalendarRange },
                { id: 'captaincy', label: 'Cap', icon: Crown },
                { id: 'template', label: 'EO%', icon: Users },
                { id: 'optimizer', label: 'Opt', icon: Cpu },
                { id: 'live', label: 'Live', icon: Activity },
                { id: 'review', label: 'Review', icon: BarChart3 },
                { id: 'leagues', label: 'Leagues', icon: Swords },
                {
                  id: 'log',
                  label: `Log${totalTransfers > 0 ? `(${totalTransfers})` : ''}`,
                  icon: ClipboardList,
                },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                className={[
                  'flex shrink-0 items-center gap-1 border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap',
                  mobileTab === id
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'border-transparent text-[var(--text-muted)]',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Fluid Ultrawide Workspace (Contextual Sidebar!) */}
          <main
            className={[
              'mx-auto grid w-full max-w-[1920px] flex-1 grid-cols-1 gap-4 px-4 py-3 xl:px-8',
              showDockedSidebar
                ? 'lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_420px]'
                : '',
            ].join(' ')}
          >
            {/* Primary View Area */}
            <section
              className={`min-w-0 ${
                mobileTab === 'market' || mobileTab === 'log' ? 'hidden lg:block' : 'block'
              }`}
            >
              {mainView === 'pitch' ? (
                <PitchView
                  gwData={currentGwData}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  fixtureIndex={fixtureIndex}
                  playerXPts={horizonProjections.playerXPts}
                  templateSnapshot={templateSnapshot}
                  lockedSet={lockedSet}
                  excludedSet={excludedSet}
                  minutesOverrides={prefs.minutesOverrides}
                  matchesPlayedByTeam={horizonProjections.clubProjections.matchesPlayedByTeam}
                  totalPlayers={bootstrap.totalPlayers ?? bootstrap.total_players}
                  selectedPlayerId={selectedPlayerId}
                  swapSourcePlayerId={swapSourcePlayerId}
                  pendingTransferOutId={pendingTransferOutId}
                  hasOverlayOpen={
                    inspectPlayerId !== null ||
                    overridesOpen ||
                    marketDrawerOpen ||
                    compareOpen ||
                    playerCompareOpen ||
                    modelInfoOpen ||
                    commandPaletteOpen
                  }
                  onInspectPlayer={setInspectPlayerId}
                  onSwapPlayers={(a, b) => {
                    swapLineupPlayers(currentGwData.gw, a, b);
                    showToast('Players swapped', 'ok', true);
                  }}
                  onCancelSwapMode={() => setSwapSourcePlayerId(null)}
                />
              ) : mainView === 'list' ? (
                <ListView
                  gwData={currentGwData}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  fixtureIndex={fixtureIndex}
                  playerXPts={horizonProjections.playerXPts}
                  selectedPlayerId={selectedPlayerId}
                  onSelectPlayer={setSelectedPlayerId}
                  onInspectPlayer={setInspectPlayerId}
                  onStartTransferOut={handleStartTransferOut}
                  onSetCaptain={(id) => setCaptain(currentGwData.gw, id)}
                  onSetViceCaptain={(id) => setViceCaptain(currentGwData.gw, id)}
                />
              ) : mainView === 'ticker' ? (
                <FixtureTicker
                  teams={bootstrap.teams}
                  gwData={currentGwData}
                  startGw={horizonStart}
                  endGw={horizonEnd}
                  elementsById={elementsById}
                  fixtureIndex={fixtureIndex}
                  clubProjections={horizonProjections.clubProjections}
                  onSelectClub={handleSelectClub}
                />
              ) : mainView === 'captaincy' ? (
                <CaptaincyView
                  gwData={currentGwData}
                  elements={bootstrap.elements}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  playerBreakdowns={horizonProjections.playerBreakdowns}
                  clubProjections={horizonProjections.clubProjections}
                  templateSnapshot={templateSnapshot}
                  watchlistIds={activePlan.watchlistIds}
                  onSetCaptain={(id) => setCaptain(currentGwData.gw, id)}
                  onSetViceCaptain={(id) => setViceCaptain(currentGwData.gw, id)}
                  onInspectPlayer={setInspectPlayerId}
                  onToggleWatchlist={toggleWatchlist}
                  onTargetPlayer={handleTargetPlayer}
                />
              ) : mainView === 'template' ? (
                <TemplateView
                  currentGw={bootstrap.currentGw}
                  gwData={currentGwData}
                  elements={bootstrap.elements}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  templateSnapshot={templateSnapshot}
                  watchlistIds={activePlan.watchlistIds}
                  onLoadedSnapshot={(snap) => {
                    setTemplateSnapshot(snap);
                    showToast(
                      snap.isSampled
                        ? `Loaded Top ${snap.tier.toUpperCase()} EO (${snap.sampleSize} managers).`
                        : `Loaded Overall ownership (${snap.sampleSize.toLocaleString()} teams).`,
                      'ok'
                    );
                  }}
                  onInspectPlayer={setInspectPlayerId}
                  onToggleWatchlist={toggleWatchlist}
                  onTargetPlayer={handleTargetPlayer}
                />
              ) : mainView === 'live' ? (
                <LiveMatchdayView
                  currentGw={bootstrap.currentGw}
                  baseline={activePlan.baseline}
                  elements={bootstrap.elements}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  fixtures={fixturesData.fixtures}
                  onInspectPlayer={setInspectPlayerId}
                  onFocusImport={handleFocusTeamInput}
                  onLoadDemo={handleLoadDemo}
                />
              ) : mainView === 'review' ? (
                <SeasonReviewView
                  key={`rev-${activePlan.entryId}`}
                  baseline={activePlan.baseline}
                  events={bootstrap.events}
                  fixtures={fixturesData.fixtures}
                  elementsById={elementsById}
                  onInspectPlayer={setInspectPlayerId}
                  onFocusImport={handleFocusTeamInput}
                />
              ) : mainView === 'leagues' ? (
                <MiniLeagueView
                  key={`lg-${activePlan.id}`}
                  baseline={activePlan.baseline}
                  currentGw={bootstrap.currentGw}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  fixtures={fixturesData.fixtures}
                  onInspectPlayer={setInspectPlayerId}
                  onFocusImport={handleFocusTeamInput}
                  onRefreshLiveSquad={() => handleLoadTeamId(activePlan.entryId)}
                />
              ) : (
                <OptimizerView
                  key={`opt-${activePlan.id}`}
                  planId={activePlan.id}
                  activeGw={currentGwData.gw}
                  horizonLength={activePlan.horizonLength}
                  baseline={activePlan.baseline}
                  overrides={activePlan.overrides}
                  mutationsByGw={activePlan.mutationsByGw}
                  timeline={timeline}
                  elements={bootstrap.elements}
                  elementsById={elementsById}
                  teamsById={teamsById}
                  fixtureIndex={fixtureIndex}
                  playerXPts={horizonProjections.playerXPts}
                  prefs={prefs}
                  templateSnapshot={templateSnapshot}
                  onUpdatePrefs={setOptimizerPrefs}
                  onToggleLock={toggleLockPlayer}
                  onToggleExclude={toggleExcludePlayer}
                  onClearMinutesOverride={(id) => setMinutesOverride(id, undefined)}
                  onInspectPlayer={setInspectPlayerId}
                  onApplyOption={handleApplyOption}
                />
              )}
            </section>

            {/* Docked Contextual Sidebar (ONLY on Pitch & List views on desktop, or mobile Market/Log) */}
            <aside
              className={[
                'surface-card min-w-0 flex-col rounded-2xl p-3 lg:sticky lg:top-[64px] lg:h-[calc(100vh-80px)]',
                showDockedSidebar
                  ? mobileTab === 'market' || mobileTab === 'log'
                    ? 'flex min-h-[70vh]'
                    : 'hidden lg:flex'
                  : mobileTab === 'market' || mobileTab === 'log'
                    ? 'flex min-h-[70vh] lg:hidden'
                    : 'hidden',
              ].join(' ')}
            >
              {sidebarContent}
            </aside>
          </main>

          {/* Slide-over Market Drawer when transferring from full-width views */}
          {marketDrawerOpen && !showDockedSidebar ? (
            <div
              className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
              onClick={() => {
                setMarketDrawerOpen(false);
                clearTickerClubSeed();
              }}
            >
              <div
                className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    Transfer Market
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMarketDrawerOpen(false);
                      clearTickerClubSeed();
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {sidebarContent}
              </div>
            </div>
          ) : null}

          <OverridesModal
            open={overridesOpen}
            baseline={activePlan.baseline}
            overrides={activePlan.overrides}
            elementsById={elementsById}
            teamsById={teamsById}
            onClose={() => setOverridesOpen(false)}
            onSetBank={setOverrideBank}
            onSetFreeTransfers={setOverrideFreeTransfers}
            onSetSellingPrice={setOverrideSellingPrice}
            onAdjustPriceDelta={adjustFuturePriceDelta}
            onResetAll={resetAllOverrides}
          />

          <PlayerDetailDrawer
            element={inspectedEl}
            team={inspectedEl ? teamsById.get(inspectedEl.team) : undefined}
            breakdownsByGw={
              inspectedEl ? horizonProjections.playerBreakdowns.get(inspectedEl.id) : undefined
            }
            gws={horizonGws}
            activeGw={currentGwData.gw}
            clubProjections={horizonProjections.clubProjections}
            templateStat={
              inspectedEl ? templateSnapshot?.players[inspectedEl.id] : undefined
            }
            isWatched={
              inspectedEl ? activePlan.watchlistIds.includes(inspectedEl.id) : false
            }
            isLocked={inspectedEl ? lockedSet.has(inspectedEl.id) : false}
            isExcluded={inspectedEl ? excludedSet.has(inspectedEl.id) : false}
            isCompared={
              inspectedEl ? comparePlayerIds.includes(inspectedEl.id) : false
            }
            teamMatchesPlayed={
              inspectedEl
                ? horizonProjections.clubProjections.matchesPlayedByTeam.get(
                    inspectedEl.team
                  )
                : undefined
            }
            totalPlayers={bootstrap.totalPlayers ?? bootstrap.total_players}
            minutesOverride={inspectedEl ? prefs.minutesOverrides[inspectedEl.id] : undefined}
            ownedContext={inspectedOwnedContext}
            onClose={() => setInspectPlayerId(null)}
            onToggleWatchlist={toggleWatchlist}
            onToggleLock={toggleLockPlayer}
            onToggleExclude={toggleExcludePlayer}
            onToggleCompare={handleToggleCompare}
            onSetMinutesOverride={setMinutesOverride}
          />

          <PlayerCompareModal
            open={playerCompareOpen && comparePlayerIds.length >= 2}
            playerIds={comparePlayerIds}
            elementsById={elementsById}
            teamsById={teamsById}
            playerBreakdowns={horizonProjections.playerBreakdowns}
            clubProjections={horizonProjections.clubProjections}
            templateSnapshot={templateSnapshot}
            activeGw={currentGwData.gw}
            horizonGws={horizonGws}
            totalPlayers={bootstrap.totalPlayers ?? bootstrap.total_players}
            onRemovePlayer={handleToggleCompare}
            onClose={() => setPlayerCompareOpen(false)}
          />

          <ComparePlansModal
            open={compareOpen}
            plans={plans}
            activePlanId={activePlanId}
            elementsById={elementsById}
            teamsById={teamsById}
            fixtures={fixturesData.fixtures}
            playerXPts={horizonProjections.playerXPts}
            onClose={() => setCompareOpen(false)}
          />

          <ModelInfoModal
            open={modelInfoOpen}
            oddsByFixtureId={fixturesData.oddsByFixtureId}
            lastFinishedGw={[...bootstrap.events].reverse().find((e) => e.finished)?.id ?? 0}
            formPlayerCount={bootstrap.elements.filter((e) => Boolean(e.recentForm)).length}
            onClose={() => setModelInfoOpen(false)}
          />
        </>
      )}

      <CommandPalette
        open={commandPaletteOpen}
        hasActivePlan={Boolean(activePlan && currentGwData)}
        planCount={plans.length}
        compareCount={comparePlayerIds.length}
        theme={theme}
        activeGw={currentGwData?.gw ?? bootstrap.nextGw}
        elements={bootstrap.elements}
        teamsById={teamsById}
        playerXPts={horizonProjections.playerXPts}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectView={(v) => {
          if (v !== 'ticker') clearTickerClubSeed();
          setMainView(v);
          setMobileTab(
            v === 'ticker'
              ? 'fixtures'
              : v === 'captaincy'
                ? 'captaincy'
                : v === 'template'
                  ? 'template'
                  : v === 'optimizer'
                    ? 'optimizer'
                    : v === 'live'
                      ? 'live'
                      : v === 'review'
                        ? 'review'
                        : v === 'leagues'
                          ? 'leagues'
                          : 'squad'
          );
        }}
        onInspectPlayer={setInspectPlayerId}
        onAutoPickXi={handleAutoPickXi}
        onComparePlans={() => setCompareOpen(true)}
        onOpenPlayerCompare={() => setPlayerCompareOpen(true)}
        onCopySummary={handleCopySummary}
        onOpenModelInfo={() => setModelInfoOpen(true)}
        onOpenOverrides={() => setOverridesOpen(true)}
        onToggleTheme={toggleTheme}
        onLoadDemo={handleLoadDemo}
      />
    </div>
    </TooltipProvider>
  );
}
