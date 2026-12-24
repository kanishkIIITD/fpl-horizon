import { errorResponse, getFixturesData } from '@/lib/fplProxy';

export async function GET() {
  try {
    const data = await getFixturesData();
    return Response.json(data, {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=900',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
