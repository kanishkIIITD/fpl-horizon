import { errorResponse, FplUpstreamError } from '@/lib/fplProxy';
import { getTemplateSnapshot } from '@/lib/templateSampler';
import type { TemplateTier } from '@/types/fpl';

const VALID_TIERS = new Set<TemplateTier>(['overall', '1k', '10k', '100k']);

export const maxDuration = 30;

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const tierParam = (url.searchParams.get('tier') ?? 'overall').toLowerCase();
    if (!VALID_TIERS.has(tierParam as TemplateTier)) {
      throw new FplUpstreamError(
        400,
        'Invalid tier. Must be one of: overall, 1k, 10k, 100k.'
      );
    }

    const gwRaw = url.searchParams.get('gw');
    let gw: number | undefined;
    if (gwRaw !== null && gwRaw.trim() !== '') {
      if (!/^\d+$/.test(gwRaw)) {
        throw new FplUpstreamError(400, 'Invalid gw parameter.');
      }
      gw = Number(gwRaw);
      if (!Number.isSafeInteger(gw) || gw < 1 || gw > 38) {
        throw new FplUpstreamError(400, 'gw must be between 1 and 38.');
      }
    }

    const snapshot = await getTemplateSnapshot(tierParam as TemplateTier, gw);
    return Response.json(snapshot, {
      headers: {
        'Cache-Control':
          tierParam === 'overall'
            ? 'public, max-age=300'
            : 'public, max-age=3600, s-maxage=3600',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
