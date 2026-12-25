# FPL Horizon

A 5-to-8 Gameweek **Fantasy Premier League (2026/27)** transfer planner, analytics dashboard, Template/EO explorer, and **HiGHS MILP** optimizer built with Next.js, React, TypeScript, Tailwind CSS, and Zustand.

No login or database required — import any manager's live FPL squad by Team ID (or paste a full `fantasy.premierleague.com` entry URL), or load a live £100.0m Demo Template XI. Plans, watchlists, manual overrides, and theme preferences persist locally in `localStorage` with JSON import/export.

## Features

- **Exact 2026/27 FPL Rule Engine (`src/engine/`):**
  - Integer-tenths money math (no floating-point drift)
  - 5-FT rollover cap, `-4` hit calculation, and max-3-per-club & valid formation enforcement
  - Two-set chip system (`WC`, `FH`, `BB`, `TC` across Half 1 GW 1–19 and Half 2 GW 20–38) with WC/FH FT retention and consecutive-FH block (including GW19 → GW20)
  - Event-sourced multi-GW replay (`resolveTimeline`) with stale-transfer conflict detection and 1-click removal
  - Public-API reconstruction of banked free transfers and player selling prices
- **Poisson Multi-GW Projection Engine (`src/engine/projections.ts`):**
  - Club attack/defense ratings derived from live season `xG`/`xGC` (minutes-normalized) and team strengths
  - Per-GW `xPts` breakdowns (Appearance, Attack `xG`/`xA`, Clean Sheet, Goals Conceded, DefCon, Bonus) with manual expected-minutes overrides propagated across every view
- **Template & Effective Ownership (EO%):**
  - Instant `Overall` ownership plus exact `Top 1K` / `Top 10K` and stratified `Top 100K` snapshots collected via GitHub Actions (`scripts/collect-template.mjs`) into `data/snapshots/`
  - Live stratified sampling fallback when a snapshot is not yet available for the current Gameweek, with transparent `Exact` vs. `Sampled ±%` badges
- **HiGHS MILP Optimizer (`src/engine/optimizer.ts` + `/api/fpl/optimize`):**
  - Exact modes: `Auto-Pick XI`, `Suggest Moves`, `5-GW Path`, `Wildcard Builder`, `Free Hit Builder`, and `Chip Timing Advisor` (including Wildcard upside rows)
  - Captain-variable pruning, per-GW/total transfer caps, Hold-Baseline Dominance Guard, and SHA-256 LRU server solve cache
  - Co-Pilot constraints (Lock, Exclude, Minutes Overrides, Risk/EO weighting, FT Roll Value)
  - Full 15-man Pitch Preview with `NEW` tags and non-destructive `Apply` / `Fork as New Draft` workflow
- **QoL & Real PL Visuals:** Unified Player Detail Drawer (with Watchlist star + Squad Actions Bar + 2-click pitch swap highlight mode), `xG & CS%` sortable Fixture Ticker with club-click Market filter, 1-click Undo toast (`Ctrl+Z`), side-by-side `Compare Plans` modal, official 2026/27 jerseys/crests, Retina `500x500` player cutouts (`premierleague25` with fallbacks), and Dark/Light mode parity.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript (`strict`)
- **Styling:** Tailwind CSS v4, `Plus Jakarta Sans` & `JetBrains Mono`, `lucide-react`
- **State:** Zustand (persisted to `localStorage`)
- **Solver:** `highs` (WebAssembly MILP solver via `serverExternalPackages`)
- **Tests:** Vitest

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Verification Commands

```bash
npm test          # Vitest unit & HiGHS solver benchmark suite
npm run typecheck # TypeScript strict check
npm run lint      # ESLint
npm run build     # Production build
```

## Deploying to Vercel

This project requires **no environment variables** and **no database**.

1. Push the repository to GitHub.
2. Import the repository into Vercel (auto-detected as **Next.js**).
3. Keep default build settings (`npm run build`).
   - `highs` and its `highs.wasm` runtime are configured via `serverExternalPackages: ["highs"]` in `next.config.ts` and traced into `/api/fpl/optimize` automatically.
   - Bundled `data/snapshots/` files are traced into `/api/fpl/template` via `outputFileTracingIncludes`, with runtime caching in `os.tmpdir()` (in-memory fallback on read-only FS).
   - Vercel Web Analytics (`@vercel/analytics/next`) activates automatically on deployment.
   - GitHub Actions (`.github/workflows/collect-template.yml`) refreshes exact Top 1K / Top 10K and stratified Top 100K snapshots weekly post-deadline or via manual `workflow_dispatch`.

## Project Structure

```text
.github/workflows/       # Automated weekly template snapshot collector
data/snapshots/          # Compact GW template snapshots (exact 1K/10K + 100K)
scripts/                 # Node.js 20+ collector (collect-template.mjs)
src/
├── app/
│   ├── api/fpl/         # bootstrap, fixtures, entry/[id], template, optimize routes
│   ├── icon.svg         # Brand favicon (FH)
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/          # Modular planner, analytics, template, compare & optimizer views
├── engine/              # Pure deterministic FPL rules, reconstruction, timeline, projections, HiGHS optimizer
│   └── __tests__/       # Vitest suites
├── lib/                 # FPL API proxy, optimize SHA-256 cache, template sampler, visual helpers
├── store/               # Zustand planner store (with undo snapshot)
└── types/               # Strongly typed API & domain models
```
