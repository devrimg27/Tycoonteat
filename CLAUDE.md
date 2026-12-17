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
