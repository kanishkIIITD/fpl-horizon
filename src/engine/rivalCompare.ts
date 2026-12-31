import { CHIP_NAMES, HALF_1_END_GW } from '@/engine/constants';
import {
  computeLiveTeamScore,
  type LiveMatchState,
  type LivePicksInput,
} from '@/engine/liveMatchday';
import type {
  ChipName,
  FplElement,
  FplFixture,
  FplPick,
  LiveElementStats,
} from '@/types/fpl';

/**
 * 2026/27 Two-Set chip rule:
 * - Half 1 (GW 1..19): checks chips used in event <= 19
 * - Half 2 (GW 20..38): all 4 chips reset at GW 20; checks event >= 20
 */
export function getRemainingChipsForHalf(
  chipsUsed: Array<{ name: string; event: number }>,
  currentGw: number
): ChipName[] {
  const isHalf1 = currentGw <= HALF_1_END_GW;
  const usedInHalf = new Set<string>();
  for (const c of chipsUsed) {
    if (isHalf1 ? c.event <= HALF_1_END_GW : c.event > HALF_1_END_GW) {
      usedInHalf.add(c.name);
    }
  }
  return CHIP_NAMES.filter((chip) => !usedInHalf.has(chip));
}

function picksToLiveInput(
  picks: FplPick[],
  elementsById: Map<number, FplElement>
): LivePicksInput {
  const sorted = [...picks].sort((a, b) => a.position - b.position);
  const startingIds = sorted
    .filter((p) => p.position <= 11)
    .map((p) => p.element);
  const benchPicks = sorted.filter((p) => p.position > 11);
  const reserveGkp = benchPicks.find(
    (p) => (elementsById.get(p.element)?.element_type ?? p.element_type) === 1
  );
  const outfieldBench = benchPicks.filter(
    (p) => p.element !== reserveGkp?.element
  );
  const benchIds = reserveGkp
    ? [reserveGkp.element, ...outfieldBench.map((p) => p.element)]
    : benchPicks.map((p) => p.element);

  const captainId =
    sorted.find((p) => p.is_captain)?.element ?? startingIds[0] ?? 0;
  const viceCaptainId =
    sorted.find((p) => p.is_vice_captain)?.element ??
    startingIds.find((id) => id !== captainId) ??
    captainId;

  return { startingIds, benchIds, captainId, viceCaptainId };
}

export interface RivalDiffPlayerRow {
  elementId: number;
  myMult: number;
  rivalMult: number;
  netMult: number; // myMult - rivalMult
  livePts: number;
  netPtsSwing: number; // netMult * livePts
  matchState: LiveMatchState;
}

export interface RivalComparisonResult {
  myLivePts: number;
  myLiveNet: number;
  myTransferCost: number;
  rivalLivePts: number;
  rivalLiveNet: number;
  rivalTransferCost: number;
  preGwGap: number; // myPrevTotal - rivalPrevTotal
  liveGap: number; // (myPrevTotal + myLiveNet) - (rivalPrevTotal + rivalLiveNet)
  gwSwing: number; // myLiveNet - rivalLiveNet
  shared: RivalDiffPlayerRow[];
  myDifferentials: RivalDiffPlayerRow[];
  rivalDifferentials: RivalDiffPlayerRow[];
  myPlayersToPlay: number;
  rivalPlayersToPlay: number;
  myPlayersPlaying: number;
  rivalPlayersPlaying: number;
  myCaptainId: number;
  rivalCaptainId: number;
  captaincyCovered: boolean;
  myRemainingChips: ChipName[];
  rivalRemainingChips: ChipName[];
  myActiveChip: ChipName | null;
  rivalActiveChip: ChipName | null;
}

export interface ComputeRivalComparisonInput {
  currentGw: number;
  me: {
    picks: LivePicksInput | FplPick[];
    activeChip: ChipName | null;
    transferCost: number;
    prevTotalPoints: number;
    chipsUsed: Array<{ name: string; event: number }>;
  };
  rival: {
    picks: LivePicksInput | FplPick[];
    activeChip: ChipName | null;
    transferCost: number;
    prevTotalPoints: number;
    chipsUsed: Array<{ name: string; event: number }>;
  };
  liveElements: Record<number, LiveElementStats>;
  gwFixtures: FplFixture[];
  elementsById: Map<number, FplElement>;
  provisionalBonusByPlayer: Record<number, number>;
}

function normalizePicks(
  picks: LivePicksInput | FplPick[],
  elementsById: Map<number, FplElement>
): LivePicksInput {
  if (Array.isArray(picks)) return picksToLiveInput(picks, elementsById);
  return picks;
}

function findEffectiveCaptainId(
  effectiveMultipliers: Record<number, number>,
  fallbackCaptainId: number
): number {
  for (const [idStr, mult] of Object.entries(effectiveMultipliers)) {
    if (mult >= 2) return Number(idStr);
  }
  return fallbackCaptainId;
}

export function computeRivalComparison(
  input: ComputeRivalComparisonInput
): RivalComparisonResult {
  const {
    currentGw,
    me,
    rival,
    liveElements,
    gwFixtures,
    elementsById,
    provisionalBonusByPlayer,
  } = input;

  const myPicks = normalizePicks(me.picks, elementsById);
  const rivalPicks = normalizePicks(rival.picks, elementsById);

  const myLive = computeLiveTeamScore(
    myPicks,
    me.activeChip,
    liveElements,
    gwFixtures,
    elementsById,
    provisionalBonusByPlayer
  );
  const rivalLive = computeLiveTeamScore(
    rivalPicks,
    rival.activeChip,
    liveElements,
    gwFixtures,
    elementsById,
    provisionalBonusByPlayer
  );

  const myLiveNet = myLive.totalLivePts - me.transferCost;
  const rivalLiveNet = rivalLive.totalLivePts - rival.transferCost;
  const preGwGap = me.prevTotalPoints - rival.prevTotalPoints;
  const liveGap = me.prevTotalPoints + myLiveNet - (rival.prevTotalPoints + rivalLiveNet);
  const gwSwing = myLiveNet - rivalLiveNet;

  const mySquadSet = new Set([...myPicks.startingIds, ...myPicks.benchIds]);
  const rivalSquadSet = new Set([
    ...rivalPicks.startingIds,
    ...rivalPicks.benchIds,
  ]);
  const allIds = new Set<number>([...mySquadSet, ...rivalSquadSet]);

  const shared: RivalDiffPlayerRow[] = [];
  const myDifferentials: RivalDiffPlayerRow[] = [];
  const rivalDifferentials: RivalDiffPlayerRow[] = [];

  for (const id of allIds) {
    const myMult = myLive.effectiveMultipliers[id] ?? 0;
    const rivalMult = rivalLive.effectiveMultipliers[id] ?? 0;
    const netMult = myMult - rivalMult;
    const myBr = myLive.breakdownByPlayer[id];
    const rivalBr = rivalLive.breakdownByPlayer[id];
    const livePts =
      myBr?.livePts ??
      rivalBr?.livePts ??
      (liveElements[id]?.total_points ?? 0) + (provisionalBonusByPlayer[id] ?? 0);
    const matchState: LiveMatchState =
      myBr?.matchState ?? rivalBr?.matchState ?? 'finished';

    const row: RivalDiffPlayerRow = {
      elementId: id,
      myMult,
      rivalMult,
      netMult,
      livePts,
      netPtsSwing: netMult * livePts,
      matchState,
    };

    const inMine = mySquadSet.has(id);
    const inRival = rivalSquadSet.has(id);
    if (inMine && inRival) {
      shared.push(row);
    } else if (inMine) {
      myDifferentials.push(row);
    } else {
      rivalDifferentials.push(row);
    }
  }

  shared.sort(
    (a, b) =>
      Math.abs(b.netPtsSwing) - Math.abs(a.netPtsSwing) ||
      Math.abs(b.netMult) - Math.abs(a.netMult) ||
      b.livePts - a.livePts ||
      a.elementId - b.elementId
  );
  myDifferentials.sort(
    (a, b) =>
      Number(b.myMult > 0) - Number(a.myMult > 0) ||
      Math.abs(b.netPtsSwing) - Math.abs(a.netPtsSwing) ||
      b.livePts - a.livePts ||
      a.elementId - b.elementId
  );
  rivalDifferentials.sort(
    (a, b) =>
      Number(b.rivalMult > 0) - Number(a.rivalMult > 0) ||
      Math.abs(b.netPtsSwing) - Math.abs(a.netPtsSwing) ||
      b.livePts - a.livePts ||
      a.elementId - b.elementId
  );

  const myCaptainId = findEffectiveCaptainId(
    myLive.effectiveMultipliers,
    myPicks.captainId
  );
  const rivalCaptainId = findEffectiveCaptainId(
    rivalLive.effectiveMultipliers,
    rivalPicks.captainId
  );
  const myCapMult = myLive.effectiveMultipliers[myCaptainId] ?? 0;
  const rivalCapMult = rivalLive.effectiveMultipliers[rivalCaptainId] ?? 0;
  const captaincyCovered =
    myCaptainId === rivalCaptainId && myCapMult === rivalCapMult;

  return {
    myLivePts: myLive.totalLivePts,
    myLiveNet,
    myTransferCost: me.transferCost,
    rivalLivePts: rivalLive.totalLivePts,
    rivalLiveNet,
    rivalTransferCost: rival.transferCost,
    preGwGap,
    liveGap,
    gwSwing,
    shared,
    myDifferentials,
    rivalDifferentials,
    myPlayersToPlay: myLive.playersToPlay,
    rivalPlayersToPlay: rivalLive.playersToPlay,
    myPlayersPlaying: myLive.playersPlaying,
    rivalPlayersPlaying: rivalLive.playersPlaying,
    myCaptainId,
    rivalCaptainId,
    captaincyCovered,
    myRemainingChips: getRemainingChipsForHalf(me.chipsUsed, currentGw),
    rivalRemainingChips: getRemainingChipsForHalf(rival.chipsUsed, currentGw),
    myActiveChip: me.activeChip,
    rivalActiveChip: rival.activeChip,
  };
}
