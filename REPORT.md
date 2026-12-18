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

**Status:** approved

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

## Part 3 — web shell

**Status:** approved (user feedback: the interface and visuals should be fuller and more lively; addressed in Part 4)

**What was built** (`apps/web`, React 19 + Vite 7)

- Landscape-first shell (default layout targets 844×390; a media query scales it up from 1024 px wide): top bar, left nav, content, docked inbox column, bottom news ticker. Safe-area padding for notched phones.
- Left nav: Şehrim, Arsalar, Projeler, Piyasa, Şirketim, Zenginler (hash routes `#/sehrim` …).
- Top bar: cash, net worth in USD, rich-list rank, game day, inbox button with unread badge.
- Inbox: one docked side panel with every notification (newest first, mark one / all read). It narrows the content column instead of covering it; refused actions show an inline, dismissible notice. No blocking popups.
- News ticker built only from real state: latest company news, the reference USD/TRY rate, each district's 2+1 price, demand and open listings.
- Screens (read-only in this part; actions arrive with Parts 4–6): Şehrim (placeholder skyline, container office, per-district counts), Arsalar (plot table with district filter, survey status), Projeler (progress, unit status counts, cost), Piyasa (district prices per unit type, demand, listings), Şirketim (net worth breakdown, rent rate, pending rent with a working "Kirayı tahsil et" button), Zenginler (rich list, opens scrolled to the player).
- State: game-core state held in a React context, restored from IndexedDB and advanced with `advance()` by the real time since the save was written; the clock then ticks every second; autosave every 10 s, on hide and after every action.
- Design: light, high contrast, Rubik (self-hosted via @fontsource), yellow #FFC21A, blue #1F6FB2, terracotta #D9542B. All art is placeholder SVG in `apps/web/src/assets/placeholder/` (sizes in its README).
- packages/economy: `formatUSD`, `kurusToUsdCents`, generic `formatMoneyCompact` / `formatMoneyFull`; compact amounts now use a no-break space ("₺1,84 Mn") so a value never wraps; `REFERENCE_USD_TRY_KURUS` (₺42,50) until the shared FX market in Part 10.
- packages/game-core: `netWorth` (cash + receivables + land + work in progress + finished units, nothing counted twice), `netWorthUsdCents`, `richList`, `playerRank`; 20 fictional NPC holdings from $3,2 Mr down to $390.000 (no real names).

**Tests**

- packages/economy 101, packages/game-core 62, apps/web 13 Vitest tests — all pass.
- Playwright (16 runs = 8 tests × desktop 1280×720 and phone 844×390): new game on first visit, nav to every screen, docked inbox keeps the screen usable, IndexedDB persistence across reload, save advanced on open (a construction finishes while away and is reported in the inbox), rent collection, screenshots, render-time measurement.

**Coverage:** packages/economy and packages/game-core 100% statements, branches, functions and lines.

**Render time with 5,000 units** (`e2e/perf.spec.ts`; company with 5,000 units, 3,000 rented, 1,000 listed; worst of 3 navigations per screen; "frame" = navigation start → next animation frame after React commit; production build, headless Chromium, no CPU throttling):

| Screen    | 1280×720 | 844×390 |
| --------- | -------- | ------- |
| Şehrim    | 10,2 ms  | 16,6 ms |
| Arsalar   | 18,0 ms  | 18,6 ms |
| Projeler  | 18,6 ms  | 16,8 ms |
| Piyasa    | 13,8 ms  | 12,5 ms |
| Şirketim  | 22,5 ms  | 20,0 ms |
| Zenginler | 15,6 ms  | 13,4 ms |

All under the 100 ms limit (raw numbers in `reports/part-3/perf-*.json`).

**Screenshots** (`reports/part-3/`, checked visually at both sizes): `sehrim-*.png`, `arsalar-*.png`, `projeler-*.png`, `piyasa-*.png`, `sirketim-*.png`, `zenginler-*.png`, `inbox-*.png` — each in `1280x720` and `844x390`.

**Known limits**

- Screens are read-only except rent collection and inbox; buying plots, surveys and projects get their UI in Parts 4–5.
- Rich-list NPC wealth is static until rivals act in Part 11; net worth uses a fixed reference USD/TRY rate until Part 10.
- Long tables scroll inside the content area on a phone (Arsalar shows ~9 rows at 844×390).
- Portrait orientation is not designed for; Part 12 locks the app to landscape.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev                 # http://localhost:5173
pnpm --filter @tycoon/web e2e                 # builds, serves on :4173, runs Playwright (screenshots + perf)
```

## Part 4 — land and negotiation (+ visual overhaul)

**Status:** waiting for approval

**What was built**

- **Istanbul districts:** Kadıköy, Üsküdar, Beşiktaş, Ataşehir, Esenyurt, each with its own accent colour, drawn on an illustrated placeholder map (shores, Bosphorus, bridges, metro line, animated water and boat). The map shows the player's plots as pins and a crane over districts with an active site; on Arsalar the districts are clickable and filter the plot list.
- **Plot cards:** area, emsal (zoning), floor limit, metro distance, title deed status (Temiz / Hisseli / İpotekli, which changes the asking price), corner, district demand bar, soil survey status and result, current asking price, the owner with portrait and trait.
- **Soil survey from the card:** "Hızlı" (cheap, can be wrong) or "Detaylı"; the result appears on the card with its source ("hızlı etüt, yanılabilir").
- **Negotiation with the plot owner NPC** (packages/economy `negotiation.ts`, used through game-core reducers `makeOffer`, `walkAway`, `requestFloorForLand`, `acceptFloorForLand`):
  - traits İnatçı / Aceleci / Şüpheci set the hidden reserve price (never shown), patience, concession speed and how much a lowball hurts;
  - offer slider from 50 % to 100 % of the current ask, counter offers that move the ask toward the offer but never below the reserve, "İstenen fiyata al", "Masadan kalk";
  - a lowball costs extra patience; at zero patience the owner refuses to talk for 3 game days (evaluated lazily from the clock, no timers), then patience is restored;
  - floor-for-land (kat karşılığı): the owner names a share of the units (trait-based, better reputation lowers it); accepting takes the plot without cash, and when a project is built the owner's share of every unit type is marked `landowner` (never sold, rented or counted in net worth; land counts only for the company's share).
- **Dialogue:** all owner lines in Turkish in a separate file, `apps/web/src/i18n/dialogue.tr.ts` (greeting, counter, insulted, refused, accepted, floor-for-land, still refusing; several variants per trait).
- **Save schema v2** with a v1 → v2 migration: plots become clean-title, no land share, and market plots get a seller rolled deterministically from the game seed and plot id.
- **Visual overhaul (user feedback on Part 3):** dark navy shell with yellow accents, icon stat chips in the top bar, blueprint-grid background, cards with district colour strips, shadows and entry animations; Şehrim with the map, a first-steps checklist and recent news; Projeler with building illustrations whose floors rise with progress (crane while active) and a stacked unit-status bar; Piyasa with price and demand bar charts; Şirketim with a net-worth donut and asset counters; Zenginler with a podium, avatars, medals and a "Senin yerin" card with the gap to the next company; inbox with an icon per message. All animation is off under `prefers-reduced-motion`.
- **Test hygiene fix:** fast-check 5 returns a Promise from `fc.assert`; every property test is now awaited, and the lint rule `@typescript-eslint/no-floating-promises` is on so an un-awaited property can never pass silently again.

**Tests**

- packages/economy 116, packages/game-core 73, apps/web 22 Vitest tests — all pass.
- Playwright (22 runs = 11 tests × desktop 1280×720 and phone 844×390), new in this part: **"buy a plot after two counter offers"** (expected counters and final price computed with game-core, checked against the UI, cash and inbox), lowball → refusal for 3 days, floor-for-land deal without cash; plus all Part 3 tests, screenshots and render-time measurement.

**Coverage:** packages/economy and packages/game-core 100% statements, branches, functions and lines.

**Render time with 5,000 units** (worst of 3 navigations; same method as Part 3):

| Screen    | 1280×720 | 844×390 |
| --------- | -------- | ------- |
| Şehrim    | 13,0 ms  | 16,0 ms |
| Arsalar   | 30,1 ms  | 43,3 ms |
| Projeler  | 20,7 ms  | 31,1 ms |
| Piyasa    | 14,2 ms  | 14,5 ms |
| Şirketim  | 24,8 ms  | 25,6 ms |
| Zenginler | 16,0 ms  | 19,9 ms |

All under 100 ms (raw numbers in `reports/part-4/perf-*.json`).

**Screenshots** (`reports/part-4/`, each in `1280x720` and `844x390`, checked visually): `sehrim-*`, `arsalar-*`, `arsalar-besiktas-*` (map filter + district card), `pazarlik-*` (negotiation start), `pazarlik-karsi-teklif-*` (after a counter offer, floor-for-land offer shown), `pazarlik-anlasma-*` (deal closed), `projeler-*`, `piyasa-*`, `sirketim-*`, `zenginler-*`, `inbox-*`.

**Known limits**

- The map, portraits and building drawings are placeholders (documented in `apps/web/src/assets/placeholder/README.md`); Part 7 replaces Şehrim with the PixiJS city view.
- On a phone the Arsalar mini map is small (labels ~8 px); the district chips above the list do the same filtering.
- Plots never come back to the market after purchase and no new plots are listed yet; the owner's trait is shown, the reserve price is not.
- Designing and starting a project from the UI comes in Part 5 (the landowner share is already applied by `startProject`).

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev                 # http://localhost:5173
pnpm --filter @tycoon/web e2e                 # builds, serves on :4173, runs Playwright (screenshots + perf)
```
