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
  2. Eğitim ve spor: private school, sports complex.
  3. Sağlık ve ticaret: private hospital, shopping mall.
  4. Teknoloji: R&D centre, technopark.
  5. Savunma: military logistics base, defence plant.
  - A tier opens with a licence fee, once the company runs an open facility of the tier below and has the tier's reputation (50 % to 65 %).
  - A facility is paid when it starts. It opens after its build time and earns a fixed monthly income from then on, settled with rent.
  - Higher tiers cost far more but pay back faster (300 days at tier 1, 180 days at tier 5), so the climb always needs more money.
  - Each further copy of a kind costs 35 % more and earns 15 % more, so spreading across kinds and tiers beats stacking one.
  - Costs follow the shared construction cost index.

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
- **Later parts:** location rules for facilities and village protests (Part 16); district
  development, population growth, luxury demand and player-set rents (Part 17).

## Fairness

- **No paid random rewards** (no loot boxes, no gacha).
- **Nothing bought with money gives an advantage in shared markets.**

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
- **Rewarded ads, opt-in only:** a cash ad pays 0.3 % of net worth (₺250 000 to ₺50 M), up to
  8 a day; 8 Patron ads in a week (cash ads do not count) give a one-hour Patron, once a week.
  Paid by the server on the ad network's signed callback, never on the device's word.
- **The crown (👑)** marks companies running a boost on the rich list.

**What it does not touch:** shared FX, commodity and stock prices, position limits, tenders and
the weekly challenge (challenge games have no boosts, gold or ads). A boosted player still gets
richer faster, and the rich list shows net worth; that indirect edge is the price of a revenue
model, kept small by the ×1.5 ceiling and marked openly by the crown.

