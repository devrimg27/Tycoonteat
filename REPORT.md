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

**Status:** approved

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

## Part 7 — city view

**Status:** approved

**What was built**

- **Şehrim is now an isometric PixiJS city** of the player's real plots and buildings, read from GameState. The old Istanbul map is gone. District chips (with plot counts) switch the district. Plots sit in 2×2-lot blocks between roads, filled from the centre in purchase order. Empty tiles get grass and trees, so a small company still sees a street. A district with no plots shows "Bu ilçede henüz arsan yok." with a link to Arsalar.
- **Each site shows its phase**:
  - an empty lot;
  - a dug foundation (excavation and foundation phases);
  - a concrete frame that rises floor by floor (frame phase);
  - cladding that climbs over the frame (envelope and finishing phases);
  - a finished building, with walls tinted by quality and a roof.
  - An animated tower crane stands on every active site. Its jib swings and stops when the site is done.
- **Tap a building or site to open its card**: plot number, district, floors and quality, stage and progress bar, and unit counts by status. The card's button goes to the project ("Projeye git") or to the design screen for an empty plot ("Proje tasarla"). Drag pans and does not open a card. The view supports pinch zoom, the mouse wheel, and the + / − / "Tümünü göster" buttons. The same lots are also listed in a screen-reader list.
- **One sprite atlas** (`apps/web/public/art/city/atlas.png` + `atlas.json`, Pixi format, 2× resolution, anchors in the JSON). It holds 16 placeholder frames, generated by `apps/web/scripts/build-atlas.ts`. Real art replaces them by swapping these two files, as long as the frame names, sizes and anchors stay. See `docs/ART.md` for the sizes, anchors, naming and how each stage is drawn.
- **Performance work**:
  - The scene updates in place when the state changes and rebuilds only when the grid changes.
  - Ground, objects and crane jibs are separate render groups.
  - The Pixi event system is off; hit-testing uses our own pure functions.
  - The view renders on demand: cranes step at 30 Hz, and nothing redraws while the city is still.
  - The game tick runs as a React transition.
  - TopBar net worth and the Şehrim summaries are memoized.
- The pure scene math is in `apps/web/src/city/scene.ts`: layout, projection, phase→look, camera fit, zoom and hit-testing.

**Tests**

- packages/economy 191, packages/game-core 125, apps/web 44 Vitest tests (12 new for the city scene), all pass.
- Playwright: 42 runs = 21 tests × desktop 1280×720 and phone 844×390, all pass. New tests:
  - `city.spec.ts`: taps real canvas coordinates of a finished building, an active site and an empty lot, and checks each card and its link. It also checks that dragging pans without opening a card, checks zoom in, zoom out and fit, and switches district to see the empty message and the accessible list.
  - `city-perf.spec.ts`: the fps measurement below.

**Coverage:** packages/economy and packages/game-core 100 % statements, branches, functions and lines.

**Measured fps** (200 buildings, 111 of them active sites with cranes, whole district in view, CDP `Emulation.setCPUThrottlingRate` 4×, 5 s of requestAnimationFrame each; raw data in `reports/part-7/fps-*.json`):

| Viewport | Idle (cranes moving) | While dragging |
| -------- | -------------------- | -------------- |
| 844×390  | 59,6 fps             | 59,4 fps       |
| 1280×720 | 54,2 fps             | 50,8 fps       |

The phone viewport meets 60 fps; over 5 runs it measured 58 to 60 fps. The 1280×720 desktop viewport does **not** reach 60 fps in this environment: it varied from 54 to 59 fps idle and 48 to 57 fps while dragging. The evidence says the limit is the container's software WebGL (SwiftShader, no GPU), not our code:

- An empty WebGL canvas of the same size holds 60 fps.
- The city holds 60 fps without the 4× CPU slowdown.
- Our JavaScript takes about 1.5 ms per frame.
- A lower canvas resolution raised the fps.

On a real device with a GPU the desktop size should be at 60 fps, but I could not measure that here.

**Render time with 5,000 units** (worst frame of 3 navigations):

| Screen                   | 1280×720 | 844×390 |
| ------------------------ | -------- | ------- |
| Şehrim                   | 27,9 ms  | 27,8 ms |
| Arsalar                  | 48,6 ms  | 34,1 ms |
| Projeler                 | 25,8 ms  | 22,7 ms |
| Proje (500-unit project) | 23,0 ms  | 28,1 ms |
| Piyasa                   | 13,0 ms  | 13,5 ms |
| Şirketim                 | 58,9 ms  | 43,5 ms |
| Zenginler                | 20,2 ms  | 18,2 ms |

**Screenshots** (`reports/part-7/`, each in `1280x720` and `844x390`, checked visually):

- `sehrim-*`: a new company with one site and crane;
- `sehrim-sehir-*`: 40 plots in all phases;
- `sehrim-bina-karti-*`: building card;
- `sehrim-santiye-karti-*`: site card;
- `sehrim-yakin-*`: zoomed in;
- `sehrim-bos-ilce-*`: empty district;
- `sehrim-200-bina-*`: 210 plots, 200 projects.

The other screens were retaken in the same folder.

**Known limits**

- Crane jibs are drawn in a layer above all buildings, so a jib can overlap a taller building behind it. This keeps the draw order cheap.
- Cranes animate at 30 Hz steps (the view renders on demand), not every frame.
- Drawn floors are capped (at most 14, and at least 40 % of the real height), so a 40-floor tower is drawn shorter. The card shows the real floor count.
- Each plot is drawn as one lot of the same size, whatever its m². Only the player's own plots are shown; there are no rival or neutral buildings yet.
- The sprites are vector placeholders; real art comes later by swapping the atlas files.
- Desktop-size fps under 4× slowdown is below 60 in this GPU-less container (see above).

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev                 # http://localhost:5173 → Şehrim
pnpm --filter @tycoon/web e2e                 # builds, serves on :4173, runs Playwright (screenshots, perf, fps)
cd apps/web && node scripts/build-atlas.ts    # regenerate the placeholder atlas
```

## Part 8 — managers and automation

**Status:** approved

**What was built**

- **Managers** (`packages/economy/src/managers.ts`, `packages/game-core/src/managers.ts`).
  - Two roles: site chiefs (şantiye şefi) and general managers (genel müdür).
  - Each manager has a name, a trait (risk-taker, saver or salesperson), a level from 1 to 5 with experience points, and a monthly salary demand.
  - Candidates come from a recruiter search (₺25.000 fee, 4 candidates).
  - Salaries depend on role, level and trait, with ±10 % spread, rounded to ₺100.
  - On a level up the manager asks for a higher salary and the inbox says so.
  - Firing pays the salary owed plus one month of severance.
  - Salaries are settled together with rent and agent pay.
- **District policies.** For each district the player sets:
  - allowed qualities, subcontractors and sale modes;
  - whether the general manager may start projects;
  - whether the site chief may pay for overtime;
  - whether defective units may be sold with disclosure;
  - a cash reserve the managers never spend into.

  The player can save one district or apply the same policy to all districts.

- **General managers** pick a project for every idle plot of their district, but only within the policy, guided by their trait:
  - a risk-taker maximises profit;
  - a saver maximises return on cost and keeps an extra buffer;
  - a salesperson maximises sales speed and prices 3 % higher.

  Higher levels compare more buyer groups. A manager who lacks cash or finds no profitable plan waits, and tries again at the next payment or player action.

- **Site chiefs.**
  - At project start they shorten site-event delays and lower the defect chance (by level).
  - When a site event is revealed they may buy overtime within policy and trait: a risk-taker always does, a salesperson does for presold projects, a saver never does.
  - At completion they repair defects. A saver may instead sell a defective unit with disclosure, if the policy allows it.
- **Decisions run inside the deterministic simulation.** Decisions happen at fixed points: after player actions, and inside `advance()` at site events, completions and payments. So `advance(a+b) == advance(advance(a), b)` still holds, and offline progress stays event-driven.
- **Bulk actions** (Projeler → "Toplu işlemler"):
  - one template on many plots, each filled to its buildable area;
  - "Tümünü hızlandır": speed up every site, earliest first, while cash lasts.

  A single site can be sped up from its project page. Overtime costs 15 % of the remaining build cost and cuts the remaining time by 25 %, at most twice per project.

- **Inbox.** One "Yöneticilerinin bugünkü kararları" digest per game day, updated in place (no spam). The last 200 decisions are kept and the latest are listed under Şirketim → Yönetim.
- Save schema v5, with a migration from v4.

**Policy test:** an automated company over 90 game days never violates a player policy. The test uses fast-check: 40 runs with a fixed seed, 4 districts, and random traits, levels, policies and cash. It took 226 manager decisions of all 4 kinds (start project, speed up, repair, disclose) and had 0 violations. In every run each project matches its district policy, overtime is used at most twice, and disclosure happens only where allowed.

**Tests**

| Package / suite    | Tests                              |
| ------------------ | ---------------------------------- |
| packages/economy   | 206 passed                         |
| packages/game-core | 150 passed                         |
| apps/web unit      | 48 passed                          |
| Playwright e2e     | 50 passed (25 tests × 2 viewports) |

The new e2e tests are in `managers.spec.ts`:

- hiring a general manager starts a project, and the digest and the policy are saved;
- bulk build on 3 plots, then speed up all sites;
- a single speed-up.

**Coverage:** packages/economy and packages/game-core 100 % statements, branches, functions and lines.

**Performance:**

- `advance` over 30 real days for 5,000 units: median 23 ms.
- City fps on the phone viewport: 59,6 fps idle and 59,4 fps while dragging.

**Screenshots** (`reports/part-8/`, each in `1280x720` and `844x390`, checked visually):

- `sirketim-yonetim-*`: managers, candidates, policies;
- `sirketim-adaylar-*`: candidates;
- `sirketim-politika-*`: policy form;
- `sirketim-kararlar-*`: recent decisions;
- `projeler-toplu-*`: bulk actions;
- `proje-hizlandir-*`: speed-up on a project page;
- `inbox-yonetici-*`: daily digest.

All earlier screens were retaken in the same folder.

**Known limits**

- General managers only build on plots the player already owns; they do not buy land.
- A waiting general manager retries at payments and player actions. Rent income alone does not wake them.
- A site chief's shorter delays apply to projects started while the chief works in that district.
- Overtime moves the finish date, but presale handover payments keep their contract dates.
- The decision log keeps the last 200 decisions.
- Everything still runs in the browser; the server arrives in Part 9.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web dev      # http://localhost:5173 → Şirketim → Yönetim, Projeler → Toplu işlemler
pnpm --filter @tycoon/web e2e      # builds, serves on :4173, runs Playwright (incl. managers.spec.ts)
```

## Part 9 — server and cloud save

**Status:** approved

**What was built**

- **apps/server** (`@tycoon/server`): Fastify, PostgreSQL through Drizzle with SQL migrations (`apps/server/migrations`), and Redis.
  - Tables: `accounts`, `sessions`, `games`, `idempotency_keys`.
  - Docker Compose at the repo root runs `db`, `redis`, `server` and a daily `backup` service.
- **Auth.**
  - Every new device gets a guest account and a game.
  - The guest can link an email and password (scrypt) or Google. Google ID tokens are checked against Google's keys with `jose`.
  - Signing in on another device opens the same game.
  - Sessions: a random 32-byte token. The database stores only its SHA-256, and Redis caches it.
  - Email login is rate limited per email and per IP.
- **The server runs the game.**
  - The client sends intents (`POST /api/game/actions`). There are 31 intent types with strict parsing in game-core `parseIntent`; money travels as digit strings.
  - The server applies them with game-core `applyIntent`, the same reducers as before plus managers and milestones.
  - Real time passes on the server through `passTime`, which is analytic: the same O(1)-per-source offline progress as before.
  - The client only shows the server's state and previews built with packages/economy. It no longer simulates anything.
- **Concurrency and idempotency.**
  - Every action carries the state `version` and an `Idempotency-Key`.
  - A stale version gets 409 with the current game.
  - The same key with the same body replays the stored answer. The same key with another body gets 422.
  - Actions lock the game row (`FOR UPDATE`) inside a transaction.
  - A refused action (422 with the game's error code) changes nothing.
- **Sync.**
  - The client fetches the game every 5 s while the tab is visible.
  - Actions are queued, and network failures are retried up to 3 times with the same key.
  - The server writes a checkpoint when the stored state is older than 60 s or a milestone has just been reached. The version stays unchanged.
- **Import of the old local save.** On first visit, an IndexedDB save from before Part 9 is imported once into the new guest account. The import has its own idempotency key and runs only while the account has no actions. The local copy is then deleted.
- **Backups.** `apps/server/scripts/backup.sh`:
  - writes `pg_dump | gzip` through a `.partial` file;
  - deletes dumps older than `BACKUP_KEEP_DAYS`;
  - is run daily by the compose `backup` service into `./backups`.
- **UI.**
  - New tab Şirketim → Hesap: guest warning, link email, Google button (when `GOOGLE_CLIENT_ID` is set), sign in to another device's game, sign out.
  - An offline screen with "Tekrar dene".
  - Negotiation buttons wait for the owner's answer before the next offer.

**Tests required by the plan**

- **A tampered request cannot change cash** (`apps/server/test/game.test.ts`, 8 cases). Extra fields, a cash field, negative or fractional money, an unknown intent, an invalid id, a stale version and an oversized list are all refused, and the cash in the database stays the same.
- **A new device on the same account restores the exact state.** After an email login, the server test compares `saveGame` byte for byte. The e2e `account.spec.ts` links an email, signs in from a fresh browser context, gets the same company, projects and units, and an action on one device shows on the other.
- **Login under 5 seconds with 5,000 units** (`login-perf.test.ts`). It measures email login plus `GET /api/game` over real HTTP with gzip: **248 ms**, with a 1.58 MB JSON response.

**Tests**

| Package / suite    | Tests                               |
| ------------------ | ----------------------------------- |
| packages/economy   | 206 passed                          |
| packages/game-core | 193 passed                          |
| apps/server        | 46 passed (real PostgreSQL + Redis) |
| apps/web unit      | 61 passed                           |
| Playwright e2e     | 54 passed (27 tests × 2 viewports)  |

- The server tests cover auth, Google (real RS256 tokens against a local JWKS), clock and checkpoints, idempotency, version conflicts, tampering, cross-account access, import, cleanup, backup and restore, config and login time.
- game-core adds a property test: `passTime` split into any number of steps gives the same state as one step.

**Coverage:** packages/economy and packages/game-core 100 % statements, branches, functions and lines.

**Screen render time** (5,000 units, worst of 3, now with the state from the server): every screen commits in at most 31 ms.

**Screenshots** (`reports/part-9/`, each in `1280x720` and `844x390`, checked visually):

- `sirketim-hesap-misafir-*`: guest account;
- `sirketim-hesap-bagli-*`: linked email;
- `cevrimdisi-*`: server unreachable.

All earlier screens were retaken in the same folder, played through the server.

**Known limits**

- The one-time import trusts the local save from before Part 9. It can be turned off with `ALLOW_LOCAL_IMPORT=false`, and imported accounts are flagged (`accounts.imported_local_save`).
- Google sign-in in the browser is not tested here: there is no client ID, and accounts.google.com is not reachable from this sandbox. The server side is tested with signed tokens.
- No email verification and no password reset yet.
- Sync sends the whole game state every 5 s, gzip compressed. With 5,000 units this is 1.58 MB of JSON before compression.
- The time of the `first_million` milestone depends on when the server looks at the game. A checkpoint is written as soon as a milestone appears.
- Building the server image inside this sandbox needed the sandbox proxy's CA certificate, added through a scratch Dockerfile variant only. The committed Dockerfile is the normal one.

**Commands**

```
pnpm install
docker compose up -d db redis                  # PostgreSQL :5432, Redis :6379
pnpm -r typecheck && pnpm -r lint && pnpm -r test
export DATABASE_URL=postgres://tycoon:tycoon@localhost:5432/tycoon REDIS_URL=redis://localhost:6379
pnpm --filter @tycoon/server db:migrate
pnpm --filter @tycoon/server dev               # API on :3000
pnpm --filter @tycoon/web dev                  # http://localhost:5173 (proxies /api to :3000)
pnpm --filter @tycoon/web e2e                  # starts a test API on :3100 and the built app on :4173
docker compose up -d --build                   # everything incl. the daily backup into ./backups
```

## Part 10 — shared markets

**Status:** approved

**What was built**

- **One global market on the server** for USD/TRY, EUR/TRY, gram gold, rebar and cement (`packages/economy/src/exchange.ts`, settings in `MARKET` in `economy.config.ts`).
  - Prices are kuruş per lot (FX lot = 1,000 units, gold 1 g, rebar and cement 1 t). Quantities are whole lots.
  - **Price impact** `P_new = P · (1 + k·Q/D)`. The move is exact and rounded against the trader. Depth `D = baseDepth + depthPerPlayer · active players` (games active in the last 24 h).
  - **Average fill with slippage**: `total = Q · (P + P_new) / 2`, rounded up for a buy and down for a sell. Property tests show that splitting an order is never cheaper and that a round trip never makes money.
  - **Cap**: an order that would push the price outside equilibrium ± `capBp` is refused (`MARKET_CAP`) with the largest quantity that still fits.
  - **Every tick** (10 s): NPC trader noise (±8–15 bp), mean reversion (4–5 % of the gap), then the NPC central bank for FX (beyond ±5 % it takes back half of the excess and makes news), then the band clamp.
  - **Position limits** per player per asset (e.g. $1 billion, €800 million, 10 t gold).
- **Commodity prices feed construction costs for every player.** The construction cost index is `10000 + 1200·Δrebar + 800·Δcement` (in bp of the change against equilibrium). It scales the base cost per m² of every new project and of the designer preview.
- **game-core (schema v6)**: `state.market` (the server's prices) and `state.holdings` (amount and cost basis). New: `applyTrade` (cash, position limit and holdings checks), `setMarket`, `baseCostPerM2`. Net worth includes holdings, and the USD net worth uses the live USD/TRY rate.
- **Server**
  - Tables `market_assets`, `market_prices` (history), `market_trades` (the audit log: account, quantity, total, price before and after, depth, idempotency key) and `market_news`. Migration `0001_market.sql`.
  - `POST /api/market/orders` with `Idempotency-Key` and version check. It locks the game row, then the asset row, and fills at the server price. Refusals change nothing.
  - The ticker runs on every server but each tick is applied once (the tick number is stored on the row). Missed ticks catch up analytically (`revertTicks`, O(log n)).
  - Live prices, trades and news go over WebSocket (`/api/market/live`), fanned out between servers through Redis pub/sub.
  - Old price history (3 days) and news (7 days) are pruned. Trades are kept.
- **UI**
  - Piyasa now has two tabs.
  - **Döviz ve emtia**: live status, active players, cost index, and five quotes with a one-hour line and change. The order ticket has buy/sell and a live preview (average price, total, price impact, holdings, remaining limit, cap warning). There are also the portfolio (cost, value, profit) and the market news.
  - **Konut**: the earlier housing tables.
  - The news ticker shows market news live, for example "Bir oyuncu 292 milyon dolarlık euro aldı, kur %0,8 yükseldi.", plus the USD and EUR rates.
  - Şirketim's net worth chart has a "Döviz ve emtia" slice.

**Simulation test required by the plan** (`packages/economy/test/exchange.test.ts`)

- The setup: 1,000 bots trade small random orders every tick while one whale buys as much as it may for 60 ticks; then 120 recovery ticks. Each of the 5 assets × 3 seeds runs.
- **Configured cap** (`capBp`): FX 1,500 bp, gold 2,000 bp, rebar and cement 2,500 bp.
  - In every run the whale reached exactly the cap and never went beyond it.
  - It was refused 60 times out of 60 when it asked for more.
- **Recovery**: X = `MARKET.recovery.bandBp` = 100 bp and N = `MARKET.recovery.ticks` = 120 ticks.
  - After 120 ticks the gap was 0–83 bp in every run, within the 100 bp band.

**Tests**

| Package / suite    | Tests                               |
| ------------------ | ----------------------------------- |
| packages/economy   | 223 passed                          |
| packages/game-core | 201 passed                          |
| apps/server        | 58 passed (real PostgreSQL + Redis) |
| apps/web unit      | 78 passed                           |
| Playwright e2e     | 60 passed (30 tests × 2 viewports)  |

- The server market tests cover:
  - exact fills and the trade log;
  - idempotent replay;
  - refusals that change nothing (version, cash, holdings, position limit, cap);
  - 9 tampered bodies, plus a missing key and no auth;
  - concurrent trades chaining in the audit log;
  - material prices reaching project costs;
  - ticks applied once, catch-up and central bank news;
  - the live WebSocket feed.
- The new e2e `market.spec.ts` buys dollars: cash drops by exactly the fill, the position appears and the price rises. Then a whale's euro order appears as news in another browser's ticker without a reload.
- `sales.spec`, `construction.spec` and `shell.spec` now read the server's live market for their expectations, because construction costs and the dollar rate move.

**Coverage:** packages/economy and packages/game-core 100 % statements, branches, functions and lines.

**Screen render time** (5,000 units, worst of 3): every screen commits in at most 36 ms.

**Screenshots** (`reports/part-10/`, each in `1280x720` and `844x390`, checked visually):

- `piyasa-*`: market tab;
- `piyasa-doviz-alim-*`: after a buy, with a position and news;
- `piyasa-satis-sinir-*`: sell ticket with the cap warning;
- `piyasa-portfoy-haberler-*`: portfolio and news;
- `piyasa-konut-*`: housing tab;
- `sirketim-varliklar-*`: net worth with holdings.

All earlier screens were retaken in the same folder.

**Known limits**

- There are no short positions and no leverage: you can only sell what you hold.
- News is made for moves of 50 bp or more and for central bank interventions. Smaller trades only move the price.
- "Active players" counts games touched in the last 24 hours, which includes guests.
- The client shows prices from the WebSocket feed. If the feed is down, the ticket still works and fills at the server price, but the preview may lag.
- In e2e, `vite preview`'s proxy logs `ECONNRESET` when a test closes a browser with an open WebSocket. This is harmless.

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
export DATABASE_URL=postgres://tycoon:tycoon@localhost:5432/tycoon REDIS_URL=redis://localhost:6379
pnpm --filter @tycoon/server db:migrate        # adds the market tables
pnpm --filter @tycoon/server dev               # API + market ticker + WebSocket on :3000
pnpm --filter @tycoon/web dev                  # http://localhost:5173/#/piyasa (proxies /api incl. WebSocket)
pnpm --filter @tycoon/web e2e
```

## Part 11 — rich list, finance, rivals

**Status:** approved

**What was built**

- **Rival holdings** (`RIVALS` in `economy.config.ts`, `packages/economy/src/rivals.ts`): 20 fictional NPC holdings, named after places and nature, with no real people or companies. Each has a personality:
  - **aggressive**: buys plots quickly, bids tight in tenders, trades on momentum;
  - **cautious**: buys plots late, bids with a wide margin, buys value;
  - **opportunist**: in between, and trades against the trend.
  - Their wealth ranges from $3.2 billion down to $390 thousand. That is base wealth plus trading cash, shares and tender contracts, all valued at today's prices.
- **Rivals bid for plots**: 35 % of the market plots listed draw a rival with a purchase date. If the player has not bought the plot by then, the rival buys it and a new plot is listed in its place. Arsalar shows "X Yatırım ilgileniyor • N gün" on such plots and a red "<rival> aldı" tag on lost ones, and the inbox reports the purchase.
- **Stock market** (`packages/economy/src/stocks.ts`, `apps/server/src/stocks.ts`): six fictional listed companies (cement, REIT, logistics, steel, housing, glass).
  - Earnings accrue every game year, with quarterly regimes (strong, normal, weak, loss). A dividend is paid at the end of each quarter.
  - The fair price is book value × P/B. The price uses the same impact, slippage, cap and reversion model as the Part 10 market.
  - Each rival trades by its personality on every tick and holds at most 30 % of a company.
  - **Holding 51 % gives control**: the controller sets the dividend payout (0–100 %, in steps of 5). Control is shown on the company card and announced when it is taken or lost.
  - Shares count in net worth and in the "Hisseler" slice of Şirketim.
- **Public tenders** (`packages/economy/src/tenders.ts`, `apps/server/src/tenders.ts`): a tender opens every 20 minutes (social housing, school, hospital or urban renewal) with a cost estimate.
  - Bids are sealed and allowed between 85 % and 120 % of the estimate. 2–4 rivals bid by personality.
  - Bidding needs at least 40 % reputation and allows one bid per player.
  - After 15 minutes the lowest valid bid wins. A player who wins gets a contract that pays the bid over 60–150 game days, with the building cost paid up front. A player who cannot pay loses the tender to the next bidder.
- **Books and financial statements** (game-core `ledger.ts` and `statements.ts`, schema v7): every cash movement is booked with a flow type (and the project, where there is one). From these:
  - **Income statement**: sales revenue net of VAT, title deed fee and commission, cost of units sold by net m², gross profit, expenses (salaries, office, interest, fees, survey), trading, dividends, net profit;
  - **Cash flow**: operating, investing and financing, with opening and closing cash that always match the real cash;
  - **Balance sheet**: cash, land, construction in progress, unsold and rented units, holdings, shares and contracts, against loans; equity;
  - **Profitability per project**: revenue, cost, profit and margin.
  - Şirketim → Finans offers the periods this month, last month, this year and all time.
- **Türkiye'nin En Zenginleri** (`apps/server/src/leaderboards.ts`, `GET /api/richlist`): real players' main games and the 20 rivals, by net worth in TL and USD at the live dollar rate.
  - The screen shows a podium, "your place" with the gap to the next rival, and a four-column table (rank, company, net worth in TL, in USD).
  - The top bar's "Sıra" comes from this list (from the challenge board during the challenge).
- **Weekly challenge** (`packages/game-core/src/challenge.ts`, `/api/challenge`, `/api/challenge/join`, `?slot=challenge` on game and actions):
  - Every player gets the same world for the ISO week: Kadıköy only, 10 plots, ₺50 million cash, 30 game days.
  - The game clock stops at day 30, and the score is net worth.
  - It is a separate game slot, so the main game is untouched. Its leaderboard is separate and fair: everybody starts from the same state.
  - The FX, stock and tender markets are closed in the challenge (a notice explains this), so outside shared prices cannot change the result.
  - A banner shows the time left and "Ana oyuna dön".
- **Server**: migration `0002_part11.sql` adds the tables `rivals`, `stock_companies`, `stock_prices`, `stock_positions`, `stock_trades`, `stock_dividends`, `tenders` and `tender_bids`, and a challenge slot on games. New endpoints:
  - `GET /api/richlist`;
  - `GET /api/stocks`, `POST /api/stocks/orders` (Idempotency-Key and version check, like Part 10);
  - `POST /api/stocks/payout`;
  - `GET /api/tenders`, `POST /api/tenders/bids`;
  - `GET /api/challenge`, `POST /api/challenge/join`.
  - The ticker runs stocks, dividends and tenders once per tick. Prices are pushed over the Part 10 WebSocket.
- **UI**: Piyasa has four tabs (Döviz ve emtia, Borsa, İhaleler, Konut), and Şirketim has a Finans tab. Zenginler has two tabs (Zenginler listesi, Haftalık yarışma). Arsalar shows rival interest. The inbox has new messages: rival bought, contract won, contract completed, dividend.

**Tests**

| Package / suite    | Tests                               |
| ------------------ | ----------------------------------- |
| packages/economy   | 241 passed                          |
| packages/game-core | 229 passed                          |
| apps/server        | 69 passed (real PostgreSQL + Redis) |
| apps/web unit      | 94 passed                           |
| Playwright e2e     | 72 passed (36 tests × 2 viewports)  |

- The server tests cover:
  - the rich list order and USD values;
  - stock orders: fills, and refusals that change nothing (price band, free float, short sales, cash, stale version, bad input);
  - rivals trading within their 30 % cap;
  - taking control at 51 % and setting the payout;
  - quarterly dividends paid to players and rivals;
  - tender bids (range, reputation, duplicate, closed);
  - awarding to the lowest bid, and moving to the next bidder when the player cannot pay;
  - joining the challenge, the frozen clock, the separate leaderboard, and an unknown slot refused.
- The new e2e `finance.spec.ts` covers:
  - the Finans statements;
  - buying 51 % of a company over several orders, taking control and setting payout to 100 %;
  - bidding in a tender and winning the contract after the close;
  - rival interest and a rival purchase on Arsalar and in the inbox;
  - the rich list against the server's list;
  - joining the weekly challenge, playing in it and going back to the main game.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core 100 % statements, functions and lines, and 99.91 % branches.

**Performance** (`reports/part-11/perf-*.json`, `fps-*.json`):

- With 5,000 units, every screen commits in at most 37 ms, worst of 3.
- The city view with 200 buildings at 4× CPU slowdown runs at 58.6–59.6 fps (idle and pan, both viewports).

**Screenshots** (`reports/part-11/`, each in `1280x720` and `844x390`, checked visually):

- `sirketim-finans-*`, `sirketim-finans-projeler-*`: income statement, cash flow, balance sheet, project profits;
- `piyasa-borsa-*`, `piyasa-borsa-kontrol-*`, `piyasa-borsa-temettu-*`: stock market, control taken, payout;
- `piyasa-ihale-*`, `piyasa-ihale-teklif-*`, `piyasa-ihale-sonuc-*`: open tender, bid, contract won;
- `arsalar-rakipler-*`, `inbox-rakip-*`: rival interest and purchase;
- `zenginler-*`, `zenginler-liste-*`: rich list;
- `zenginler-yarisma-*`, `zenginler-yarisma-katildi-*`, `yarisma-sehrim-*`, `yarisma-arsalar-*`, `yarisma-piyasa-kapali-*`: the weekly challenge.

All earlier screens were retaken in the same folder.

**Known limits**

- There is no corporate tax in the income statement.
- Players are ranked on the rich list by the net worth of their last stored state, which is updated whenever their game is loaded or acts. Rivals are valued live.
- In the challenge the FX, stock and tender markets are closed and trading is for the main game only. This keeps the board fair, but challenge players cannot use those tools.
- Taking control takes several orders: each order is capped at the ±20 % price band, as in Part 10.
- The e2e server's control port can reset stock prices to fair value (`settleStocks`). This is test tooling only and is not part of the real server.

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
export DATABASE_URL=postgres://tycoon:tycoon@localhost:5432/tycoon REDIS_URL=redis://localhost:6379
pnpm --filter @tycoon/server db:migrate        # adds the stock, tender and challenge tables
pnpm --filter @tycoon/server dev               # API + market, stock and tender ticker on :3000
pnpm --filter @tycoon/web dev                  # http://localhost:5173/#/zenginler, #/piyasa/borsa, #/piyasa/ihale, #/sirketim/finans
pnpm --filter @tycoon/web e2e
```

## Part 12 — mobile app

**Status:** approved

**What was built**

- **Capacitor wrapper** (`apps/web/capacitor.config.ts`, `apps/web/android`, `apps/web/ios`): app id `com.tycoonteat.zenginler`, name "En Zenginler".
  - Landscape lock: Android `sensorLandscape`; iOS landscape left and right only, on phone and iPad.
  - Safe areas: `viewport-fit=cover`, and the app shell pads with `env(safe-area-inset-*)`, so nothing sits under the notch or the gesture bar.
  - Splash screen in the game colours (espresso + gold). It hides when the first screen is ready.
  - Placeholder icons and splash images drawn by code (`pnpm app:icons`, `scripts/build-icons.ts`): Android launcher, round and adaptive icons, the notification icon, all splash densities, and the iOS app icon and splash.
  - Android back button: it first closes a lot card or the inbox, then goes up a level, then to Şehrim, and then leaves the app.
- **Native bridge** (`src/native/`): `deviceBridge()` picks the Capacitor bridge in the app and the web bridge in a browser. Both entry points use it.
- **Coming back ("sen yokken")**: when the app comes back to the front, or is opened again after being closed, it fetches the state. Within 2 seconds it shows the card with the game days passed, the cash and net-worth change, and what happened (rent, sales, finished sites, events). The last-seen time is kept in IndexedDB.
- **Opt-in local notifications** (Şirketim → Hesap → Bildirimler): off by default. Turning it on asks for permission; when allowed, a notice is scheduled for each construction's finish time. The schedule follows every state change, and turning it off cancels all notices. If the permission is denied or later taken away, the card says so and switches itself off. In a browser the card says notices are for the mobile app.
- **Delta sync on the client**: the client sends `x-sync-base` and applies the server's patch to the state it holds (up to 4 bases per session and slot). If it does not hold that base, it fetches the full state.
- **Build scripts** (`apps/web/package.json`):
  - `pnpm app:build`: web build plus `cap sync`;
  - `pnpm android:debug`: debug APK;
  - `pnpm ios:sim`: iOS simulator build, which needs a Mac with Xcode.
- **docs/RELEASE.md** covers:
  - which server the app talks to;
  - the build commands;
  - release signing for Android (upload key, Play App Signing) and iOS (team, archive), with no keys in git;
  - a pre-store checklist;
  - the checks to do on a real phone.
- **Visual pass**, done during this part at the user's request:
  - warm espresso and gold theme instead of navy;
  - a golden-hour sky and Bosphorus backdrop drawn in the Pixi scene, which moves with the camera with parallax;
  - floating site tags that move with the camera, let taps through and hide when they would cover each other;
  - a far-zoom level of detail that leaves out cars and effects;
  - fixes to readability, buttons, tables and the phone rail.

**Debug APK:** `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`, built here with `pnpm android:debug`.

- `aapt` shows package `com.tycoonteat.zenginler`, label "En Zenginler", landscape, and the INTERNET and POST_NOTIFICATIONS permissions.
- No server is deployed yet, so this APK runs the on-device build: the same game rules and the same screens, with the state kept on the phone.
- Pointing it at a server is one variable, `VITE_API_URL` (see RELEASE.md).
- The APK is not committed (`*.apk` is ignored). It is attached to a GitHub release instead.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 241 passed                          |
| packages/game-core | 242 passed                          |
| apps/server        | 74 passed (real PostgreSQL + Redis) |
| apps/web unit      | 121 passed                          |
| Playwright e2e     | 80 passed (40 tests × 2 viewports)  |

- New web unit tests:
  - `native.test.tsx`: back button, web and device bridges, notices, IndexedDB last-seen, the notification card, and the "sen yokken" card (shown on resume within 2 s, and after a restart);
  - `sync.test.tsx`: patches applied, sessions and slots kept apart, refetch on an unknown base, error answers;
  - `city.test.ts`: the tag declutter.
- New e2e `resume.spec.ts`: hide the page, move the server clock 30 days, show the page, and the card is visible within 2 s with the right day and money.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core 100 % statements, functions and lines, and 99.78 % branches.

**Screenshots** (`reports/part-12/`, every screen in `1280x720` and `844x390`, 102 images, checked visually):

- `sen-yokken-*` is the new card.
- The new notification card is in `sirketim-hesap-*`.
- All other screens were retaken in the new theme.

**Emulator screenshots:** these could not be taken. The build container has no hardware virtualisation (no KVM), so the Android emulator cannot run, and there is no Mac for the iOS simulator. The 844x390 phone-landscape screenshots come from the same web code in Chromium. The checks to do on a real phone are listed in docs/RELEASE.md, "Checks on a real phone".

**Known limits**

- No emulator run and no iOS build here, for the reasons above.
- The debug APK ships the on-device build because no server is deployed. Cloud save, the shared markets and the rich list need a deployed server and `VITE_API_URL`.
- Notices are local: they are scheduled from the state the phone last saw. A change made on another device reaches this phone's schedule at the next sync.
- The Arsalar district map is still the old light placeholder. The Turkey map stage replaces it.
- City panning at 4× CPU slowdown runs at about 49 fps on desktop with the new sky and tags. The floor is 45, and it was about 58 before the visual pass. Phone landscape stays at 59–60 fps.
- Release signing is documented only. No real keys are used or stored.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
# Android debug APK (needs JDK 21 and the Android SDK; ANDROID_HOME=/path/to/sdk)
cd apps/web && pnpm android:debug        # -> android/app/build/outputs/apk/debug/app-debug.apk
# iOS simulator build (Mac with Xcode only)
cd apps/web && pnpm ios:sim
# Icons and splash images
cd apps/web && pnpm app:icons
```

## Part 13 — big investments (tiered facilities)

**Status:** approved

**What was built**

- **Economy** (`packages/economy/src/investments.ts`, `economy.config.ts` `INVESTMENTS`): 10 facility kinds in 5 tiers.
  - Each kind has a base cost, a payback in days and a build time. Tier 1 costs 25–35 M₺, tier 5 costs 8–11 Mr₺; payback falls from 300 to 180 days.
  - Each tier has a licence fee (0, 20 M₺, 80 M₺, 300 M₺, 1.2 Mr₺) and a minimum reputation (0 %, 50 %, 55 %, 60 %, 65 %).
  - The cost of the n-th copy is the base × 1.35ⁿ × the construction cost index. Its income is the base income × 1.15ⁿ.
  - Pure helpers: payback days and annual yield.
- **Game-core** (schema 8, migration from 7):
  - `investmentTier` and `facilities` in the state.
  - `openTier` (needs an open facility of the tier below, the reputation and the fee) and `buildFacility` (needs the tier and the cash).
  - Intents `openTier` and `buildFacility` go through the server's existing intent path.
  - A `facility` event in `advance()` opens a facility at its opening time. Its income accrues analytically from that moment and is settled with rent (O(1) per facility).
  - Ledger flows `licences`, `facility_build` and `facility_income`. The statements show facility income in gross profit, licences as an expense and facilities at cost on the balance sheet. The net worth counts facilities at cost.
  - Inbox messages: tier opened, facility started, facility opened.
  - The "sen yokken" card shows facility income and openings.
- **Web: Şirketim → Yatırımlar** (`#/sirketim/yatirimlar`):
  - The next-tier licence card with a ✓/✗ checklist.
  - "Tesislerin": total monthly income, book value, and the list of facilities (being built with days to opening, then open with monthly income).
  - One card per tier with both kinds: cost, monthly income, payback, annual yield, build time, copies owned, and the "Yatırım yap" button (off when locked or not affordable).
  - Facilities also appear in Genel (the net worth donut), Finans (income statement, balance sheet, cash flow) and the inbox.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 251 passed                          |
| packages/game-core | 263 passed                          |
| apps/server        | 74 passed (real PostgreSQL + Redis) |
| apps/web unit      | 128 passed                          |
| Playwright e2e     | 82 passed (41 tests × 2 viewports)  |

- New: `economy/test/investments.test.ts` (10), `game-core/test/investments.test.ts` (21, including saving across split time steps, loan events and migration), `web/test/investments.test.tsx` (6), `e2e/investments.spec.ts`.
- The e2e test opens tier 2 and starts a private school against the real API, then checks the server's saved state.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core 100 % statements, functions and lines, and 99.72 % branches.

**Screenshots** (`reports/part-13/`, `1280x720` and `844x390`, checked visually):

- `yatirimlar-*`: the top of the tab.
- `yatirimlar-kademeler-*`: tier 2 open after the licence.
- `yatirimlar-savunma-*`: tiers 3–5, locked.

**Known limits**

- Facilities are not yet placed on the city map or tied to a district. That comes with the 81-province stage, together with district development (population and luxury demand).
- Facilities are kept at cost with no depreciation and cannot be sold yet.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 14 — revenue model (Mağaza)

**Status:** approved

**What was built**

- **Economy** (`economy.config.ts` `BOOSTS`, `GOLD`, `ADS`; `store.ts`):
  - Three boosts, each in six tiers: 15, 30, 60, 120 and 240 game days (15 min to 4 h of real time) or for good.
    - Patron: ₺14,99 … ₺119,99, ₺999,99 for good. Builder and Sales: ₺8,99 … ₺71,99, ₺599,99 for good.
  - Effects:
    - Patron: +15 % on rent, facility income and the margin of each sale over its full land and building cost.
    - Builder: sites run 1.1 × as fast.
    - Sales: walk-in buyers come 1.1 × as often and pay 1 % more.
  - Gold packs: 80 / 450 / 1000 / 2800 for ₺19,99 … ₺499,99. The starter pack is ₺29,99 for 150 gold and a 60-game-day Patron.
  - Ad rewards: a cash ad pays 0.3 % of net worth, between ₺250 000 and ₺50 M, at most 8 a day. 8 Patron ads a week give one 60-game-day Patron.
  - Day and week boundaries for ads use Turkish time (UTC+3).
- **Game-core** (schema 9, `premium.ts`):
  - Gold and boosts are kept in the state.
  - Buying a running boost extends it; effects never stack. A permanent boost or a second starter pack is refused (`ALREADY_OWNED`).
  - The Patron and Sales bonuses are settled exactly, so they don't depend on how often income is settled.
  - The Builder boost changes the build pace.
  - Other features:
    - gold speed-up of a site (1 gold per game day);
    - 20 gold for each milestone card;
    - ad grants with daily and weekly limits;
    - inbox messages: purchase, boost ended, ad reward.
  - `test/boostBalance.test.ts` runs a scripted profitable company for 400 days.
    - A permanent Patron gives 1.265 × the gain, so the 10-day gain comes in about 7.9 days.
    - Builder gives 1.00 × there, because the company has no spare capital. Sales gives 1.07 ×.
    - All three together give 1.335 ×. The test bounds them at 1.5 × or less.
- **Server**:
  - `POST /api/store/purchase` checks every Google Play token with the Android Publisher API, using a service-account JWT.
    - It grants a token once, in one transaction, and to the main game only.
    - It then consumes the token, or acknowledges it for one-time products.
    - It answers clearly for invalid, pending, used and taken tokens. A token the game refuses is left unacknowledged, so Google refunds it.
  - `GET /api/ads/reward` is the AdMob server-side verification callback.
    - It checks the ECDSA signature against Google's published keys, refetched on an unknown key.
    - It pays each transaction once and refuses callbacks older than 24 h.
  - `/api/config` says whether the store is on.
  - The rich list shows the 👑 for companies with a running boost.
  - Importing a local save drops any premium data, so a forged save cannot bring in gold or boosts.
  - Tables `purchases` and `ad_rewards`; migration `0003_part14.sql`.
- **Web**:
  - **Mağaza** (`#/magaza`):
    - gold balance and running boosts;
    - three boost cards with six tiers each, priced by the store;
    - rewarded ads (cash and Patron progress);
    - gold packs and the starter pack;
    - a fairness note.
  - The store screen also:
    - says plainly when the store is off (web, a challenge game, or the server not set up);
    - re-sends unfinished purchases when it opens.
  - Other screens:
    - a gold chip in the top bar (⚡ while boosted);
    - "Altınla hızlandır" chips on a site (1/3/7/15/30 days);
    - 👑 on the rich list;
    - the premium income line in Finans.
- **Android**:
  - Google Play Billing (`@capgo/native-purchases`) and AdMob rewarded ads (`@capacitor-community/admob`, with server-side verification carrying the account id).
  - The AdMob app id and ad unit are Google's samples until real ones are set.
  - `docs/RELEASE.md` → "Store and ads" lists the Play Console and AdMob setup.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 264 passed                          |
| packages/game-core | 283 passed                          |
| apps/server        | 95 passed (real PostgreSQL + Redis) |
| apps/web unit      | 146 passed                          |
| Playwright e2e     | 84 passed (42 tests × 2 viewports)  |

- New test files:
  - `economy/test/store.test.ts`;
  - `game-core/test/premium.test.ts` and `game-core/test/boostBalance.test.ts`;
  - `server/test/store.test.ts` (with a fake Play API) and `server/test/ads.test.ts` (with generated EC keys and signed callbacks);
  - `web/test/store.test.tsx` and `web/test/storefront.test.ts`;
  - `e2e/store.spec.ts`.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core 100 % statements, functions and lines, and 99.55 % branches.

**Screenshots** (`reports/part-14/`, `1280x720` and `844x390`, checked visually):

- `magaza-*`: the store with a running Patron.
- `magaza-reklam-altin-*`: ads, gold packs and the starter pack.
- `altinla-hizlandir-*`: gold speed-up on a site.
- `zenginler-tac-*`: the 👑 on the rich list.

**Known limits**

- Purchases and ad rewards need setup in Play Console and AdMob before they work (`docs/RELEASE.md`):
  - in-app products;
  - a service account (`PLAY_PACKAGE_NAME`, `PLAY_SERVICE_ACCOUNT_JSON`);
  - the AdMob app id and rewarded unit;
  - the server-side verification URL.
- Until then the server answers `STORE_DISABLED`. The debug APK shows Google's test ads, but no verification callback reaches the server, so they pay no reward.
- iOS (StoreKit) purchases are not supported yet; the server answers `PLATFORM_UNSUPPORTED`.
- The account id the app sends with a Play purchase is not yet checked on the server. A purchase token is still tied to the first account that redeems it.
- The web preview has no store.
- Fairness:
  - Boosts do not touch shared prices, position limits, tenders or challenges.
  - A boosted player still climbs the rich list faster, by at most about 1.5 ×. The 👑 marks that player openly.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 15 — Türkiye: 81 provinces, 973 districts, the map and opening provinces

**Status:** approved

**What was built**

- **Data** (`packages/game-core/scripts/build-geo.mjs`, generated `src/geo/turkey.data.ts` and
  `apps/web/src/assets/map/turkey.ts`), from pinned public sources:
  - names, slugs, plate numbers and regions: `memleketim-tr-cities@1.0.0` (MIT);
  - 2025 district populations (TÜİK ADNKS), areas (HGM), village counts and positions: the table
    "Türkiye'nin ilçeleri" on Turkish Wikipedia at a pinned revision (CC BY-SA 4.0);
  - province boundaries: `alpers/Turkey-Maps-GeoJSON` at a pinned commit (Apache-2.0),
    Mercator-projected and simplified to SVG paths.
- **Economy** (`geo.ts`, `GEO`, `PROVINCE_UNLOCK`, `PROVINCE_PRICES`):
  - `districtProfile` builds each district's market from its facts: 2+1 price per m² =
    ₺42.000 × province factor × density factor; land on the line calibrated from the old
    İstanbul districts; demand of one unit a month per 7.000 people (3 to 150); plot sizes,
    emsal, floors and metro distance by density.
  - Province size classes (small < 600 000 ≤ medium < 2 500 000 ≤ large).
  - In-game opening price: 2 / 4 / 7 days of average daily operating profit, at least ₺2 M /
    ₺4 M / ₺7 M, and reputation 50 / 55 / 60 %.
  - Store products `province_small|medium|large` (₺4,99 / ₺9,99 / ₺19,99) and seven
    `region_*` packs (₺49,99).
- **Game-core** (schema 10):
  - `provinces` in the state (start and opened); a new game starts in the chosen province with
    its districts and plots; the old five İstanbul districts became `istanbul-*` ids and the
    save migration renames them.
  - `provinceQuote`, `unlockProvince` (intent `unlockProvince`), `grantProvince`, `grantRegion`;
    challenge games stay in their district. Ledger flow `expansion`; inbox `province_opened`.
  - Population-weighted district picker for tenders (`districtAtPopulation`).
- **Server**:
  - Guest and Google sign-up take a `provinceId` (`UNKNOWN_PROVINCE` otherwise).
  - `POST /api/store/purchase` takes a `target` province for province packs (`BAD_TARGET` for a
    wrong size, `UNKNOWN_FIELD` on other products); province and region packs are consumed.
  - Tenders open all over Türkiye, weighted by population; a bid in a closed province is refused
    (`PROVINCE_CLOSED`). Migration `0004_part15.sql` renames old tender districts.
- **Web**:
  - **Start screen** ("Şirketini kur"): company name and start province on the map or a list,
    with its population, district count and size. A retry after a network error keeps the choice.
  - **Arsalar**: the map of Türkiye (start province gold, open teal, closed brown) zooms into a
    province's districts; district markers keep their screen size at any zoom and the busy and
    selected ones sit on top; a province list, a district picker, 24 plots at a time with
    "Daha fazla göster". A closed province shows its card: facts, "Oyun parasıyla aç" (with
    the reputation and price rules) and a link to its store pack.
  - **Mağaza → Yeni iller**: three province packs with a province choice (preselected from the
    link) and seven region packs with their closed-province count. The chosen province survives
    an interrupted purchase.
  - **Şehrim, Yönetim, Piyasa → Konut**: districts of every open province (shortcuts for the
    districts the company works in, plus a grouped list); the housing market by province.
  - Tender cards name the province; the news ticker follows the company's districts.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 284 passed                          |
| packages/game-core | 302 passed                          |
| apps/server        | 98 passed (real PostgreSQL + Redis) |
| apps/web unit      | 158 passed                          |
| Playwright e2e     | 88 passed, 2 failed (45 tests × 2)  |

- New test files: `economy/test/geo.test.ts`, `game-core/test/provinces.test.ts`,
  `web/test/geo.test.tsx`, `e2e/geo.spec.ts`; server tests for start provinces, province packs
  and tenders across Türkiye.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core 100 % statements, functions and lines, and 99.45 % branches.

**Screenshots** (`reports/part-15/`, `1280x720` and `844x390`, checked visually):

- `baslangic-ili-*`: the start screen with Trabzon chosen.
- `arsalar-istanbul-*`, `arsalar-kadikoy-*`: İstanbul's districts on the map, then Kadıköy.
- `turkiye-kapali-il-*`: all of Türkiye with closed Bayburt and its card.
- `arsalar-bayburt-*`: Bayburt opened in game, its districts and plots.
- `magaza-iller-*`: the province packs (Ankara preselected) and region packs.
- `piyasa-konut-il-*`: the housing market of Bayburt.
- `sehrim-ilce-secici-*`: Şehrim with the district picker (shortcut with the plot count and the
  grouped list).
- `yonetim-politika-ilce-*`: district policies with the same picker.

**Known limits**

- District prices are a model from population, area and province size, not real listings.
  Districts of one province with the same density step get the same prices (Bayburt's three
  districts, for example); a province's central district is not yet priced above the rest.
- In crowded provinces (central İstanbul) district markers overlap on a phone; the district list
  next to the map reaches every district.
- Location rules for facilities and village protests come in Part 16; district development,
  population growth, luxury demand and player-set rents in Part 17. Countries come later.
- **The two failing e2e runs are the city frame-rate check** (`e2e/city-perf.spec.ts`, 200
  buildings, 4 × CPU slowdown, software GPU in this container). In the full suite the camera
  drag measured 41.9 fps on desktop (floor 45) and 55.8 fps on the phone (floor 58). Run on its
  own it gives 44.9–51.2 fps on desktop and 56.2–59.6 fps on the phone; the Part 14 build, run
  the same way in the same session, gave 50.5–52.6 and 58.8–59.8. A CPU profile of the drag
  shows no hot JavaScript in either build (most time is the browser's own drawing), and the city
  scene's data is the same; the cause is not found. The floors were left as they were.
  - Found and fixed on the way: CSS for Şehrim's layout had been deleted with the old İstanbul
    map (the city canvas went full width, 39–44 fps on desktop); the district list is now sorted
    once with a shared collator instead of on every render.
- A game save is about 5.6 × larger than before at the start (174 plots in 39 İstanbul
  districts, against 32 in 5); syncs still send only changes.
- Province and region packs need their in-app products in Play Console (`docs/RELEASE.md`).

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
node packages/game-core/scripts/build-geo.mjs   # rebuild the geography data
cd apps/web && pnpm android:debug
```

## Part 16 — Location rules, energy and heavy industry, village protests and the partial ban

**Status:** approved

**What was built**

- **Six new kinds** (`packages/economy/src/economy.config.ts`): quarry (tier 2), cement plant and
  solar farm (tier 3), wind and hydro plants (tier 4), thermal power plant (tier 5). They pay back
  faster than the other kinds of their tier; the tier ladder (each tier's cheapest kind > 3 × the
  tier below's dearest) still holds.
- **Location rules** (`SITES`, `packages/economy/src/sites.ts`): by province list, province size,
  district population and people per km². Province lists follow where such facilities are in
  Türkiye (garrisons, defence industry cities, sunny plateaus, windy coasts, dammed rivers, lignite
  basins); they are game design, not an official register.
- **Protest and sanction formulas** (`sites.ts`, all pure and tested): protest chance (impact ×
  rural factor), start day, settlement (10 % city to 16 % countryside), lawyers' fee, court
  compensation (1,5 × settlement), cheating cost, inspection day, detection chance (40 % +15 % per
  earlier offence, cap 85 %), fine (40 %, at least ₺10 M), ban days (30 / 60 / 90), appeal fee and
  compensation programme.
- **Game-core** (`src/investments.ts`, `src/protests.ts`, `src/sanctionsState.ts`, `src/advance.ts`):
  - `buildFacility(state, kind, districtId)` checks the district's rule (`SITE_NOT_ALLOWED`) and the
    ban (`CONTRACTING_BANNED`), and rolls the protest at the start; `siteCheck`, `allowedDistricts`;
  - new events in the analytic queue: a protest starts (the build halts), goes to court on its own
    after 10 days without an answer, gets its verdict, or its inspection; a seal lifts. Splitting a
    window still gives the same result (tested);
  - `answerProtest` (uzlaş / hukuki süreç / hile), `appealBan`, `compensateBan`, and their intents;
  - caught cheating: fine, reputation −10 %, the facility sealed 60 days (an open one's income is
    settled at the seal and stops; a building one opens 60 days later), offences +1 and the ban;
  - `awardContract` refuses a banned company; new ledger flows `protests` and `fines` (expenses in
    the income statement); ten inbox kinds; save schema 11 (old facilities go to the start
    province's starter district, clean record).
- **Server:** a banned company's tender bid is refused (`CONTRACTING_BANNED`); a company banned
  after bidding loses the tender to the next bidder.
- **Web:**
  - Yatırımlar: each kind says its rule, offers the allowed districts (lowest risk first) and shows
    the protest risk and who would protest (köylüler / mahalle sakinleri);
  - a "Protestolar ve davalar" card with the three answers, their costs and odds, and the court
    cases and inspections under way; the facility list shows halted and sealed facilities;
  - a ban card (days left, record, appeal and compensation programme), and the ban notice in
    İhaleler;
  - Turkish texts for every new message, error and ledger flow.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 305 passed                          |
| packages/game-core | 329 passed                          |
| apps/server        | 99 passed (real PostgreSQL + Redis) |
| apps/web unit      | 168 passed                          |
| Playwright e2e     | 96 passed (48 tests × 2 sizes)      |

- New test files: `economy/test/sites.test.ts`, `game-core/test/protests.test.ts`,
  `web/test/protests.test.tsx`, `e2e/protests.spec.ts`; a server test for banned bidders.
- The city frame-rate check that failed in Part 15's full run passed in this full run.

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core
100 % statements, functions and lines, and 99.38 % branches.

**Screenshots** (`reports/part-16/`, `1280x720` and `844x390`, checked visually):

- `yatirimlar-yer-*`: the quarry's rule, district picker and protest risk; no site for a thermal
  plant in İstanbul.
- `yatirimlar-protesto-*`: villagers stop the quarry in Şile; the three answers.
- `yatirimlar-yasak-*`: the ban card with the appeal and the compensation programme.
- `piyasa-ihale-yasak-*`: İhaleler for a banned company.

**Known limits**

- A facility earns the same in every allowed district; district development, population growth,
  luxury demand and player-set rents come in Part 17.
- The player answers protests; managers do not (only the automatic court case after 10 days).
- Rival holdings meet no protests and are never banned.
- The settlement uses the district's density, not its village count (metropolitan provinces have
  no villages in the data).
- When the inspection comes is hidden from the player on purpose ("denetim bekleniyor").
- Facilities from older saves are placed in the start province's starter district.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 17 — District development, population growth, luxury demand and player-set rents

**Status:** approved

**What was built**

- **Economy** (`packages/economy/src/development.ts`, numbers in `DEVELOPMENT` and `RENTS` of
  `economy.config.ts`):
  - development points by building quality, by facility kind (negative for quarry, cement and
    thermal plants) and by neighbourhood project; levels 1–5 at 5 / 12 / 22 / 35 / 50 points;
  - level effects: +4 % on every unit price and land per level, +6 % more on luxury, extra luxury
    buyers each month;
  - population: each point adds 1,2 % of the base, built up linearly over one game year from its
    start, never under half the base; monthly demand follows the population;
  - neighbourhood projects priced at the district's 2+1 price per m² (400 to 2.000 m²);
  - rents: asked rent against the market (−30 % to +50 %), occupancy (full at or under the market,
    falling with the premium, less so in developed districts), the days to find a tenant.
- **Game-core** (`packages/game-core/src/development.ts`):
  - every district keeps its base population and its development sources (`b:` building, `f:`
    facility, `i:` neighbourhood project) with the time they count from; level, population and the
    market at any time follow from them analytically (O(sources), nothing simulated per day);
  - `marketDistrict` is what sales, the sales office, project previews, rents and the UI read; a
    rival's relisted plot uses the developed land price;
  - a finished building and an opened facility add their source in `advance()`; a neighbourhood
    project is paid with `startImprovement` (ledger flow `development`) and its completion is a new
    queued event; the inbox tells of the start, the finish and a new level;
  - `rentUnit(state, unit, premiumBp)` and `setRent` (lower rent at once, higher rent: the tenant
    leaves), `rentQuote`; intents `rentUnits` (now with `premiumBp`), `setRent`,
    `startImprovement`;
  - save schema 12: districts get their base population and the sources they already had
    (finished buildings, opened facilities); old leases keep their rent (market, full occupancy).
- **Web:**
  - Arsalar → a district: an "İlçe gelişimi" card with the level, points, population and where it
    heads, luxury demand, the price effect and the four neighbourhood projects; the district card
    and Piyasa → Konut show the developed prices and demand;
  - Projeler → a finished project: a rent level (−%20 to +%50), an example quote (rent, occupancy,
    days to find a tenant), "Kiraları güncelle" for let units; each let unit shows its rent and
    occupancy or the tenant search;
  - Turkish texts for the new messages and the ledger flow.

**Tests**

| Suite              | Result                              |
| ------------------ | ----------------------------------- |
| packages/economy   | 328 passed                          |
| packages/game-core | 348 passed                          |
| apps/server        | 99 passed (real PostgreSQL + Redis) |
| apps/web unit      | 175 passed                          |
| Playwright e2e     | 100 passed (50 tests × 2 sizes)     |

- New test files: `economy/test/development.test.ts`, `game-core/test/development.test.ts`,
  `web/test/development.test.tsx`, `e2e/development.spec.ts`. The rent tests of reducers, sales
  and selectors now include the tenant search.
- `advance(s, a + b) = advance(advance(s, a), b)` holds with neighbourhood projects finishing in
  the window; the 5.000-unit benchmark median is 22 ms (limit 50 ms).

**Coverage:** packages/economy 100 % statements, branches, functions and lines. packages/game-core
100 % statements, functions and lines, and 99.2 % branches.

**Screenshots** (`reports/part-17/`, `1280x720` and `844x390`, checked visually):

- `arsalar-gelisim-*`: Ağrı Merkez at level 2 after luxury flats, a park and two neighbourhood
  projects: population 150.035 → 167.301 (heading for 177.040), prices +8 % and luxury +20 %.
- `projeler-kira-*`: the flats let at +%20: example rent, %70 occupancy, tenants searched for.

**Known limits**

- Development numbers (points, level effects, growth) are game design, not statistics.
- A sealed facility still counts for its district's development.
- A lease's occupancy is fixed when the rent is set; a later rise in the market does not change it
  until the player sets a new rent.
- Rival holdings' buildings do not develop districts; only the player's do.
- A district's base population is the 2025 figure; there is no natural growth without development.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 18 — Weekend events, the season pass, daily and weekly tasks, looks

**Status:** approved

**What was built**

- **Economy** (`packages/economy/src/seasons.ts`; numbers in `TASKS`, `EVENTS`, `SEASON`,
  `COSMETIC_IDS` and `COSMETIC_GOLD_PRICES` of `economy.config.ts`):
  - Turkey's calendar (UTC+3, weeks from Monday): day and week starts, weekday;
  - daily (3) and weekly (3) tasks drawn from the day or week with a seeded draw; seven tracked
    statistics;
  - weekend events Friday–Sunday in a four-week cycle (İnşaat Fuarı, Kiracı Festivali, Yatırım
    Zirvesi, Kentsel Dönüşüm), each with its own task and modifier (construction cost −5 %,
    tenant search halved, big investments −5 %, neighbourhood projects −10 %);
  - four-week seasons from week 2972 (14 Dec 2026), 30 tiers of 150 XP, free and Sezon Kartı
    rewards, cosmetic ids and gold prices; the store gets the `season_pass` product (₺59,99).
- **Game-core** (`packages/game-core/src/seasons.ts`):
  - the state has a real-clock offset, statistics, tasks, the season and owned/worn looks; the
    reducers and `advance()` count the statistics;
  - `advance()` queues at most two calendar events per window (the first and the last new real
    day): ended tasks reached are paid by themselves, and current tasks are given at the last day;
    days in between give nothing, so a long absence stays O(1) per day boundary;
  - `claimTask`, `buyCosmetic`, `wearCosmetic` (intents), `grantSeasonPass` (store grant);
  - event modifiers in project costs, rent quotes, facility and neighbourhood project quotes;
  - net worth prices each district's market and each kind of unit once (the benchmark went from
    33 ms back to 25 ms with coverage on);
  - save schema 13 (old saves: default clock, zero statistics, no tasks, season 1).
- **Server:** every game's clock is tied to the real clock when it is created or imported
  (`passFrom`); the season pass is a consumable Play product, granted once per season (a second
  purchase is refused and not consumed); the rich list carries the worn frame and title (new
  columns, migration `0005_part18.sql`).
- **Web:** a new Görevler screen (daily, weekly and event tasks with progress and "Ödülü al", the
  event card, the season track with both rows, the looks to buy and wear); a badge on the nav for
  rewards to claim; the frame around the avatar and the title in the top bar and on the rich list;
  the Sezon Kartı in Mağaza; Turkish texts for the new messages. The phone-landscape rail fits
  seven items.

**Tests**

| Suite              | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 342 passed                           |
| packages/game-core | 371 passed                           |
| apps/server        | 102 passed (real PostgreSQL + Redis) |
| apps/web unit      | 183 passed                           |
| Playwright e2e     | 106 passed (53 tests × 2 sizes)      |

- New test files: `economy/test/seasons.test.ts`, `game-core/test/seasons.test.ts`,
  `web/test/seasons.test.tsx`, `e2e/seasons.spec.ts`.
- The construction, sales and rent e2e tests now take the real-clock tie into account: a weekend
  event running on the test day (cheaper construction) and tasks paid when a day ends.
- The 5.000-unit benchmark median is about 25 ms alone and about 30 ms with every package's tests
  running in parallel (limit 50 ms).

**Coverage:** packages/economy 100 % statements, functions and lines, 99.9 % branches.
packages/game-core 100 % statements, functions and lines, 99.2 % branches.

**Screenshots** (`reports/part-18/`, `1280x720` and `844x390`, checked visually):

- `gorevler-*`: daily and weekly tasks, two to claim each, the İnşaat Fuarı card and its task;
- `gorevler-sezon-*`: the season track at tier 12 with the Sezon Kartı row locked;
- `gorevler-gorunum-*`: frames and titles, a silver frame worn, a title bought for gold;
- `zenginler-cerceve-*`: the worn frame and title on the rich list;
- `magaza-sezon-karti-*`: the Sezon Kartı in Mağaza.

**Known limits**

- The Sezon Kartı needs a consumable Play product `season_pass` in the Play Console.
- Days spent away give no tasks; a task reached but not claimed is paid when its period ends.
- Event modifiers apply only to what is started or quoted while the event runs.
- The web unit tests' in-memory server does not tie games to the real clock (the default clock,
  Monday 14 Dec 2026, is used there).
- Task cash during an absence is priced on the net worth at the start of that absence.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 19 — Ar-Ge tree and holding (prestige reset)

**Status:** approved

**What was built**

- **Economy** (`packages/economy/src/research.ts`; numbers in `RESEARCH` and `HOLDING` of
  `economy.config.ts`):
  - six research branches (Malzeme bilimi, Yapım teknikleri, Kalite kontrol, Pazarlama, Mülk
    yönetimi, Enerji verimliliği), five levels each, with requirements;
  - cost ₺2 Mn × 2,5^(level−1), time 5 × 2^(level−1) game days, −20 % per open Ar-Ge merkezi
    (at most −50 %), gold speed-up at 1 gold per game day left;
  - effects: construction cost and time, defect chance, big-investment cost, market rent, sale
    bonus; holding stars (+5 % rent and big-investment income, +1 % sale price each);
  - holding thresholds: ₺250 Mn for the first star, doubling, 10 stars at most.
- **Game-core** (`packages/game-core/src/research.ts`, schema 14):
  - `startResearch`, `speedUpResearch`, research finishing in the event queue (inbox message);
  - `holdingQuote` with blockers (net worth, market positions, running tenders, challenge, last
    star) and `foundHolding`: a fresh company with ₺10 Mn in the start province, keeping
    provinces, gold, boosts, looks, season, tasks, statistics and the Ar-Ge tree;
  - effects wired into project costs and durations, defects, facility costs and income, rents and
    sale closing (new ledger flows `research` and `brand_bonus`);
  - three new intents; save migration 13 → 14.
- **Server:** `games.stars` column (migration `0006_part19.sql`), stars on the rich list; a local
  save brings in no research and no stars.
- **Web:** Şirketim → **Ar-Ge ve Holding** tab: holding card with stars, threshold progress, what
  stays and what goes, blockers and a confirm step; Ar-Ge tree with levels, current and next
  effect, cost and time, the running research and its gold speed-up. Stars (★N) on Zenginler; inbox
  messages for finished research and a founded holding.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 350 passed                           |
| packages/game-core | 386 passed                           |
| apps/server        | 104 passed (real PostgreSQL + Redis) |
| apps/web unit      | 189 passed                           |
| Playwright e2e     | 110 passed (55 tests × 2 sizes)      |

- New test files: `economy/test/research.test.ts`, `game-core/test/research.test.ts`,
  `web/test/research.test.tsx`, `e2e/research.spec.ts`.
- The 5.000-unit benchmark median is about 24 ms alone (limit 50 ms).

**Coverage:** packages/economy 100 % statements, functions and lines, 99.9 % branches.
packages/game-core 100 % statements, functions and lines, 99.3 % branches.

**Screenshots** (`reports/part-19/`, `1280x720` and `844x390`, checked visually):

- `sirketim-arge-*`: the Ar-Ge tree with Malzeme bilimi running and its gold speed-up;
- `sirketim-arge-bitti-*`: the research finished with gold, level 1, next levels on offer;
- `sirketim-holding-onay-*`: the holding card asking for confirmation;
- `sirketim-holding-*`: the new company after the holding, one star, next threshold ₺500 Mn;
- `zenginler-yildiz-*`: the star on the rich list.

**Known limits**

- The project preview's revenue does not include the Pazarlama and star sale bonus (it is paid
  on top when a sale closes).
- Importing a local save resets research and stars.
- The Ar-Ge merkezi is a tier-4 big investment, so the time cut comes late.
- To found a holding, FX, commodity and share positions must be sold first.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 20 — Crises, property cycle and insurance

**Status:** approved

**What was built**

- **Economy** (`packages/economy/src/hazards.ts`; numbers in `CYCLE`, `CRISES`, `SEISMIC` and
  `INSURANCE` of `economy.config.ts`):
  - a property cycle per player (seeded triangle wave, period 150–240 days, price swing 8–15 %,
    demand swing 15–25 %), starting at the neutral point and rising;
  - surprise crises, the first after 90–200 days, then every 360–720 days: materials shock
    (+20–40 % building cost for 30–90 days), rate shock (loan rate +5–10 points, demand −20–35 %
    for 60–120 days) and earthquakes (province picked by seismic risk, magnitude, light / heavy
    damage or collapse per building, lost work on sites);
  - SGK employer premium (shown, already part of the cost), work accidents (8 % chance, 2–6 days of
    delay), DASK premium 0,3 / 0,6 / 1 % of value a year by risk, site all-risk 3 / 2 / 1 % of
    cost by survey, payout with 10 % deductible capped at the insured value.
- **Game-core** (`hazards.ts`, `mood.ts`, schema 15):
  - the cycle and running crises feed the district market, build costs and the loan rate;
  - crises in the event queue (`strikeCrisis`); quake damage per building blocks selling and
    renting until repaired (`repairDamage`), heavy damage evicts tenants whose rent is settled up
    to the quake; DASK repairs at once and pays; all-risk pays lost site work and accidents;
  - three new intents (`insureBuilding`, `insureSite`, `repairDamage`), ledger flows `insurance`
    and `insurance_payout`, damage subtracted from net worth, save migration 14 → 15;
  - fixed a latent determinism bug: manager decisions now see the developed districts, so a split
    advance matches a one-shot advance.
- **Server:** a local import starts with fresh crises and no insurance.
- **Web:** Şirketim → **Risk ve sigorta** tab: cycle card (phase, position, days to next phase),
  running crises and the last quakes, DASK per building (buy, renew, damage, repair) and site
  all-risk per running site. Project page: site insurance, damage notice with repair, "Hasarlı"
  tag on units. Designer: SGK row. Inbox messages for crises, quakes and insurance payouts.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 366 passed                           |
| packages/game-core | 405 passed                           |
| apps/server        | 105 passed (real PostgreSQL + Redis) |
| apps/web unit      | 196 passed                           |
| Playwright e2e     | 114 passed (57 tests × 2 sizes)      |

- New test files: `economy/test/hazards.test.ts`, `game-core/test/hazards.test.ts`,
  `web/test/risk.test.tsx`, `e2e/risk.spec.ts`.
- The 5.000-unit benchmark (now with a quake inside) has a median of about 35–46 ms under the
  parallel coverage run (limit 50 ms).

**Coverage:** packages/economy 100 % statements, functions and lines, 99.9 % branches.
packages/game-core 100 % statements, functions and lines, 99.2 % branches.

**Screenshots** (`reports/part-20/`, `1280x720` and `844x390`, checked visually):

- `sirketim-sigorta-*`: the risk tab with the cycle, no crisis yet, DASK and site offers;
- `sirketim-sigortali-*`: the same tab with DASK and all-risk bought;
- `proje-santiye-sigortasi-*`: site insurance on the project page;
- `sirketim-kriz-*`: the tab after the first crisis struck;
- `proje-tasarim-sgk-*`: the SGK row in the designer.

**Known limits**

- Quakes do not damage big investments (facilities).
- Evicted tenants do not come back by themselves; the units must be rented again after repair.
- Damage is kept per building, not per unit.
- The benchmark is close to its limit when all packages run coverage in parallel.
- The crisis gap was tuned to 360–720 days and the cycle starts neutral so new players are not
  hit at once.
- The project preview uses today's market, not future cycle moves.
- Importing a local save clears insurance.

**Commands**

```
pnpm install
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 21 — Rival wars, consortium tenders and state trust

**Status:** approved

**What was built**

- **Economy** (`rivalry.ts`, `stateWork.ts`; numbers in `RIVALRY`, `AUCTIONS`, `POACHING`,
  `MEGA_TENDERS` and `STATE_WORK` of `economy.config.ts`):
  - rival construction company finance: leverage, interest at 30 % a year plus rate shocks,
    runway, sale value, bankruptcy;
  - open auctions: minimum raise, rival ceilings by personality and grudge, liquidation prices;
  - grudge that grows and fades, poaching raises, targeted tender bids, mega tender generation;
  - state trust 0–100 from reputation, on-time public work, late work and offences; direct
    offers 2–4× a tender, 1–3 game years, fixed 12–18 % profit; late fee 0,1 % a day (cap 10 %);
    rush price 0,3 % of the cost a day.
- **Game-core** (`rivalry.ts`, `rivalryEvents.ts`, `stateWork.ts`, schema 16):
  - each rival holding runs a construction company in the company's market that buys plots in
    3-day open auctions, builds, sells, pays interest, can go bankrupt (its plots are auctioned
    cheaply) and is founded again 90–180 days later;
  - the company bids in auctions (`bidPlot`); rivals answer up to their ceiling; a late bid
    extends the end;
  - rivals try to hire away managers of level 2+ (`matchPoach`, `declinePoach`);
  - rival news reaches the inbox only for the start province and provinces where the company
    holds plots;
  - the state looks at the company every 60–120 days and offers big work to a trusted company
    (`acceptStateOffer`, `declineStateOffer`); every contract now has a due date;
  - an earthquake can hit running public work (lost work, delay); late delivery is fined and
    goes on the record; `rushContract` wins the delay back;
  - save migration 15 → 16 (rivals, auctions, contract shares and due dates, the state record).
- **Server:**
  - consortium tenders every 2 hours, only for consortia of 2–4 real players: invite codes,
    shares, a single leader bid, eligibility of every member, all-or-nothing award split by
    share (`/api/consortium/*`, migration `0007_part21.sql`);
  - a rival with a grudge answers the company's public tender bid with a sharp targeted bid;
  - a local import starts with no state trust.
- **Web:**
  - Arsalar: auction box (leader, time left, bid input, minimum bid);
  - Zenginler → **Rakipler**: rival companies with cash, debt, plots, grudge and bankruptcies;
  - Şirketim: the poaching card (match or let go);
  - Piyasa → İhaleler:
    - the targeted-bid warning and the consortium tender card (create, invite code,
      members and shares, bid);
    - the **Devlet güveni** card (trust meter, level, record, direct offer with accept or
      decline);
    - delays on running contracts with the rush button;
  - new inbox messages.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 389 passed                           |
| packages/game-core | 444 passed (+1 benchmark)            |
| apps/server        | 111 passed (real PostgreSQL + Redis) |
| apps/web unit      | 215 passed                           |
| Playwright e2e     | 124 passed (62 tests × 2 sizes)      |

- New test files:
  - `economy/test/rivalry.test.ts` and `economy/test/stateWork.test.ts`;
  - `game-core/test/rivalry.test.ts` and `game-core/test/stateWork.test.ts`;
  - `server/test/consortium.test.ts`;
  - `web/test/rivals.test.tsx` and `web/test/stateWork.test.tsx`;
  - `e2e/rivals.spec.ts`.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.9 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.1 % branches.

**Screenshots** (`reports/part-21/`, `1280x720` and `844x390`, checked visually):

- `arsalar-acik-artirma-*`: a rival opened an auction and leads;
- `arsalar-onde-*`: the company leads the auction;
- `inbox-artirma-*`: auction news in the inbox;
- `zenginler-rakipler-*`: the Rakipler tab with an angry and a bankrupt rival;
- `sirketim-transfer-*`: a rival's offer to a manager;
- `ihale-hedef-*`: a rival with a grudge targeting the company's tender bid;
- `ihale-konsorsiyum-*`: a consortium of two real players gathered by invite code;
- `ihale-konsorsiyum-teklif-*`: the same consortium after the leader's bid;
- `ihale-devlet-teklifi-*`: the Devlet güveni card with a direct state offer;
- `ihale-devlet-isi-*`: the accepted state work and a delayed contract with the rush button.

**Known limits**

- Rival companies are simulated per player (each player has its own rivals' construction arms).
  Consortium tenders and targeted tender bids are shared on the server.
- No sabotage and no hostile takeovers, by design.
- A consortium is formed for one mega tender; it breaks up when the tender closes.
- Only earthquakes delay public work. State work can be offered only in the company's opened
  provinces.
- An offer left unanswered runs out after 10 days and is replaced at the state's next look.
- In the e2e test, the on-time record is set by a test hook of the e2e server, because a browser
  test cannot wait out years of public work. The offer itself is made by the game.

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 22 — Contract desk and own materials

**Status:** approved

**What was built**

- **Economy** (`desk.ts`; numbers in `DESK` and `OWN_MATERIALS` of `economy.config.ts`):
  - private orders by reputation (villa, warehouse, office block, factory, hotel) at a fixed price
    of cost plus 15–25 %, the on-time bonus, the capped late fee and setbacks;
  - the discount on materials a company makes itself (15 %, up to 25 %) and a cost index with it;
  - a new facility: the steel mill (demir-çelik tesisi, tier 4, 11 provinces).
- **Game-core** (`desk.ts`, `ownCostIndexBp` in `trading.ts`):
  - the contract desk with its own generator: up to 3 orders waiting and 3 jobs running;
  - private jobs reuse the contracts (earthquakes, extra crews) but move reputation, not state
    trust, and stay open to a company banned from state work;
  - own cement and rebar make projects, facilities, private orders and state offers cheaper;
  - save migration 16 → 17.
- **Server:** the new intents are run by the server; a local import opens the desk afresh.
- **Web:** Projeler → **İş masası** (orders, running jobs, extra crews); the discount on the plant
  cards, the desk and the project designer; new inbox messages.
- **Fixed on the way:** the income statement showed the full bid of a contract delivered late; it
  now shows what was paid.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 397 passed                           |
| packages/game-core | 459 passed (+1 benchmark)            |
| apps/server        | 112 passed (real PostgreSQL + Redis) |
| apps/web unit      | 219 passed                           |
| Playwright e2e     | 128 passed (64 tests × 2 sizes)      |

- The time limit of the 300-run `advance` property test is now 20 s: with coverage on it passed
  the default 5 s.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.88 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.04 % branches.

**Screenshots** (`reports/part-22/`, `1280x720` and `844x390`, checked visually):

- `is-masasi-teklifler-*` and `is-masasi-kart-*`: orders waiting for an answer;
- `is-masasi-suren-*`: running private jobs, one delayed with the extra crews button;
- `projeler-sekme-*`: the tabs on Projeler;
- `tesis-ipucu-*`: what a cement plant does, before one is built;
- `tesis-cement_plant-*` and `tesis-steel_mill-*`: the plants with today's discount;
- `tasarim-malzeme-*`: the saving in the project designer.

**Known limits**

- What a plant sells on the market is its fixed monthly income; it does not fall when the company
  builds more, and tonnes are not tracked.
- The cement plant keeps its Part 16 rule (districts under 1.000 people per km², in any province);
  only the steel mill is limited to listed provinces.
- Cement and rebar are 20 % of the building cost, so the whole saving is 3–5 %.
- Orders bring in no new district: they come only from the company's opened provinces.
- Advancing 30 real days with 5,000 units takes about 37 ms (29 ms before the desk; limit 50 ms).

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 23 — Collections, achievements and titles

**Status:** approved

**What was built**

- **Economy** (`collections.ts`; numbers in `LANDMARKS`, `LUXURIES`, `COLLECTIONS` and
  `ACHIEVEMENTS` of `economy.config.ts`):
  - 35 landmark cards (5 for each region) and 16 luxury goods in four sets;
  - set bonuses of 1 % each on sales, rents or building costs, at most 5 % in all;
  - 11 achievements with bronze, silver and gold tiers; 11 titles and 2 frames that are not on sale.
- **Game-core** (`collections.ts`):
  - finished projects, contracts and facilities count for their region inside `advance()`;
  - buying goods, claiming sets and claiming tiers; the bonuses apply in sales, leases and projects;
  - luxury goods in net worth, the balance sheet and the cash flow statement;
  - kept through a holding reset; goods do not count towards the next star;
  - save migration 17 → 18: a running company gets the cards for the work it already finished.
- **Server:** the new intents are run by the server. A local import now starts the record behind
  tasks, collections and achievements empty, because they give gold.
- **Web:** tabs on Görevler (Görevler, **Koleksiyon**, **Başarımlar**) with counts of waiting
  rewards, a drawing for every card and good, new inbox messages. A luxury good asks once before
  it is bought.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 404 passed                           |
| packages/game-core | 471 passed (+1 benchmark)            |
| apps/server        | 113 passed (real PostgreSQL + Redis) |
| apps/web unit      | 228 passed                           |
| Playwright e2e     | 132 passed (66 tests × 2 sizes)      |

- The season browser test now lets the test server do the work of its tasks, as an import no
  longer brings task progress in.
- Fixed on the way: the random test of manager salaries allowed no rounding, so it failed about once
  in 40 runs. It now allows half a salary step. The game itself was right.
- The 60 fps test failed in one run while the linter ran beside it; alone and in the final full run
  it passed.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.88 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.11 % branches.

**Screenshots** (`reports/part-23/`, `1280x720` and `844x390`, checked visually):

- `koleksiyon-*`, `koleksiyon-simge-*`, `koleksiyon-bolgeler-*`: bonuses and landmark cards;
- `koleksiyon-luks-*`, `koleksiyon-luks-alt-*`: luxury goods, one set complete;
- `basarimlar-*`, `basarimlar-unvan-*`, `basarimlar-alt-*`: achievements, a title worn;
- `gorunum-*`: the new frames and titles among the looks;
- `zenginler-unvan-*`: the title on the rich list.

**Known limits**

- A region's cards need finished work in that region, so regions without an opened province stay
  empty. The 5 % limit can be reached without them: the four luxury sets and one region are enough.
- The cards are simple drawings of the buildings, not photographs.
- An older company gets cards for finished work still in its save; work from before a holding
  reset is gone and does not count.
- Advancing 30 real days with 5,000 units takes about 38 ms (limit 50 ms).

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 24 — Countries abroad: branches, maps and money transfers

**Status:** approved

**What was built**

- **Data:** the provinces or states of the twelve largest economies outside Türkiye, each with its 3
  to 5 most populous towns, and a map per country. Boundaries: Natural Earth. Towns: GeoNames
  (CC BY 4.0), credited in the game.
- **Economy** (`countries.ts`): currencies and rates, amounts in a country's money, the opening price
  (ten real days of profit, at least ₺1 Mr, doubled per open country), the 3 % transfer charge, and a
  market for a town from its population.
- **Game-core** (`countries.ts`): every open country is a branch with its own game, empty cash box and
  open capital; opening, store grant, transfers both ways, and branches in the company's net worth.
  Money that backs loans cannot leave.
- **Server:** branches in their own game slots, opening and transferring in one database transaction
  at the live rate, the store product `country`, province packs abroad, branches in the rich list
  (migration `0008_part24.sql`).
- **Web:** the **Dünya** screen (list, map, opening with a confirmation, Para gönder), a strip that
  names the country on screen, every screen in that country's money, the country pack in Mağaza and
  "Yurt dışı şubeler" in the wealth card. Country maps load only when first shown.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 416 passed                           |
| packages/game-core | 491 passed (+1 benchmark)            |
| apps/server        | 121 passed (real PostgreSQL + Redis) |
| apps/web unit      | 241 passed                           |
| Playwright e2e     | 136 passed (68 tests × 2 sizes)      |

- After the full browser run a few map and button styles changed; the country and geography browser
  tests (10) were run again and passed.
- The game-core benchmark failed once (62 ms) beside coverage measuring; alone it passed three times
  out of three.
- `countryBalance.test.ts` simulates a growing company: the first country takes at least about ten
  days of play.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.89 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.28 % branches.

**Screenshots** (`reports/part-24/`, `1280x720` and `844x390`, checked visually):

- `dunya-*`, `dunya-ac-*`, `dunya-onay-*`, `arsalar-dunya-dugmesi-*`: the world and opening a country;
- `ulke-<id>-*`: the map of each of the twelve countries;
- `para-gonder-*`, `sirketim-subeler-*`, `dunya-abd-*`: transfers and branches in the net worth;
- `abd-*`: every screen while playing in ABD;
- `magaza-ulke-*`: the country pack.

**Known limits**

- Countries still play alike: price levels, investment rules, earthquake risk, insurance wording and
  local rivals of each country come in Part 25. Until then plot owners abroad also have Turkish names.
- Only the dollar and the euro move on their own; the other currencies follow the dollar.
- GeoNames populations are from different years, so town and country totals are approximate.
- A branch counts in the net worth as it stood when it was last played.
- A company that only builds housing and stands still for a year pays just the lowest price (₺1 Mr).
- Buying a country with real money needs the product `country` in the Play Console (docs/RELEASE.md);
  the browser version shows only the price.
- Advancing 30 real days with 5,000 units takes about 38 to 43 ms (limit 50 ms).

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 25 — What makes the countries differ

**Status:** approved

**What was built**

- **Economy** (`countries.config.ts`, `countryProfiles.ts`): price levels, one strength and one
  weakness per country, earthquake risk by province, the provinces known for each kind of big plant,
  four made-up rivals per country, and local names. Türkiye is the neutral country; its numbers did
  not change.
- **Game-core:** a branch uses its country's land, home and building prices, title deed fees, bank
  rate, build times, rents, investment costs and incomes, crises, rivals and people. State work and
  defence are refused abroad. Where no opened province has earthquake risk, no earthquake strikes and
  no earthquake insurance is sold. Save schema 20 gives branches opened in Part 24 their country's
  prices, owners and rivals, and keeps everything the company owns.
- **Web:** the country card on Dünya tells price levels, strength, weakness, earthquake risk and
  rivals; investment rules name the country's own provinces; insurance and accident texts abroad no
  longer say DASK or SGK.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 432 passed                           |
| packages/game-core | 504 passed (+1 benchmark)            |
| apps/server        | 121 passed (real PostgreSQL + Redis) |
| apps/web unit      | 244 passed                           |
| Playwright e2e     | 140 passed (70 tests × 2 sizes)      |

- `countryDifferences.test.ts` designs homes on the capital's plots of every country: the average
  margin stays between 7 % and 35 % everywhere.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.9 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.22 % branches.

**Screenshots** (`reports/part-25/`, `1280x720` and `844x390`, checked visually):

- `ulke-<id>-*`: the card of each of the twelve countries;
- `jp-arsalar-*`, `jp-rakipler-*`: local plot owners and rivals in Japonya;
- `jp-yatirimlar-*`, `jp-gunes-*`, `jp-savunma-*`: investments and their site rules in Japonya;
- `jp-risk-*`, `jp-banka-*`: insurance wording and the bank in Japonya.

**Known limits**

- Price levels, traits and risk zones are rounded game design estimates, not official statistics.
- Salaries, sales office costs and other small fixed prices are the same in every country.
- In small provinces abroad the average plot can earn little; the player has to choose plots.
- When a branch from Part 24 is loaded, its plots for sale and its waiting client offers are replaced
  by local ones, and running auctions there end.
- The shared stock market, tenders and the bots of the rich list stay Turkish.
- Advancing 30 real days with 5,000 units took 45 ms (median) in the last run (limit 50 ms).
- After the full browser run only the plot owner's name (it now wraps) and one screenshot step were
  changed; the tests of this part and of the plots were run again and passed.

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 26 — The waste business (Atık işi)

**Status:** approved

**What was built**

- **Economy** (`waste.config.ts`, `waste.ts`): prices of five materials over a price year drawn from
  the seed, the yard's stock and sales over any number of days without stepping through them, centre
  levels, filters, yard, municipal fees, upkeep, condition, smell and inspection findings, and the
  store product `waste` (₺14,99).
- **Game-core** (`waste.ts`, `wasteCentre.ts`): opening the business (game money or the store),
  building and improving one recycling centre, contracts, selling by hand or from a set price,
  upkeep, own site waste, inspections with complaints and fines, five messages, three ledger flows,
  the income statement, balance sheet, net worth and the "Sen yokken" card. Save schema 21; a
  holding reset takes the centre and keeps the business open.
- **Server:** the store product is verified and granted once like the others. A local save never
  brings the business in.
- **Web:** the tab Şirketim → Atık işi (opening, building, the centre, contracts, yard and sales),
  the pack in the Mağaza, messages, and the Finans and Genel lines.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 446 passed                           |
| packages/game-core | 526 passed (+1 benchmark)            |
| apps/server        | 123 passed (real PostgreSQL + Redis) |
| apps/web unit      | 250 passed                           |
| Playwright e2e     | 146 passed (73 tests × 2 sizes)      |

- The yard formula equals a day-by-day calculation for 300 random yards, and any split of the time
  gives the same saved game.
- A full first-level centre pays back in 120 to 500 game days in twelve different games; going
  without upkeep always ends with less cash and reputation than paying for it.

**Coverage:**

- packages/economy: 100 % statements, functions and lines; 99.9 % branches.
- packages/game-core: 100 % statements, functions and lines; 99.23 % branches.

**Screenshots** (`reports/part-26/`, `1280x720` and `844x390`, checked visually):

- `atik-acilis-*`, `atik-merkez-kur-*`, `atik-yapim-*`: opening the business and building a centre;
- `atik-merkez-*`, `atik-sozlesmeler-*`, `atik-depo-*`: the centre, its contracts and the yard;
- `atik-sikayet-*`, `mesajlar-atik-*`: a neglected centre in Kadıköy, its complaint and fine;
- `finans-atik-*`, `magaza-atik-*`: the statements and the store pack.

**Known limits**

- One centre per company, in Türkiye's main game only; branches abroad have no waste business.
- Quantities, prices and fees are rounded game design estimates, not official figures.
- Each game has its own material prices; they do not move with the shared market on Piyasa.
- A price year repeats every 360 game days, so a patient player can learn its shape.
- Patron and the other boosts do not raise its income.
- The store pack needs the product `waste` in Google Play Console (docs/RELEASE.md) before it can be
  bought; the purchase itself was tested with a stand-in for Google Play.

**Commands**

```
pnpm install
docker compose up -d db redis
pnpm -r typecheck && pnpm -r lint && pnpm -r test
pnpm --filter @tycoon/web e2e
cd apps/web && pnpm android:debug
```

## Part 27 — Game server on the owner's own computer

**Status:** approved

**Built**

- **`sunucu/`**: a Docker Compose stack for a Windows 11 computer: PostgreSQL, Redis, a one-off
  migration, four copies of the API, the web game behind Caddy, a Cloudflare tunnel (temporary
  address, or the owner's domain) and the daily backup. `sunucu.ps1` behind seven `.bat` files
  installs, shows the address, stops, starts, backs up, restores and shows the state.
  `KURULUM.md` is the Turkish guide; `paketle.sh` makes the zip.
- **Safety:** a random database password in `.env` (never in git); database and Redis have no port
  on the host; the web port is open to the computer itself only; the player's address for login
  limits comes from Cloudflare, not from a forgeable header; phone saves cannot be imported. The
  development compose file now also listens on this computer only.
- **Backups** (`backup.sh`): `BACKUP_COPY_DIR` copies each one to a second disk. Restoring takes a
  fresh backup first and loads in one transaction.
- **Game-core fix** (`wasteCentre.ts`): the books listed waste costs and income in an order that
  depended on how time was split. Amounts were never different. Found by the random split test; the
  case is now a fixed example in it.

**Tests**

| Package            | Result                               |
| ------------------ | ------------------------------------ |
| packages/economy   | 446 passed                           |
| packages/game-core | 526 passed (+1 benchmark, 41.92 ms)  |
| apps/server        | 124 passed (real PostgreSQL + Redis) |
| apps/web unit      | 250 passed                           |

**Coverage:** economy 100 % lines (99.9 % branches); game-core 100 % lines (99.23 % branches).

**Tried on the packed zip** (Linux, PowerShell 7, a stand-in for the Cloudflare tunnel): install,
install again (password and data kept), stop, start, backup, restore, a damaged backup (refused,
data kept), a lost `.env` (stops with an explanation), one server copy killed (0 of 60 requests
failed), 60 logins with forged addresses (limited after 50), playing in Chromium with live prices.

**Load** (4 cores shared with the load generator, new companies, each asking every 5 s):

| Players at once | Median   | 95th percentile |
| --------------- | -------- | --------------- |
| 500             | 20 ms    | 27 ms           |
| 1,000           | 35 ms    | 130 ms          |
| 1,500           | 3,313 ms | 8,628 ms        |

**Screenshots** (`reports/part-27/`, both sizes, checked visually): `sunucu-acilis-*`,
`sunucu-piyasa-*`, the game served by the stack. No screen changed.

**Known limits**

- Not yet run on Windows, with Windows PowerShell 5.1 or through a real Cloudflare tunnel.
- The browser suite was not run again: no web code changed since its 146 passes in Part 26.
- Larger, older companies cost more per request than the new ones in the load test.
- The temporary address changes at every start, and guests lose their session with it.
- Making guest accounts is not rate limited.
- The computer must stay on and signed in; both backup disks are in the same computer.

**Commands**

```
sh sunucu/paketle.sh             # → EnZenginler-Sunucu.zip
# on Windows: unpack, then double-click sunucu\1-KUR.bat
```

---

## Part 28 — Admin panel

**Status:** approved

**Built**

- **The panel**, its own program (`apps/server/src/admin/`, `dist/admin.js`) and page
  (`apps/web/admin/`): overview (players, servers, database, last backup, maintenance), player
  search and page, support (gold and game money), closing and opening accounts, renaming a company,
  hiding from the rich lists, announcements, a gift to everybody, maintenance, sales and ads, the
  record of actions.
- **Only on the server's own computer:** a port bound to 127.0.0.1, requests under any other host
  name refused, a network the tunnel is not on, a password of its own, limited sign-in attempts.
  Every action needs a second click and those on a player a reason. The database itself refuses
  changing or deleting the record. Amounts are capped (`packages/economy/src/gifts.ts`).
- **In the game:** announcements in the news ticker, the gift card, the maintenance and
  closed-account screens (both let go by themselves). A gift reaches each account once.
- **Guest accounts** are limited per address (60 an hour).
- **`sunucu/`:** a `panel` service, `8-PANEL.bat` and a section in `KURULUM.md`.
- **Fixed:** the Google sign-in limit was one count shared by all players (10 per 15 minutes for
  the whole game); it is now per address.

**Tests**

| Package            | Result                                                          |
| ------------------ | --------------------------------------------------------------- |
| packages/economy   | 449 passed                                                      |
| packages/game-core | 533 passed (+1 benchmark, median 42.07 ms on an idle machine)   |
| apps/server        | 147 passed (real PostgreSQL + Redis)                            |
| apps/web unit      | 272 passed                                                      |
| apps/web browser   | 150 passed; the admin specs were run again after the last fixes |

**Coverage:** economy and game-core 100 % lines.

**Tried on the packed zip** (Linux, PowerShell 7, a stand-in for the tunnel): install, sign in to
the panel, overview with four servers and the last backup, a backup, a restore; the panel cannot be
reached through the game's address or from the web container; deleting the record is refused.

**Screenshots** (`reports/part-28/`, both sizes, checked visually): `panel-*` and `oyun-*`.

**Known limits**

- The name written in the record is what the person typed at sign-in; there is one password.
- Sales are at list price, before Google's share, tax and refunds.
- The benchmark is close to its 50 ms limit and went over it once right after the browser suite.
- Not yet run on Windows, with Windows PowerShell 5.1 or through a real Cloudflare tunnel.
- No charts, moderator roles or phone access yet.

**Commands**

```
pnpm --filter @tycoon/web build:admin
ADMIN_PASSWORD=<12+ characters> pnpm --filter @tycoon/server dev:admin   # http://localhost:3001
# on the server computer: sunucu\8-PANEL.bat
```

### City screen polish (after Part 28, from PR #1)

PR #1 was tried as sent and not merged: it put the "no plots" box under the map, shortened the map on
wide screens, and its city specs failed. Taken from it, in `apps/web/src/premium.css`: the
golden-hour backdrop, larger zoom buttons, the glow on district cards and the first-steps card.

**Tests:** 38 browser tests passed (city, frame rate, screens, shell, and the before/after shots).
**Screenshots:** `reports/city-polish/` (`once-*` before, `sonra-*` after, both sizes).

---

## Part 29 — Updates without the store

**Status:** waiting for approval

**Built**

- **Phones update themselves.** The app looks for a new version at the start and on coming back
  after 30 minutes, downloads it in the background and starts with it at the next opening, or at
  once with "Şimdi yenile" (`apps/web/src/native/updater.ts`, `updatePlugin.ts`; the plugin
  `@capgo/capacitor-updater` 7.54.14 in manual mode, nothing goes to its maker's service).
- **Signed.** `1-KUR.bat` makes an ECDSA P-256 key pair on the owner's computer. The private key
  stays in `sunucu/.env` and reaches only the one-off container `guncelleme`, which has no network.
  The app checks the signature, the zip's SHA-256 and that the version is newer.
- **Undone when broken.** A version that shows no screen within 20 seconds goes back to the one
  before; it is tried twice, then left alone until a newer one comes.
- **Versions that do not fit.** Every call names the app's protocol
  (`packages/game-core/src/protocol.ts`). The server refuses an older app (426: it updates before the
  game goes on, or shows "Güncelleme gerekli" with a Google Play button when only the store can help;
  a browser reloads once) and a newer one (503: "Sunucu güncelleniyor", it waits).
- **One step for the owner:** a new zip over the old folder and `1-KUR.bat` update the servers, the
  web game and the phones (`sunucu/`, `KURULUM.md`; how it works: `docs/RELEASE.md`).
- **Fixed:** the splash screen was only hidden once a game was loaded, so in an app with a server a new
  player's start screen and the "no connection" card would have stayed hidden under it.

**Tests**

| Package            | Result                                                |
| ------------------ | ----------------------------------------------------- |
| packages/economy   | 449 passed                                            |
| packages/game-core | 535 passed (+1 benchmark, see the limits)             |
| apps/server        | 149 passed (real PostgreSQL + Redis)                  |
| apps/web unit      | 301 passed                                            |
| apps/web browser   | 160 run: 158 passed, 2 fixed and passed again (below) |

**Coverage:** economy and game-core 100 % lines.

The two were one sales test at both sizes: on some days the daily task is to sell, and the season then
pays ₺500.000 the test did not count. The game was right; the test now reads that reward from the
books. The full run was not repeated after this change to the test, only the sales specs.

The browser tests run the app as built for a phone, on its own origin, against the real API, with
updates packed and signed by the real program; only Android's side of the plugins is played by the
test. **Tried on the packed zip** (Linux, PowerShell 7, a stand-in for the tunnel): install with a
domain, the key made once and kept at the second install, `update.json` and the zip served, an
unchanged app not published again, the private key absent from the web, server and panel containers.

**Screenshots** (`reports/part-29/`, both sizes, checked visually): `yeni-surum-hazir`,
`yeni-surum-yukleniyor`, `guncelleme-yuklenemedi`, `guncelleme-gerekli`, `sunucu-guncelleniyor`,
`tarayici-yeni-surum`.

**Known limits**

- **Not tried on a real phone.** Two Android emulators were tried here without hardware
  virtualisation: on one the web view crashed, the other never finished starting. The swap and the
  way back on Android itself must be checked on a phone before the release (`docs/RELEASE.md`,
  "Checks on a real phone", item 10).
- Only with the owner's own domain; the APK of this part is the on-device game without a server and
  does not update itself. The app for the store is built once the domain and the key exist.
- Changes to the native part (a new plugin, permissions, the icon) still need the store.
- Not yet run on Windows or through a real Cloudflare tunnel; iOS untested.
- The benchmark is noisy on this machine: medians of 43–62 ms against the 50 ms limit in 8 runs, 3 of
  them over it. The code before this part gave 41–53 ms in turns with it.

**Commands**

```
pnpm --filter @tycoon/web exec playwright test update --trace off
node apps/web/scripts/update.ts keygen
UPDATE_PRIVATE_KEY=<private key> node apps/web/scripts/update.ts publish <built app> <folder>
```
