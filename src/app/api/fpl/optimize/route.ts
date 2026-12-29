import { solveOptimizer } from '@/engine/optimizer';
import {
  computeOptimizeCacheKey,
  getOptimizeCacheEntry,
  setOptimizeCacheEntry,
} from '@/lib/optimizeCache';
import { getOddsSnapshot } from '@/lib/oddsSnapshot';
import { errorResponse, getBootstrapData, getFixturesData } from '@/lib/fplProxy';
import type { OptimizerMode, OptimizerRequest } from '@/types/fpl';

export const maxDuration = 30;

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

    const oddsByFixtureId =
      body.oddsByFixtureId ??
      fixturesPayload?.oddsByFixtureId ??
      (await getOddsSnapshot());
    const oddsCount = Object.keys(oddsByFixtureId).length;
    const projSig = bootstrap && fixturesPayload
      ? `${bootstrap.fetchedAt}:${fixturesPayload.fetchedAt}:${bootstrap.elements.length}:${fixturesPayload.fixtures.length}:odds${oddsCount}`
      : `custom:${body.elements?.length ?? 0}:${body.fixtures?.length ?? 0}:odds${oddsCount}`;

    const cacheKey = computeOptimizeCacheKey(body, projSig);
    const cached = getOptimizeCacheEntry(cacheKey);
    if (cached) {
      console.log(
        `[optimizer] mode=${body.mode} pool=${cached.poolSize} status=${cached.status} timeMs=0 cacheHit=true`
      );
      return Response.json({ ...cached, solveTimeMs: 0 });
    }

    const result = await solveOptimizer({
      mode: body.mode,
      elements: body.elements ?? bootstrap!.elements,
      teams: body.teams ?? bootstrap!.teams,
      fixtures: body.fixtures ?? fixturesPayload!.fixtures,
      oddsByFixtureId,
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

    if (result.status !== 'Error') {
      setOptimizeCacheEntry(cacheKey, result);
    }

    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
