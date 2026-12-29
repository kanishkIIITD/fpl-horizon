# FPL Horizon

A 5-to-8 Gameweek **Fantasy Premier League (2026/27)** transfer planner, analytics dashboard, Template/EO explorer, and **HiGHS MILP** optimizer built with Next.js, React, TypeScript, Tailwind CSS, and Zustand.

No login or database required — import any manager's live FPL squad by Team ID (or paste a full `fantasy.premierleague.com` entry URL), or load a live £100.0m Demo Template XI. Plans, watchlists, manual overrides, and theme preferences persist locally in `localStorage` with JSON import/export and 1-click summary copying.

## Architecture & Key Capabilities

### Exact 2026/27 FPL Rule Engine (`src/engine/`)
- Integer-tenths money math (zero floating-point drift)
- 5-FT rollover cap, `-4` hit calculation, max-3-per-club & valid formation enforcement
- Two-set chip system (`WC`, `FH`, `BB`, `TC` across Half 1 GW 1–19 and Half 2 GW 20–38) with WC/FH FT retention and consecutive-FH block (including GW19 → GW20)
- Event-sourced multi-GW replay (`resolveTimeline`) unified on `playerXPts` from the calibrated projection engine, with stale-transfer conflict detection and 1-click removal
- Public-API reconstruction of banked free transfers, player selling prices, and active Free Hit import reversion (restores the pre-FH permanent squad while preserving consecutive-FH blocking)

### Calibrated Projection & Rating Engine (`src/engine/projections.ts`, `src/engine/odds.ts`)
- **Dixon-Coles Market Odds Inversion:** Power-method de-vigging (`devigPower`) converts bookmaker 1X2 & Over/Under 2.5 decimal odds into bivariate Poisson goal lambdas and clean-sheet probabilities (`rho = -0.10`). Blended with club xG ratings using horizon-decaying weights (`75%` GW+1 / `45%` GW+2 / `25%` GW+3+), gracefully falling back to xG-only when no odds snapshot is loaded.
- **6-GW Rolling EWM Form & Minutes Decomposition:** Tracks `ewmPlayRate` and `ewmMinsWhenPlayed` (`decay = 0.85`, BGW/DGW-normalized) so nonlinear thresholds (`p60`, Clean Sheets, DefCon, Saves, GC) evaluate conditionally on playing rather than suffering from Jensen's Inequality.
- **Exact 2026/27 Scoring Components:** Bayesian per-90 shrinkage, exact Poisson goalkeeper saves (`E[floor(S/3)]`), on-pitch goals conceded penalty (`E[-floor(G/2)]`), opponent-threat-scaled DefCon tail probabilities, fantasy assist multiplier (`1.20×` for non-Opta FPL assists), position-aware attacking & CS bonus, and expected yellow/red card deductions.
- **Team-λ Active xG Share Renormalization & Dynamic Penalty Promotion:** Healthy clubs remain strictly at `1.00` (zero drift). When starters are injured/suspended or manually overridden via `minutesOverrides`, missing attacking volume is redistributed hierarchically (`FWD > MID > DEF`, higher absorption when market odds already price in the absence) and `penalties_order === 2/3` backups dynamically inherit penalty duty when `#1` is unavailable or doubtful.

### Empirical Walk-Forward Backtest (GW 6–17 · 12 GWs · 120/120 Closing Odds)

Evaluated strictly walk-forward via `npm run backtest` (reusing `buildHorizonProjections` directly with zero duplicated math; historical closing odds sourced from `football-data.co.uk` `E0.csv` with `120/120` fixture coverage):

| Model Stage | All Active Bias | All Active MAE | All Active RMSE | All Active Rho | CS Brier | CS BSS | Captaincy #1 Avg |
|---|---:|---:|---:|---:|---:|---:|---:|
| Season PPG / 4-GW Form Baseline | — | `2.246` | `3.018` | — | — | — | `3.42` |
| Phase 1 Baseline (Season xG) | `+0.32` | `2.233` | `2.888` | `0.287` | `0.1931` | `+0.0024` | `5.42` |
| Phase 2b (6-GW EWM + Decomp. Mins) | `+0.04` | `2.093` | `2.830` | `0.336` | `0.1925` | `+0.0057` | `7.50` |
| **Phase 4 Final (Dixon-Coles `w=0.75` + λ Shares)** | **`+0.06`** | **`2.093`** | **`2.826`** | **`0.336`** | **`0.1876`** | **`+0.0310`** | **`7.50`** |

- **Clean Sheet Skill:** Brier Skill Score improved ~13× from Phase 1 (`+0.0024 → +0.0310`).
- **Captaincy:** Model #1 pick averaged `7.50` pts/GW (`+2.08` over Phase 1, `+4.08` over naive 4-GW Form #1).
- **Methodology Limitation:** The public FPL API does not expose historical pre-deadline injury flags or team-strength snapshots, so walk-forward replay sets `status="a"` (`chance=100%`) to eliminate lookahead leakage. Consequently, Phase 4's active xG renormalization and penalty promotion show zero drift in the historical backtest and activate cleanly on live injury/suspension/override weeks.

### HiGHS MILP Optimizer (`src/engine/optimizer.ts` + `/api/fpl/optimize`)
- Exact modes: `Auto-Pick XI`, `Suggest Moves`, `5-GW Path`, `Wildcard Builder`, `Free Hit Builder`, and `Chip Timing Advisor` (including Wildcard upside rows)
- Differentiated reserve GKP vs. outfield bench weights (`benchWeights[0]` vs. outfield average, capped on 1-week no-cover Free Hit)
- Free-transfer-before-hit constraint (`freeUsed = min(transfers, ftBefore)`) and capped 5-FT end-horizon rollover (`ft_end`, preserving retained FTs on final-GW WC/FH)
- Unified `scorePlanWeightedObj` Hold-Baseline Dominance Guard, multiplier-based Active EO weighting, captain-variable pruning, and SHA-256 LRU server solve cache
- Co-Pilot constraints (Lock, Exclude, Minutes Overrides, Risk/EO weighting, FT Roll Value) with full 15-man Pitch Preview and non-destructive `Apply` / `Fork as New Draft`

### Template & Effective Ownership (EO%)
- Instant `Overall` ownership plus exact `Top 1K` / `Top 10K` and stratified `Top 100K` snapshots computed with exact multiplier-based Active EO (`sum(p.multiplier) / sampleSize * 100`, so benched players contribute `0%`)
- Live stratified sampling fallback when a snapshot is not yet available for the current Gameweek, with transparent `Exact` vs. `Sampled ±%` badges

## Automated Zero-DB Data Pipelines

No database or **Vercel environment variables** are required. Two GitHub Actions workflows share a `concurrency` group (`fpl-horizon-data-commit`, `cancel-in-progress: false`) and run `git pull --rebase origin main` before pushing:

1. **`.github/workflows/collect-template.yml` (Post-Deadline):**
   - Runs weekly (Saturday `18:00 UTC` or manual `workflow_dispatch`).
   - Collects exact Top 1K / Top 10K & stratified Top 100K Active EO snapshots (`scripts/collect-template.mjs` → `data/snapshots/`) and rolling 6-GW player form (`scripts/collect-form.mjs` → `data/form/latest.json`).
2. **`.github/workflows/collect-odds.yml` (Pre-Deadline):**
   - Runs on off-minute UTC crons (`23 16 * * 5`, `43 8 * * 6`, `23 15 * * 2`, `23 15 * * 3`) or manual `workflow_dispatch` (passes `--force`).
   - Executes `scripts/collect-odds.mjs` → `data/odds/latest.json` using the GitHub Actions secret `THE_ODDS_API_KEY` (zero Vercel env vars needed). Exits `0` cleanly when the key is unset, and includes a free FPL deadline guard that skips calling The Odds API whenever the next GW deadline is `> 48h` away.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript (`strict`)
- **Styling:** Tailwind CSS v4, `Plus Jakarta Sans` & `JetBrains Mono`, `lucide-react`
- **State:** Zustand (persisted to `localStorage` with quota guard & undo snapshots)
- **Solver:** `highs` (WebAssembly MILP solver via `serverExternalPackages`)
- **Tests:** Vitest & `tsx` walk-forward backtester

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Verification Commands

```bash
npm test                                                         # Vitest unit & HiGHS solver suite
npm run typecheck                                                # TypeScript strict check
npm run lint                                                     # ESLint
npm run build                                                    # Production build
npm run backtest                                                 # Walk-forward backtest (GW 6–latest)
npm run backtest -- --saveBaseline                               # Save baseline JSON to .cache/backtest/
npm run backtest -- --compare=.cache/backtest/baseline.json      # Compare run vs saved baseline
npm run backtest -- --noOdds                                     # xG-only A/B run (skip closing odds)
```

## Deploying to Vercel

1. Push the repository to GitHub (optionally add `THE_ODDS_API_KEY` under GitHub Repository **Secrets** for automated live odds collection).
2. Import the repository into Vercel (auto-detected as **Next.js**).
3. Leave Vercel environment variables empty and keep default build settings (`npm run build`).
   - `highs` WASM runtime is traced via `serverExternalPackages: ["highs"]`.
   - `data/snapshots/`, `data/form/`, and `data/odds/` are traced into API routes via `outputFileTracingIncludes` in `next.config.ts`.
   - Vercel Web Analytics (`@vercel/analytics/next`) activates automatically on deployment.

## Project Structure

```text
.github/workflows/
├── collect-template.yml # Post-deadline EO & 6-GW rolling form workflow
└── collect-odds.yml     # Pre-deadline odds workflow (off-minute UTC + 48h guard)
data/
├── form/latest.json     # Compact 6-GW rolling EWM form & decomposed minutes snapshot
├── odds/latest.json     # Weekly Dixon-Coles bookmaker odds snapshot
└── snapshots/           # Exact Top 1K / 10K & stratified 100K Active EO snapshots
scripts/
├── backtest.ts          # Walk-forward backtesting CLI (caches E0.csv & GW live JSON)
├── collect-form.mjs     # Node 20+ rolling 6-GW form collector
├── collect-odds.mjs     # Node 20+ The Odds API v4 collector (48h deadline guard)
└── collect-template.mjs # Node 20+ exact 1K/10K + stratified 100K EO collector
src/
├── app/
│   ├── api/fpl/         # bootstrap, fixtures, entry/[id], template, optimize routes
│   ├── icon.svg         # Brand favicon (FH)
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/          # Planner, pitch, list, ticker, captaincy, template, model info & optimizer views
├── engine/              # Rules, reconstruction, timeline, odds, projections, backtest, HiGHS optimizer
│   └── __tests__/       # Vitest suites
├── lib/                 # FPL proxy, form/odds snapshots, optimize cache, template sampler, visual helpers
├── store/               # Zustand planner store (undo snapshots, safe localStorage)
└── types/               # Strongly typed API & domain models
```
