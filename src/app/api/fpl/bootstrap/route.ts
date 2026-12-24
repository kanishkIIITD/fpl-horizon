import { errorResponse, getBootstrapData } from '@/lib/fplProxy';

export async function GET() {
  try {
    const data = await getBootstrapData();
    return Response.json(data, {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=600',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
