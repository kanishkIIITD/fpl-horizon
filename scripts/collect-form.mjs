#!/usr/bin/env node
/**
 * FPL Horizon — Rolling 6-GW Exponentially Weighted Form Collector.
 * Pure Node.js 20+ (native fetch, zero external dependencies).
 *
 * Writes compact snapshot to data/form/latest.json (<100 KB).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeBundledFplSnapshots } from './write-fpl-snapshots.mjs';

const FPL_BASE_URL = 'https://fantasy.premierleague.com/api';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FPLHorizonFormCollector/1.0';
const WINDOW_GWS = 6;
const DECAY = 0.85;
const OUT_PATH = path.join(process.cwd(), 'data', 'form', 'latest.json');

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const p = Number.parseFloat(v);
    return Number.isFinite(p) ? p : 0;
  }
  return 0;
}

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;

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

async function main() {
  const t0 = performance.now();
  const [bs, fixtures] = await Promise.all([
    fetchJson(`${FPL_BASE_URL}/bootstrap-static/`),
    fetchJson(`${FPL_BASE_URL}/fixtures/`),
  ]);

  const finishedGws = (bs.events ?? [])
    .filter((e) => e.finished)
    .map((e) => e.id)
    .sort((a, b) => a - b);
  if (finishedGws.length === 0) {
    throw new Error('No finished Gameweeks found.');
  }

  const lastGw = finishedGws[finishedGws.length - 1];
  const startGw = Math.max(1, lastGw - WINDOW_GWS + 1);
  const gws = [];
  for (let g = startGw; g <= lastGw; g++) gws.push(g);

  console.log(`[collect-form] Fetching live payloads for GW ${startGw}..${lastGw}`);
  const liveMaps = new Map();
  for (let i = 0; i < gws.length; i += 3) {
    const batch = gws.slice(i, i + 3);
    const payloads = await Promise.all(
      batch.map((gw) => fetchJson(`${FPL_BASE_URL}/event/${gw}/live/`))
    );
    for (let j = 0; j < batch.length; j++) {
      const m = new Map();
      for (const el of payloads[j].elements ?? []) {
        m.set(el.id, el.stats);
      }
      liveMaps.set(batch[j], m);
    }
  }

  // Club fixture count per GW
  const clubFxCountByGw = new Map();
  for (const fx of fixtures) {
    if (fx.event === null || fx.event < startGw || fx.event > lastGw) continue;
    let map = clubFxCountByGw.get(fx.event);
    if (!map) {
      map = new Map();
      clubFxCountByGw.set(fx.event, map);
    }
    map.set(fx.team_h, (map.get(fx.team_h) ?? 0) + 1);
    map.set(fx.team_a, (map.get(fx.team_a) ?? 0) + 1);
  }

  const players = {};
  for (const el of bs.elements ?? []) {
    if (el.removed) continue;

    let gwsIncluded = 0;
    let weightSum = 0;
    let weightedMins = 0;
    let weightedApps = 0;
    let wMinsSum = 0;
    let wStartsSum = 0;
    let recentMinutes = 0;
    let wMinutesForRates = 0;
    let wXg = 0;
    let wXa = 0;
    let wDefCon = 0;
    let wSaves = 0;
    let wBps = 0;

    for (let k = startGw; k <= lastGw; k++) {
      const clubFx = clubFxCountByGw.get(k)?.get(el.team) ?? 0;
      if (clubFx <= 0) continue;
      const st = liveMaps.get(k)?.get(el.id);
      const weight = Math.pow(DECAY, lastGw - k);
      const mins = st?.minutes ?? 0;
      const starts = st?.starts !== undefined ? st.starts : mins >= 60 ? 1 : 0;
      const apps = mins > 0 ? Math.min(clubFx, Math.max(1, Math.ceil(mins / 90))) : 0;
      const perFxMins = Math.min(90, mins / clubFx);
      const perFxStarts = Math.min(1, starts / clubFx);

      gwsIncluded += clubFx;
      weightSum += weight * clubFx;
      weightedMins += weight * mins;
      weightedApps += weight * apps;
      wMinsSum += weight * clubFx * perFxMins;
      wStartsSum += weight * clubFx * perFxStarts;
      recentMinutes += mins;

      if (mins > 0) {
        wMinutesForRates += weight * mins;
        wXg += weight * num(st?.expected_goals);
        wXa += weight * num(st?.expected_assists);
        wDefCon += weight * (st?.defensive_contribution ?? 0);
        wSaves += weight * (st?.saves ?? 0);
        wBps += weight * (st?.bps ?? 0);
      }
    }

    const ewmMins = round2(weightSum > 0 ? wMinsSum / weightSum : 0);
    if (recentMinutes <= 0 && ewmMins <= 0) continue;

    const rateFactor = wMinutesForRates > 0 ? 90 / wMinutesForRates : 0;
    const ewmPlayRate = Math.max(0, Math.min(1, weightSum > 0 ? weightedApps / weightSum : 0));
    const ewmMinsWhenPlayed =
      weightedApps > 0 ? Math.max(0, Math.min(90, weightedMins / weightedApps)) : 0;
    players[el.id] = {
      gwsIncluded: Math.min(WINDOW_GWS, gwsIncluded),
      ewmMins,
      ewmStartsRate: round2(weightSum > 0 ? wStartsSum / weightSum : 0),
      ewmPlayRate: round3(ewmPlayRate),
      ewmMinsWhenPlayed: round2(ewmMinsWhenPlayed),
      recentMinutes,
      xg90: round3(wXg * rateFactor),
      xa90: round3(wXa * rateFactor),
      defcon90: round2(wDefCon * rateFactor),
      saves90: round2(wSaves * rateFactor),
      bps90: round2(wBps * rateFactor),
    };
  }

  const snapshot = {
    gw: lastGw,
    windowGws: WINDOW_GWS,
    decay: DECAY,
    computedAt: Date.now(),
    players,
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  const json = JSON.stringify(snapshot);
  await fs.writeFile(OUT_PATH, json, 'utf8');
  const kb = (Buffer.byteLength(json) / 1024).toFixed(1);
  console.log(
    `[collect-form] wrote data/form/latest.json (${kb} KB, gw=${lastGw}, players=${Object.keys(players).length}, timeMs=${Math.round(performance.now() - t0)})`
  );
  await writeBundledFplSnapshots(bs, fixtures, '[collect-form]');
}

main().catch((err) => {
  console.error('[collect-form] fatal:', err);
  process.exit(1);
});
