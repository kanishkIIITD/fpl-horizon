export type PositionId = 1 | 2 | 3 | 4;

export type PositionShort = 'GKP' | 'DEF' | 'MID' | 'FWD';

export type PlayerStatus = 'a' | 'd' | 'i' | 's' | 'u' | 'n';

export type ChipName = 'wildcard' | 'freehit' | 'bboost' | '3xc';

export type ChipHalf = 1 | 2;

export interface FplElement {
  id: number;
  code: number;
  web_name: string;
  first_name: string;
  second_name: string;
  team: number;
  team_code: number;
  element_type: PositionId;
  now_cost: number; // Integer tenths of £1m
  cost_change_start: number; // Integer tenths
  cost_change_event: number; // Integer tenths
  total_points: number;
  event_points: number;
  points_per_game: string;
  form: string;
  ep_next: string | null;
  ep_this: string | null;
  selected_by_percent: string;
  expected_goals: string;
  expected_assists: string;
  expected_goal_involvements: string;
  expected_goals_conceded: string;
  minutes: number;
  starts: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  status: PlayerStatus;
  news: string;
  news_added: string | null;
  chance_of_playing_next_round: number | null;
  chance_of_playing_this_round: number | null;
  transfers_in_event?: number;
  transfers_out_event?: number;
  can_select: boolean;
  can_transact: boolean;
  removed: boolean;
  // V2 expanded live FPL stats (optional for V1 fixture compatibility)
  expected_goals_per_90?: number;
  expected_assists_per_90?: number;
  expected_goal_involvements_per_90?: number;
  expected_goals_conceded_per_90?: number;
  bps?: number;
  defensive_contribution?: number;
  defensive_contribution_per_90?: number;
  clearances_blocks_interceptions?: number;
  tackles?: number;
  recoveries?: number;
  penalties_order?: number | null;
  corners_and_indirect_freekicks_order?: number | null;
  direct_freekicks_order?: number | null;
  starts_per_90?: number;
  clean_sheets_per_90?: number;
  saves_per_90?: number;
  goals_conceded_per_90?: number;
  yellow_cards?: number;
  red_cards?: number;
  recentForm?: RecentPlayerForm;
  transfers_in?: number;
  transfers_out?: number;
}

export interface RecentPlayerForm {
  gwsIncluded: number; // Number of recent club fixtures observed (up to 6)
  ewmMins: number; // Exponentially weighted avg minutes per club fixture (0..90)
  ewmStartsRate: number; // Exponentially weighted start probability (0..1)
  ewmPlayRate?: number; // Exponentially weighted probability of appearing (mins > 0) per club fixture (0..1)
  ewmMinsWhenPlayed?: number; // Exponentially weighted minutes per appearance given mins > 0 (0..90)
  recentMinutes: number; // Total minutes across the recent window
  xg90: number;
  xa90: number;
  defcon90: number;
  saves90: number;
  bps90: number;
}

export interface FplTeam {
  id: number;
  code: number;
  name: string;
  short_name: string;
  strength: number | null;
  strength_overall_home: number;
  strength_overall_away: number;
  position: number;
  strength_attack_home?: number;
  strength_attack_away?: number;
  strength_defence_home?: number;
  strength_defence_away?: number;
}

export interface FplEvent {
  id: number;
  name: string;
  deadline_time: string;
  deadline_time_epoch: number;
  finished: boolean;
  data_checked: boolean;
  is_previous: boolean;
  is_current: boolean;
  is_next: boolean;
  average_entry_score: number;
  highest_score: number | null;
}

export interface FplElementType {
  id: PositionId;
  plural_name: string;
  plural_name_short: PositionShort;
  singular_name: string;
  singular_name_short: PositionShort;
  squad_select: number;
  squad_min_play: number;
  squad_max_play: number;
}

export interface FplBootstrapPayload {
  elements: FplElement[];
  teams: FplTeam[];
  events: FplEvent[];
  element_types: FplElementType[];
  currentGw: number;
  nextGw: number;
  fetchedAt: number;
  total_players?: number;
  totalPlayers?: number;
}

export interface FplFixture {
  id: number;
  event: number | null;
  team_h: number;
  team_a: number;
  team_h_difficulty: number;
  team_a_difficulty: number;
  kickoff_time: string | null;
  finished: boolean;
  started?: boolean;
  finished_provisional?: boolean;
  team_h_score?: number | null;
  team_a_score?: number | null;
  minutes?: number;
}

export interface LiveElementStats {
  minutes: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  goals_conceded: number;
  saves: number;
  bonus: number;
  bps: number;
  defensive_contribution: number;
  yellow_cards: number;
  red_cards: number;
  own_goals: number;
  penalties_saved: number;
  penalties_missed: number;
  total_points: number;
  expected_goals: string;
  expected_assists: string;
  expected_goals_conceded: string;
  fixtureIds: number[];
  bonusByFixture?: Record<number, number>;
  bpsByFixture?: Record<number, number>;
}

export interface LiveGwPayload {
  gw: number;
  updatedAt: number;
  elements: Record<number, LiveElementStats>;
}

export interface FixtureMarketOdds {
  fixtureId: number;
  gw: number;
  homeLambda: number;
  awayLambda: number;
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  fairHomeProb: number;
  fairDrawProb: number;
  fairAwayProb: number;
  fairOver25Prob: number;
  bookmakerCount: number;
  source: string; // e.g. 'the-odds-api' | 'football-data'
  updatedAt: number;
}

export interface FplFixturesPayload {
  fixtures: FplFixture[];
  oddsByFixtureId?: Record<number, FixtureMarketOdds>;
  fetchedAt: number;
}

export interface ClassicLeagueSummary {
  id: number;
  name: string;
  leagueType: 'x' | 's' | string;
  entryRank: number;
  entryLastRank: number;
  rankCount?: number | null;
}

export interface ClassicLeagueStandingRow {
  entry: number;
  entryName: string;
  playerName: string;
  rank: number;
  lastRank: number;
  eventTotal: number;
  total: number;
}

export interface ClassicLeagueStandingsPayload {
  league: { id: number; name: string };
  page: number;
  hasNext: boolean;
  standings: ClassicLeagueStandingRow[];
}

export interface RivalSnapshotPayload {
  entryId: number;
  gw: number;
  picks: FplPick[];
  activeChip: ChipName | null;
  eventTransfersCost: number;
  prevTotalPoints: number;
  chipsUsed: Array<{ name: string; event: number }>;
}

export interface ReviewGwBundle {
  gw: number;
  picks: FplPick[];
  activeChip: ChipName | null;
  live: Record<number, LiveElementStats>;
  entryHistory: FplHistoryCurrentRow;
}

export interface ReviewApiPayload {
  entryId: number;
  bundles: ReviewGwBundle[];
  failedGws: number[];
  history?: FplEntryHistory;
  transfers?: FplTransferRecord[];
}

export interface FplEntryInfo {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  summary_overall_points: number;
  summary_overall_rank: number | null;
  last_deadline_bank: number;
  last_deadline_value: number;
  last_deadline_total_transfers: number;
  current_event: number | null;
  started_event: number;
  leagues?: {
    classic?: Array<{
      id: number;
      name: string;
      league_type?: string;
      entry_rank?: number;
      entry_last_rank?: number;
      rank_count?: number | null;
    }>;
  };
}

export interface FplHistoryCurrentRow {
  event: number;
  points: number;
  total_points: number;
  rank: number | null;
  overall_rank: number | null;
  bank: number;
  value: number;
  event_transfers: number;
  event_transfers_cost: number;
  points_on_bench: number;
}

export interface UsedChipRecord {
  name: ChipName;
  event: number;
  time: string;
}

export interface FplEntryHistory {
  current: FplHistoryCurrentRow[];
  chips: UsedChipRecord[];
}

export interface FplTransferRecord {
  element_in: number;
  element_in_cost: number;
  element_out: number;
  element_out_cost: number;
  entry: number;
  event: number;
  time: string;
}

export interface FplPick {
  element: number;
  position: number; // 1..11 starters, 12 reserve GKP, 13..15 bench outfielders
  multiplier: number;
  is_captain: boolean;
  is_vice_captain: boolean;
  element_type: PositionId;
}

export interface FplPicksResponse {
  active_chip: ChipName | null;
  entry_history: FplHistoryCurrentRow;
  picks: FplPick[];
}

export interface ReconstructedPlayerPrice {
  playerId: number;
  purchasePriceTenths: number;
  currentPriceTenths: number;
  sellingPriceTenths: number;
  priceEstimated: boolean;
}

export interface BaselineState {
  entryId: number;
  teamName: string;
  managerName: string;
  overallPoints: number;
  overallRank: number | null;
  currentGw: number;
  nextGw: number;
  startedEvent: number;
  bankTenths: number;
  squadValueTenths: number;
  freeTransfers: number;
  startingIds: number[]; // 11 player IDs
  benchIds: number[]; // 4 player IDs: [reserveGkp, outfield1, outfield2, outfield3]
  captainId: number;
  viceCaptainId: number;
  pricesByPlayerId: Record<number, ReconstructedPlayerPrice>;
  usedChips: UsedChipRecord[];
  activeChipInCurrentGw: ChipName | null;
  classicLeagues?: ClassicLeagueSummary[];
  liveSelfSnapshot?: RivalSnapshotPayload;
  isDemo?: boolean;
  fetchedAt: number;
}

export type HydratedManagerPayload = BaselineState;

export interface ManualOverrides {
  bankTenths?: number;
  freeTransfers?: number;
  sellingPriceByPlayerId: Record<number, number>;
  futurePriceDeltasByPlayerId: Record<number, number>;
}

export interface PlannedTransfer {
  id: string;
  outPlayerId: number;
  inPlayerId: number;
}

export interface LineupSwap {
  id: string;
  starterId: number;
  benchId: number;
}

export interface GameweekMutations {
  transfers: PlannedTransfer[];
  swaps?: LineupSwap[];
  benchOutfieldOrder?: number[]; // 3 outfield bench IDs
  captainId?: number | null;
  viceCaptainId?: number | null;
  chip?: ChipName | null;
}

export type PlanConflictReason =
  | 'out_not_owned'
  | 'in_already_owned'
  | 'invalid_player'
  | 'position_mismatch';

export interface PlanConflict {
  transferId: string;
  gw: number;
  outPlayerId: number;
  inPlayerId: number;
  reason: PlanConflictReason;
  message: string;
}

export type ValidationErrorCode =
  | 'negative_bank'
  | 'club_limit'
  | 'invalid_formation'
  | 'transfer_cap'
  | 'invalid_chip'
  | 'invalid_squad_size'
  | 'invalid_captain';

export interface ValidationError {
  code: ValidationErrorCode;
  message: string;
  teamId?: number;
  chip?: ChipName;
}

export type ChipAvailabilityStatus =
  | 'available'
  | 'active'
  | 'used_history'
  | 'used_plan'
  | 'consecutive_freehit'
  | 'not_started'
  | 'expired';

export interface ChipAvailability {
  chip: ChipName;
  available: boolean;
  status: ChipAvailabilityStatus;
  usedEvent?: number;
  half: ChipHalf;
  label: string;
}

export interface ResolvedTransferDetail {
  id: string;
  outPlayerId: number;
  inPlayerId: number;
  outSellingPriceTenths: number;
  inPriceTenths: number;
  bankAfterTenths: number;
}

export interface ResolvedSquadPlayer {
  playerId: number;
  isStarter: boolean;
  benchIndex: number | null; // 0 = reserve GKP, 1..3 = outfielders
  isCaptain: boolean;
  isViceCaptain: boolean;
  purchasePriceTenths: number;
  currentPriceTenths: number;
  sellingPriceTenths: number;
  priceEstimated: boolean;
  priceOverridden: boolean;
  projectedPoints: number;
}

export interface ResolvedGameweek {
  gw: number;
  startingIds: number[];
  benchIds: number[];
  squadIds: number[];
  players: Record<number, ResolvedSquadPlayer>;
  captainId: number;
  viceCaptainId: number;
  bankTenths: number;
  squadValueTenths: number; // Sum of current prices of all 15 players
  sellingSquadValueTenths: number; // Sum of selling prices of all 15 players
  freeTransfers: number;
  freeTransfersNextGw: number;
  transfersUsed: number;
  appliedTransfers: ResolvedTransferDetail[];
  hitPoints: number; // Positive integer (0, 4, 8, ...); displayed as -4, -8
  activeChip: ChipName | null;
  isFreeHitActive: boolean;
  revertedFromFreeHit: boolean;
  chipAvailability: Record<ChipName, ChipAvailability>;
  projectedPointsRaw: number; // Before hit deduction
  projectedPointsNet: number; // After hit deduction
  validationErrors: ValidationError[];
  conflicts: PlanConflict[];
}

export interface SavedPlan {
  id: string;
  name: string;
  entryId: number;
  isDemo: boolean;
  createdAt: number;
  updatedAt: number;
  horizonLength: 5 | 8;
  baseline: BaselineState;
  overrides: ManualOverrides;
  mutationsByGw: Record<number, GameweekMutations>;
  watchlistIds: number[];
}

export interface RecentTeamEntry {
  id: number;
  name: string;
  managerName: string;
  lastLoadedAt: number;
}

export interface PlayerFixturePill {
  fixtureId: number;
  gw: number;
  opponentId: number;
  opponentShort: string;
  isHome: boolean;
  difficulty: number;
  kickoffTime: string | null;
}

// ============================================================
// V2 Analytics, Projections, Template/EO & HiGHS Optimizer Types
// ============================================================

export interface ClubMatchProjection {
  fixtureId: number;
  gw: number;
  teamId: number;
  opponentId: number;
  opponentShort: string;
  isHome: boolean;
  difficulty: number;
  projectedGoalsFor: number;
  projectedGoalsAgainst: number;
  cleanSheetProb: number; // 0.03 .. 0.72
  attackFdr: number; // 1 .. 5
  defenseFdr: number; // 1 .. 5
  oddsBlended?: boolean;
}

export interface ProjectionBreakdown {
  playerId: number;
  gw: number;
  fixtureCount: number;
  opponentsLabel: string;
  xMins: number;
  appearancePts: number;
  attackPts: number;
  cleanSheetPts: number;
  goalsConcededPenalty: number;
  savePts: number;
  defConPts: number;
  bonusPts: number;
  cardPenalty: number; // Non-positive expected yellow/red card deduction
  totalXPts: number;
  xgShareMult?: number; // Effective attacking share multiplier (defaults to 1)
  promotedPenaltyTaker?: boolean; // True when backup inherits penalty duty
}

export type TemplateTier = 'overall' | '1k' | '10k' | '100k';

export interface TemplatePlayerStat {
  playerId: number;
  ownershipPct: number;
  captainPct: number;
  effectiveOwnershipPct: number;
}

export interface TemplateSnapshot {
  tier: TemplateTier;
  gw: number;
  sampleSize: number;
  attempted: number;
  succeeded: number;
  rateLimited: number;
  isSampled: boolean;
  exact?: boolean;
  marginOfError?: number;
  source?: 'memory' | 'snapshot' | 'disk' | 'live' | 'bootstrap';
  computedAt: number;
  players: Record<number, TemplatePlayerStat>;
}

export type RiskMode = 'shield' | 'balanced' | 'chase';

export type OptimizerMode =
  | 'lineup'
  | 'suggest_transfers'
  | 'free_hit'
  | 'wildcard'
  | 'multi_gw_path'
  | 'chip_advisor';

export interface OptimizerConstraints {
  lockedPlayerIds: number[];
  excludedPlayerIds: number[];
  minutesOverrides: Record<number, number>;
  riskMode: RiskMode;
  ftRollValue: number;
  horizonDecay: number;
  benchWeights: [number, number, number, number];
  playingBenchCover?: boolean;
  targetGw?: number;
  allGws?: boolean;
}

export interface OptimizerMove {
  outPlayerId: number;
  inPlayerId: number;
  outPriceTenths: number;
  inPriceTenths: number;
}

export interface OptimizerGwPlan {
  gw: number;
  startingIds: number[];
  benchIds: number[];
  captainId: number;
  viceCaptainId: number;
  moves: OptimizerMove[];
  bankAfterTenths: number;
  freeTransfersBefore: number;
  freeTransfersAfter: number;
  hitPoints: number;
  activeChip: ChipName | null;
  projectedPointsRaw: number;
  projectedPointsNet: number;
}

export interface OptimizerCandidateOption {
  id: string;
  label: string;
  description: string;
  gwPlans: OptimizerGwPlan[];
  totalMoves: number;
  totalHits: number;
  netXPts: number;
  baselineXPts: number;
  gainXPts: number;
  objectiveNote?: string;
  remainingBankTenths: number;
  status: string;
  solveTimeMs: number;
  poolSize: number;
}

export interface ChipAdvisorEntry {
  chip: ChipName;
  gw: number;
  available: boolean;
  baselineXPts: number;
  chipXPts: number;
  gainXPts: number;
  reason: string;
}

export interface OptimizerRequest {
  mode: OptimizerMode;
  elements: FplElement[];
  teams: FplTeam[];
  fixtures: FplFixture[];
  oddsByFixtureId?: Record<number, FixtureMarketOdds>;
  baseline: BaselineState;
  overrides: ManualOverrides;
  mutationsByGw: Record<number, GameweekMutations | undefined>;
  horizonLength: 5 | 8;
  constraints: OptimizerConstraints;
  eoByPlayerId?: Record<number, number>;
}

export interface OptimizerResponse {
  mode: OptimizerMode;
  status: string;
  solveTimeMs: number;
  poolSize: number;
  options: OptimizerCandidateOption[];
  chipAdvisor?: ChipAdvisorEntry[];
  error?: string;
}
