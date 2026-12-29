import { describe, expect, it } from 'vitest';
import {
  buildDixonColesMatrix,
  devigPower,
  invertOddsToDixonColes,
  resolveTeamId,
} from '@/engine/odds';
import type { FplTeam } from '@/types/fpl';

const PL_2627_TEAMS: FplTeam[] = [
  { id: 1, code: 3, name: 'Arsenal', short_name: 'ARS', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 1 },
  { id: 2, code: 7, name: 'Aston Villa', short_name: 'AVL', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 2 },
  { id: 3, code: 91, name: 'Bournemouth', short_name: 'BOU', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 3 },
  { id: 4, code: 94, name: 'Brentford', short_name: 'BRE', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 4 },
  { id: 5, code: 36, name: 'Brighton', short_name: 'BHA', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 5 },
  { id: 6, code: 8, name: 'Chelsea', short_name: 'CHE', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 6 },
  { id: 7, code: 9, name: 'Coventry City', short_name: 'COV', strength: null, strength_overall_home: 2, strength_overall_away: 2, position: 7 },
  { id: 8, code: 31, name: 'Crystal Palace', short_name: 'CRY', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 8 },
  { id: 9, code: 11, name: 'Everton', short_name: 'EVE', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 9 },
  { id: 10, code: 54, name: 'Fulham', short_name: 'FUL', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 10 },
  { id: 11, code: 88, name: 'Hull City', short_name: 'HUL', strength: null, strength_overall_home: 2, strength_overall_away: 2, position: 11 },
  { id: 12, code: 40, name: 'Ipswich Town', short_name: 'IPS', strength: null, strength_overall_home: 2, strength_overall_away: 2, position: 12 },
  { id: 13, code: 2, name: 'Leeds', short_name: 'LEE', strength: null, strength_overall_home: 2, strength_overall_away: 2, position: 13 },
  { id: 14, code: 14, name: 'Liverpool', short_name: 'LIV', strength: null, strength_overall_home: 5, strength_overall_away: 5, position: 14 },
  { id: 15, code: 43, name: 'Man City', short_name: 'MCI', strength: null, strength_overall_home: 5, strength_overall_away: 5, position: 15 },
  { id: 16, code: 1, name: 'Man Utd', short_name: 'MUN', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 16 },
  { id: 17, code: 4, name: 'Newcastle', short_name: 'NEW', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 17 },
  { id: 18, code: 17, name: "Nott'm Forest", short_name: 'NFO', strength: null, strength_overall_home: 3, strength_overall_away: 3, position: 18 },
  { id: 19, code: 6, name: 'Spurs', short_name: 'TOT', strength: null, strength_overall_home: 4, strength_overall_away: 4, position: 19 },
  { id: 20, code: 56, name: 'Sunderland', short_name: 'SUN', strength: null, strength_overall_home: 2, strength_overall_away: 2, position: 20 },
];

describe('devigPower', () => {
  it('removes overround accurately and applies less vig to heavy favorites than multiplicative scaling', () => {
    const odds = [1.2, 6.75, 14.0]; // heavy favorite + longshot
    const power = devigPower(odds);
    expect(power.reduce((s, p) => s + p, 0)).toBeCloseTo(1.0, 6);

    const raw = odds.map((o) => 1 / o);
    const rawSum = raw.reduce((s, p) => s + p, 0);
    const mult = raw.map((p) => p / rawSum);

    // Power method assigns higher fair prob to the heavy favorite and lower to the longshot
    expect(power[0]).toBeGreaterThan(mult[0]);
    expect(power[2]).toBeLessThan(mult[2]);

    // 2-way totals market
    const twoWay = devigPower([1.8, 2.1]);
    expect(twoWay.reduce((s, p) => s + p, 0)).toBeCloseTo(1.0, 6);
  });
});

describe('invertOddsToDixonColes', () => {
  const cases = [
    { name: 'balanced', tol: 0.01, input: { homeOdds: 2.45, drawOdds: 3.35, awayOdds: 3.05, over25Odds: 1.95, under25Odds: 1.9 } },
    { name: 'heavy favorite', tol: 0.015, input: { homeOdds: 1.19, drawOdds: 7.0, awayOdds: 15.0, over25Odds: 1.55, under25Odds: 2.45 } },
    { name: 'high total', tol: 0.01, input: { homeOdds: 1.8, drawOdds: 4.1, awayOdds: 4.0, over25Odds: 1.45, under25Odds: 2.75 } },
  ];

  for (const c of cases) {
    it(`recovers implied probabilities (< ${c.tol} error) for ${c.name} match`, () => {
      const inv = invertOddsToDixonColes(c.input);
      const m = buildDixonColesMatrix(inv.homeLambda, inv.awayLambda);

      expect(inv.homeLambda).toBeGreaterThanOrEqual(0.25);
      expect(inv.homeLambda).toBeLessThanOrEqual(4.2);
      expect(inv.awayLambda).toBeGreaterThanOrEqual(0.25);
      expect(inv.awayLambda).toBeLessThanOrEqual(4.2);
      expect(inv.homeCleanSheetProb).toBeGreaterThanOrEqual(0.03);
      expect(inv.homeCleanSheetProb).toBeLessThanOrEqual(0.75);
      expect(inv.awayCleanSheetProb).toBeGreaterThanOrEqual(0.03);
      expect(inv.awayCleanSheetProb).toBeLessThanOrEqual(0.75);

      expect(Math.abs(m.homeWin - inv.fairHomeProb)).toBeLessThan(0.01);
      expect(Math.abs(m.draw - inv.fairDrawProb)).toBeLessThan(c.tol);
      expect(Math.abs(m.awayWin - inv.fairAwayProb)).toBeLessThan(c.tol);
      expect(Math.abs(m.over25 - inv.fairOver25Prob)).toBeLessThan(0.01);
    });
  }

  it('converges cleanly when Over/Under 2.5 odds are omitted', () => {
    const inv = invertOddsToDixonColes({ homeOdds: 1.9, drawOdds: 3.6, awayOdds: 4.1 });
    const m = buildDixonColesMatrix(inv.homeLambda, inv.awayLambda);
    expect(Math.abs(m.homeWin - inv.fairHomeProb)).toBeLessThan(0.02);
    expect(Math.abs(m.awayWin - inv.fairAwayProb)).toBeLessThan(0.02);
    expect(inv.homeLambda + inv.awayLambda).toBeGreaterThan(2.0);
    expect(inv.homeLambda + inv.awayLambda).toBeLessThan(3.6);
  });
});

describe('resolveTeamId', () => {
  it('maps all 20 2026/27 PL clubs across FPL, The Odds API, and football-data.co.uk aliases', () => {
    const checks: Array<[string, number]> = [
      ['Arsenal', 1],
      ['Aston Villa', 2],
      ['AFC Bournemouth', 3],
      ['Bournemouth', 3],
      ['Brentford', 4],
      ['Brighton and Hove Albion', 5],
      ['Brighton', 5],
      ['Chelsea', 6],
      ['Coventry', 7],
      ['Coventry City', 7],
      ['Crystal Palace', 8],
      ['Everton', 9],
      ['Fulham', 10],
      ['Hull', 11],
      ['Hull City', 11],
      ['Ipswich', 12],
      ['Ipswich Town', 12],
      ['Leeds United', 13],
      ['Leeds', 13],
      ['Liverpool', 14],
      ['Manchester City', 15],
      ['Man City', 15],
      ['Manchester United', 16],
      ['Man United', 16],
      ['Man Utd', 16],
      ['Newcastle United', 17],
      ['Newcastle', 17],
      ['Nottingham Forest', 18],
      ["Nott'm Forest", 18],
      ['Tottenham Hotspur', 19],
      ['Tottenham', 19],
      ['Spurs', 19],
      ['Sunderland', 20],
    ];

    for (const [alias, expectedId] of checks) {
      expect(resolveTeamId(alias, PL_2627_TEAMS), `alias "${alias}"`).toBe(expectedId);
    }
    expect(resolveTeamId('Real Madrid', PL_2627_TEAMS)).toBeNull();
  });
});
