'use client';

import { useEffect, useMemo } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { canSwapPlayers } from '@/engine/rules';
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
  matchesPlayedByTeam?: Map<number, number>;
  totalPlayers?: number;
  selectedPlayerId: number | null;
  swapSourcePlayerId: number | null;
  pendingTransferOutId: number | null;
  hasOverlayOpen?: boolean;
  onInspectPlayer: (id: number) => void;
  onSwapPlayers: (idA: number, idB: number) => void;
  onCancelSwapMode: () => void;
}

export function StadiumPitchMarkings() {
  return (
    <svg
      viewBox="0 0 1000 660"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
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
      <line
        x1="24"
        y1="330"
        x2="976"
        y2="330"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <circle
        cx="500"
        cy="330"
        r="76"
        fill="none"
        stroke="var(--pitch-line)"
        strokeWidth="2"
      />
      <circle cx="500" cy="330" r="4" fill="var(--pitch-line)" />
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
  matchesPlayedByTeam,
  totalPlayers,
  selectedPlayerId,
  swapSourcePlayerId,
  pendingTransferOutId,
  hasOverlayOpen = false,
  onInspectPlayer,
  onSwapPlayers,
  onCancelSwapMode,
}: PitchViewProps) {
  // Cancel 2-click swap highlight mode cleanly on Escape when no overlay sits above
  useEffect(() => {
    if (!swapSourcePlayerId || hasOverlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancelSwapMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [swapSourcePlayerId, hasOverlayOpen, onCancelSwapMode]);

  const swapSourceEl = swapSourcePlayerId
    ? elementsById.get(swapSourcePlayerId)
    : undefined;

  const validSwapTargets = useMemo(() => {
    const targets = new Set<number>();
    if (!swapSourcePlayerId) return targets;
    for (const id of gwData.squadIds) {
      if (canSwapPlayers(swapSourcePlayerId, id, gwData.startingIds, elementsById)) {
        targets.add(id);
      }
    }
    return targets;
  }, [swapSourcePlayerId, gwData.squadIds, gwData.startingIds, elementsById]);

  const rowsByPos = useMemo(() => {
    const groups: Record<PositionId, number[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const id of gwData.startingIds) {
      const el = elementsById.get(id);
      if (el) groups[el.element_type].push(id);
    }
    return groups;
  }, [gwData.startingIds, elementsById]);

  const handleCardClick = (playerId: number) => {
    if (swapSourcePlayerId) {
      if (validSwapTargets.has(playerId)) {
        onSwapPlayers(swapSourcePlayerId, playerId);
        onCancelSwapMode();
        return;
      }
      if (playerId === swapSourcePlayerId) {
        onCancelSwapMode();
        return;
      }
      // Clicking an unswappable player exits swap mode and opens that player's drawer
      onCancelSwapMode();
      onInspectPlayer(playerId);
      return;
    }
    onInspectPlayer(playerId);
  };

  const formationLabel = `${rowsByPos[2].length}-${rowsByPos[3].length}-${rowsByPos[4].length}`;
  const eoLabel =
    templateSnapshot?.tier === 'overall'
      ? 'Overall'
      : templateSnapshot
        ? `Top ${templateSnapshot.tier.toUpperCase()}`
        : null;

  return (
    <div className="relative space-y-2.5">
      {/* Slim Floating Swap Highlight Pill (only during 2-click swap mode) */}
      {swapSourcePlayerId && swapSourceEl ? (
        <div className="flex items-center justify-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/60 bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] shadow-lg">
            <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-500" />
            <span>
              Select player to swap with <strong>{swapSourceEl.web_name}</strong> ·{' '}
              <span className="text-[var(--text-muted)] font-normal">Esc to cancel</span>
            </span>
            <button
              type="button"
              onClick={onCancelSwapMode}
              aria-label="Cancel swap mode"
              className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Stadium Pitch Canvas */}
      <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-[0_12px_36px_rgba(0,0,0,0.28)]">
        <div
          className="pitch-surface px-1.5 py-5 sm:px-6 sm:py-6"
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('button') && swapSourcePlayerId) {
              onCancelSwapMode();
            }
          }}
        >
          <StadiumPitchMarkings />

          {/* Subtle Formation Watermark Pill */}
          <div className="relative z-10 mb-3 flex items-center justify-between px-2">
            <span className="rounded-full border border-white/12 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-100/90 backdrop-blur-sm">
              GW {gwData.gw} · {formationLabel}
            </span>
            {eoLabel ? (
              <span className="rounded-full border border-indigo-400/25 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-200 backdrop-blur-sm">
                EO%: {eoLabel}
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
                      matchesPlayedByTeam={matchesPlayedByTeam}
                      totalPlayers={totalPlayers}
                      fixtureIndex={fixtureIndex}
                      isSelected={
                        swapSourcePlayerId === id || selectedPlayerId === id
                      }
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
        <div
          className="border-t border-white/10 bg-[var(--bg-surface)]/92 px-2 py-3.5 sm:px-6 backdrop-blur-md"
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('button') && swapSourcePlayerId) {
              onCancelSwapMode();
            }
          }}
        >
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
                  matchesPlayedByTeam={matchesPlayedByTeam}
                  totalPlayers={totalPlayers}
                  fixtureIndex={fixtureIndex}
                  isSelected={
                    swapSourcePlayerId === id || selectedPlayerId === id
                  }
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
