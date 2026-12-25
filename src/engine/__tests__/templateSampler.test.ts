import { describe, expect, it } from 'vitest';
import { parseSnapshotFile } from '@/lib/templateSampler';

describe('Template snapshot parser', () => {
  it('parses compact exact collector snapshot JSON correctly', () => {
    const raw = JSON.stringify({
      gw: 16,
      tier: '10k',
      exact: true,
      sampleSize: 10000,
      attempted: 10000,
      marginOfError: 0,
      computedAt: 1700000000000,
      players: {
        '403': { ownPct: 92.4, capPct: 68.1, tcPct: 1.2, eoPct: 162.9 },
      },
    });
    const parsed = parseSnapshotFile(raw, 16, '10k', 'snapshot');
    expect(parsed).not.toBeNull();
    expect(parsed!.exact).toBe(true);
    expect(parsed!.isSampled).toBe(false);
    expect(parsed!.sampleSize).toBe(10000);
    expect(parsed!.marginOfError).toBe(0);
    expect(parsed!.source).toBe('snapshot');
    expect(parsed!.players[403]).toEqual({
      playerId: 403,
      ownershipPct: 92.4,
      captainPct: 69.3,
      effectiveOwnershipPct: 162.9,
    });
  });

  it('parses sampled fallback JSON and rejects mismatched GW/tier', () => {
    const raw = JSON.stringify({
      gw: 16,
      tier: '100k',
      exact: false,
      sampleSize: 200,
      computedAt: 1700000000000,
      players: {
        '10': {
          playerId: 10,
          ownershipPct: 55.0,
          captainPct: 10.0,
          effectiveOwnershipPct: 65.0,
        },
      },
    });
    const parsed = parseSnapshotFile(raw, 16, '100k', 'disk');
    expect(parsed).not.toBeNull();
    expect(parsed!.exact).toBe(false);
    expect(parsed!.isSampled).toBe(true);
    expect(parsed!.marginOfError).toBeCloseTo(6.9, 1);
    expect(parsed!.source).toBe('disk');

    expect(parseSnapshotFile(raw, 17, '100k', 'disk')).toBeNull();
    expect(parseSnapshotFile(raw, 16, '10k', 'disk')).toBeNull();
  });
});
