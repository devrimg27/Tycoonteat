# Game Design Document — "Türkiye'nin En Zenginleri"

Summary of the design in docs/PLAN.md. In-game text is Turkish; code and docs are English.

## Premise and goal

- The player starts with **10M TL** in a **container office in Istanbul**.
- Goal: reach the top of the **"Türkiye'nin En Zenginleri"** rich list.
- Real-world scale: the richest players end up with **a few billion USD**. No quadrillions, no runaway exponents.

## World

- **Personal world:** the player's own districts, plots, buildings and companies.
- **Shared markets:** FX, stock market, commodities, luxury goods and big tenders. Every trade by any player moves the price for all players.

## Core loop

plot → project → construction → sale / rent.

Every step is a decision:

- **Plot:** zoning (emsal), floor limit, metro distance, title status, soil survey (cheap vs detailed).
- **Project:** unit mix (1+1, 2+1, 3+1, luxury), target buyer, quality, amenities.
- **Construction:** subcontractor choice (cost, speed, reliability), site events.
- **Sales:** presale (cheaper, early cash) vs sale on completion; or keep and rent.

## People and consequences

- **Negotiation** with NPC characters (plot owners, buyers) whose traits set hidden reserve prices and patience.
- **Hidden defects** from low quality or cheap subcontractors surface later as **delayed complaints** with compensation claims.
- **Reputation** from quality, on-time delivery and complaints affects sale speed, loan rates and floor-for-land offers.

## Progression

hands-on builder → site chief → general manager → holding boss → market player.

- **Named managers** with traits, levels and salary demands take over repetitive work.
- The player sets **policies**; managers act within policy and their traits.
- **Big investments** (Şirketim → Yatırımlar) grow the contractor beyond housing, in five tiers:
  1. Mahalle: city park, nursery.
  2. Eğitim, spor ve maden: private school, sports complex, quarry.
  3. Sağlık, ticaret ve sanayi: private hospital, shopping mall, cement plant, solar farm.
  4. Teknoloji ve yenilenebilir enerji: R&D centre, technopark, steel mill, wind farm,
     hydro plant.
  5. Savunma ve termik enerji: military logistics base, defence plant, thermal power plant.
  - Energy and heavy industry pay back faster than the other kinds of their tier: the risk of a
    protest is the price.
  - A tier opens with a licence fee, once the company runs an open facility of the tier below and has the tier's reputation (50 % to 65 %).
  - A facility is paid when it starts. It opens after its build time and earns a fixed monthly income from then on, settled with rent.
  - Higher tiers cost far more but pay back faster (300 days at tier 1, 180 days at tier 5), so the climb always needs more money.
  - Each further copy of a kind costs 35 % more and earns 15 % more, so spreading across kinds and tiers beats stacking one.
  - Costs follow the shared construction cost index.

## Locations, protests and sanctions

- **Every facility stands in a district** of an opened province that its kind's rule allows
  (game design drawn from where such facilities are in Türkiye, not an official register):
  - anywhere: park; by district population: nursery (10.000), school and sports complex
    (30.000), hospital (100.000), mall (150.000);
  - medium or large provinces: R&D centre, technopark (also 100.000 people);
  - listed provinces: military base (16 garrison provinces), defence plant (10 industry
    provinces), solar (15 sunny), wind (13 windy), hydro (17 river) and thermal (11 lignite);
  - sparse districts: quarry (< 200 people per km²), cement (< 1.000), steel (< 1.500, in 11 steel
    provinces), solar and wind (< 500), hydro (< 300), thermal (< 500).
  - Yatırımlar offers the allowed districts, lowest protest risk first, and says the rule.
- **Protests** against energy and heavy industry: the chance is the kind's impact (solar 10 %,
  wind 18 %, quarry 40 %, cement 50 %, steel 55 %, hydro 60 %, thermal 85 %) × a rural factor by density
  (100 % under 50 people per km², 80 % under 200, 50 % under 1.000, else 25 %). Under 200 per km²
  the protesters are villagers, else neighbourhood residents. It is rolled when construction
  starts and comes between 15 % and 50 % of the build time. The build halts; the company answers
  within 10 days:
  - **Uzlaş:** pay 10 % (city) to 16 % (countryside) of the cost; work resumes.
  - **Hukuki süreç:** 2 % fee; court for 30 days with the work halted; 45 % to win (reputation
    −1 %); a loss pays 1,5 × the settlement and reputation −3 %. No answer in time goes to court
    on its own.
  - **Hile:** 3 % for a forged impact report; work resumes; an inspection 20–60 days later finds
    it with 40 % (+15 % per earlier offence, at most 85 %).
  - A halt moves the opening later by its length.
- **Caught cheating:** a fine of 40 % of the cost (at least ₺10 M), reputation −10 %, the
  facility sealed for 60 days (an open one earns nothing while sealed; a building one opens 60
  days later), and a **partial ban** of 30, then 60, then 90 days.
  - The ban blocks only state tenders and new energy, industry, military and defence facilities.
    Housing, sales, rent and the markets go on.
  - Shortening it, once each per ban: an appeal (1 % of the fine, at least ₺2 M; 50 % to halve
    the time left), and a compensation programme (half the fine; a third off and reputation
    +3 %).

## Economy

- **Demand saturation per district:** every unit on sale lowers price and raises time-to-sell.
- **Market cycles.**
- **Taxes:** title deed fee (tapu harcı), VAT (KDV), corporate tax (kurumlar vergisi).
- **Interest** on loans and deposits.
- Money is integer kuruş (bigint); rates are basis points.

## Geography (Türkiye)

The company works in all of Türkiye: 81 provinces and their 973 districts, with 2025 populations
(TÜİK, via Turkish Wikipedia) and real province boundaries for the map.

- **Start:** a new player names the company and picks a start province on the map; it is open for
  free. A device with a save or an account skips the question.
- **District markets** come from facts, not hand-tuned tables: the price per m² of a 2+1 is
  ₺42.000 × a province factor (by province population, ×1.00 to ×1.40) × a density factor (people
  per km², ×1.00 to ×1.40); land follows the line calibrated on İstanbul
  (land ≈ 0.839 × unit price − ₺31.300). Monthly demand is one unit per 7.000 people (3 to 150),
  split by density and price level. Plot sizes, emsal, floors and metro distance follow the
  district's density (dense / town / rural). These are model prices, not real listings.
- **Provinces by size:** small (< 600.000 people), medium, large (≥ 2.500.000).
- **Opening another province:**
  - in game: about 2 / 4 / 7 days of the company's average daily operating profit over the last
    12 game months, at least ₺2 M / ₺4 M / ₺7 M, and reputation 50 % / 55 % / 60 %;
  - in the store: a province pack ₺4,99 / ₺9,99 / ₺19,99 for one province of that size (no
    reputation needed), or a region pack (₺49,99) for every closed province of one of the seven
    regions.
  - Opening adds the province's districts and market plots; challenge games stay in their
    district.
- **Tenders** open all over Türkiye, more often where more people live; bidding needs the
  province open.
- **Map:** Arsalar shows Türkiye (start province gold, open teal, closed brown); a province zooms
  into its districts. Şehrim, Yönetim and Piyasa → Konut pick districts of open provinces.
- **District development** (Part 17), see below.

## Countries abroad (Dünya)

The company can open branches in the twelve largest economies outside Türkiye: ABD, Çin, Almanya,
Japonya, Hindistan, İngiltere, Fransa, İtalya, Kanada, Brezilya, Rusya and İspanya.

- **Places:** every province or state of a country, each with its 3 to 5 most populous towns.
  Boundaries: Natural Earth (public domain). Towns and populations: GeoNames (CC BY 4.0). Both are
  credited at the foot of the Dünya screen. Town markets are modelled from population, not from
  real listings.
- **Opening a country:**
  - in game: ten real days (14.400 game days) of the company's average daily operating profit over
    the last 12 game months, at least ₺1 Mr, doubled for every country already open, and 65 %
    reputation;
  - in the store: a country pack, ₺29,99, no reputation needed.
- **What opens:** the province of the capital. The others open one by one, with game money or a
  province pack, as in Türkiye.
- **Own cash box:** a branch starts with no money and keeps its books in its own currency. Money is
  sent both ways at the rate of that moment, less a 3 % bank charge, at least ₺10.000. Money that
  backs the sender's bank loans cannot leave.
- **Rates:** the dollar and the euro are the ones of the shared market; pound, yuan, yen, rupee,
  Canadian dollar, real and rouble stand at a fixed cross to the live dollar.
- **One company, one net worth:** the rich list and the wealth card count every branch in lira, as
  it stood when it was last played.
- **Played one at a time:** a green strip names the country on screen. Time runs in all of them.
- **Only in Türkiye:** boosts, gold, ads, tasks, season, collections, achievements, holding, and
  trading in currencies, commodities, shares and tenders; state work and defence investments.

### What makes the countries differ (Part 25)

Türkiye is the neutral country: its numbers are the base of every formula. The price levels are
rounded game design estimates, not statistics. Every country card shows its levels, strength,
weakness, the earthquake risk of its capital and its rivals.

| Country   | Homes  | Building | Strength                           | Weakness                              |
| --------- | ------ | -------- | ---------------------------------- | ------------------------------------- |
| ABD       | 2,8 ×  | 2,6 ×    | R&D centre and technopark +25 %    | title deed fee when selling 2 ×       |
| Çin       | 1,3 ×  | 1,1 ×    | building takes 25 % less time      | 25 % less demand                      |
| Almanya   | 2,2 ×  | 2,1 ×    | quarry, cement, steel +25 %        | building takes 25 % longer            |
| Japonya   | 2,2 ×  | 2 ×      | bank rate 10 points lower          | earthquake weight among crises 2,5 ×  |
| Hindistan | 0,6 ×  | 0,55 ×   | 40 % more demand                   | rents 20 % lower                      |
| İngiltere | 2,6 ×  | 2,3 ×    | rents 20 % higher                  | title deed fee when buying land 2,5 × |
| Fransa    | 2,2 ×  | 2 ×      | park, school, hospital, mall +20 % | building takes 20 % longer            |
| İtalya    | 1,6 ×  | 1,5 ×    | luxury homes 15 % dearer           | earthquake weight among crises 1,5 ×  |
| Kanada    | 2,1 ×  | 2 ×      | 25 % more demand                   | building takes 20 % longer            |
| Brezilya  | 0,8 ×  | 0,75 ×   | land 20 % cheaper                  | bank rate 8 points higher             |
| Rusya     | 0,95 × | 0,9 ×    | power plants +20 %                 | materials crisis weight 2 ×           |
| İspanya   | 1,4 ×  | 1,3 ×    | power plants +20 %                 | 20 % less demand                      |

- **Land** follows from home prices and building costs, so a sensible project pays in every country.
- **Investments** cost and earn at the building level of the country, so they pay back as fast as in
  Türkiye, apart from the trait. Steel mills and solar, wind, hydro and thermal plants stand only in
  the provinces known for them; plants and quarries keep out of crowded towns.
- **Rivals:** four made-up companies per country, with names in its language. Plot owners, managers,
  buyers and private clients have local names too.
- **Earthquakes:** every province has none, low, medium or high risk. Where the opened provinces
  have none, no earthquake strikes and no insurance is sold. Abroad DASK is called "Deprem
  sigortası" and SGK "sosyal sigorta".

## District development and rents

- **Points develop a district** (game design numbers, not statistics):
  - a finished building by its quality: economy 0, standard 1, premium 2, luxury 4;
  - an open facility by its kind: hospital, mall and technopark 6, R&D centre 5, school and sports
    complex 4, park 3, nursery 2; quarry −3, cement plant −4, steel mill −5, thermal plant −8
    (they push people away); military, defence, solar, wind and hydro 0;
  - neighbourhood projects (Arsalar → a district → İlçe gelişimi), once each, paid at the district's
    2+1 price per m² × 400 / 700 / 1.200 / 2.000 m²: Kaldırım ve aydınlatma (+3, 20 days), Meydan
    ve yeşil alan (+5, 30 days), Kültür merkezi (+7, 45 days), Yaya çarşısı (+9, 60 days).
- **Level** 1 to 5 from 5, 12, 22, 35 and 50 points. Each level lifts every unit price and land by
  4 % and luxury by a further 6 % (+20 % and +50 % at level 5), and adds luxury buyers each month
  (3 % of the district's base demand, at least one, per level). The level counts at once.
- **Population** moves slowly: each point adds 1,2 % of the base population, built up evenly over
  one game year from when its source started (negative points take people away, never below half
  the base). Monthly demand follows the population. Computed from the sources and their start
  times, never stepped day by day.
- **Rents are set by the player** against the market rent of the unit's value (−30 % to +50 %):
  - at or under the market every month is let; above it occupancy falls (×2 the premium at level
    0, ×0,75 at level 5): a developed district carries dear rents;
  - a tenant is found in 7 / 10 / 14 / 30 days (1+1 / 2+1 / 3+1 / luxury; luxury 4 days faster
    per level), longer with a premium (×3), faster with a discount (at least 2 days);
  - a new rent on a let unit: a lower one applies at once, a higher one makes the tenant leave and
    a new one is searched for. What the lease earned is collected first.

## Tasks, events and the season (Görevler)

The calendar is Turkey's real calendar (UTC+3, weeks from Monday): the server ties every game's
clock to the real clock when it is created or imported. Challenge games have none of this.

- **Daily tasks:** three a day, drawn from the day (plots bought, projects started or finished,
  units sold or let). Each pays one rewarded ad's cash and 40 XP. Weekly tasks: three a week, from
  every statistic (also big investments and neighbourhood projects), 10 gold and 200 to 250 XP.
  Progress counts from when the task was given. A task reached but not claimed is paid by itself
  when its day or week ends; days spent away from the game give no tasks.
- **Weekend events**, Friday to Sunday, turn in a four-week cycle:
  - İnşaat Fuarı: construction cost −5 %;
  - Kiracı Festivali: tenants are found in half the days;
  - Yatırım Zirvesi: big investments cost 5 % less;
  - Kentsel Dönüşüm: neighbourhood projects cost 10 % less.
    Each event has its own task (10 gold, 150 XP). A modifier applies to what is started or quoted
    while the event runs.
- **Season:** four weeks, 30 tiers of 150 XP.
  - Free track: twice a rewarded ad's cash per tier, 10 gold at tiers 5, 15 and 25, the season's
    frame at tier 10 and its title at tier 30.
  - Sezon Kartı (₺59,99, once per season): 15 gold per tier, two more frames (tiers 10 and 20) and
    a title (tier 30). Tiers already reached are paid at once. It never pays cash.
  - A look already owned pays 25 gold instead.
- **Looks:** avatar frames and titles are cosmetic only. They show in the top bar and on the rich
  list. Bronze, silver and gold frames and two titles are sold for gold; season looks are earned.

## Ar-Ge and holding

- **Ar-Ge tree** (Şirketim → Ar-Ge ve Holding): six branches of five levels, one research at a
  time, paid in game money and game days.
  - Malzeme bilimi: construction cost −1 % a level.
  - Yapım teknikleri (needs Malzeme bilimi 1): construction time −2 % a level.
  - Kalite kontrol (needs Malzeme bilimi 1): hidden defect chance −10 % a level (relative).
  - Pazarlama: +0,5 % of the sale price a level, paid when a sale closes.
  - Mülk yönetimi (needs Pazarlama 1): market rent +1 % a level.
  - Enerji verimliliği (needs Yapım teknikleri 2): big investments −2 % a level.
  - Level n costs ₺2 Mn × 2,5^(n−1) and takes 5 × 2^(n−1) game days. Each open Ar-Ge merkezi
    shortens it by 20 % (at most 50 %). Gold finishes it at 1 gold per game day left.
- **Holding** (voluntary prestige reset): when net worth reaches the threshold (₺250 Mn for the
  first star, doubling for each next one, 10 stars at most), the player can found a holding.
  - The company starts again with ₺10 Mn in its start province: plots, projects, units, loans,
    managers, tenders and big investments go. Unlocked provinces, gold, boosts, looks, the season,
    tasks and the Ar-Ge tree stay.
  - Each star: rent and big-investment income +5 %, sale price +1 %. Stars show on the rich list.
  - Market positions (FX, commodities, shares) must be sold and running tenders finished first.
  - Challenge games have neither Ar-Ge nor holding. A local save brings in neither.

## Crises, property cycle and insurance

Shown in Şirketim → Risk ve sigorta. Crises come without warning from each company's own seeded
generator, so they never change any other roll.

- **Property cycle** (per company): a wave of 150–240 game days, rolled from the seed. It goes
  bottom → rise → peak → fall. At the peak, sale and land prices are 8–15 % higher and monthly
  demand is 15–25 % higher. At the bottom they are that much lower. A new company starts at the
  neutral point, rising. The tab shows the phase, today's price and demand against the long-run
  level, and the days to the next phase.
- **Crises**: the first comes 90–200 game days after the start, then one every 360–720 game
  days. Each crisis is an earthquake (40 %), a materials crisis (30 %) or an interest-rate shock
  (30 %).
  - Materials crisis: construction and big investments cost 20–40 % more for 30–90 days. Sites
    already running pay the extra on the work still to do.
  - Interest-rate shock: new loans cost 5–10 points more, and buyers and tenants are 20–35 %
    fewer, for 60–120 days.
  - Earthquake: magnitude 5,5–7,5. It strikes one of the company's opened provinces, riskier
    provinces more often (high 4 : medium 2 : low 1).
    - Each building there may get light, heavy or collapse damage. Stronger quakes and weaker
      quality make damage likelier.
    - The loss is a share of the value of the company's own units (unsold or let).
    - Heavy damage and collapse end leases; the rent is paid up to the quake.
    - Sites lose 10 / 30 / 60 % of the work done and stop for 5–10 / 20–45 / 45–90 days.
- **Insurance**:
  - SGK: every worker's premium is part of the construction cost and is shown on its own line in
    the project design. A work accident (8 % of projects) stops the work for 2–6 days; SGK pays
    the worker, so it costs only time.
  - DASK: a year's earthquake insurance on a building's company-held units. It costs
    0,3 / 0,6 / 1 % of their value by seismic risk and can be renewed in its last 30 days.
    - With DASK, damage is repaired at once and the policy pays the loss less 10 %, up to the
      insured value.
    - Without DASK, the damage stays. The building's units cannot be sold or let until the player
      pays for the repair, and the repair cost comes off net worth.
  - Şantiye all-risk: bought for a site under construction; it covers the site until completion.
    It costs 3 / 2 / 1 % of the project cost (no survey / cheap survey / detailed survey). It pays
    rock, boulder, subcontractor walk-off and earthquake losses less 10 %. It does not pay rebar
    price jumps.
- A local save brings in no insurance; the server rolls its crises again from the seed.

## Rival wars, consortia and state trust

Rival holdings fight the company over plots, managers and tenders. There is no sabotage and no
hostile takeover. Rival moves come from their own seeded generator.

- **Rival construction companies**: each rival holding runs one in the company's market. It
  buys plots, builds for 150–270 game days and sells at a margin of 18–25 %. It borrows 25–75 %
  of the cost at 30 % a year, plus any interest-rate shock.
  - When its cash cannot cover the interest, it goes bankrupt. Its plots are auctioned at
    55–75 % of what it paid.
  - The holding founds a new company 90–180 days later.
- **Open plot auctions**: a rival that wants a plot opens a 3-day auction.
  - A bid must beat the leader by 5 % (at least ₺10.000).
  - A bid in the last day moves the end to one day after it.
  - The rival bids up to its own ceiling: 100–140 % of the opening price by personality, more
    when it holds a grudge.
- **Grudge**:
  - Outbidding a rival adds 20 points; keeping a manager it wanted adds 10 points.
  - Grudge fades by 0,2 points a day.
  - From 30 points on, the rival targets the company in public tenders: it answers the company's
    bid with a sealed bid at 86–94 % of the estimate.
- **Poaching**: every 90–180 days a rival offers one of the company's managers of level 2 or
  more a 20–50 % raise. The company has 7 days to match the salary or let the manager go. With
  no answer the manager leaves.
- **Consortium tenders** (server): every 2 hours a mega project opens (city hospital, stadium,
  airport terminal, metro station; 40.000–120.000 m²).
  - Only a consortium of 2–4 real players can bid; they join with a 6-letter invite code.
  - Each member takes at least 10 %; the leader keeps the rest.
  - The leader bids once for all. Every member must be allowed to bid and able to pay its share.
  - The cost, the bid and the payment are split by share; the last member takes what rounding
    leaves.
- **State trust** (İhaleler → Devlet güveni): a score of 0–100.
  - Reputation above 50 % gives up to 40 points (1 point per percent).
  - Each public contract delivered on time adds 8 points, up to 40.
  - A clean record gives 20 points.
  - Each late delivery takes 10 points; each offence caught takes 25 points.
  - Every 60–120 game days the state looks at the company. At 50 points or more it offers big
    work directly, without a tender. At 75 or more the offer can be its biggest work (city
    hospital, stadium, airport terminal, metro station).
  - An offer is 2–3× (at 75 or more, 3–4×) a normal tender's size and lasts 1–3 game years.
    Its price is today's cost plus a fixed 12–18 % profit. The company has 10 days to accept,
    paying the cost now, or to decline.
  - A banned company gets no offers.
- **Late work**: an earthquake in a contract's province can hit public work.
  - The company loses part of the work done, and the work is delayed; the due date stays.
  - Late delivery is fined 0,1 % of the price for each late day, up to 10 %, and lowers trust.
  - Extra crews can win the delay back: 0,3 % of the cost for each day. The work is then done
    by the due date, or at once if that has passed.
- A local save brings in no state trust; public work is awarded only on the server.

## Contract desk and own materials

- **Contract desk** (Projeler → İş masası): private clients bring building work at a fixed price
  with a due date.
  - The first order comes after 3–8 game days, then one every 10–25 days. At most 3 wait at once,
    each for 20 days; at most 3 private jobs run at once.
  - The kinds open with reputation: villa (always), warehouse (40 %), office block (50 %),
    factory (55 %), hotel (65 %). Larger kinds are more likely than smaller ones.
  - A job lasts 45–150 days. The price is the market building cost plus 15–25 %. The company pays
    its cost when it accepts and is paid on delivery.
  - On time: a bonus of 5 % of the price and +0,5 points of reputation.
  - Late: 0,3 % of the price for each late day, up to 15 %, and −1,5 points of reputation.
  - Three jobs in ten meet a setback of 5–20 days, known only when it happens. Extra crews can win
    the days back, as with public work. An earthquake can delay private jobs too.
  - Private work is open to a company banned from state work and does not count for state trust.
- **Own materials**: a cement plant makes cement and a steel mill (demir-çelik tesisi, tier 4, 11
  provinces) makes rebar for the company's own building work.
  - One open plant makes its material 15 % cheaper, each further one 5 % more, up to 25 %.
  - The discount applies to new projects, facilities, private orders and the cost of state offers.
    With one plant of each at normal prices, building is 3 % cheaper; at most 5 %.
  - What the company does not use is sold on the market: that is the plant's monthly income.
  - A plant being built or sealed gives no discount. Public tenders are priced at the market.

## Waste business (Atık işi)

A business line of its own beside building, not an investment facility: Şirketim → Atık işi, in
Türkiye's main game only. All figures are game design, in `packages/economy/src/waste.config.ts`.

- **Opening**, once and for good, by either of two routes to the same business:
  - in game: three real days of the company's average profit, at least ₺50 Mn, and 55 % reputation;
  - in the store: ₺14,99, no reputation needed. The centre is still built with game money, so paying
    gives no extra power.
- **Recycling centre**, one per company, in an opened district. Five levels: 150, 400, 900, 1.800 and
  3.500 tonnes a day for ₺40 / 80 / 170 / 320 / 600 Mn (moved by the material price index); each takes
  30 days. A full centre pays back in about half a year to a year and a half of game days.
- **Waste comes from** the company's own finished sites and jobs (90 kg of rubble and 8 kg of metal
  per m²) and from municipal contracts: a district's people make a tonne a day per 1.000. A contract
  takes what the centre has room for, runs 360, 720 or 1.440 days and pays ₺600 a tonne, 5 % and 10 %
  less for the longer terms. Municipalities want 40 % reputation.
- **Sorting:** a tonne gives 30 kg metal, 90 kg plastic, 100 kg paper and 60 kg glass. Collecting and
  sorting cost ₺900 a tonne, so the profit is in the materials.
- **Prices** of each material move between 70 % and 140 % of its average, on a price year of 360 days
  drawn from the game's seed; a price holds for 10 days.
- **Yard:** holds 30, 60, 120 or 240 days of a full centre's output. The player sells a material by
  hand at the day's price or sets a price from which it sells on its own. What does not fit goes at
  60 % of the day's price.
- **Smell and inspections:** smell follows the people per km² around the centre, its load and its
  condition; each of three filters takes a quarter of it away. Upkeep (1,5 % of the centre's cost a
  month) keeps the condition; without it a quarter of a point is lost a day. Inspectors come every 90
  to 150 days: below 50 % condition a fine of 20 % of the centre's cost and −3 % reputation; above
  25 % smell the neighbours are paid 2 % and reputation falls 0,5 %; a clean centre gains 0,1 %. There
  is no illegal dumping. Going without upkeep costs more than it saves.
- **Boosts, Ar-Ge and holding stars do not touch it.** A holding reset takes the centre and keeps the
  business open.
- Whatever time the player is away, the yard is worked out price step by price step for a few price
  years at most, then whole years are multiplied.

## Collections and achievements

Both live on Görevler, in the tabs **Koleksiyon** and **Başarımlar**. A holding keeps them; a
challenge game has neither.

- **Landmark cards:** five famous buildings for each of the seven regions (Galata Kulesi, Efes,
  Göbekli Tepe ...).
  - Every project, contract, private job and big investment finished in a region counts for it. The
    1st, 3rd, 6th, 10th and 15th give the region's next card, always in the same order.
- **Luxury goods:** four sets of four (classic cars, paintings, yachts, mansions), from ₺5 Mn to
  ₺3 Mr, bought with game cash only.
  - They cannot be sold. They count in net worth at what they cost, but not towards the net worth
    a new holding star needs, because the owner keeps them through the reset.
- **Set rewards:** a full set is claimed once.
  - The first five sets claimed give 1 % each, for good: sale income (Marmara, Güneydoğu Anadolu,
    cars, yachts), rent of new leases (Ege, Akdeniz, paintings, mansions) or building cost of new
    projects (İç Anadolu, Karadeniz, Doğu Anadolu). So all sets together give at most 5 %.
  - Each of them also gives 20 gold; a set after the fifth gives 40 gold and no bonus.
  - The first region and the first luxury set each give a frame that is not on sale.
- **Achievements:** eleven, each with a bronze, silver and gold tier (5, 10 and 25 gold).
  - They read the company's lifetime record: projects, sales, leases, plots, investments,
    neighbourhood projects, on-time work, net worth, provinces, claimed sets and holding stars.
  - The silver tier gives a title of its own, not on sale. The player wears one title at a time; it
    shows next to the name on the rich list.

## Fairness

- **No paid random rewards** (no loot boxes, no gacha).
- **Nothing bought with money gives an advantage in shared markets.**
- **The Sezon Kartı gives only gold and looks**; the cash and XP of tasks are the same for every
  player.
- **Ar-Ge is paid only with game money and time**; gold only shortens it. Holding stars affect
  only the player's own company.
- **Collections have no chance in them** and are never sold for real money. Their bonus stops at
  5 % and affects only the company's own sales, rents and building costs.
- **Crises are the same kind of luck for everyone**: each company's crises and cycle come from
  its own seed, so no player can cause or skip another's. Insurance is bought only with game
  money.

## Revenue model (Mağaza)

The game earns from optional purchases that make a player's own company faster, never stronger
against other players in a shared market. One game day is one real minute.

- **Boosts, in timed tiers:** 15 min, 30 min, 1 h, 2 h, 4 h (15–240 game days), or for good.
  - **Patron** (₺14,99 … ₺119,99; ₺999,99 for good): +15 % on rent, facility income and the
    margin of units sold (over their land and building cost; nothing on a loss-making sale).
  - **İnşaat Ustası** (about 60 % of the Patron prices): sites work 1.1 × as fast.
  - **Satış Uzmanı** (same prices): walk-in buyers come 1.1 × as often and pay 1 % more.
  - Buying a running boost extends it; effects never stack. A boost owned for good cannot be
    bought again (the store purchase is left unacknowledged and Google refunds it).
  - Calibrated by `game-core/test/boostBalance.test.ts` on a scripted profitable company: a
    permanent Patron makes the ten-day gain in about eight days (×1.15 to ×1.35), and all three
    together stay at or under ×1.5.
- **Gold (Altın):** bought in packs (80, 450, 1000, 2800) and earned in game (20 for each
  milestone card). Spent only on pulling a site's finish closer, one gold per game day.
- **Starter pack** (₺29,99, once): 150 gold and a one-hour Patron.
- **Atık işi** (₺14,99, once): opens the waste business; the centre is built with game money.
- **Country pack** (₺29,99): opens one country with its capital; its cash box starts empty.
- **Rewarded ads, opt-in only:** a cash ad pays 0.3 % of net worth (₺250 000 to ₺50 M), up to
  8 a day; 8 Patron ads in a week (cash ads do not count) give a one-hour Patron, once a week.
  Paid by the server on the ad network's signed callback, never on the device's word.
- **The crown (👑)** marks companies running a boost on the rich list.

**What it does not touch:** shared FX, commodity and stock prices, position limits, tenders and
the weekly challenge (challenge games have no boosts, gold or ads). A boosted player still gets
richer faster, and the rich list shows net worth; that indirect edge is the price of a revenue
model, kept small by the ×1.5 ceiling and marked openly by the crown.
