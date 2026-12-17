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

**Status:** waiting for approval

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
