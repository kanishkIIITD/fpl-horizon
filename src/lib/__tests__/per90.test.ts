import { describe, expect, it } from 'vitest';
import {
  comparePer90Desc,
  formatNetTransfers,
  getStatusMeta,
  isPer90Qualified,
  MIN_PER90_RECENT_MINS,
  MIN_PER90_SAMPLE_MINS,
} from '@/lib/fplVisuals';

describe('per-90 sample qualification', () => {
  it('exposes expected thresholds matching signal defaults', () => {
    expect(MIN_PER90_SAMPLE_MINS).toBe(270);
    expect(MIN_PER90_RECENT_MINS).toBe(180);
  });

  it('ranks a 900-minute starter ahead of a 1-minute / 2-DefCon cameo (180.0/90)', () => {
    const cameo = { minutes: 1, defcon90: 180.0 };
    const starter = { minutes: 900, defcon90: 9.5 };

    expect(isPer90Qualified(cameo)).toBe(false);
    expect(isPer90Qualified(starter)).toBe(true);

    const sorted = [cameo, starter].sort((a, b) =>
      comparePer90Desc(a, b, a.defcon90, b.defcon90)
    );
    expect(sorted[0]).toBe(starter);
    expect(sorted[1]).toBe(cameo);
  });

  it('qualifies players with >= 180 recent 6-GW minutes even if season minutes < 270', () => {
    const returningStarter = {
      minutes: 210,
      recentForm: {
        gwsIncluded: 3,
        ewmMins: 70,
        ewmStartsRate: 1,
        recentMinutes: 210,
        xg90: 0.2,
        xa90: 0.1,
        defcon90: 11.2,
        saves90: 0,
        bps90: 18,
      },
    };
    const lowRecent = {
      minutes: 150,
      recentForm: {
        gwsIncluded: 3,
        ewmMins: 20,
        ewmStartsRate: 0.3,
        recentMinutes: 60,
        xg90: 0.5,
        xa90: 0.2,
        defcon90: 25.0,
        saves90: 0,
        bps90: 30,
      },
    };

    expect(isPer90Qualified(returningStarter)).toBe(true);
    expect(isPer90Qualified(lowRecent)).toBe(false);
    expect(
      comparePer90Desc(
        lowRecent,
        returningStarter,
        lowRecent.recentForm.defcon90,
        returningStarter.recentForm.defcon90
      )
    ).toBeGreaterThan(0);
  });

  it('sorts two qualified players strictly by rate descending, then minutes', () => {
    const a = { minutes: 900, rate: 10.2 };
    const b = { minutes: 1200, rate: 11.4 };
    const c = { minutes: 1500, rate: 11.4 };

    const sorted = [a, b, c].sort((x, y) => comparePer90Desc(x, y, x.rate, y.rate));
    expect(sorted).toEqual([c, b, a]);
  });
});

describe('formatNetTransfers', () => {
  it('formats zero, small negatives, small positives, and thousands without -0k', () => {
    expect(formatNetTransfers(0)).toEqual({ text: '0', tone: 'neutral' });
    expect(formatNetTransfers(-103)).toEqual({ text: '-103', tone: 'negative' });
    expect(formatNetTransfers(420)).toEqual({ text: '+420', tone: 'positive' });
    expect(formatNetTransfers(-1400)).toEqual({ text: '-1k', tone: 'negative' });
    expect(formatNetTransfers(12500)).toEqual({ text: '+13k', tone: 'positive' });
    expect(formatNetTransfers(-3).text).not.toBe('-0k');
  });
});

describe('getStatusMeta', () => {
  it('distinguishes ineligible (n) from unavailable (u)', () => {
    const ineligible = getStatusMeta('n');
    const unavailable = getStatusMeta('u');
    expect(ineligible?.label).toBe('Ineligible');
    expect(unavailable?.label).toBe('Unavailable');
    expect(ineligible?.badgeClass).not.toBe(unavailable?.badgeClass);
  });
});
