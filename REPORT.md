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

**Status:** approved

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

## Part 5 — project and construction

**Status:** approved

**What was built**

- **Project designer** (Projeler → "Proje tasarla", or the button on an owned plot's card in Arsalar; route `#/projeler/tasarla/<plot>`):
  - unit mix steppers per type (1+1, 2+1, 3+1, Lüks) with a buildable-area bar; "+" is disabled when the next unit would not fit;
  - target buyer (İlk evini alan / Aile / Yatırımcı / Üst gelir), quality, subcontractor (Ucuz / Standart / Premium), amenities (Otopark, Güvenlik, Spor salonu, Havuz, Bahçe), sale mode (Ön satış / Bitince satış / Elde tut);
  - each unit type shows its buyer fit (e.g. "+%3") and average price;
  - **live preview** computed only with packages/economy (`projectPreview`, called through game-core `previewProject` with the district demand, current listings, land cost and land-owner share): construction cost, duration and finish day, net revenue after VAT / deed fee / commission, the day the last unit sells, land cost, profit before and after corporate tax, monthly rent in hold mode, walk-off risk, per-unit defect risk and the soil the foundation is planned for;
  - the default design is the largest 2+1 project that fits both the plot and the cash.
- **Target buyer fit** (economy `buyers.ts`): each group has price and demand factors per unit type and quality, plus a bonus per wanted amenity. The fit is stored on every unit and used for its price, rent and time to sell.
- **Phases** foundation → structure → finishing → landscaping (20 / 40 / 30 / 10 % of the planned work). Progress is work time, not calendar time: delays stop the work clock (economy `site.ts`).
- **Seeded site events**, rolled at the start with the game RNG and hidden until they happen (then they charge their cost, add their delay and send an inbox message):
  - rebar price jump during the structure (extra cost);
  - rain during foundation or structure (3–10 day delay);
  - rock in the excavation: 90 % when the plot is really rock but the plan assumed another soil (no survey, or a cheap survey that was wrong), never when the plan expected rock; a single boulder otherwise (5 % without a detailed survey, 1 % with one);
  - subcontractor walks off (existing per-month risk): 15–30 day delay and a 15 % premium on the remaining work.
    The player sees the planned finish and the expected finish (planned + revealed delays); presale discounts use the expected finish.
- **Hidden defects:** each unit rolls a defect with the subcontractor's risk × a quality factor (cheap + economy 40 %, standard 8 %, premium + luxury 0.8 %). The completion inspection finds them ("teslim denetimi" message). For an unsold unit the player can **repair** it (60 % of the claim it avoids), **sell with disclosure** (8 % cheaper, no complaint) or **sell hiding it**. Sold without disclosure (including presold units, which are inspected too late), the buyer complains 2–6 game weeks after handover: a compensation claim of 5–15 % of the price is paid from cash and reputation drops by 1.5 points.
- **Sale modes:** presale lists every company unit at the start; completion lists every unit without a defect automatically when the building is finished (inside `advance`, so this also happens while the game is closed); hold leaves the units to the player (sell / rent per unit or in bulk on the project page).
- **Project page** (`#/projeler/<id>`): building drawing, progress, phase stepper, planned vs expected finish, total cost with site-event extras, target buyer and sale mode, the site events so far, and the unit table with status, price, defect flag and actions (40 rows per page).
- **game-core `advance` rewritten as a time-ordered event queue** (binary heap): survey results, site events, construction finish, sale closings, payments and complaints. Events applied in the window can schedule new ones (automatic listings at completion). Still analytic: nothing is simulated day by day, and `advance(s, a + b) = advance(advance(s, a), b)` holds (property tests with the new actions).
- **Save schema v3** with a v2 → v3 migration (existing projects become family / hold with no events; units get a neutral fit and no defect).
- New inbox messages: construction started, site event, defects found, buyer complaint.
- Navigating always starts a screen at the top; off-screen plot cards skip layout (`content-visibility`) to keep Arsalar fast.

**Tests**

- packages/economy 150, packages/game-core 90, apps/web 29 Vitest tests — all pass.
- Playwright (24 runs = 12 tests × desktop 1280×720 and phone 844×390), new in this part: **design → preview → build → presales close** — sets a design in the UI, checks the preview's cost, duration, net revenue and profit against `previewProject`, starts construction, checks the phase stepper and presale listings, closes the game for 600 game days (save time moved back), reopens and checks the finished building, all units sold and the cash equal to the same project simulated with game-core.
- `advance` benchmark: 30 real days for 5,000 units (with site events, defects and a completion-sale project) median 15.9 ms.

**Coverage:** packages/economy and packages/game-core 100% statements, branches, functions and lines.

**Render time with 5,000 units** (worst of 3 navigations, Playwright now uses one worker so the measurement does not share the CPU):

| Screen                   | 1280×720 | 844×390 |
| ------------------------ | -------- | ------- |
| Şehrim                   | 23,2 ms  | 23,9 ms |
| Arsalar                  | 59,5 ms  | 48,0 ms |
| Projeler                 | 33,3 ms  | 39,1 ms |
| Proje (500-unit project) | 33,3 ms  | 27,5 ms |
| Piyasa                   | 21,9 ms  | 23,0 ms |
| Şirketim                 | 31,3 ms  | 40,8 ms |
| Zenginler                | 27,2 ms  | 19,7 ms |

All under 100 ms (raw numbers in `reports/part-5/perf-*.json`).

**Screenshots** (`reports/part-5/`, each in `1280x720` and `844x390`, checked visually): `proje-tasarla-*` (designer with the default design), `proje-tasarla-secimler-*` (other buyer, cheap subcontractor, hold: profit, rent and risks change), `proje-tasarla-alt-*` (scrolled: risks and start button), `proje-detay-kusurlar-*` and `proje-detay-daireler-*` (finished project with found defects and repair / disclose / hide actions), `proje-detay-santiye-*` (site under construction after a walk-off), `projeler-*` (list with "proje bekleyen arsa"), `arsalar-*`, `arsalar-besiktas-*`, `pazarlik-*`, `pazarlik-karsi-teklif-*`, `pazarlik-anlasma-*`, `sehrim-*`, `inbox-*` (new messages), `piyasa-*`, `sirketim-*`, `zenginler-*`.

**Known limits**

- Units are sold at the market price with one click; sales agents, asking prices per unit type, buyer negotiation and bank loans come in Part 6.
- Site-event costs are charged when they happen even if cash is short, so cash can go below zero (loans arrive in Part 6). The preview shows these events as risks, not as cost.
- The preview prices completion-sale and hold projects at today's market; listings by other projects can change before the building is finished.
- Rented units with a hidden defect never cause a complaint; rebar jumps are one-off events, not a commodity market (Part 10).

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev                 # http://localhost:5173
pnpm --filter @tycoon/web e2e                 # builds, serves on :4173, runs Playwright (screenshots + perf)
```

## Part 6 — sales, rent, reputation

**Status:** waiting for approval

**What was built**

- **Prices per unit type** (Satış card on the project page): a stepper for each type from −20 % to +30 % of the market price. Above the market a unit sells later, below it faster; the card shows the price and the expected days to sell. Broker listings, completion listings and "Boştakileri sat" use these prices.
- **Sales office**: opened from the Satış card (setup ₺150.000 + ₺10.000 per unit), 1–5 sales agents at ₺45.000 per month each. The office adds 20 % listing demand and brings walk-in buyers: 2 leads per agent per month, scaled by reputation, at most 3 waiting. Leads are stored as an anchor time, so waiting buyers are computed in O(1) while the game is closed. The office closes itself (with an inbox message) when no unsold unit is left.
- **Buyer negotiation** with the same engine as plot negotiation (economy `negotiation.ts` now has one `respond` for both sides): each walk-in buyer has a name, a trait (inatçı / aceleci / şüpheci) with its own reserve and opening ranges, patience hearts and trait dialogue. The player names a price with a slider ("Fiyatı söyle"), the buyer counters, accepts or walks away; "Teklifi kabul et" closes at the buyer's last bid. Reputation moves every buyer's reserve. An agreed office sale closes after the usual deed time.
- **Rent and payroll are settled automatically**: rent accrues per whole game day and agent salaries are paid per whole day, both analytically (one formula per unit / office) on every tick, when the game is reopened after being closed, and just before a loan falls due. The manual "Kirayı tahsil et" button is gone.
- **Reputation** (0–100 %): delivery quality (economy −1, standard +0.5, premium +1.5, luxury +2.5 points), on-time delivery +2 points, lateness −0.6 points per week up to −6, complaints −1.5 points. It changes sale speed (×0.70 at 0 % to ×1.30 at 100 %), buyers' reserve prices, the loan rate (through the credit score) and how large a share land owners ask in floor-for-land deals. Şirketim shows the level and its current effects.
- **Bank loans with a credit score** (0–1000): reputation (400 points), leverage (300), history (150 base + 30 per repaid loan, −150 per late payment). New companies start at 650. Rate = 18 % + 0.2 % per missing point; debt limit up to 150 % of equity; 1 % origination fee; 6 / 12 / 24 month terms; simple interest on whole days. Loans can be repaid early (interest to date). At maturity the loan is repaid automatically from cash (rent and payroll are settled first); if cash is short the payment still goes out, cash goes negative and it counts as a late payment (credit history and inbox message). Debt appears in the net-worth breakdown.
- **Milestones** (first project, first building, first million = net worth ₺1 million above the starting capital): a card pops up with an illustration, the company, day and net worth; "Paylaş" uses the Web Share API with a 1080×1350 PNG when the device supports it, otherwise "Kartı indir" downloads the PNG.
- **Save schema v4** with a v3 → v4 migration: market pricing, no office, broker channel for past sales, no loans, clean credit, past first project / first building recorded as already seen.
- New inbox messages: reputation change at delivery, office closed, loan taken, loan repaid, late loan payment.

**Tests**

- packages/economy 191, packages/game-core 125, apps/web 32 Vitest tests — all pass.
- Playwright: 32 runs = 16 tests × desktop 1280×720 and phone 844×390, all pass. New in this part:
  - **new game → buy plot → design → build → sell all units**: a brand-new game with a fixed seed, buys the starter plot through negotiation, designs a hold project, starts it, closes the game until the building is done, lists every unit with "Boştakileri sat", closes the game for 200 days and checks that every unit is sold and paid, profit > 0 and profit = `projectPreview(...).profit` from packages/economy minus the site-event extra costs (the only cost the preview shows as a risk, not a cost), and the cash on screen.
  - **sales office**: open the office, hire an agent, wait for buyers, talk to a buyer, ask 110 %, accept the counter offer; the sale shows as "Ofis satışı".
  - **bank**: take a loan at the offered rate and amount, check cash and debt, repay early.
  - Earlier specs updated: milestone cards are closed where a test reaches them; the rent test now checks automatic settling on reopen.
- `advance` benchmark (5,000 units, 30 real days): median ≈ 26 ms (now also loan maturities and reputation-driven lead re-anchoring), under the 50 ms limit.

**Coverage:** packages/economy and packages/game-core 100 % statements, branches, functions and lines.

**Render time with 5,000 units** (worst frame of 3 navigations):

| Screen                   | 1280×720 | 844×390 |
| ------------------------ | -------- | ------- |
| Şehrim                   | 20,2 ms  | 22,9 ms |
| Arsalar                  | 47,6 ms  | 33,4 ms |
| Projeler                 | 33,5 ms  | 33,5 ms |
| Proje (500-unit project) | 31,9 ms  | 55,4 ms |
| Piyasa                   | 17,5 ms  | 24,8 ms |
| Şirketim                 | 55,3 ms  | 49,5 ms |
| Zenginler                | 28,3 ms  | 27,2 ms |

All under 100 ms (raw numbers in `reports/part-6/perf-*.json`).

**Screenshots** (`reports/part-6/`, each in `1280x720` and `844x390`, checked visually): `proje-satis-*` (Satış card: prices per type, office with agents and waiting buyers), `proje-satis-pazarlik-*` (walk-in buyer talk), `proje-satis-karsi-teklif-*` (counter offer after asking 120 %), `proje-satis-anlasma-*` (deal), `sirketim-*` (debt, payroll, reputation and its effects), `sirketim-banka-*` (credit score, rate, limit, loan quote, open loan), `kilometre-tasi-first-project-*`, `kilometre-tasi-first-building-*`, `kilometre-tasi-first-million-*` (milestone cards), `kilometre-tasi-paylasim-karti.png` (the 1080×1350 shareable image), plus the earlier screens retaken: `proje-detay-*`, `proje-tasarla-*`, `projeler-*`, `arsalar-*`, `pazarlik-*`, `sehrim-*`, `inbox-*`, `piyasa-*`, `zenginler-*`.

**Known limits**

- Until the server arrives (Part 9) all of this runs on the client: the first-million milestone and the automatic rent / payroll settling happen on the client tick and when the save is reopened.
- The lead rate of an office is recomputed when reputation or the agent count changes; buyers already waiting stay.
- One buyer talk at a time per project; a buyer who walks away is gone (the lead is used).
- A late loan payment drives cash below zero instead of rolling the loan over; there is no penalty interest or repossession.
- Sharing uses the Web Share API with files only where the browser supports it (most phones); desktop browsers download the PNG.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev                 # http://localhost:5173
pnpm --filter @tycoon/web e2e                 # builds, serves on :4173, runs Playwright (screenshots + perf)
```
