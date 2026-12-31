import {
  errorResponse,
  getBootstrapData,
  getRivalSnapshot,
} from '@/lib/fplProxy';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return Response.json(
      { error: 'Rival Team ID must be a positive integer.' },
      { status: 400 }
    );
  }
  const entryId = Number(id);
  if (!Number.isSafeInteger(entryId) || entryId <= 0) {
    return Response.json(
      { error: 'Rival Team ID must be a valid positive integer.' },
      { status: 400 }
    );
  }

  const url = new URL(req.url);
  const gwRaw = url.searchParams.get('gw') ?? '';
  if (!/^\d+$/.test(gwRaw)) {
    return Response.json(
      { error: 'Gameweek (?gw=) must be an integer between 1 and 38.' },
      { status: 400 }
    );
  }
  const gw = Number(gwRaw);
  if (!Number.isSafeInteger(gw) || gw < 1 || gw > 38) {
    return Response.json(
      { error: 'Gameweek (?gw=) must be between 1 and 38.' },
      { status: 400 }
    );
  }

  try {
    const bootstrap = await getBootstrapData();
    const isFinished =
      bootstrap.events.find((e) => e.id === gw)?.finished ?? false;
    const payload = await getRivalSnapshot(entryId, gw, isFinished);
    return Response.json(payload, {
      headers: {
        'Cache-Control': isFinished
          ? 'private, max-age=600, s-maxage=3600'
          : 'private, max-age=30, s-maxage=30',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
