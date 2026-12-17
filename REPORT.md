# Build report

## Part 0 — rules and skeleton

**Status:** approved

**What was built**

- docs/PLAN.md: the master prompt saved verbatim (single source of truth).
- CLAUDE.md: project rules, exactly as specified.
- docs/GDD.md: design summary.
- pnpm monorepo (pnpm 10.28, Node 22): `apps/web` (React 19 + Vite 7), `packages/economy`, `packages/game-core`.
- Shared tooling: `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), flat ESLint 9 config with typescript-eslint strict + Prettier, Vitest 3 (v8 coverage, 100% line threshold on packages/*), Playwright 1.63 (`@playwright/test`) in every workspace. fast-check added to packages/economy for Part 1.
- apps/web: minimal React entry that renders the game title, a unit test and a Playwright smoke test at 1280x720 and 844x390.

**Tests**

- packages/economy: 1 test (entry loads, empty public surface).
- packages/game-core: 1 test (entry loads, empty public surface).
- apps/web: 1 Vitest test + 2 Playwright runs (desktop, phone landscape) — all pass.

**Coverage**

- packages/economy and packages/game-core contain no executable lines yet (0/0). The 100% line threshold was verified to fail the run when an uncovered function is added.

**Screenshots:** none required for this part.

**Known limits**

- Packages are intentionally empty; formulas start in Part 1, state in Part 2, UI shell in Part 3.
- apps/server is not created until Part 9 (per plan).

**Commands**

```
pnpm install
pnpm -r typecheck
pnpm -r lint
pnpm -r test
pnpm --filter @tycoon/web dev        # http://localhost:5173
pnpm --filter @tycoon/web e2e        # Playwright smoke test
```

## Part 1 — economy formulas

**Status:** approved

**What was built** (`packages/economy`, pure and deterministic: no I/O, no clock, randomness only through an injected seeded `Rng`)

- `economy.config.ts`: every tunable number, each with a comment (plot factors, unit sizes, saturation, quality / subcontractor / amenity costs, construction speed, presale discounts, rent yields, tax rates, soil and survey parameters).
- `rng.ts`: serialisable mulberry32 generator (`createRng`, `mulberry32Step`, `randomInt`, `rollBp`).
- `money.ts`: TL ↔ kuruş, rounding division (half away from zero), `mulDiv`, `applyBp(s)` with a single rounding, min/max/clamp/sum, tr-TR formatting `formatTL` ("₺1,84 Mn", "₺3,2 Mr", "₺2,5 Tn", carry 999,6 Mn → "₺1 Mr") and `formatTLFull` ("₺1.840.000", "₺845,50").
- `plot.ts`: effective emsal (zoning emsal capped by floor limit × max ground coverage), buildable m², plot price = area × district base price × emsal factor × metro factor × corner factor.
- `demand.ts`: unit types 1+1 / 2+1 / 3+1 / luxury, saturation drop proportional to months of supply on sale (capped), unit market price, time-to-sell from the sales queue and asking premium/discount.
- `construction.ts`: cost = gross m² × base cost × quality × subcontractor + amenities; duration from size, quality and subcontractor speed; walk-off risk per project and a seeded walk-off roll (whether and on which day).
- `sales.ts`: presale (discount grows with months to completion, down payment at signing, rest at delivery) vs completion sale (all cash at signing), sales commission, monthly rent from yield, rent for N days, implied yield.
- `tax.ts`: title deed fee (2% buyer + 2% seller), residential VAT (10% under 150 m² net, 20% at/above), VAT from net or gross, corporate tax 25% with loss carry-forward.
- `survey.ts`: cheap (flat price, 25% chance of reporting a wrong soil type) vs detailed (fixed + per m², never wrong) survey, seeded `runSurvey`, soil foundation cost adjustment.

**Tests:** packages/economy 98 tests in 11 files (including fast-check property tests); packages/game-core 1; apps/web 1. All pass.
Required properties (`test/properties.test.ts`): costs never negative; more saturation never raises price; presale never pays more than completion sale (price, net proceeds and cash at signing). Extra properties: plot price monotone in metro distance and emsal, time-to-sell never shrinks with more supply, `divRound` error ≤ half a unit.

**Coverage:** packages/economy 100% statements, branches, functions and lines. packages/game-core has no executable lines yet.

**Screenshots:** none (no UI change).

**Known limits**

- District base prices and demand numbers are data and arrive with the districts in Part 4; tests use sample values.
- Market cycles and reputation effects on sale speed are not part of these formulas yet (Parts 6 and 10).
- `randomInt` uses multiply-shift mapping; its bias is below 2⁻³² × max and irrelevant for game use.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/economy test     # with coverage table
```

## Part 2 — game state and time

**Status:** waiting for approval

**What was built** (`packages/game-core`, depends only on `@tycoon/economy`)

- `types.ts`: serialisable `GameState` — company, cash (bigint kuruş), districts, plots, projects, buildings, units, reputation (bp), inbox, game clock (`nowMs`, `msPerGameDay`, default 60,000 = 1 game day per real minute, configurable per game), seeded RNG state and id counter.
- `game.config.ts` + `newGame.ts`: the five Istanbul districts (Kadıköy, Üsküdar, Beşiktaş, Ataşehir, Esenyurt) with land prices, unit prices and monthly demand per unit type; 6 seeded market plots per district plus 2 small starter plots in Esenyurt so a ₺10M company can afford its first project; ₺10M start cash.
- `reducers.ts` (pure, never mutate, throw `GameError` with a code):
  `buyPlot` (asking price + buyer tapu fee), `commissionSurvey` (cost now, result rolled with the state RNG, revealed on completion), `startProject` (mix must fit buildable area; cost incl. foundation for the reported soil; units created), `sellUnit` (presale if under construction, completion sale if built; price with saturation, VAT, seller tapu fee and commission from packages/economy; closing time from time-to-sell), `rentUnit`, `collectIncome`, plus `markRead`.
- `advance.ts`: `advance(state, elapsedMs)` collects every event already scheduled in the window (survey done, construction finished, sale closed, payment due) and applies them in a total order (time, kind, entity, index). No per-day loop. Rent is a rate: accrued rent is computed from each lease's start on collection, so collecting often or rarely gives the same total.
- `selectors.ts`: pending income, monthly income rate, receivables, unread messages. `market.ts`: units on sale, unit value.
- `save.ts`: `saveGame` / `loadGame` to JSON (bigints encoded as `{"$bigint": "…"}`), `schemaVersion` 1, `migrate()` hook with an injectable migration registry, shape check on load.
- Balance change: `BASE_CONSTRUCTION_COST_PER_M2` in economy.config.ts lowered from ₺26,000 to ₺22,000 per gross m² so district land prices leave a ~20% margin on a reference project.

**Tests:** packages/game-core 54 tests (10 files); packages/economy 98; apps/web 1. All pass.

- Property: `advance(s, a + b)` deep-equals `advance(advance(s, a), b)` for 300 random reachable states (seeded new game + up to 60 random buy / survey / build / sell / rent / collect / wait actions; both 1 s and 60 s day lengths) and random splits up to 400 game days each; a second property splits one window into up to 12 parts.
- Property: save → load round-trips 100 random states exactly.
- Benchmark: a 5,000-unit company (1,250 rented, 1,800 presale listings, 6 projects under construction) advanced by 30 real days (43,200 game days): **median 6–9 ms** over 5 runs (limit 50 ms). `collectIncome` on the same company: ~3.5 ms.

**Coverage:** packages/economy 100% (all metrics); packages/game-core 100% statements, branches, functions, lines.

**Screenshots:** none (no UI change).

**Known limits**

- Construction cost is paid in full at start (phased payments and site events come in Part 5). A wrong cheap survey has no cost effect yet; the surprise is Part 5.
- Corporate tax is not charged yet (periodic statements arrive in Part 11); VAT, tapu fees and commission are deducted per sale.
- Each reducer copies the units record (O(n)); one action on a 5,000-unit company takes about 2 ms, but setting up thousands of actions one by one is slow (the benchmark setup takes ~7 s). Bulk actions in Part 8 will batch.
- Hidden values (true soil, pending survey result) live in the state; they become server-only in Part 9.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/game-core test   # includes the benchmark output
```
