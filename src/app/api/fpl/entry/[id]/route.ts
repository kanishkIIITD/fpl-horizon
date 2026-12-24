import { errorResponse, getHydratedManager } from '@/lib/fplProxy';

export async function GET(
  _req: Request,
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

  try {
    const payload = await getHydratedManager(entryId);
    return Response.json(payload, {
      headers: {
        'Cache-Control': 'private, max-age=60, s-maxage=120',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
