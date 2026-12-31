import { errorResponse, getClassicLeagueStandings } from '@/lib/fplProxy';

export async function GET(
  req: Request,
  context: { params: Promise<{ leagueId: string }> }
) {
  const { leagueId: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return Response.json(
      { error: 'League ID must be a positive integer.' },
      { status: 400 }
    );
  }
  const leagueId = Number(rawId);
  if (!Number.isSafeInteger(leagueId) || leagueId <= 0) {
    return Response.json(
      { error: 'League ID must be a valid positive integer.' },
      { status: 400 }
    );
  }

  const url = new URL(req.url);
  const pageRaw = url.searchParams.get('page') ?? '1';
  if (!/^\d+$/.test(pageRaw)) {
    return Response.json(
      { error: 'Page must be a positive integer (1–10).' },
      { status: 400 }
    );
  }
  const page = Number(pageRaw);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10) {
    return Response.json(
      { error: 'Page must be between 1 and 10.' },
      { status: 400 }
    );
  }

  try {
    const payload = await getClassicLeagueStandings(leagueId, page);
    return Response.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
