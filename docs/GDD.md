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
