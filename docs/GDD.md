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

