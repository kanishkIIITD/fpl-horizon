import { CHIP_LABELS, formatMoney } from '@/engine/constants';
import type { FplElement, ResolvedGameweek } from '@/types/fpl';

export interface FormatPlanSummaryInput {
  planName: string;
  timeline: ResolvedGameweek[];
  elementsById: Map<number, FplElement>;
}

/**
 * Formats a compact plain-text multi-GW plan summary suitable for WhatsApp/Discord.
 */
export function formatPlanSummary({
  planName,
  timeline,
  elementsById,
}: FormatPlanSummaryInput): string {
  if (timeline.length === 0) {
    return planName;
  }

  const startGw = timeline[0].gw;
  const endGw = timeline[timeline.length - 1].gw;
  const totalNetXPts =
    Math.round(timeline.reduce((s, g) => s + g.projectedPointsNet, 0) * 10) / 10;
  const totalMoves = timeline.reduce((s, g) => s + g.transfersUsed, 0);
  const totalHits = timeline.reduce((s, g) => s + g.hitPoints, 0);

  const hitLabel = totalHits > 0 ? `-${totalHits} hits` : '0 hits';
  const header = `${planName} (GW ${startGw}–${endGw}) · ${totalNetXPts.toFixed(1)} net xPts · ${totalMoves} transfers (${hitLabel})`;

  const lines = timeline.map((gwData) => {
    const chipPart = gwData.activeChip
      ? ` [${CHIP_LABELS[gwData.activeChip].short}]`
      : '';
    const movePart =
      gwData.appliedTransfers.length > 0
        ? gwData.appliedTransfers
            .map((tr) => {
              const outName = elementsById.get(tr.outPlayerId)?.web_name ?? `#${tr.outPlayerId}`;
              const inName = elementsById.get(tr.inPlayerId)?.web_name ?? `#${tr.inPlayerId}`;
              return `${outName} → ${inName}`;
            })
            .join(', ')
        : 'Roll';
    const capName = elementsById.get(gwData.captainId)?.web_name ?? `#${gwData.captainId}`;
    return `GW${gwData.gw}${chipPart}: ${movePart} · C: ${capName} · ${gwData.projectedPointsNet.toFixed(1)} xPts · Bank ${formatMoney(gwData.bankTenths)}`;
  });

  return [header, ...lines].join('\n');
}
