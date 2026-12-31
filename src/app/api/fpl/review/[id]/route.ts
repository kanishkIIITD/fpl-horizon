import {
  errorResponse,
  getBootstrapData,
  getLiveGwData,
  getManagerGwPicks,
  getManagerMeta,
  mapWithConcurrency,
} from '@/lib/fplProxy';
import type { ReviewApiPayload, ReviewGwBundle } from '@/types/fpl';

const MAX_GWS_PER_REQUEST = 6;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return Response.json(
      { error: 'Team ID must be a positive integer.' },
      { status: 400 }
    );
  }
  const entryId = Number(id);
  if (!Number.isSafeInteger(entryId) || entryId <= 0) {
    return Response.json(
      { error: 'Team ID must be a valid positive integer.' },
      { status: 400 }
    );
  }

  const url = new URL(req.url);
  const gwsParam = url.searchParams.get('gws') ?? '';
  const includeMeta = url.searchParams.get('includeMeta') === '1';

  const rawTokens = gwsParam
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return Response.json(
      { error: 'Provide 1–6 Gameweeks via ?gws=1,2,3.' },
      { status: 400 }
    );
  }

  const uniqueGws: number[] = [];
  const seen = new Set<number>();
  for (const tok of rawTokens) {
    if (!/^\d+$/.test(tok)) {
      return Response.json(
        { error: `Invalid Gameweek "${tok}".` },
        { status: 400 }
      );
    }
    const gw = Number(tok);
    if (!Number.isSafeInteger(gw) || gw < 1 || gw > 38) {
      return Response.json(
        { error: `Gameweek ${tok} must be between 1 and 38.` },
        { status: 400 }
      );
    }
    if (!seen.has(gw)) {
      seen.add(gw);
      uniqueGws.push(gw);
    }
  }

  if (uniqueGws.length > MAX_GWS_PER_REQUEST) {
    return Response.json(
      { error: `Maximum ${MAX_GWS_PER_REQUEST} Gameweeks per request.` },
      { status: 400 }
    );
  }

  try {
    const bootstrap = await getBootstrapData();
    const finishedMap = new Map<number, boolean>(
      bootstrap.events.map((e) => [e.id, e.finished])
    );

    const metaPromise = includeMeta
      ? getManagerMeta(entryId).catch(() => null)
      : Promise.resolve(null);

    const [meta, settledBundles] = await Promise.all([
      metaPromise,
      mapWithConcurrency(
        uniqueGws,
        3,
        async (gw): Promise<ReviewGwBundle> => {
          const isFinished = finishedMap.get(gw) ?? false;
          const [picksRes, liveRes] = await Promise.all([
            getManagerGwPicks(entryId, gw, isFinished),
            getLiveGwData(gw, isFinished),
          ]);
          return {
            gw,
            picks: picksRes.picks ?? [],
            activeChip: picksRes.active_chip ?? null,
            live: liveRes.elements,
            entryHistory: picksRes.entry_history,
          };
        },
        60
      ),
    ]);

    const bundles: ReviewGwBundle[] = [];
    const failedGws: number[] = [];

    settledBundles.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        bundles.push(res.value);
      } else {
        failedGws.push(uniqueGws[idx]);
      }
    });

    bundles.sort((a, b) => a.gw - b.gw);

    const payload: ReviewApiPayload = {
      entryId,
      bundles,
      failedGws,
      ...(meta ? { history: meta.history, transfers: meta.transfers } : {}),
    };

    const allFinished = uniqueGws.every((gw) => finishedMap.get(gw));
    return Response.json(payload, {
      headers: {
        'Cache-Control':
          allFinished && failedGws.length === 0
            ? 'private, max-age=300'
            : 'private, no-store',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
