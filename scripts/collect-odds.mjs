#!/usr/bin/env node
/**
 * FPL Horizon — Weekly Live Bookmaker Odds Collector (The Odds API v4).
 * Pure Node.js 20+ (native fetch, zero external dependencies).
 *
 * Exits 0 cleanly if THE_ODDS_API_KEY is unset so CI never fails without a key.
 * Writes compact snapshot to data/odds/latest.json.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeBundledFplSnapshots } from './write-fpl-snapshots.mjs';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const ODDS_API_URL =
  'https://api.the-odds-api.com/v4/sports/soccer_epl/odds?regions=eu&markets=h2h,totals&oddsFormat=decimal';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizonOddsCollector/1.0';
const OUT_PATH = path.join(process.cwd(), 'data', 'odds', 'latest.json');
const DEFAULT_RHO = -0.1;
const DEFAULT_LEAGUE_TOTAL_GOALS = 2.76;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round4 = (n) => Math.round(n * 10000) / 10000;

function normalizeTeamName(rawName) {
  return String(rawName ?? '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/['’.]/g, '')
    .replace(/\b(afc|fc|cf)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const TEAM_ALIAS_GROUPS = {
  arsenal: ['arsenal', 'ars'],
  astonvilla: ['aston villa', 'villa', 'avl'],
  bournemouth: ['bournemouth', 'afc bournemouth', 'bou'],
  brentford: ['brentford', 'bre'],
  brighton: ['brighton', 'brighton and hove albion', 'brighton hove albion', 'bha'],
  burnley: ['burnley', 'bur'],
  chelsea: ['chelsea', 'che'],
  coventry: ['coventry', 'coventry city', 'cov'],
  crystalpalace: ['crystal palace', 'palace', 'cry'],
  everton: ['everton', 'eve'],
  fulham: ['fulham', 'ful'],
  hull: ['hull', 'hull city', 'hul'],
  ipswich: ['ipswich', 'ipswich town', 'ips'],
  leeds: ['leeds', 'leeds united', 'leeds utd', 'lee'],
  leicester: ['leicester', 'leicester city', 'lei'],
  liverpool: ['liverpool', 'liv'],
  luton: ['luton', 'luton town', 'lut'],
  mancity: ['man city', 'manchester city', 'mci'],
  manunited: ['man united', 'man utd', 'manchester united', 'manchester utd', 'mun'],
  newcastle: ['newcastle', 'newcastle united', 'newcastle utd', 'new'],
  nottmforest: [
    'nottm forest',
    'nottingham forest',
    'nott m forest',
    'nott forest',
    'forest',
    'nfo',
  ],
  sheffieldutd: ['sheffield united', 'sheffield utd', 'sheff utd', 'shu'],
  southampton: ['southampton', 'sou'],
  spurs: ['spurs', 'tottenham', 'tottenham hotspur', 'tot'],
  sunderland: ['sunderland', 'sun'],
  westham: ['west ham', 'west ham united', 'west ham utd', 'whu'],
  wolves: ['wolves', 'wolverhampton', 'wolverhampton wanderers', 'wol'],
};

const ALIAS_TO_CANONICAL = new Map();
for (const [canonical, aliases] of Object.entries(TEAM_ALIAS_GROUPS)) {
  for (const a of aliases) {
    ALIAS_TO_CANONICAL.set(normalizeTeamName(a), canonical);
  }
}

function resolveTeamId(rawName, teams) {
  const norm = normalizeTeamName(rawName);
  if (!norm) return null;
  for (const t of teams) {
    if (normalizeTeamName(t.name) === norm || normalizeTeamName(t.short_name) === norm) {
      return t.id;
    }
  }
  const canonical = ALIAS_TO_CANONICAL.get(norm);
  if (canonical) {
    for (const t of teams) {
      const nName = normalizeTeamName(t.name);
      const nShort = normalizeTeamName(t.short_name);
      if (
        ALIAS_TO_CANONICAL.get(nName) === canonical ||
        ALIAS_TO_CANONICAL.get(nShort) === canonical
      ) {
        return t.id;
      }
    }
  }
  if (norm.length >= 4) {
    for (const t of teams) {
      const nName = normalizeTeamName(t.name);
      if (nName.startsWith(norm) || norm.startsWith(nName)) return t.id;
    }
  }
  return null;
}

function devigPower(decimalOdds) {
  const n = decimalOdds.length;
  if (n === 0) return [];
  const valid = decimalOdds.every((o) => Number.isFinite(o) && o > 1.0001);
  if (!valid) {
    const raw = decimalOdds.map((o) => (Number.isFinite(o) && o > 0 ? 1 / o : 0));
    const sum = raw.reduce((s, p) => s + p, 0);
    return sum > 0 ? raw.map((p) => p / sum) : decimalOdds.map(() => 1 / n);
  }
  const implied = decimalOdds.map((o) => 1 / o);
  const impliedSum = implied.reduce((s, p) => s + p, 0);
  if (Math.abs(impliedSum - 1) < 1e-9) return implied;
  let lo = 0.05;
  let hi = 5.0;
  const f = (k) => implied.reduce((s, p) => s + Math.pow(p, k), 0) - 1;
  if (f(lo) < 0) lo = 0.001;
  if (f(hi) > 0) hi = 20.0;
  if (f(lo) < 0 || f(hi) > 0) return implied.map((p) => p / impliedSum);
  for (let i = 0; i < 50; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const k = 0.5 * (lo + hi);
  const probs = implied.map((p) => Math.pow(p, k));
  const total = probs.reduce((s, p) => s + p, 0);
  return total > 0 ? probs.map((p) => p / total) : implied.map((p) => p / impliedSum);
}

function buildDixonColesMatrix(lambdaHome, lambdaAway, rho = DEFAULT_RHO, maxGoals = 9) {
  const lh = Math.max(0.01, lambdaHome);
  const la = Math.max(0.01, lambdaAway);
  const pH = new Array(maxGoals + 1);
  const pA = new Array(maxGoals + 1);
  pH[0] = Math.exp(-lh);
  pA[0] = Math.exp(-la);
  for (let g = 1; g <= maxGoals; g++) {
    pH[g] = (pH[g - 1] * lh) / g;
    pA[g] = (pA[g - 1] * la) / g;
  }
  let total = 0;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  let homeCs = 0;
  let awayCs = 0;
  for (let x = 0; x <= maxGoals; x++) {
    for (let y = 0; y <= maxGoals; y++) {
      let tau = 1;
      if (x === 0 && y === 0) tau = Math.max(0.01, 1 - lh * la * rho);
      else if (x === 0 && y === 1) tau = Math.max(0.01, 1 + lh * rho);
      else if (x === 1 && y === 0) tau = Math.max(0.01, 1 + la * rho);
      else if (x === 1 && y === 1) tau = Math.max(0.01, 1 - rho);
      const cell = tau * pH[x] * pA[y];
      total += cell;
      if (x > y) homeWin += cell;
      else if (x === y) draw += cell;
      else awayWin += cell;
      if (x + y >= 3) over25 += cell;
      if (y === 0) homeCs += cell;
      if (x === 0) awayCs += cell;
    }
  }
  const inv = total > 0 ? 1 / total : 1;
  return {
    homeWin: homeWin * inv,
    draw: draw * inv,
    awayWin: awayWin * inv,
    over25: over25 * inv,
    homeCs: homeCs * inv,
    awayCs: awayCs * inv,
  };
}

function invertOddsToDixonColes({ homeOdds, drawOdds, awayOdds, over25Odds, under25Odds }) {
  const [fairH, fairD, fairA] = devigPower([homeOdds, drawOdds, awayOdds]);
  const hasTotals =
    Number.isFinite(over25Odds) &&
    Number.isFinite(under25Odds) &&
    over25Odds > 1.01 &&
    under25Odds > 1.01;
  const fairO25 = hasTotals ? devigPower([over25Odds, under25Odds])[0] : 0.5;
  const loss = (lh, la) => {
    const m = buildDixonColesMatrix(lh, la);
    const e1x2 = (m.homeWin - fairH) ** 2 + (m.draw - fairD) ** 2 + (m.awayWin - fairA) ** 2;
    if (hasTotals) return e1x2 + 1.5 * (m.over25 - fairO25) ** 2;
    return e1x2 + 0.03 * (lh + la - DEFAULT_LEAGUE_TOTAL_GOALS) ** 2;
  };
  let bestH = 1.45;
  let bestA = 1.25;
  let bestLoss = Infinity;
  for (let lh = 0.3; lh <= 3.9; lh += 0.3) {
    for (let la = 0.3; la <= 3.6; la += 0.3) {
      const l = loss(lh, la);
      if (l < bestLoss) {
        bestLoss = l;
        bestH = lh;
        bestA = la;
      }
    }
  }
  const steps = [0.25, 0.12, 0.06, 0.025, 0.01, 0.004];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  for (const step of steps) {
    let improved = true;
    let guard = 0;
    while (improved && guard < 12) {
      improved = false;
      guard += 1;
      for (const [dh, da] of dirs) {
        const ch = clamp(bestH + dh * step, 0.25, 4.2);
        const ca = clamp(bestA + da * step, 0.25, 4.2);
        const l = loss(ch, ca);
        if (l + 1e-12 < bestLoss) {
          bestLoss = l;
          bestH = ch;
          bestA = ca;
          improved = true;
        }
      }
    }
  }
  const finalM = buildDixonColesMatrix(bestH, bestA);
  return {
    homeLambda: round4(bestH),
    awayLambda: round4(bestA),
    homeCleanSheetProb: round4(clamp(finalM.homeCs, 0.03, 0.75)),
    awayCleanSheetProb: round4(clamp(finalM.awayCs, 0.03, 0.75)),
    fairHomeProb: round4(fairH),
    fairDrawProb: round4(fairD),
    fairAwayProb: round4(fairA),
    fairOver25Prob: round4(hasTotals ? fairO25 : finalM.over25),
  };
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function weightedAvg(entries) {
  let wSum = 0;
  let valSum = 0;
  for (const { value, weight } of entries) {
    if (!Number.isFinite(value) || value <= 1.01) continue;
    wSum += weight;
    valSum += value * weight;
  }
  return wSum > 0 ? valSum / wSum : null;
}

async function hasExistingOddsSnapshot() {
  try {
    const raw = await fs.readFile(OUT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return (
      parsed &&
      typeof parsed === 'object' &&
      parsed.fixtures &&
      typeof parsed.fixtures === 'object' &&
      Object.keys(parsed.fixtures).length > 0
    );
  } catch {
    return false;
  }
}

async function main() {
  const force = process.argv.includes('--force');
  const apiKey = process.env.THE_ODDS_API_KEY?.trim();
  if (!apiKey) {
    console.log('[collect-odds] THE_ODDS_API_KEY is unset — skipping live odds collection.');
    return;
  }

  const t0 = performance.now();
  const bs = await fetchJson(`${FPL_BASE_URL}/bootstrap-static/`);

  // Deadline-aware guard: skip The Odds API unless next GW deadline is within 48h,
  // snapshot is missing/empty, or --force is passed.
  if (!force) {
    const snapshotPopulated = await hasExistingOddsSnapshot();
    if (snapshotPopulated) {
      const events = Array.isArray(bs.events) ? bs.events : [];
      const nextEvent =
        events.find((e) => e.is_next) ?? events.find((e) => !e.finished);
      if (!nextEvent) {
        console.log('[collect-odds] No upcoming Gameweek found — skipping Odds API call.');
        return;
      }
      const deadlineMs =
        typeof nextEvent.deadline_time_epoch === 'number' &&
        nextEvent.deadline_time_epoch > 0
          ? nextEvent.deadline_time_epoch * 1000
          : Date.parse(String(nextEvent.deadline_time ?? ''));
      if (Number.isFinite(deadlineMs)) {
        const hoursRemaining = (deadlineMs - Date.now()) / (60 * 60 * 1000);
        if (hoursRemaining > 48) {
          console.log(
            `[collect-odds] Next deadline (GW${nextEvent.id}) is ${hoursRemaining.toFixed(1)}h away (>48h) — skipping Odds API call.`
          );
          return;
        }
        if (hoursRemaining < 0) {
          console.log(
            `[collect-odds] Next deadline (GW${nextEvent.id}) already passed (${hoursRemaining.toFixed(1)}h ago) — skipping Odds API call.`
          );
          return;
        }
      }
    }
  }

  const [fplFixtures, oddsEvents] = await Promise.all([
    fetchJson(`${FPL_BASE_URL}/fixtures/`),
    fetchJson(`${ODDS_API_URL}&apiKey=${encodeURIComponent(apiKey)}`),
  ]);

  const teams = bs.teams ?? [];
  const upcoming = (fplFixtures ?? []).filter((f) => !f.finished && f.event !== null);
  const now = Date.now();
  const out = {};
  let matched = 0;

  for (const ev of Array.isArray(oddsEvents) ? oddsEvents : []) {
    const homeId = resolveTeamId(ev.home_team, teams);
    const awayId = resolveTeamId(ev.away_team, teams);
    if (!homeId || !awayId) continue;

    const evTime = ev.commence_time ? Date.parse(ev.commence_time) : NaN;
    const candidates = upcoming.filter((f) => f.team_h === homeId && f.team_a === awayId);
    if (candidates.length === 0) continue;

    let bestFx = candidates[0];
    if (Number.isFinite(evTime)) {
      let bestDiff = Infinity;
      for (const fx of candidates) {
        const fxTime = fx.kickoff_time ? Date.parse(fx.kickoff_time) : NaN;
        const diff = Number.isFinite(fxTime) ? Math.abs(fxTime - evTime) : Infinity;
        if (diff < bestDiff) {
          bestDiff = diff;
          bestFx = fx;
        }
      }
      if (bestDiff < Infinity && bestDiff > 72 * 60 * 60 * 1000) continue;
    }

    const hList = [];
    const dList = [];
    const aList = [];
    const o25List = [];
    const u25List = [];
    const books = new Set();

    for (const bk of ev.bookmakers ?? []) {
      const weight = bk.key === 'pinnacle' ? 2 : 1;
      for (const mkt of bk.markets ?? []) {
        if (mkt.key === 'h2h') {
          const homeOut = mkt.outcomes?.find((o) => o.name === ev.home_team);
          const drawOut = mkt.outcomes?.find((o) => /^draw$/i.test(o.name));
          const awayOut = mkt.outcomes?.find((o) => o.name === ev.away_team);
          if (homeOut && drawOut && awayOut) {
            hList.push({ value: homeOut.price, weight });
            dList.push({ value: drawOut.price, weight });
            aList.push({ value: awayOut.price, weight });
            books.add(bk.key);
          }
        } else if (mkt.key === 'totals') {
          const overOut = mkt.outcomes?.find(
            (o) => /^over$/i.test(o.name) && Number(o.point) === 2.5
          );
          const underOut = mkt.outcomes?.find(
            (o) => /^under$/i.test(o.name) && Number(o.point) === 2.5
          );
          if (overOut && underOut) {
            o25List.push({ value: overOut.price, weight });
            u25List.push({ value: underOut.price, weight });
            books.add(bk.key);
          }
        }
      }
    }

    const homeOdds = weightedAvg(hList);
    const drawOdds = weightedAvg(dList);
    const awayOdds = weightedAvg(aList);
    if (!homeOdds || !drawOdds || !awayOdds) continue;

    const over25Odds = weightedAvg(o25List);
    const under25Odds = weightedAvg(u25List);
    const inv = invertOddsToDixonColes({
      homeOdds,
      drawOdds,
      awayOdds,
      over25Odds,
      under25Odds,
    });

    out[String(bestFx.id)] = {
      fixtureId: bestFx.id,
      gw: bestFx.event,
      ...inv,
      bookmakerCount: books.size,
      source: 'the-odds-api',
      updatedAt: now,
    };
    matched += 1;
  }

  const snapshot = {
    updatedAt: now,
    season: '2026/27',
    fixtures: out,
  };
  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(snapshot, null, 2), 'utf8');
  console.log(
    `[collect-odds] wrote data/odds/latest.json (${matched} fixtures matched, timeMs=${Math.round(performance.now() - t0)})`
  );
  await writeBundledFplSnapshots(bs, fplFixtures, '[collect-odds]');
}

main().catch((err) => {
  console.error('[collect-odds] fatal:', err);
  process.exit(1);
});
