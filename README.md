# FPL Horizon

[![CI](https://github.com/kanishkIIITD/fpl-horizon/actions/workflows/ci.yml/badge.svg)](https://github.com/kanishkIIITD/fpl-horizon/actions/workflows/ci.yml)
[![Live App](https://img.shields.io/badge/Live-fplhorizon.vercel.app-10b981)](https://fplhorizon.vercel.app/)

A 7-day-a-week **Fantasy Premier League (2026/27)** quantitative planner, Live Matchday tracker, Season Review auditor, Mini-League Spy, and **HiGHS MILP** optimizer built with Next.js 16, React 19, TypeScript, Tailwind CSS v4, and Zustand.

No login, database, or Vercel environment variables required — import any manager's live FPL squad by Team ID (or paste a full `fantasy.premierleague.com` entry URL), or load a live £100.0m Demo Template XI. Plans, watchlists, manual overrides, finished-GW review bundles, and theme preferences persist locally in `localStorage` with JSON import/export and 1-click summary copying.

![FPL Horizon — Pitch Planner & Odds-Blended Transfer Market](docs/screenshots/01-pitch-planner.png)

| 5-GW MILP Transfer Optimizer | Season & GW Decision Audit |
| :---: | :---: |
| ![5-GW MILP Transfer Path](docs/screenshots/02-optimizer-path.png) | ![Season & GW Review](docs/screenshots/03-season-review.png) |

| Mini-League Spy & Rival Compare | `⌘K` Command Palette |
| :---: | :---: |
| ![Mini-League Spy](docs/screenshots/04-mini-league-spy.png) | ![Command Palette](docs/screenshots/05-command-palette.png) |

## Core Capabilities

### 1. Calibrated Projections & HiGHS MILP Planner
- **Exact 2026/27 FPL Rule Engine (`src/engine/rules.ts`, `reconstruct.ts`, `timeline.ts`):** Integer-tenths money math, 5-FT rollover cap, `-4` hits, max-3-per-club & formation enforcement, Two-Set chips (`WC`, `FH`, `BB`, `TC` resetting at GW 20), WC/FH FT retention, consecutive-FH blocking (including GW19 → GW20), active Free Hit import reversion, event-sourced multi-GW replay, and stale-transfer conflict detection.
- **Dixon-Coles Market Odds Inversion (`src/engine/odds.ts`, `projections.ts`):** Power-method de-vigging (`devigPower`) turns bookmaker 1X2 & Over/Under 2.5 odds into bivariate Poisson goal lambdas and clean-sheet probabilities (`rho = -0.10`), blended with club xG ratings using horizon-decaying weights (`75%` GW+1 / `45%` GW+2 / `25%` GW+3+).
- **6-GW Decomposed Minutes & Exact Scoring:** Tracks `ewmPlayRate × ewmMinsWhenPlayed` (`decay = 0.85`, BGW/DGW-normalized), Bayesian per-90 shrinkage, exact Poisson GK saves (`E[floor(S/3)]`), on-pitch GC penalty (`E[-floor(G/2)]`), opponent-threat-scaled DefCon tail probabilities, fantasy assist multiplier, position-aware bonus, and expected card deductions.
- **Team-λ Active xG Share & Dynamic Penalty Promotion:** Healthy clubs stay strictly at `1.00` (zero drift). Injuries, suspensions, or manual `minutesOverrides` redistribute missing attacking volume hierarchically (`FWD > MID > DEF`) and promote backup penalty takers dynamically.
- **HiGHS MILP Optimizer (`src/engine/optimizer.ts` + `/api/fpl/optimize`):** Modes for `Auto-Pick XI`, `Suggest Moves`, `5-GW Path`, `Wildcard Builder`, `Free Hit Builder`, and `Chip Timing Advisor`, with differentiated GKP/outfield bench weights, `freeUsed = min(transfers, ftBefore)`, capped 5-FT end-horizon rollover, Hold-Baseline Dominance Guard, multiplier-based Active EO weighting, SHA-256 LRU solve cache, and non-destructive `Apply` / `Fork as New Draft`.

### 2. Live Matchday & "Who to Root For" (`Live` Tab)
- Official BPS tie-breaking provisional bonus (`3-2-1`, 2-way/3-way ties, per-fixture DGW handling via `explain`).
- Exact live auto-subs (finished `0`-min starters only, bench order `13 → 14 → 15`, `>= 3 DEF` formation check, GKP↔GKP only, Bench Boost bypass) and Vice-Captain promotion (including `3xc`).
- Pre-hit Active EO **Safety Score** (Top 1K / 10K / 100K / Overall), Stars & Killers rank-swing breakdown, and per-fixture rooting directives (e.g., CS swing points vs. field).

### 3. Season & GW Review (`Review` Tab)
- Interactive **Recharts** (`AreaChart` + `ComposedChart`) **Overall Rank Curve** (inverted Y-axis, arrow markers, chip badges, dynamic collision-free hover tooltips) and **GW Points vs. Overall Avg / Realized xPts** bar chart (with chip badges, headroom padding, and toggleable dashed `xPts` line).
- **Decision Audit KPIs:** 1-GW & 3-GW Transfer ROI (WC/FH excluded), Hit Payback, Captaincy Efficiency & missed pts, Bench Points Left Behind (auto-subs & BB excluded), and Realized Luck Delta (`computeRealizedPlayerXPts`).
- **WAF-Safe Chunked Sync:** Loads finished GWs sequentially in chunks of 6 via `/api/fpl/review/[id]`, caches completed GWs in `localStorage` (`fpl-horizon-review-v1:{entryId}`) for `0` refetches on reload, and surfaces partial `failedGws` retry banners cleanly.

### 4. Mini-League Spy & Rival Compare (`Leagues` Tab)
- Defaults to private classic leagues (`leagueType === 'x'`) with `Include Public` toggle and cached Top-50 pagination (`GET /api/fpl/league/[leagueId]`).
- `Leader (#1)` & `1 Spot Ahead` presets plus lazy single-rival comparison (`GET /api/fpl/rival/[id]?gw={gw}`) with zero N+1 loops.
- **Zero-Extra-Call Self Snapshot:** `reconstruct.ts` populates `liveSelfSnapshot` directly from the manager's live `currentGw` import so opening `Leagues` fires at most **1** `/api/fpl/league/*` call and **1** `/api/fpl/rival/*` call initially.
- Side-by-side scoreboard showing Pre-GW Gap → Live Gap (with hits), GW Swing, 2026/27 Half-1/Half-2 remaining chips, Captaincy cover (including TC multiplier checks), differentials, and shared swings.

### 5. Side-by-Side Player Compare, Micro-Signals & PWA
- **PlayerCompareModal:** Compare 2–3 players across price, ownership, Active EO, next-GW/horizon xPts, value, 6-GW decomposed minutes, per-90 rates, micro-signals, and 5-GW fixture strips with `Odds` dots.
- **Micro-Signals (`src/engine/signals.ts`):** Club-match-aware yellow-card ban alerts (`4 YC` before match 19 / `9 YC` before match 32 / `8 YC` watch), heuristic transfer-momentum chevrons (`Rising fast` / `Falling fast` — never claiming price-change certainty), and `DefCon Watch` badges.
- **Installable PWA & Dynamic OpenGraph:** Built-in Next.js App Router `manifest.ts`, `icon.tsx` (`512×512`), `apple-icon.tsx` (`180×180`), and `opengraph-image.tsx` (`1200×630`) rendered offline via `next/og` `ImageResponse` with zero external font fetches.

## Empirical Walk-Forward Backtest (GW 6–17 · 12 GWs · 120/120 Closing Odds)

Evaluated strictly walk-forward via `npm run backtest` (reusing `buildHorizonProjections` directly with zero duplicated math; historical closing odds from `football-data.co.uk` `E0.csv`):

| Model Stage | All Active Bias | All Active MAE | All Active RMSE | All Active Rho | CS Brier | CS BSS | Captaincy #1 Avg |
|---|---:|---:|---:|---:|---:|---:|---:|
| Season PPG / 4-GW Form Baseline | — | `2.246` | `3.018` | — | — | — | `3.42` |
| Phase 1 Baseline (Season xG) | `+0.32` | `2.233` | `2.888` | `0.287` | `0.1931` | `+0.0024` | `5.42` |
| Phase 2b (6-GW EWM + Decomp. Mins) | `+0.04` | `2.093` | `2.830` | `0.336` | `0.1925` | `+0.0057` | `7.50` |
| **Phase 4 Final (Dixon-Coles `w=0.75` + λ Shares)** | **`+0.06`** | **`2.093`** | **`2.826`** | **`0.336`** | **`0.1876`** | **`+0.0310`** | **`7.50`** |

- **Clean Sheet Skill:** Brier Skill Score improved ~13× from Phase 1 (`+0.0024 → +0.0310`).
- **Captaincy:** Model #1 pick averaged `7.50` pts/GW (`+2.08` over Phase 1, `+4.08` over naive 4-GW Form #1).
- **Methodology Note:** Because the public FPL API does not expose historical pre-deadline injury flags or team-strength snapshots, walk-forward replay sets `status="a"` (`chance=100%`) to prevent lookahead leakage. Phase 4's active xG share renormalization and penalty promotion show zero drift historically and activate cleanly on live injury/suspension/override weeks.

## Zero-DB Resilience & Automated Workflows

### Production Hardening (`vercel.json`, `src/lib/fplProxy.ts`, `next.config.ts`)
- **London Region Pinning:** Serverless functions pinned to `lhr1` (`vercel.json`).
- **Shared Slim Cache:** Raw `bootstrap-static/` (~2.47 MB) is fetched with `no-store` and the slimmed (~882 KB) payload is cached via `unstable_cache` (avoiding Next.js's 2 MB fetch-cache limit) so `/api/fpl/bootstrap`, `/api/fpl/optimize`, `/api/fpl/entry/[id]`, `/api/fpl/review/[id]`, and `/api/fpl/rival/[id]` share warm data.
- **403/503 Resilience:** Clean-header retry once on `403`/`429` mapped to `502`, stale-while-error in-memory fallback, and bundled disk snapshot fallbacks (`data/fpl/bootstrap.json`, `data/fpl/fixtures.json`) traced into serverless functions via `outputFileTracingIncludes` in `next.config.ts`.
- **Bounded Concurrency:** `mapWithConcurrency` throttles per-GW review fetches (`3` concurrent, `60ms` stagger, max `6` GWs per request).

### GitHub Actions Workflows (`.github/workflows/`)
Both snapshot workflows share `concurrency: fpl-horizon-data-commit` (`cancel-in-progress: false`) and run `git pull --rebase origin main` before pushing:

1. **`collect-template.yml` (Post-Deadline):** Weekly Saturday `18:00 UTC` (or manual `workflow_dispatch`). Runs `scripts/collect-template.mjs` (exact Top 1K / 10K + stratified 100K Active EO) and `scripts/collect-form.mjs` (rolling 6-GW form + bundled FPL snapshots).
2. **`collect-odds.yml` (Pre-Deadline):** Off-minute UTC crons (`23 16 * * 5`, `43 8 * * 6`, `23 15 * * 2`, `23 15 * * 3`) or manual `workflow_dispatch` (`--force`). Uses GitHub Secret `THE_ODDS_API_KEY` (zero Vercel env vars needed), exits `0` cleanly when unset, and skips API calls when the next GW deadline is `> 48h` away.
3. **`ci.yml` (WAF-Safe CI):**
   - `verify` runs on `push` / `pull_request` to `main` (ignoring `data/**` and `**.md`): `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
   - `e2e` runs **manually only** via `workflow_dispatch` (`run_e2e` boolean input, default `true`) to avoid FPL WAF 403 flakes on shared runner IPs, uploading `playwright-report/` on failure.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript (`strict`)
- **Styling:** Tailwind CSS v4, `Plus Jakarta Sans` & `JetBrains Mono`, `lucide-react`, `Recharts`, `@radix-ui/react-tooltip`, `cmdk` (⌘K Command Palette), and `sonner`
- **State:** Zustand (persisted to `localStorage` with quota guard & undo snapshots)
- **Solver:** `highs` (WebAssembly MILP solver via `serverExternalPackages`)
- **Testing & QA:** Vitest (`18` suites / `145` unit tests), Playwright (`8` E2E invariant & flow specs on `1440×900` & `390×844`), `tsx` walk-forward backtester

## Local Development & Verification

```bash
npm install
npm run dev                                                      # Start dev server at http://localhost:3000

npm test                                                         # Vitest unit & HiGHS solver suite (18 files / 145 tests)
npm run typecheck                                                # TypeScript strict check
npm run lint                                                     # ESLint (React 19 Compiler & Hooks rules)
npm run build                                                    # Production build (Next.js Turbopack)
npm run test:e2e                                                 # Playwright E2E invariant & flow suite (8 tests)
npm run backtest                                                 # Walk-forward backtest (GW 6–latest)
npm run backtest -- --saveBaseline                               # Save baseline JSON to .cache/backtest/
npm run backtest -- --compare=.cache/backtest/baseline.json      # Compare run vs saved baseline
npm run backtest -- --noOdds                                     # xG-only A/B run (skip closing odds)
```

## Deploying to Vercel

1. Push the repository to GitHub (optionally add `THE_ODDS_API_KEY` under GitHub Repository **Secrets** for automated live odds collection).
2. Import the repository into Vercel (auto-detected as **Next.js**).
3. Leave Vercel environment variables empty and keep default build settings (`npm run build`).
   - Optional: set `FPL_PROXY_BASE_URL` and `FPL_PROXY_SECRET` to route live FPL requests through a Cloudflare Worker relay (with automatic direct fallback on `429`/`5xx`).
   - `vercel.json` pins functions to `lhr1`.
   - `highs` WASM runtime is traced via `serverExternalPackages: ["highs"]`.
   - `data/snapshots/`, `data/form/`, `data/odds/`, and `data/fpl/` are traced via `outputFileTracingIncludes` in `next.config.ts`.
   - Vercel Web Analytics (`@vercel/analytics/next`) activates automatically on deployment.

## Project Structure

```text
.github/workflows/
├── ci.yml                 # WAF-safe CI (verify on push/PR ignoring data/**; manual e2e)
├── collect-odds.yml       # Pre-deadline odds workflow (off-minute UTC + 48h guard)
└── collect-template.yml   # Post-deadline EO & 6-GW rolling form workflow
data/
├── form/latest.json       # Compact 6-GW rolling EWM form & decomposed minutes snapshot
├── fpl/                   # Slimmed fallback bootstrap.json & fixtures.json snapshots
├── odds/latest.json       # Weekly Dixon-Coles bookmaker odds snapshot
└── snapshots/             # Exact Top 1K / 10K & stratified 100K Active EO snapshots
e2e/
├── fpl-horizon.spec.ts    # 8 Playwright E2E invariant & flow tests (desktop + mobile)
└── helpers.ts             # Shared console/hydration/4xx-5xx/overflow/img/scroll-lock guards
scripts/
├── backtest.ts            # Walk-forward backtesting CLI (caches E0.csv & GW live JSON)
├── collect-form.mjs       # Node 22 rolling 6-GW form collector
├── collect-odds.mjs       # Node 22 The Odds API v4 collector (48h deadline guard)
├── collect-template.mjs   # Node 22 exact 1K/10K + stratified 100K EO collector
└── write-fpl-snapshots.mjs# Shared slimmed FPL fallback snapshot writer
src/
├── app/
│   ├── api/fpl/           # bootstrap, fixtures, entry/[id], template, optimize, live/[gw], review/[id], league/[leagueId], rival/[id]
│   ├── apple-icon.tsx     # 180×180 Apple touch icon (next/og)
│   ├── globals.css
│   ├── icon.svg           # Vector brand favicon (FH)
│   ├── icon.tsx           # 512×512 PNG PWA app icon (next/og)
│   ├── layout.tsx         # Root layout, theme init script, OpenGraph/Twitter/PWA metadata
│   ├── manifest.ts        # Web App Manifest (/manifest.webmanifest)
│   ├── opengraph-image.tsx# 1200×630 dynamic OpenGraph social card (next/og)
│   └── page.tsx
├── components/            # Pitch, List, Ticker, Captaincy, Template, Optimizer, LiveMatchdayView, SeasonReviewView, MiniLeagueView, PlayerCompareModal, ModelInfoModal, etc.
├── engine/                # rules, reconstruct, timeline, odds, projections, optimizer, backtest, signals, liveMatchday, seasonReview, rivalCompare
│   └── __tests__/         # 18 Vitest suites (145 tests)
├── lib/                   # FPL proxy, form/odds snapshots, optimize cache, template sampler, planSummary, useBodyScrollLock, visual helpers
├── store/                 # Zustand planner store (undo snapshots, safe localStorage)
└── types/                 # Strongly typed API & domain models
playwright.config.ts       # Production-server Playwright config (127.0.0.1:3000)
vercel.json                # London (lhr1) serverless region pin
```
