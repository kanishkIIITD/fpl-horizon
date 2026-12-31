import type { FplElement, PlayerStatus } from '@/types/fpl';

export const MIN_PER90_SAMPLE_MINS = 270;
export const MIN_PER90_RECENT_MINS = 180;

export function isPer90Qualified(
  el: Pick<FplElement, 'minutes' | 'recentForm'>
): boolean {
  return (
    el.minutes >= MIN_PER90_SAMPLE_MINS ||
    (el.recentForm?.recentMinutes ?? 0) >= MIN_PER90_RECENT_MINS
  );
}

/**
 * Per-90 comparator that always ranks qualified players (season >= 270m
 * or recent 6-GW >= 180m) ahead of small-sample cameos.
 */
export function comparePer90Desc(
  a: Pick<FplElement, 'minutes' | 'recentForm'>,
  b: Pick<FplElement, 'minutes' | 'recentForm'>,
  rateA: number,
  rateB: number
): number {
  const qa = isPer90Qualified(a) ? 1 : 0;
  const qb = isPer90Qualified(b) ? 1 : 0;
  if (qa !== qb) return qb - qa;
  if (rateB !== rateA) return rateB - rateA;
  return b.minutes - a.minutes;
}

export interface ClubKitColors {
  body: string;
  sleeve: string;
  trim: string;
  stripe?: string;
}

const DEFAULT_KIT: ClubKitColors = {
  body: '#475569',
  sleeve: '#334155',
  trim: '#e2e8f0',
};

const CLUB_KITS: Record<string, ClubKitColors> = {
  ARS: { body: '#c81e24', sleeve: '#f1f5f9', trim: '#eab308' },
  AVL: { body: '#670e36', sleeve: '#8cbce5', trim: '#f8fafc' },
  BOU: { body: '#b91c1c', sleeve: '#18181b', trim: '#18181b', stripe: '#18181b' },
  BRE: { body: '#dc2626', sleeve: '#f1f5f9', trim: '#18181b', stripe: '#f1f5f9' },
  BHA: { body: '#0057b8', sleeve: '#f1f5f9', trim: '#eab308', stripe: '#f1f5f9' },
  CHE: { body: '#034694', sleeve: '#034694', trim: '#cbd5e1' },
  COV: { body: '#5eb6e4', sleeve: '#1d4ed8', trim: '#f8fafc' },
  CRY: { body: '#1b458f', sleeve: '#b91c1c', trim: '#eab308', stripe: '#b91c1c' },
  EVE: { body: '#003399', sleeve: '#003399', trim: '#f8fafc' },
  FUL: { body: '#f1f5f9', sleeve: '#18181b', trim: '#dc2626' },
  HUL: { body: '#d97706', sleeve: '#18181b', trim: '#18181b', stripe: '#18181b' },
  IPS: { body: '#0044a9', sleeve: '#0044a9', trim: '#f8fafc' },
  LEE: { body: '#f1f5f9', sleeve: '#f1f5f9', trim: '#1d4ed8' },
  LIV: { body: '#b91c1c', sleeve: '#b91c1c', trim: '#f8fafc' },
  MCI: { body: '#6cabdd', sleeve: '#6cabdd', trim: '#1c2c5b' },
  MUN: { body: '#c81e24', sleeve: '#c81e24', trim: '#18181b' },
  NEW: { body: '#18181b', sleeve: '#18181b', trim: '#f8fafc', stripe: '#f8fafc' },
  NFO: { body: '#dc2626', sleeve: '#dc2626', trim: '#f8fafc' },
  TOT: { body: '#f1f5f9', sleeve: '#f1f5f9', trim: '#132257' },
  SUN: { body: '#dc2626', sleeve: '#f1f5f9', trim: '#18181b', stripe: '#f1f5f9' },
};

const GKP_KIT: ClubKitColors = {
  body: '#10b981',
  sleeve: '#047857',
  trim: '#064e3b',
};

export function getKitColors(teamShort: string, isGoalkeeper: boolean): ClubKitColors {
  if (isGoalkeeper) return GKP_KIT;
  return CLUB_KITS[teamShort] ?? DEFAULT_KIT;
}

/**
 * Verified official 2026/27 FPL asset URL builders.
 */
export function getJerseyUrl(teamCode: number, isGoalkeeper: boolean): string {
  const suffix = isGoalkeeper ? '_1-110.png' : '-110.png';
  return `https://fantasy.premierleague.com/dist/img/shirts/standard/shirt_${teamCode}${suffix}`;
}

export function getClubCrestUrl(teamCode: number): string {
  return `https://resources.premierleague.com/premierleague/badges/70/t${teamCode}.png`;
}

export function getPlayerPhotoUrl(
  playerCode: number,
  size: '500x500' | '110x140' = '500x500'
): string {
  return `https://resources.premierleague.com/premierleague25/photos/players/${size}/${playerCode}.png`;
}

export function getLegacyPlayerPhotoUrl(playerCode: number): string {
  return `https://resources.premierleague.com/premierleague/photos/players/110x140/p${playerCode}.png`;
}

/**
 * Refined broadcast-grade 1-5 FDR pill classes (high legibility without blinding neon).
 */
export function getFdrClasses(difficulty: number): string {
  switch (difficulty) {
    case 1:
      return 'bg-[#155e43] text-[#d1fae5] border-[#1e7a57] dark:bg-[#134e3a] dark:text-[#a7f3d0] dark:border-[#1f6b50]';
    case 2:
      return 'bg-[#dcfce7] text-[#14532d] border-[#86efac] dark:bg-[#166534]/70 dark:text-[#bbf7d0] dark:border-[#22c55e]/35';
    case 3:
      return 'bg-slate-200/90 text-slate-700 border-slate-300/80 dark:bg-[#242c3d] dark:text-slate-200 dark:border-white/10';
    case 4:
      return 'bg-[#ffe4e6] text-[#9f1239] border-[#fda4af] dark:bg-[#881337]/75 dark:text-[#fecdd3] dark:border-[#f43f5e]/35';
    case 5:
      return 'bg-[#881337] text-[#fff1f2] border-[#9f1239] dark:bg-[#5c0b24] dark:text-[#ffe4e6] dark:border-[#be123c]/45';
    default:
      return 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-[#242c3d] dark:text-slate-300 dark:border-white/10';
  }
}

export function getStatusMeta(status: PlayerStatus): {
  label: string;
  dotClass: string;
  badgeClass: string;
} | null {
  switch (status) {
    case 'a':
      return null;
    case 'd':
      return {
        label: 'Doubtful',
        dotClass: 'bg-amber-400',
        badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'i':
      return {
        label: 'Injured',
        dotClass: 'bg-rose-500',
        badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 's':
      return {
        label: 'Suspended',
        dotClass: 'bg-rose-500',
        badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'u':
      return {
        label: 'Unavailable',
        dotClass: 'bg-slate-500',
        badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
      };
    case 'n':
      return {
        label: 'Ineligible',
        dotClass: 'bg-amber-500',
        badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
      };
    default:
      return null;
  }
}

export function formatNetTransfers(net: number): {
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
} {
  if (net === 0) return { text: '0', tone: 'neutral' };
  const tone = net > 0 ? 'positive' : 'negative';
  const sign = net > 0 ? '+' : '-';
  const abs = Math.abs(net);
  if (abs < 1000) {
    return { text: `${sign}${abs}`, tone };
  }
  const roundedK = Math.round(abs / 1000);
  return { text: `${sign}${roundedK}k`, tone };
}

export function extractEntryId(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/entry\/(\d+)/i);
  const digits = urlMatch ? urlMatch[1] : trimmed.replace(/[^0-9]/g, '');
  if (!digits || (!urlMatch && !/^\d+$/.test(trimmed))) return null;

  const num = Number(digits);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function formatDeadlineLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function createId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
