import type {
  ChipName,
  FplElement,
  FplFixture,
  LiveElementStats,
  PositionId,
} from '@/types/fpl';

export type LiveMatchState = 'yet_to_play' | 'playing' | 'finished';

export interface LivePicksInput {
  startingIds: number[];
  benchIds: number[]; // [reserveGkp, outfield1, outfield2, outfield3]
  captainId: number;
  viceCaptainId: number;
}

export interface LivePlayerBreakdown {
  playerId: number;
  basePts: number;
  provisionalBonus: number;
  livePts: number; // basePts + provisionalBonus
  minutes: number;
  defCon: number;
  defConHit: boolean;
  matchState: LiveMatchState;
  multiplier: number; // 0, 1, 2, or 3
  isCaptain: boolean;
  isViceCaptain: boolean;
  subbedOut: boolean;
  subbedIn: boolean;
}

export interface LiveTeamScoreResult {
  totalLivePts: number;
  provisionalBonusTotal: number;
  autoSubs: Array<{ outId: number; inId: number }>;
  vcPromoted: boolean;
  playersToPlay: number;
  playersPlaying: number;
  playersFinished: number;
  effectiveMultipliers: Record<number, number>;
  breakdownByPlayer: Record<number, LivePlayerBreakdown>;
}

export interface FieldComparisonPlayer {
  playerId: number;
  mySharePct: number;
  eoPct: number;
  netEoPct: number;
  livePts: number;
  netPtsVsField: number;
}

export interface RootingFixtureInsight {
  fixtureId: number;
  homeTeamId: number;
  awayTeamId: number;
  homeScore: number | null;
  awayScore: number | null;
  matchState: LiveMatchState;
  minutes: number;
  kickoffTime: string | null;
  homeAttackNetEoPct: number;
  awayAttackNetEoPct: number;
  homeCsSwingPts: number;
  awayCsSwingPts: number;
  directives: string[];
}

export interface LiveFieldComparisonResult {
  safetyScore: number;
  netVsSafety: number;
  stars: FieldComparisonPlayer[];
  killers: FieldComparisonPlayer[];
  byPlayer: Record<number, FieldComparisonPlayer>;
  rootingFixtures: RootingFixtureInsight[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isFixtureFinished(fx: FplFixture): boolean {
  return Boolean(fx.finished || fx.finished_provisional);
}

function getFixtureMatchState(fx: FplFixture): LiveMatchState {
  if (isFixtureFinished(fx)) return 'finished';
  if (fx.started) return 'playing';
  return 'yet_to_play';
}

/**
 * Computes exact official FPL provisional bonus points (3, 2, 1) with tie-breaking
 * for every started fixture that has not yet awarded official bonus.
 */
export function computeProvisionalBonus(
  liveElements: Record<number, LiveElementStats>,
  fixtures: FplFixture[]
): Record<number, number> {
  const bonusByPlayer: Record<number, number> = {};
  const entries = Object.entries(liveElements).map(([idStr, stats]) => ({
    id: Number(idStr),
    stats,
  }));

  for (const fx of fixtures) {
    if (!fx.started) continue;

    // Collect participants who appeared or recorded BPS in this fixture
    const participants: Array<{ id: number; bps: number; officialBonus: number }> = [];
    for (const { id, stats } of entries) {
      if (!stats.fixtureIds.includes(fx.id)) continue;
      const fxBps = stats.bpsByFixture?.[fx.id] ?? stats.bps;
      const fxOfficialBonus = stats.bonusByFixture?.[fx.id] ?? stats.bonus;
      if (stats.minutes > 0 || fxBps > 0 || fxOfficialBonus > 0) {
        participants.push({
          id,
          bps: fxBps,
          officialBonus: fxOfficialBonus,
        });
      }
    }

    if (participants.length === 0) continue;
    // Official bonus already applied to total_points for this fixture
    if (participants.some((p) => p.officialBonus > 0)) continue;

    participants.sort((a, b) => b.bps - a.bps || a.id - b.id);
    const awards = new Map<number, number>();

    const topBps = participants[0].bps;
    const rank1 = participants.filter((p) => p.bps === topBps);
    for (const p of rank1) awards.set(p.id, 3);

    if (rank1.length === 1) {
      const restAfter1 = participants.slice(1);
      if (restAfter1.length > 0) {
        const secondBps = restAfter1[0].bps;
        const rank2 = restAfter1.filter((p) => p.bps === secondBps);
        for (const p of rank2) awards.set(p.id, 2);

        if (rank2.length === 1) {
          const restAfter2 = restAfter1.slice(1);
          if (restAfter2.length > 0) {
            const thirdBps = restAfter2[0].bps;
            const rank3 = restAfter2.filter((p) => p.bps === thirdBps);
            for (const p of rank3) awards.set(p.id, 1);
          }
        }
      }
    } else if (rank1.length === 2) {
      // 2-way tie for 1st: both get 3, next highest gets 1 (no 2nd place)
      const restAfter1 = participants.slice(2);
      if (restAfter1.length > 0) {
        const thirdBps = restAfter1[0].bps;
        const rank3 = restAfter1.filter((p) => p.bps === thirdBps);
        for (const p of rank3) awards.set(p.id, 1);
      }
    }
    // 3+ way tie for 1st: all tied get 3, no others get bonus

    for (const [id, pts] of awards.entries()) {
      bonusByPlayer[id] = (bonusByPlayer[id] ?? 0) + pts;
    }
  }

  return bonusByPlayer;
}

function getPlayerMatchState(
  teamId: number | undefined,
  fixtures: FplFixture[]
): LiveMatchState {
  if (teamId === undefined) return 'finished';
  const clubFixtures = fixtures.filter(
    (fx) => fx.team_h === teamId || fx.team_a === teamId
  );
  if (clubFixtures.length === 0) return 'finished'; // BGW
  if (clubFixtures.every((fx) => isFixtureFinished(fx))) return 'finished';
  if (clubFixtures.some((fx) => fx.started || isFixtureFinished(fx))) return 'playing';
  return 'yet_to_play';
}

function isValidStartingCounts(counts: Record<PositionId, number>): boolean {
  return counts[1] === 1 && counts[2] >= 3 && counts[3] >= 2 && counts[4] >= 1;
}

/**
 * Simulates live points, provisional bonus, official auto-sub order/formation
 * rules, and vice-captain promotion for a manager's GW squad.
 */
export function computeLiveTeamScore(
  picks: LivePicksInput,
  activeChip: ChipName | null,
  liveElements: Record<number, LiveElementStats>,
  fixtures: FplFixture[],
  elementsById: Map<number, FplElement>,
  provisionalBonusByPlayer: Record<number, number>
): LiveTeamScoreResult {
  const isBB = activeChip === 'bboost';
  const isTC = activeChip === '3xc';
  const capMult = isTC ? 3 : 2;

  const allIds = [...picks.startingIds, ...picks.benchIds];
  const matchStates = new Map<number, LiveMatchState>();
  const posCounts: Record<PositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const id of allIds) {
    const el = elementsById.get(id);
    matchStates.set(id, getPlayerMatchState(el?.team, fixtures));
  }
  for (const id of picks.startingIds) {
    const el = elementsById.get(id);
    if (el) posCounts[el.element_type] += 1;
  }

  const activeStarterSet = new Set<number>(picks.startingIds);
  const subbedOutSet = new Set<number>();
  const subbedInSet = new Set<number>();
  const autoSubs: Array<{ outId: number; inId: number }> = [];

  if (!isBB) {
    const reserveGkpId = picks.benchIds[0];
    const outfieldBench = picks.benchIds.slice(1);
    const usedBench = new Set<number>();

    // 1. GKP auto-sub: only swap with reserve GKP if starter GKP finished on 0 mins
    const startGkpId = picks.startingIds.find(
      (id) => elementsById.get(id)?.element_type === 1
    );
    if (
      startGkpId !== undefined &&
      reserveGkpId !== undefined &&
      matchStates.get(startGkpId) === 'finished' &&
      (liveElements[startGkpId]?.minutes ?? 0) === 0 &&
      (liveElements[reserveGkpId]?.minutes ?? 0) > 0
    ) {
      activeStarterSet.delete(startGkpId);
      activeStarterSet.add(reserveGkpId);
      subbedOutSet.add(startGkpId);
      subbedInSet.add(reserveGkpId);
      usedBench.add(reserveGkpId);
      autoSubs.push({ outId: startGkpId, inId: reserveGkpId });
    }

    // 2. Outfield auto-subs: replace finished 0-min starters in bench order 13 -> 14 -> 15
    // while strictly preserving >= 3 DEF, >= 2 MID, >= 1 FWD.
    const finishedZeroOutfieldStarters = picks.startingIds.filter((id) => {
      const el = elementsById.get(id);
      if (!el || el.element_type === 1) return false;
      return (
        matchStates.get(id) === 'finished' &&
        (liveElements[id]?.minutes ?? 0) === 0
      );
    });

    for (const outId of finishedZeroOutfieldStarters) {
      const outEl = elementsById.get(outId);
      if (!outEl) continue;

      for (const inId of outfieldBench) {
        if (usedBench.has(inId)) continue;
        const inEl = elementsById.get(inId);
        if (!inEl || inEl.element_type === 1) continue;
        if ((liveElements[inId]?.minutes ?? 0) <= 0) continue;

        const nextCounts: Record<PositionId, number> = {
          ...posCounts,
          [outEl.element_type]: posCounts[outEl.element_type] - 1,
          [inEl.element_type]: posCounts[inEl.element_type] + 1,
        };
        if (!isValidStartingCounts(nextCounts)) continue;

        posCounts[1] = nextCounts[1];
        posCounts[2] = nextCounts[2];
        posCounts[3] = nextCounts[3];
        posCounts[4] = nextCounts[4];
        activeStarterSet.delete(outId);
        activeStarterSet.add(inId);
        subbedOutSet.add(outId);
        subbedInSet.add(inId);
        usedBench.add(inId);
        autoSubs.push({ outId, inId });
        break;
      }
    }
  }

  // Captain / Vice-Captain promotion
  const capFinishedZero =
    matchStates.get(picks.captainId) === 'finished' &&
    (liveElements[picks.captainId]?.minutes ?? 0) === 0;
  const vcPlayed = (liveElements[picks.viceCaptainId]?.minutes ?? 0) > 0;
  const vcNotFinishedZero =
    matchStates.get(picks.viceCaptainId) !== 'finished' || vcPlayed;
  const vcPromoted = capFinishedZero && vcNotFinishedZero;
  const effectiveCaptainId = vcPromoted ? picks.viceCaptainId : picks.captainId;

  const effectiveMultipliers: Record<number, number> = {};
  const breakdownByPlayer: Record<number, LivePlayerBreakdown> = {};
  let totalLivePts = 0;
  let provisionalBonusTotal = 0;
  let playersToPlay = 0;
  let playersPlaying = 0;
  let playersFinished = 0;

  for (const id of allIds) {
    const el = elementsById.get(id);
    const stats = liveElements[id];
    const basePts = stats?.total_points ?? 0;
    const provBonus = provisionalBonusByPlayer[id] ?? 0;
    const livePts = basePts + provBonus;
    const minutes = stats?.minutes ?? 0;
    const defCon = stats?.defensive_contribution ?? 0;
    const defConHit =
      el !== undefined &&
      el.element_type !== 1 &&
      defCon >= (el.element_type === 2 ? 10 : 12);
    const state = matchStates.get(id) ?? 'finished';

    const counts = isBB || activeStarterSet.has(id);
    const multiplier = counts ? (id === effectiveCaptainId ? capMult : 1) : 0;

    if (multiplier > 0) {
      effectiveMultipliers[id] = multiplier;
      totalLivePts += livePts * multiplier;
      provisionalBonusTotal += provBonus * multiplier;
      if (state === 'yet_to_play') playersToPlay += 1;
      else if (state === 'playing') playersPlaying += 1;
      else playersFinished += 1;
    }

    breakdownByPlayer[id] = {
      playerId: id,
      basePts,
      provisionalBonus: provBonus,
      livePts,
      minutes,
      defCon,
      defConHit,
      matchState: state,
      multiplier,
      isCaptain: id === picks.captainId,
      isViceCaptain: id === picks.viceCaptainId,
      subbedOut: subbedOutSet.has(id),
      subbedIn: subbedInSet.has(id),
    };
  }

  return {
    totalLivePts,
    provisionalBonusTotal,
    autoSubs,
    vcPromoted,
    playersToPlay,
    playersPlaying,
    playersFinished,
    effectiveMultipliers,
    breakdownByPlayer,
  };
}

/**
 * Compares effective live squad exposure against an Active EO field snapshot
 * to compute pre-hit Safety Score, Stars/Killers, and "Who to Root For" directives.
 */
export function computeLiveFieldComparison(
  effectiveMultipliers: Record<number, number>,
  activeEoByPlayer: Record<number, number>,
  livePtsByPlayer: Record<number, number>,
  fixtures: FplFixture[],
  elementsById: Map<number, FplElement>,
  teamsById?: Map<number, { short_name: string; name: string }>
): LiveFieldComparisonResult {
  const playerIds = new Set<number>([
    ...Object.keys(effectiveMultipliers).map(Number),
    ...Object.keys(activeEoByPlayer).map(Number),
  ]);

  let safetyScore = 0;
  let myTotal = 0;
  const byPlayer: Record<number, FieldComparisonPlayer> = {};
  const list: FieldComparisonPlayer[] = [];

  for (const id of playerIds) {
    const mySharePct = (effectiveMultipliers[id] ?? 0) * 100;
    const eoPct = activeEoByPlayer[id] ?? 0;
    const livePts = livePtsByPlayer[id] ?? 0;
    const netEoPct = mySharePct - eoPct;
    const netPtsVsField = (netEoPct / 100) * livePts;

    safetyScore += (eoPct / 100) * livePts;
    myTotal += (mySharePct / 100) * livePts;

    const entry: FieldComparisonPlayer = {
      playerId: id,
      mySharePct: round1(mySharePct),
      eoPct: round1(eoPct),
      netEoPct: round1(netEoPct),
      livePts,
      netPtsVsField: round2(netPtsVsField),
    };
    byPlayer[id] = entry;
    list.push(entry);
  }

  const stars = list
    .filter((p) => p.netPtsVsField > 0.05)
    .sort((a, b) => b.netPtsVsField - a.netPtsVsField || a.playerId - b.playerId)
    .slice(0, 4);

  const killers = list
    .filter((p) => p.netPtsVsField < -0.05)
    .sort((a, b) => a.netPtsVsField - b.netPtsVsField || a.playerId - b.playerId)
    .slice(0, 4);

  // "Who to Root For" for live & upcoming fixtures
  const rootingFixtures: RootingFixtureInsight[] = [];
  for (const fx of fixtures) {
    const state = getFixtureMatchState(fx);
    if (state === 'finished') continue;

    let homeAttNet = 0;
    let awayAttNet = 0;
    let homeCsSwing = 0;
    let awayCsSwing = 0;
    let biggestThreat: { name: string; netEoPct: number } | null = null;
    let biggestHero: { name: string; netEoPct: number } | null = null;

    for (const id of playerIds) {
      const el = elementsById.get(id);
      if (!el || (el.team !== fx.team_h && el.team !== fx.team_a)) continue;
      const netEoPct = (effectiveMultipliers[id] ?? 0) * 100 - (activeEoByPlayer[id] ?? 0);
      const netFrac = netEoPct / 100;
      const csPts = el.element_type <= 2 ? 4 : el.element_type === 3 ? 1 : 0;
      const isAtt = el.element_type >= 3;

      if (el.team === fx.team_h) {
        if (isAtt) homeAttNet += netEoPct;
        homeCsSwing += netFrac * csPts;
      } else {
        if (isAtt) awayAttNet += netEoPct;
        awayCsSwing += netFrac * csPts;
      }

      if (!biggestThreat || netEoPct < biggestThreat.netEoPct) {
        biggestThreat = { name: el.web_name, netEoPct };
      }
      if (!biggestHero || netEoPct > biggestHero.netEoPct) {
        biggestHero = { name: el.web_name, netEoPct };
      }
    }

    const homeLabel = teamsById?.get(fx.team_h)?.name ?? teamsById?.get(fx.team_h)?.short_name ?? `Team ${fx.team_h}`;
    const awayLabel = teamsById?.get(fx.team_a)?.name ?? teamsById?.get(fx.team_a)?.short_name ?? `Team ${fx.team_a}`;
    const directives: string[] = [];

    if (homeCsSwing >= 1.5) {
      directives.push(`Root for ${homeLabel} CS (+${homeCsSwing.toFixed(1)} pts vs field)`);
    } else if (homeCsSwing <= -1.5) {
      directives.push(`Root against ${homeLabel} CS (${homeCsSwing.toFixed(1)} pts swing)`);
    }
    if (awayCsSwing >= 1.5) {
      directives.push(`Root for ${awayLabel} CS (+${awayCsSwing.toFixed(1)} pts vs field)`);
    } else if (awayCsSwing <= -1.5) {
      directives.push(`Root against ${awayLabel} CS (${awayCsSwing.toFixed(1)} pts swing)`);
    }
    if (biggestThreat && biggestThreat.netEoPct <= -35) {
      directives.push(
        `Root against ${biggestThreat.name} (${Math.round(biggestThreat.netEoPct)}% Net EO)`
      );
    }
    if (biggestHero && biggestHero.netEoPct >= 35) {
      directives.push(
        `Root for ${biggestHero.name} (+${Math.round(biggestHero.netEoPct)}% Net EO)`
      );
    }
    if (directives.length === 0) {
      directives.push('Neutral / Covered');
    }

    rootingFixtures.push({
      fixtureId: fx.id,
      homeTeamId: fx.team_h,
      awayTeamId: fx.team_a,
      homeScore: fx.team_h_score ?? null,
      awayScore: fx.team_a_score ?? null,
      matchState: state,
      minutes: fx.minutes ?? 0,
      kickoffTime: fx.kickoff_time,
      homeAttackNetEoPct: round1(homeAttNet),
      awayAttackNetEoPct: round1(awayAttNet),
      homeCsSwingPts: round2(homeCsSwing),
      awayCsSwingPts: round2(awayCsSwing),
      directives: directives.slice(0, 3),
    });
  }

  return {
    safetyScore: round1(safetyScore),
    netVsSafety: round1(myTotal - safetyScore),
    stars,
    killers,
    byPlayer,
    rootingFixtures,
  };
}
