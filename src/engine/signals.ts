import type { FplElement } from '@/types/fpl';

export interface YellowCardRisk {
  level: 'ban_imminent' | 'watch' | null;
  label: string;
  tooltip: string;
}

export interface TransferMomentum {
  direction: 'rising_fast' | 'falling_fast' | 'neutral';
  net: number;
  momentumRatio: number;
  label: string;
  tooltip: string;
}

/**
 * 2026/27 Premier League yellow-card accumulation thresholds:
 * - 5 YC before club match 19 => 1-match suspension
 * - 10 YC before club match 32 => 2-match suspension
 */
export function getYellowCardRisk(
  element: Pick<FplElement, 'yellow_cards'>,
  teamMatchesPlayed: number
): YellowCardRisk {
  const yc = element.yellow_cards ?? 0;

  if (teamMatchesPlayed < 19 && yc === 4) {
    return {
      level: 'ban_imminent',
      label: '4 YC',
      tooltip: '1 yellow card from a 1-match ban before club match 19',
    };
  }
  if (teamMatchesPlayed < 32 && yc === 9) {
    return {
      level: 'ban_imminent',
      label: '9 YC',
      tooltip: '1 yellow card from a 2-match ban before club match 32',
    };
  }
  if (teamMatchesPlayed < 32 && yc === 8) {
    return {
      level: 'watch',
      label: '8 YC',
      tooltip: '2 yellow cards from a 2-match ban before club match 32',
    };
  }

  return { level: null, label: '', tooltip: '' };
}

function formatCompactNet(net: number): string {
  const sign = net >= 0 ? '+' : '-';
  const abs = Math.abs(net);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}m`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${sign}${abs}`;
}

/**
 * Heuristic transfer-volume momentum signal (never claims exact price-change certainty).
 */
export function getTransferMomentum(
  element: Pick<
    FplElement,
    'transfers_in_event' | 'transfers_out_event' | 'selected_by_percent'
  >,
  totalPlayers?: number
): TransferMomentum {
  const net = (element.transfers_in_event ?? 0) - (element.transfers_out_event ?? 0);
  const ownershipPct = Number.parseFloat(element.selected_by_percent) || 0;
  const poolSize = totalPlayers && totalPlayers > 0 ? totalPlayers : 11_000_000;
  const estOwners = Math.max(10_000, (ownershipPct / 100) * poolSize);
  const momentumRatio = net / estOwners;
  const netLabel = formatCompactNet(net);

  if ((net >= 60_000 && momentumRatio >= 0.04) || net >= 150_000) {
    return {
      direction: 'rising_fast',
      net,
      momentumRatio,
      label: 'Rising fast',
      tooltip: `High transfer-in momentum (${netLabel} net GW transfers · price-change risk is heuristic, not guaranteed)`,
    };
  }
  if ((net <= -60_000 && momentumRatio <= -0.04) || net <= -150_000) {
    return {
      direction: 'falling_fast',
      net,
      momentumRatio,
      label: 'Falling fast',
      tooltip: `High transfer-out momentum (${netLabel} net GW transfers · price-drop risk is heuristic, not guaranteed)`,
    };
  }

  return {
    direction: 'neutral',
    net,
    momentumRatio,
    label: '',
    tooltip: `${netLabel} net GW transfers`,
  };
}

/**
 * Identifies reliable Defensive Contribution (DefCon) bonus candidates:
 * - DEF: effective defcon90 >= 9.0 (threshold is 10 per match)
 * - MID/FWD: effective defcon90 >= 10.5 (threshold is 12 per match)
 * Requires sufficient sample minutes (>= 270 season or >= 180 recent).
 */
export function isDefConStandout(
  element: Pick<
    FplElement,
    'element_type' | 'defensive_contribution_per_90' | 'minutes' | 'recentForm'
  >
): boolean {
  if (element.element_type === 1) return false;
  const seasonMins = element.minutes ?? 0;
  const recentMins = element.recentForm?.recentMinutes ?? 0;
  if (seasonMins < 270 && recentMins < 180) return false;

  const seasonDc = element.defensive_contribution_per_90 ?? 0;
  const recentDc = element.recentForm?.defcon90;
  const effectiveDc =
    recentDc !== undefined && recentMins >= 180
      ? 0.5 * seasonDc + 0.5 * recentDc
      : seasonDc;

  if (element.element_type === 2) return effectiveDc >= 9.0;
  return effectiveDc >= 10.5;
}
