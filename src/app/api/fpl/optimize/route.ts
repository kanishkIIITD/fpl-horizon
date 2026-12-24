import { solveOptimizer } from '@/engine/optimizer';
import { errorResponse, getBootstrapData, getFixturesData } from '@/lib/fplProxy';
import type { OptimizerMode, OptimizerRequest } from '@/types/fpl';

const VALID_MODES = new Set<OptimizerMode>([
  'lineup',
  'suggest_transfers',
  'free_hit',
  'wildcard',
  'multi_gw_path',
  'chip_advisor',
]);

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Partial<OptimizerRequest>;
    if (!body || !body.mode || !VALID_MODES.has(body.mode)) {
      return Response.json(
        { error: 'Invalid optimizer mode.' },
        { status: 400 }
      );
    }
    if (!body.baseline || !body.constraints) {
      return Response.json(
        { error: 'Missing baseline or constraints payload.' },
        { status: 400 }
      );
    }

    // Reuse cached server bootstrap & fixtures when client omits them (lean requests)
    const [bootstrap, fixturesPayload] =
      body.elements && body.teams && body.fixtures
        ? [null, null]
        : await Promise.all([getBootstrapData(), getFixturesData()]);

    const result = await solveOptimizer({
      mode: body.mode,
      elements: body.elements ?? bootstrap!.elements,
      teams: body.teams ?? bootstrap!.teams,
      fixtures: body.fixtures ?? fixturesPayload!.fixtures,
      baseline: body.baseline,
      overrides: body.overrides ?? {
        sellingPriceByPlayerId: {},
        futurePriceDeltasByPlayerId: {},
      },
      mutationsByGw: body.mutationsByGw ?? {},
      horizonLength: body.horizonLength === 8 ? 8 : 5,
      constraints: body.constraints,
      eoByPlayerId: body.eoByPlayerId,
    });

    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
