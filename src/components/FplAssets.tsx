'use client';

import { useState } from 'react';
import { User } from 'lucide-react';
import {
  getClubCrestUrl,
  getJerseyUrl,
  getKitColors,
  getLegacyPlayerPhotoUrl,
  getPlayerPhotoUrl,
} from '@/lib/fplVisuals';

interface ClubJerseyImgProps {
  teamCode: number;
  teamShort: string;
  isGoalkeeper: boolean;
  className?: string;
}

function FallbackJerseySvg({
  teamShort,
  isGoalkeeper,
  className,
}: {
  teamShort: string;
  isGoalkeeper: boolean;
  className?: string;
}) {
  const kit = getKitColors(teamShort, isGoalkeeper);
  return (
    <svg viewBox="0 0 64 56" className={className} aria-hidden="true">
      <path
        d="M16 10 L4 20 L10 30 L18 24 Z"
        fill={kit.sleeve}
        stroke="rgba(0,0,0,0.28)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M48 10 L60 20 L54 30 L46 24 Z"
        fill={kit.sleeve}
        stroke="rgba(0,0,0,0.28)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M16 10 L25 5 C28 9 36 9 39 5 L48 10 L46 52 L18 52 Z"
        fill={kit.body}
        stroke="rgba(0,0,0,0.3)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {kit.stripe ? (
        <g opacity="0.9">
          <rect x="24" y="10" width="4" height="41" fill={kit.stripe} />
          <rect x="36" y="10" width="4" height="41" fill={kit.stripe} />
        </g>
      ) : null}
      <path
        d="M24 5.5 C28 10 36 10 40 5.5"
        fill="none"
        stroke={kit.trim}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ClubJerseyImg({
  teamCode,
  teamShort,
  isGoalkeeper,
  className = 'h-[50px] w-auto object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.45)]',
}: ClubJerseyImgProps) {
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const key = `${teamCode}-${isGoalkeeper ? 'g' : 'o'}`;

  if (!teamCode || failedCode === key) {
    return (
      <FallbackJerseySvg
        teamShort={teamShort}
        isGoalkeeper={isGoalkeeper}
        className={className}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={getJerseyUrl(teamCode, isGoalkeeper)}
      alt={`${teamShort} ${isGoalkeeper ? 'GK ' : ''}kit`}
      className={className}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailedCode(key)}
    />
  );
}

interface ClubCrestImgProps {
  teamCode: number;
  teamShort: string;
  size?: number;
  className?: string;
}

export function ClubCrestImg({
  teamCode,
  teamShort,
  size = 20,
  className = '',
}: ClubCrestImgProps) {
  const [failedCode, setFailedCode] = useState<number | null>(null);

  if (!teamCode || failedCode === teamCode) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[8px] font-bold text-[var(--text-secondary)] border border-[var(--border-hairline)] ${className}`}
      >
        {teamShort.slice(0, 3)}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={getClubCrestUrl(teamCode)}
      alt={`${teamShort} crest`}
      width={size}
      height={size}
      className={`shrink-0 object-contain ${className}`}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailedCode(teamCode)}
    />
  );
}

interface PlayerPhotoImgProps {
  playerCode: number;
  name: string;
  className?: string;
}

export function PlayerPhotoImg({
  playerCode,
  name,
  className = 'h-20 w-20 object-contain object-bottom',
}: PlayerPhotoImgProps) {
  const [fallback, setFallback] = useState<{ code: number; stage: 1 | 2 } | null>(null);
  const stage = fallback && fallback.code === playerCode ? fallback.stage : 0;

  if (!playerCode || stage === 2) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-muted)] ${className}`}
      >
        <User className="h-8 w-8 opacity-60" />
      </div>
    );
  }

  const src =
    stage === 0
      ? getPlayerPhotoUrl(playerCode, '500x500')
      : getLegacyPlayerPhotoUrl(playerCode);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      className={className}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() =>
        setFallback((prev) => {
          const cur = prev && prev.code === playerCode ? prev.stage : 0;
          return { code: playerCode, stage: cur === 0 ? 1 : 2 };
        })
      }
    />
  );
}
