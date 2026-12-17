You are building a mobile construction tycoon game, part by part, in this one session. All in-game text is Turkish; all code, comments and docs are English. Talk to me in Turkish.

HOW WE WORK
1. First, save this entire message verbatim to docs/PLAN.md. It is the single source of truth. Before every part, re-read docs/PLAN.md, CLAUDE.md, docs/GDD.md and REPORT.md (do not rely on chat memory; the session may be compacted).
2. Do exactly ONE part at a time, in order, starting with Part 0.
3. When a part meets the definition of done, show me: a short Turkish summary, test counts, coverage, and the screenshot file paths (open them so I can see them). Then ask exactly: "Part N bitti. Devam edeyim mi?" and STOP.
4. Only when I answer "devam" (or similar yes) start the next part. If I ask for changes instead, fix them in the same part, re-run the definition of done, and ask again.
5. If the session restarts, read REPORT.md, find the last approved part, and ask me before continuing.

=== PART 0: rules and skeleton ===
Create a pnpm monorepo.
1. Create CLAUDE.md with exactly these rules:
# Project rules
- Stack: TypeScript strict everywhere. pnpm workspaces. apps/web (React + Vite), apps/server (Fastify, from Part 9), packages/economy (pure formulas), packages/game-core (state + simulation).
- Money is always bigint in kurus (1 TL = 100 kurus). Never use float for money. Percentages and rates are integers in basis points.
- The server is the single source of truth (from Part 9 on). Client code may only preview using packages/economy.
- Offline progress is computed analytically in O(1) per income source, never by simulating day by day.
- Every function in packages/* has Vitest tests. Coverage of packages/* must stay at 100% lines.
- No placeholder logic, no TODO stubs, no faked data paths. If something cannot be done, stop and say so.
- Definition of done for every part:
  1. pnpm -r typecheck, pnpm -r lint, pnpm -r test all pass.
  2. If UI changed: run the app, use Playwright to take screenshots of every changed screen at 1280x720 and 844x390 (phone landscape), save them to reports/part-N/.
  3. Open each screenshot yourself and check it visually: nothing overflowing, cut off, overlapping or unreadable. Fix and retake until clean.
  4. Append to REPORT.md: part number, what was built, test counts, coverage, screenshot paths, known limits, exact commands to run it, status "waiting for approval".
  5. Commit with message "part-N: <summary>". Ask "Part N bitti. Devam edeyim mi?" and stop. When approved, mark the part "approved" in REPORT.md.
2. Create docs/GDD.md summarising this design:
- Player starts with 10M TL in a container office in Istanbul and aims to top the "Türkiye'nin En Zenginleri" list.
- Personal world (own districts, plots, buildings, companies) + shared markets (FX, stock market, commodities, luxury goods, big tenders) where every trade moves the price for all players.
- Real-world scale: wealth tops out at a few billion USD. No quadrillions.
- Core loop: plot -> project -> construction -> sale/rent. Every detail is a decision (zoning, soil survey, unit mix, quality, subcontractor, presale vs completion sale).
- Negotiation with NPC characters, hidden defects with delayed complaints, reputation.
- Progression: hands-on builder -> site chief -> general manager -> holding boss -> market player. Named managers with traits and policies.
- Demand saturation per district, market cycles, taxes (title deed fee, VAT, corporate tax), interest.
- No paid random rewards. Nothing bought with money gives an advantage in shared markets.
3. Scaffold empty workspaces apps/web, packages/economy, packages/game-core with tsconfig, ESLint, Prettier, Vitest and Playwright installed.
Definition of done (no screenshots needed for this part).

=== PART 1: economy formulas ===
Build packages/economy as pure, deterministic functions (no I/O, no Date.now, randomness only via an injected seeded RNG):
- money.ts: TL <-> kurus helpers, safe bigint math, formatting "₺1,84 Mn" / "₺3,2 Mr" in tr-TR.
- plot.ts: plot price from district base price per m2, area, zoning ratio (emsal), floor limit, metro distance, corner bonus.
- demand.ts: district demand per unit type (1+1, 2+1, 3+1, luxury); saturation: each unit already on sale in the district lowers price and raises time-to-sell.
- construction.ts: cost = buildable m2 * base cost * quality factor * subcontractor factor + amenities; duration from subcontractor speed; risk of subcontractor walking off.
- sales.ts: presale (cheaper, cash early) vs sale on completion; rent yield.
- tax.ts: title deed fee, VAT, corporate tax on profit.
- survey.ts: cheap vs detailed soil survey; the cheap one can be wrong with a given probability.
Put every tunable number in economy.config.ts with a comment on each. Property-based tests (fast-check): costs never negative, more saturation never raises price, presale never pays more than completion sale.

=== PART 2: game state and time ===
Build packages/game-core:
- A serialisable GameState (company, cash, districts, plots, projects, buildings, units, reputation, inbox, game clock). 1 game day = 1 real minute, configurable.
- Pure reducers: buyPlot, commissionSurvey, startProject, sellUnit, rentUnit, collectIncome.
- advance(state, elapsedMs): applies elapsed time analytically. Incomes are rates; finished constructions flip state at their finish time; no per-day loop.
- Test: advance(s, a+b) equals advance(advance(s, a), b) for random states and splits.
- Benchmark test: advance over 30 real days for a company with 5,000 units finishes under 50 ms.
- Save/load to JSON with a schema version and migration hook.

=== PART 3: web shell ===
Build apps/web, landscape-first (844x390 phone landscape, scales up to desktop):
- Left nav: Şehrim, Arsalar, Projeler, Piyasa, Şirketim, Zenginler.
- Top bar: cash, net worth in USD, rich-list rank, game day, inbox button with unread count.
- One inbox panel collects all notifications. No popups that block the screen.
- Bottom news ticker.
- State from game-core, persisted to IndexedDB, advanced on open with advance().
- Design: clean, light, high contrast, Rubik font, accent construction yellow #FFC21A, Bosphorus blue #1F6FB2, terracotta #D9542B for warnings. Placeholder art only, kept in assets/placeholder/.
- No screen takes more than 100 ms to render with 5,000 units (measure, write in REPORT.md).

=== PART 4: plots and negotiation ===
- Istanbul with 5 districts first (Kadıköy, Üsküdar, Beşiktaş, Ataşehir, Esenyurt). District map as simple shapes, plots as cards: area, zoning, floor limit, metro distance, title status, demand.
- Soil survey: cheap (can be wrong) or detailed. Result shown on the plot card.
- Negotiation with the plot owner NPC: traits (stubborn, hasty, suspicious) set a hidden reserve price and patience. Offer slider, counter offers, walk away; a lowball costs extra patience; at zero patience the owner refuses to talk for 3 game days.
- Floor-for-land (kat karşılığı) offers: owner asks a share of units.
- All negotiation maths in packages/economy with tests. Turkish dialogue lines in a separate strings file.
- Playwright test: buy a plot after two counter offers.

=== PART 5: project and construction ===
- Inputs: unit mix, target buyer, quality, subcontractor, amenities, presale or completion sale.
- Live preview of cost, duration, revenue, time-to-sell and profit using packages/economy only.
- Phases (foundation, structure, finishing, landscaping) progressing over game time.
- Seeded random site events: rebar price jump, rain delay, rock in excavation (more likely if the survey was cheap and wrong), subcontractor walks off.
- Hidden defects: low quality or a cheap subcontractor can create them. If sold without disclosure, a buyer complaint arrives 2-6 game weeks later with a compensation claim and a reputation hit.

=== PART 6: sales, rent, reputation ===
- Sales office, sales agents, price per unit type, buyer negotiation (same engine as Part 4).
- Rent: keep units and earn monthly rent, collected analytically while offline.
- Reputation from quality, on-time delivery and complaints; it changes sale speed, loan rate and floor-for-land offers.
- Bank loans with credit score.
- Milestone moments (first million, first project, first building) as a shareable card.
- Playwright end-to-end: new game -> buy plot -> design -> build -> sell all units -> profit is positive and matches packages/economy.

=== PART 7: city view ===
- Şehrim screen with PixiJS: isometric district view of the player's real plots and buildings from GameState.
- Sites show their phase (empty, foundation, frame, finished) and a crane while active. Tap a building to open its card.
- Placeholder sprites from one atlas so real art replaces them by swapping files only. Document sprite sizes and naming in docs/ART.md.
- 60 fps with 200 buildings at Chrome DevTools 4x CPU slowdown. Report measured fps.

=== PART 8: managers and automation ===
- Site chiefs run constructions; general managers pick projects; named managers with traits (risk-taker, saver, salesperson), level and salary demands.
- Player sets policies per district (e.g. never cheap subcontractor, presale only); managers decide within policy and trait.
- Bulk actions for all repetitive work: build in many plots, speed up all, apply policy to all districts.
- Inbox summarises manager decisions; no notification spam.
- Test: an automated company over 90 game days never violates a player policy.

=== PART 9: server and cloud save ===
- apps/server: Fastify + PostgreSQL (Drizzle, migrations) + Redis. Docker Compose for local run.
- Auth: guest account, then link to email or Google; same save on any device.
- Every game action goes through the API; the server runs game-core and stores state. The client sends intents and shows previews only.
- Optimistic concurrency with a state version; idempotency keys on every money-changing request.
- Daily database backup script.
- Migrate the client from IndexedDB to the API, importing any local save once.
- Tests: a tampered request cannot change cash; a new device on the same account restores the exact state; login under 5 seconds with 5,000 units.

=== PART 10: shared markets ===
- One global server-side market: USD/TRY, EUR/TRY, gold, rebar, cement.
- Price impact P_new = P * (1 + k * Q / D); depth D grows with active players; mean reversion each tick; average fill includes slippage.
- NPC central bank intervenes on extreme moves; NPC traders add small noise. Position limits per player per asset.
- Commodity prices feed construction costs for every player.
- Live prices and news ticker over WebSocket ("Bir oyuncu 2 milyar dolarlık euro aldı, kur %3 yükseldi"). Trade log for audit.
- Simulation test with 1,000 bots: one whale cannot move a price beyond the configured cap; price returns within X% of equilibrium in N ticks (X, N in config).

=== PART 11: rich list, finance, rivals ===
- "Türkiye'nin En Zenginleri": real players + fictional NPC holdings (no real people's names), net worth in TL and USD.
- Financial statements per company: balance sheet, income statement, cash flow, per-project profitability.
- NPC rival holdings with personalities: bid for plots, win tenders, trade stocks.
- Stock market with NPC companies; buying 51% takes control.
- Weekly challenge: same scenario and cash for everyone (e.g. 50M TL in Kadıköy, 30 game days), separate fair leaderboard.

=== PART 12: mobile app ===
- Wrap apps/web with Capacitor for Android and iOS: landscape lock, safe areas, splash, placeholder icons, Android back button.
- On resume, fetch state and show the "sen yokken" summary within 2 seconds.
- Opt-in local notifications for finished constructions.
- Build scripts for a debug APK and an iOS simulator build. Document signing in docs/RELEASE.md; never touch real keys.
- Screenshots from the Android emulator, plus a list of what I must check on a real phone.

After Part 12, tell me the game is ready for the next phase (chat, guilds, events, collections, lifestyle, monetisation, new sectors) and stop.

Start now: save this message to docs/PLAN.md, then do Part 0.
