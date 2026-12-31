import fs from 'node:fs/promises';
import path from 'node:path';

const FPL_SNAPSHOT_DIR = path.join(process.cwd(), 'data', 'fpl');

export function slimBootstrapPayload(raw) {
  const events = (raw.events ?? []).map((e) => ({
    id: Number(e.id),
    name: String(e.name ?? ''),
    deadline_time: String(e.deadline_time ?? ''),
    deadline_time_epoch: Number(e.deadline_time_epoch ?? 0),
    finished: Boolean(e.finished),
    data_checked: Boolean(e.data_checked),
    is_previous: Boolean(e.is_previous),
    is_current: Boolean(e.is_current),
    is_next: Boolean(e.is_next),
    average_entry_score: Number(e.average_entry_score ?? 0),
    highest_score:
      e.highest_score === null || e.highest_score === undefined
        ? null
        : Number(e.highest_score),
  }));

  const currentEvent =
    events.find((e) => e.is_current) ??
    [...events].reverse().find((e) => e.finished) ??
    events[0];
  const currentGw = currentEvent?.id ?? 1;
  const nextEvent =
    events.find((e) => e.is_next) ??
    events.find((e) => e.id === currentGw + 1) ??
    events[events.length - 1];
  const nextGw = Math.min(38, nextEvent?.id ?? Math.min(38, currentGw + 1));

  const teams = (raw.teams ?? []).map((t) => ({
    id: Number(t.id),
    code: Number(t.code ?? 0),
    name: String(t.name ?? ''),
    short_name: String(t.short_name ?? ''),
    strength:
      t.strength === null || t.strength === undefined ? null : Number(t.strength),
    strength_overall_home: Number(t.strength_overall_home ?? 0),
    strength_overall_away: Number(t.strength_overall_away ?? 0),
    strength_attack_home: Number(t.strength_attack_home ?? 0),
    strength_attack_away: Number(t.strength_attack_away ?? 0),
    strength_defence_home: Number(t.strength_defence_home ?? 0),
    strength_defence_away: Number(t.strength_defence_away ?? 0),
    position: Number(t.position ?? 0),
  }));

  const element_types = (raw.element_types ?? []).map((et) => ({
    id: Number(et.id),
    plural_name: String(et.plural_name ?? ''),
    plural_name_short: String(et.plural_name_short ?? 'MID'),
    singular_name: String(et.singular_name ?? ''),
    singular_name_short: String(et.singular_name_short ?? 'MID'),
    squad_select: Number(et.squad_select ?? 0),
    squad_min_play: Number(et.squad_min_play ?? 0),
    squad_max_play: Number(et.squad_max_play ?? 0),
  }));

  const elements = (raw.elements ?? []).map((el) => ({
    id: Number(el.id),
    code: Number(el.code ?? 0),
    web_name: String(el.web_name ?? ''),
    first_name: String(el.first_name ?? ''),
    second_name: String(el.second_name ?? ''),
    team: Number(el.team),
    team_code: Number(el.team_code ?? 0),
    element_type: Number(el.element_type),
    now_cost: Number(el.now_cost ?? 0),
    cost_change_start: Number(el.cost_change_start ?? 0),
    cost_change_event: Number(el.cost_change_event ?? 0),
    total_points: Number(el.total_points ?? 0),
    event_points: Number(el.event_points ?? 0),
    points_per_game: String(el.points_per_game ?? '0.0'),
    form: String(el.form ?? '0.0'),
    ep_next: el.ep_next === null || el.ep_next === undefined ? null : String(el.ep_next),
    ep_this: el.ep_this === null || el.ep_this === undefined ? null : String(el.ep_this),
    selected_by_percent: String(el.selected_by_percent ?? '0.0'),
    expected_goals: String(el.expected_goals ?? '0.00'),
    expected_assists: String(el.expected_assists ?? '0.00'),
    expected_goal_involvements: String(el.expected_goal_involvements ?? '0.00'),
    expected_goals_conceded: String(el.expected_goals_conceded ?? '0.00'),
    minutes: Number(el.minutes ?? 0),
    starts: Number(el.starts ?? 0),
    goals_scored: Number(el.goals_scored ?? 0),
    assists: Number(el.assists ?? 0),
    clean_sheets: Number(el.clean_sheets ?? 0),
    status: String(el.status ?? 'a'),
    news: String(el.news ?? ''),
    news_added:
      el.news_added === null || el.news_added === undefined
        ? null
        : String(el.news_added),
    chance_of_playing_next_round:
      el.chance_of_playing_next_round === null ||
      el.chance_of_playing_next_round === undefined
        ? null
        : Number(el.chance_of_playing_next_round),
    chance_of_playing_this_round:
      el.chance_of_playing_this_round === null ||
      el.chance_of_playing_this_round === undefined
        ? null
        : Number(el.chance_of_playing_this_round),
    transfers_in_event: Number(el.transfers_in_event ?? 0),
    transfers_out_event: Number(el.transfers_out_event ?? 0),
    transfers_in: Number(el.transfers_in ?? 0),
    transfers_out: Number(el.transfers_out ?? 0),
    expected_goals_per_90: Number(el.expected_goals_per_90 ?? 0),
    expected_assists_per_90: Number(el.expected_assists_per_90 ?? 0),
    expected_goal_involvements_per_90: Number(el.expected_goal_involvements_per_90 ?? 0),
    expected_goals_conceded_per_90: Number(el.expected_goals_conceded_per_90 ?? 0),
    bps: Number(el.bps ?? 0),
    defensive_contribution: Number(el.defensive_contribution ?? 0),
    defensive_contribution_per_90: Number(el.defensive_contribution_per_90 ?? 0),
    clearances_blocks_interceptions: Number(el.clearances_blocks_interceptions ?? 0),
    tackles: Number(el.tackles ?? 0),
    recoveries: Number(el.recoveries ?? 0),
    penalties_order:
      el.penalties_order === null || el.penalties_order === undefined
        ? null
        : Number(el.penalties_order),
    corners_and_indirect_freekicks_order:
      el.corners_and_indirect_freekicks_order === null ||
      el.corners_and_indirect_freekicks_order === undefined
        ? null
        : Number(el.corners_and_indirect_freekicks_order),
    direct_freekicks_order:
      el.direct_freekicks_order === null || el.direct_freekicks_order === undefined
        ? null
        : Number(el.direct_freekicks_order),
    starts_per_90: Number(el.starts_per_90 ?? 0),
    clean_sheets_per_90: Number(el.clean_sheets_per_90 ?? 0),
    saves_per_90: Number(el.saves_per_90 ?? 0),
    goals_conceded_per_90: Number(el.goals_conceded_per_90 ?? 0),
    yellow_cards: Number(el.yellow_cards ?? 0),
    red_cards: Number(el.red_cards ?? 0),
    can_select: el.can_select !== false,
    can_transact: el.can_transact !== false,
    removed: Boolean(el.removed),
  }));

  return {
    elements,
    teams,
    events,
    element_types,
    currentGw,
    nextGw,
    total_players: Number(raw.total_players ?? 0),
    totalPlayers: Number(raw.total_players ?? 0),
    fetchedAt: Date.now(),
  };
}

export function slimFixturesPayload(raw) {
  const fixtures = (raw ?? []).map((f) => ({
    id: Number(f.id),
    event: f.event === null || f.event === undefined ? null : Number(f.event),
    team_h: Number(f.team_h),
    team_a: Number(f.team_a),
    team_h_difficulty: Number(f.team_h_difficulty ?? 3),
    team_a_difficulty: Number(f.team_a_difficulty ?? 3),
    kickoff_time:
      f.kickoff_time === null || f.kickoff_time === undefined
        ? null
        : String(f.kickoff_time),
    finished: Boolean(f.finished),
    ...(f.started !== undefined ? { started: Boolean(f.started) } : {}),
    ...(f.finished_provisional !== undefined
      ? { finished_provisional: Boolean(f.finished_provisional) }
      : {}),
    ...(f.team_h_score !== undefined
      ? { team_h_score: f.team_h_score === null ? null : Number(f.team_h_score) }
      : {}),
    ...(f.team_a_score !== undefined
      ? { team_a_score: f.team_a_score === null ? null : Number(f.team_a_score) }
      : {}),
    ...(f.minutes !== undefined ? { minutes: Number(f.minutes ?? 0) } : {}),
  }));
  return { fixtures, fetchedAt: Date.now() };
}

export async function writeBundledFplSnapshots(rawBootstrap, rawFixtures, logPrefix = '[snapshots]') {
  const bsPayload = slimBootstrapPayload(rawBootstrap);
  const fxPayload = slimFixturesPayload(rawFixtures);
  await fs.mkdir(FPL_SNAPSHOT_DIR, { recursive: true });
  const bsJson = JSON.stringify(bsPayload);
  const fxJson = JSON.stringify(fxPayload);
  await Promise.all([
    fs.writeFile(path.join(FPL_SNAPSHOT_DIR, 'bootstrap.json'), bsJson, 'utf8'),
    fs.writeFile(path.join(FPL_SNAPSHOT_DIR, 'fixtures.json'), fxJson, 'utf8'),
  ]);
  const bsKb = (Buffer.byteLength(bsJson) / 1024).toFixed(1);
  const fxKb = (Buffer.byteLength(fxJson) / 1024).toFixed(1);
  console.log(
    `${logPrefix} wrote data/fpl/bootstrap.json (${bsKb} KB) & fixtures.json (${fxKb} KB)`
  );
}
