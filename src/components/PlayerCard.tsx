'use client';

import { memo, useState } from 'react';
import { Ban, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import { formatMoney } from '@/engine/constants';
import { getTransferMomentum, getYellowCardRisk } from '@/engine/signals';
import { getFdrClasses, getStatusMeta } from '@/lib/fplVisuals';
import { ClubJerseyImg } from '@/components/FplAssets';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  FplElement,
  FplTeam,
  PlayerFixturePill,
  ResolvedSquadPlayer,
} from '@/types/fpl';

interface PlayerCardProps {
  element: FplElement;
  team: FplTeam | undefined;
  resolved?: ResolvedSquadPlayer;
  activeGw: number;
  xPts?: number;
  priceTenths?: number;
  isCaptain?: boolean;
  isViceCaptain?: boolean;
  eoPct?: number;
  isNewSigning?: boolean;
  isMinutesOverridden?: boolean;
  isLocked?: boolean;
  isExcluded?: boolean;
  matchesPlayedByTeam?: Map<number, number>;
  totalPlayers?: number;
  fixtureIndex: Map<number, Map<number, PlayerFixturePill[]>>;
  isSelected?: boolean;
  isSwapTarget?: boolean;
  isPendingOut?: boolean;
  benchTag?: string;
  readOnly?: boolean;
  onClick?: () => void;
}

export const PlayerCard = memo(function PlayerCard({
  element,
  team,
  resolved,
  activeGw,
  xPts,
  priceTenths,
  isCaptain,
  isViceCaptain,
  eoPct,
  isNewSigning,
  isMinutesOverridden,
  isLocked,
  isExcluded,
  matchesPlayedByTeam,
  totalPlayers,
  fixtureIndex,
  isSelected = false,
  isSwapTarget = false,
  isPendingOut = false,
  benchTag,
  readOnly = false,
  onClick,
}: PlayerCardProps) {
  const [showNews, setShowNews] = useState(false);
  const statusMeta = getStatusMeta(element.status);
  const teamShort = team?.short_name ?? `T${element.team}`;
  const teamCode = team?.code ?? element.team_code;
  const isGkp = element.element_type === 1;

  const displayPts = xPts ?? resolved?.projectedPoints ?? 0;
  const displayPrice =
    priceTenths ?? resolved?.sellingPriceTenths ?? element.now_cost;
  const cap = isCaptain ?? resolved?.isCaptain ?? false;
  const vc = isViceCaptain ?? resolved?.isViceCaptain ?? false;

  const activeFx = fixtureIndex.get(element.team)?.get(activeGw) ?? [];
  const next1Fx = activeGw + 1 <= 38 ? fixtureIndex.get(element.team)?.get(activeGw + 1) ?? [] : [];
  const next2Fx = activeGw + 2 <= 38 ? fixtureIndex.get(element.team)?.get(activeGw + 2) ?? [] : [];

  const spBadge =
    element.penalties_order === 1
      ? 'PEN'
      : element.corners_and_indirect_freekicks_order === 1
        ? 'CK'
        : element.direct_freekicks_order === 1
          ? 'FK'
          : null;
  const ycRisk = matchesPlayedByTeam
    ? getYellowCardRisk(element, matchesPlayedByTeam.get(element.team) ?? 0)
    : { level: null, label: '', tooltip: '' };
  const momentum = totalPlayers !== undefined
    ? getTransferMomentum(element, totalPlayers)
    : { direction: 'neutral' as const, net: 0, momentumRatio: 0, label: '', tooltip: '' };

  return (
    <div className="relative flex flex-col items-center">
      <button
        type="button"
        onClick={onClick}
        className={[
          'group relative flex w-[68px] sm:w-[114px] md:w-[126px] flex-col overflow-hidden rounded-xl border transition-all select-none',
          readOnly ? 'cursor-default' : 'cursor-pointer',
          'bg-[#131926]/92 text-slate-100 shadow-[0_8px_20px_rgba(0,0,0,0.34)] backdrop-blur-md',
          'dark:bg-[#131926]/92 dark:text-slate-100',
          isPendingOut
            ? 'border-rose-400 ring-2 ring-rose-400/75 scale-[1.03]'
            : isSelected
              ? 'border-emerald-300 ring-2 ring-emerald-400/85 scale-[1.04]'
              : isSwapTarget
                ? 'border-emerald-400 ring-2 ring-emerald-400/65 shadow-[0_0_0_3px_rgba(16,185,129,0.22)] hover:scale-[1.04]'
                : isNewSigning
                  ? 'border-emerald-400/80 ring-1 ring-emerald-400/50'
                  : 'border-white/14 hover:border-white/35 hover:-translate-y-0.5',
        ].join(' ')}
        aria-label={`${element.web_name}, ${formatMoney(displayPrice)}`}
      >
        {/* Strict Fixed-Height Top Jersey Zone (guarantees flush horizontal alignment) */}
        <div className="relative flex h-[54px] sm:h-[62px] w-full items-end justify-center pt-1.5">
          <ClubJerseyImg
            teamCode={teamCode}
            teamShort={teamShort}
            isGoalkeeper={isGkp}
            className="h-[46px] sm:h-[54px] w-auto object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)] transition-transform group-hover:scale-[1.04]"
          />

          {/* Top-Left: C / VC Medallion or Bench tag */}
          <div className="absolute left-1 top-1 flex items-center gap-0.5">
            {cap ? (
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-zinc-950 shadow">
                C
              </span>
            ) : vc ? (
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-[9px] font-black text-slate-900 shadow">
                V
              </span>
            ) : benchTag ? (
              <span className="rounded bg-black/55 px-1 py-[1px] font-mono text-[8px] font-semibold uppercase text-slate-200 leading-none backdrop-blur-sm">
                {benchTag}
              </span>
            ) : null}
          </div>

          {/* Top-Right: xPts Glass Pill */}
          <div className="absolute right-1 top-1">
            <Tooltip
              content={
                isMinutesOverridden
                  ? `GW${activeGw} Poisson xPts (manual minutes override active)`
                  : `GW${activeGw} Poisson xPts`
              }
            >
              <span className="inline-flex items-center rounded-md border border-emerald-400/30 bg-black/55 px-1 py-[1px] font-mono text-[8.5px] sm:text-[9.5px] font-bold tabular-nums text-emerald-300 leading-none backdrop-blur-sm">
                {displayPts.toFixed(1)}
                {isMinutesOverridden ? (
                  <span className="ml-[1px] text-amber-300">*</span>
                ) : null}
              </span>
            </Tooltip>
          </div>

          {/* Bottom-Left: Injury/Doubt dot + Lock/Exclude + YC ban risk / momentum */}
          <div className="absolute bottom-1 left-1 flex items-center gap-0.5">
            {statusMeta ? (
              <span
                className={`h-2.5 w-2.5 rounded-full ring-1 ring-black/70 ${statusMeta.dotClass}`}
                title={`${statusMeta.label}${element.news ? `: ${element.news}` : ''}`}
                onMouseEnter={() => setShowNews(true)}
                onMouseLeave={() => setShowNews(false)}
              />
            ) : null}
            {ycRisk.level === 'ban_imminent' ? (
              <Tooltip content={ycRisk.tooltip}>
                <span className="rounded bg-amber-500/90 px-0.5 py-[1px] font-mono text-[6.5px] font-extrabold text-zinc-950 leading-none shadow">
                  {ycRisk.label.replace(' ', '')}
                </span>
              </Tooltip>
            ) : null}
            {momentum.direction === 'rising_fast' ? (
              <Tooltip content={momentum.tooltip}>
                <span className="inline-flex">
                  <TrendingUp className="h-2.5 w-2.5 text-emerald-400 drop-shadow" />
                </span>
              </Tooltip>
            ) : momentum.direction === 'falling_fast' ? (
              <Tooltip content={momentum.tooltip}>
                <span className="inline-flex">
                  <TrendingDown className="h-2.5 w-2.5 text-rose-400 drop-shadow" />
                </span>
              </Tooltip>
            ) : null}
            {isLocked ? (
              <Lock className="h-2.5 w-2.5 text-emerald-400 drop-shadow" />
            ) : isExcluded ? (
              <Ban className="h-2.5 w-2.5 text-rose-400 drop-shadow" />
            ) : null}
          </div>

          {/* Bottom-Right: NEW pill or Set-Piece micro-badge */}
          <div className="absolute bottom-1 right-1 hidden sm:flex items-center">
            {isNewSigning ? (
              <span className="rounded bg-emerald-500 px-1 py-[1px] font-mono text-[7.5px] font-extrabold tracking-wider text-zinc-950 shadow leading-none">
                NEW
              </span>
            ) : spBadge ? (
              <span className="rounded border border-amber-400/35 bg-black/60 px-1 py-[1px] font-mono text-[7px] font-bold tracking-wider text-amber-300 leading-none backdrop-blur-sm">
                {spBadge}
              </span>
            ) : null}
          </div>
        </div>

        {/* Sleek Dark-Glass Card Body (no harsh white box) */}
        <div className="w-full border-t border-white/10 bg-[#1A2233] px-1 py-1 text-center">
          <div className="truncate text-[9.5px] sm:text-[11.5px] font-bold leading-tight tracking-tight text-slate-50">
            {element.web_name}
          </div>
          <div className="mt-0.5 flex items-center justify-center gap-1.5 font-mono text-[8.5px] sm:text-[9.5px] tabular-nums leading-none">
            <span className="text-slate-300 font-medium">
              {formatMoney(displayPrice)}
              {resolved?.priceEstimated && !resolved?.priceOverridden ? (
                <span className="ml-0.5 text-amber-300">*</span>
              ) : null}
            </span>
            {eoPct !== undefined ? (
              <span className="hidden sm:inline text-indigo-300 font-semibold">
                {eoPct.toFixed(0)}%
              </span>
            ) : null}
          </div>
        </div>

        {/* Refined Fixture Footer: Primary Active GW + 2 Next Micro-Pills */}
        <div className="w-full space-y-[2px] bg-[#0E131D] p-[3px]">
          {/* Active GW fixture (prominent) */}
          {activeFx.length === 0 ? (
            <div className="flex h-4 items-center justify-center rounded-[4px] border border-white/10 bg-slate-800/80 font-mono text-[8px] sm:text-[9px] font-semibold text-slate-400">
              BGW
            </div>
          ) : activeFx.length === 1 ? (
            <div
              className={`flex h-4 items-center justify-center rounded-[4px] border font-mono text-[8px] sm:text-[9px] font-bold leading-none ${getFdrClasses(activeFx[0].difficulty)}`}
            >
              {activeFx[0].opponentShort} ({activeFx[0].isHome ? 'H' : 'A'})
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[2px]">
              {activeFx.slice(0, 2).map((p) => (
                <div
                  key={p.fixtureId}
                  className={`flex h-4 items-center justify-center rounded-[3px] border font-mono text-[7px] font-bold leading-none ${getFdrClasses(p.difficulty)}`}
                >
                  {p.opponentShort}
                </div>
              ))}
            </div>
          )}

          {/* Next 2 fixtures micro-pills */}
          <div className="grid grid-cols-2 gap-[2px]">
            {[next1Fx, next2Fx].map((fxList, idx) => {
              if (fxList.length === 0) {
                return (
                  <div
                    key={idx}
                    className="flex h-3 items-center justify-center rounded-[3px] border border-white/10 bg-slate-900 font-mono text-[6.5px] font-semibold text-slate-500"
                  >
                    BGW
                  </div>
                );
              }
              const p = fxList[0];
              return (
                <div
                  key={idx}
                  className={`flex h-3 items-center justify-center rounded-[3px] border font-mono text-[6.5px] sm:text-[7.5px] font-semibold leading-none opacity-90 ${getFdrClasses(p.difficulty)}`}
                >
                  {fxList.length > 1 ? 'DGW' : p.opponentShort}
                </div>
              );
            })}
          </div>
        </div>
      </button>

      {showNews && statusMeta ? (
        <div className="pointer-events-none absolute -top-12 left-1/2 z-30 w-44 -translate-x-1/2 rounded-lg border border-white/15 bg-[#0A0D12] px-2.5 py-1.5 text-[10px] leading-snug text-slate-100 shadow-2xl">
          <div className="font-bold text-amber-300">{statusMeta.label}</div>
          <div className="text-slate-300">
            {element.news || 'Limited availability reported.'}
          </div>
        </div>
      ) : null}
    </div>
  );
});
