import { errorResponse, getBootstrapData, getLiveGwData } from '@/lib/fplProxy';

export async function GET(
  _req: Request,
  context: { params: Promise<{ gw: string }> }
) {
  const { gw: gwRaw } = await context.params;
  if (!/^\d+$/.test(gwRaw)) {
    return Response.json(
      { error: 'Gameweek must be an integer between 1 and 38.' },
      { status: 400 }
    );
  }
  const gw = Number(gwRaw);
  if (!Number.isSafeInteger(gw) || gw < 1 || gw > 38) {
    return Response.json(
      { error: 'Gameweek must be between 1 and 38.' },
      { status: 400 }
    );
  }

  let isFinished = false;
  try {
    const bs = await getBootstrapData();
    const ev = bs.events.find((e) => e.id === gw);
    isFinished = Boolean(ev?.finished);
  } catch {
    // Default to live caching if bootstrap is temporarily unavailable
  }

  try {
    const payload = await getLiveGwData(gw, isFinished);
    return Response.json(payload, {
      headers: {
        'Cache-Control': isFinished
          ? 'public, s-maxage=3600'
          : 'public, s-maxage=30, stale-while-revalidate=60',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
