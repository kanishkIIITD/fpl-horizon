'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Crown,
  Edit3,
  Info,
  Repeat2,
  X,
} from 'lucide-react';
import { formatMoney, POSITION_SHORT } from '@/engine/constants';
import { canSwapPlayers } from '@/engine/rules';
import { getStatusMeta } from '@/lib/fplVisuals';
import { PlayerCard } from '@/components/PlayerCard';
import type {
  FplElement,
  FplTeam,
  PlayerFixturePill,
  PositionId,
  ResolvedGameweek,
  TemplateSnapshot,
} from '@/types/fpl';

interface PitchViewProps {
  gwData: ResolvedGameweek;
  elementsById: Map<number, FplElement>;
  teamsById: Map<number, FplTeam>;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  playerXPts: Map<number, Map<number, number>>;
  templateSnapshot: TemplateSnapshot | null;
  lockedSet: Set<number>;
  excludedSet: Set<number>;
  minutesOverrides: Record<number, number>;
  selectedPlayerId: number | null;
  pendingTransferOutId: number | null;
  hasOverlayOpen?: boolean;
  onSelectPlayer: (id: number | null) => void;
  onInspectPlayer: (id: number) => void;
  onStartTransferOut: (id: number) => void;
  onSwapPlayers: (idA: number, idB: number) => void;
  onMoveBench: (playerId: number, direction: 'left' | 'right') => void;
  onSetCaptain: (playerId: number) => void;
  onSetViceCaptain: (playerId: number) => void;
  onEditPrice: () => void;
}

export function StadiumPitchMarkings() {
  return (
    <svg
      viewBox="0 0 1000 660"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {/* Outer touchline */}
      <rect
        x="24"
        y="12"
        width="952"
        height="636"
        rx="8"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      {/* Halfway line */}
      <line
        x1="24"
        y1="330"
        x2="976"
        y2="330"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      {/* Center circle + spot */}
      <circle
        cx="500"
        cy="330"
        r="76"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <circle cx="500" cy="330" r="4" fill="var(--pitch-line)" />
      {/* Top penalty box + 6-yard box + arc */}
      <rect
        x="280"
        y="12"
        width="440"
        height="118"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <rect
        x="395"
        y="12"
        width="210"
        height="44"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <path
        d="M425 130 A 90 90 0 0 0 575 130"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      {/* Bottom penalty box + 6-yard box + arc */}
      <rect
        x="280"
        y="530"
        width="440"
        height="118"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <rect
        x="395"
        y="604"
        width="210"
        height="44"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <path
        d="M425 530 A 90 90 0 0 1 575 530"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
    </svg>
  );
}

export function PitchView({
  gwData,
  elementsById,
  teamsById,
  fixtureIndex,
  playerXPts,
  templateSnapshot,
  lockedSet,
  excludedSet,
  minutesOverrides,
  selectedPlayerId,
  pendingTransferOutId,
  hasOverlayOpen = false,
  onSelectPlayer,
  onInspectPlayer,
  onStartTransferOut,
  onSwapPlayers,
  onMoveBench,
  onSetCaptain,
  onSetViceCaptain,
  onEditPrice,
}: PitchViewProps) {
  const [swapMode, setSwapMode] = useState(false);

  // Dismiss contextual selection / swap mode cleanly on Escape when no overlay sits above
  useEffect(() => {
    if (!selectedPlayerId || hasOverlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSelectPlayer(null);
        setSwapMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPlayerId, hasOverlayOpen, onSelectPlayer]);

  const selectedEl = selectedPlayerId ? elementsById.get(selectedPlayerId) : undefined;
  const selectedResolved = selectedPlayerId
    ? gwData.players[selectedPlayerId]
    : undefined;

  const validSwapTargets = useMemo(() => {
    const targets = new Set<number>();
    if (!swapMode || !selectedPlayerId) return targets;
    for (const id of gwData.squadIds) {
      if (canSwapPlayers(selectedPlayerId, id, gwData.startingIds, elementsById)) {
        targets.add(id);
      }
    }
    return targets;
  }, [swapMode, selectedPlayerId, gwData.squadIds, gwData.startingIds, elementsById]);

  const rowsByPos = useMemo(() => {
    const groups: Record<PositionId, number[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const id of gwData.startingIds) {
      const el = elementsById.get(id);
      if (el) groups[el.element_type].push(id);
    }
    return groups;
  }, [gwData.startingIds, elementsById]);

  const handleCardClick = (playerId: number) => {
    if (swapMode && selectedPlayerId && validSwapTargets.has(playerId)) {
      onSwapPlayers(selectedPlayerId, playerId);
      setSwapMode(false);
      return;
    }
    if (selectedPlayerId === playerId) {
      onSelectPlayer(null);
      setSwapMode(false);
    } else {
      onSelectPlayer(playerId);
      setSwapMode(false);
    }
  };

  const formationLabel = `${rowsByPos[2].length}-${rowsByPos[3].length}-${rowsByPos[4].length}`;
  const selectedStatus = selectedEl ? getStatusMeta(selectedEl.status) : null;
  const selectedTeam = selectedEl ? teamsById.get(selectedEl.team) : undefined;
  const isBenchOutfield =
    selectedResolved !== undefined &&
    !selectedResolved.isStarter &&
    (selectedResolved.benchIndex ?? 0) >= 1;

  return (
    <div className="space-y-2.5">
      {/* Contextual Selection Action Bar */}
      {selectedEl && selectedResolved ? (
        <div className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl border-emerald-500/40 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
              {POSITION_SHORT[selectedEl.element_type]}
            </span>
            <span className="text-sm font-bold text-[var(--text-primary)] truncate">
              {selectedEl.web_name}
            </span>
            <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
              {selectedTeam?.short_name} · Sell{' '}
              <strong className="text-[var(--text-primary)]">
                {formatMoney(selectedResolved.sellingPriceTenths)}
              </strong>
            </span>
            {selectedStatus ? (
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${selectedStatus.badgeClass}`}
              >
                {selectedStatus.label}
                {selectedEl.news ? `: ${selectedEl.news}` : ''}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onInspectPlayer(selectedEl.id)}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              <Info className="h-3.5 w-3.5" />
              Inspect
            </button>
            <button
              type="button"
              onClick={() => {
                setSwapMode(false);
                onStartTransferOut(selectedEl.id);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-500 cursor-pointer"
            >
              <Repeat2 className="h-3.5 w-3.5" />
              Transfer Out
            </button>
            <button
              type="button"
              onClick={() => setSwapMode((m) => !m)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                swapMode
                  ? 'border-emerald-500 bg-emerald-600 text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-emerald-400'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              {swapMode ? 'Pick Target…' : 'Swap'}
            </button>

            {isBenchOutfield ? (
              <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border-hairline)]">
                <button
                  type="button"
                  disabled={selectedResolved.benchIndex === 1}
                  onClick={() => onMoveBench(selectedEl.id, 'left')}
                  className="inline-flex h-7 w-7 items-center justify-center bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
                  title="Move earlier"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <div className="h-7 w-px bg-[var(--border-hairline)]" />
                <button
                  type="button"
                  disabled={selectedResolved.benchIndex === 3}
                  onClick={() => onMoveBench(selectedEl.id, 'right')}
                  className="inline-flex h-7 w-7 items-center justify-center bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
                  title="Move later"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {selectedResolved.isStarter ? (
              <>
                <button
                  type="button"
                  disabled={selectedResolved.isCaptain}
                  onClick={() => onSetCaptain(selectedEl.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11px] font-semibold hover:border-amber-400 disabled:opacity-45 cursor-pointer"
                >
                  <Crown className="h-3 w-3 text-amber-500" />
                  C
                </button>
                <button
                  type="button"
                  disabled={selectedResolved.isViceCaptain}
                  onClick={() => onSetViceCaptain(selectedEl.id)}
                  className="inline-flex h-7 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11px] font-semibold hover:border-slate-400 disabled:opacity-45 cursor-pointer"
                >
                  VC
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={onEditPrice}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Edit3 className="h-3 w-3" />
              Price
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectPlayer(null);
                setSwapMode(false);
              }}
              aria-label="Close selection"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Stadium Pitch Canvas */}
      <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-[0_12px_36px_rgba(0,0,0,0.28)]">
        <div
          className="pitch-surface px-1.5 py-5 sm:px-6 sm:py-6"
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('button') && selectedPlayerId) {
              onSelectPlayer(null);
              setSwapMode(false);
            }
          }}
        >
          <StadiumPitchMarkings />

          {/* Subtle Formation Watermark Pill */}
          <div className="relative z-10 mb-3 flex items-center justify-between px-2">
            <span className="rounded-full border border-white/12 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-100/90 backdrop-blur-sm">
              GW {gwData.gw} · {formationLabel}
            </span>
            {templateSnapshot ? (
              <span className="rounded-full border border-indigo-400/25 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-200 backdrop-blur-sm">
                EO%: Top {templateSnapshot.tier.toUpperCase()}
              </span>
            ) : null}
          </div>

          <div className="relative z-10 flex flex-col gap-3.5 sm:gap-5">
            {([1, 2, 3, 4] as PositionId[]).map((pos) => (
              <div
                key={pos}
                className="flex flex-wrap items-start justify-center gap-1.5 sm:gap-3.5 md:gap-5"
              >
                {rowsByPos[pos].map((id) => {
                  const el = elementsById.get(id);
                  const resolved = gwData.players[id];
                  if (!el || !resolved) return null;
                  return (
                    <PlayerCard
                      key={id}
                      element={el}
                      team={teamsById.get(el.team)}
                      resolved={resolved}
                      activeGw={gwData.gw}
                      xPts={playerXPts.get(id)?.get(gwData.gw)}
                      eoPct={templateSnapshot?.players[id]?.effectiveOwnershipPct}
                      isMinutesOverridden={minutesOverrides[id] !== undefined}
                      isLocked={lockedSet.has(id)}
                      isExcluded={excludedSet.has(id)}
                      fixtureIndex={fixtureIndex}
                      isSelected={selectedPlayerId === id}
                      isSwapTarget={validSwapTargets.has(id)}
                      isPendingOut={pendingTransferOutId === id}
                      onClick={() => handleCardClick(id)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Frosted-Glass Bench Tray */}
        <div className="border-t border-white/10 bg-[var(--bg-surface)]/92 px-2 py-3.5 sm:px-6 backdrop-blur-md">
          <div className="mb-2.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Substitutes Bench</span>
            <span className="font-mono">
              {gwData.activeChip === 'bboost'
                ? 'BENCH BOOST ACTIVE'
                : 'GKP · 1 · 2 · 3'}
            </span>
          </div>
          <div className="flex flex-wrap items-start justify-center gap-1.5 sm:gap-4 md:gap-6">
            {gwData.benchIds.map((id, idx) => {
              const el = elementsById.get(id);
              const resolved = gwData.players[id];
              if (!el || !resolved) return null;
              return (
                <PlayerCard
                  key={id}
                  element={el}
                  team={teamsById.get(el.team)}
                  resolved={resolved}
                  activeGw={gwData.gw}
                  xPts={playerXPts.get(id)?.get(gwData.gw)}
                  eoPct={templateSnapshot?.players[id]?.effectiveOwnershipPct}
                  isMinutesOverridden={minutesOverrides[id] !== undefined}
                  isLocked={lockedSet.has(id)}
                  isExcluded={excludedSet.has(id)}
                  fixtureIndex={fixtureIndex}
                  isSelected={selectedPlayerId === id}
                  isSwapTarget={validSwapTargets.has(id)}
                  isPendingOut={pendingTransferOutId === id}
                  benchTag={idx === 0 ? 'GKP' : String(idx)}
                  onClick={() => handleCardClick(id)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
