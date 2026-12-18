/** Donut chart of non-negative bigint parts (e.g. net worth breakdown). Drawing only. */
export interface DonutPart {
  label: string;
  value: bigint;
  color: string;
}

/** Each part's share of the total in basis points (integer maths; zero total gives zeros). */
export function shareBps(parts: readonly DonutPart[]): number[] {
  const total = parts.reduce((sum, p) => sum + (p.value > 0n ? p.value : 0n), 0n);
  return parts.map((p) =>
    total === 0n || p.value <= 0n ? 0 : Number((p.value * 10_000n) / total),
  );
}

export function Donut({
  parts,
  size = 132,
  label,
}: {
  parts: readonly DonutPart[];
  size?: number;
  label: string;
}) {
  const r = 15.915; // circumference 100
  const pcts = shareBps(parts).map((bp) => bp / 100);
  // Each segment starts where the previous ones end (12 o'clock is offset 25).
  const offsets = pcts.map((_, i) => 25 - pcts.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <svg
      className="donut"
      viewBox="0 0 42 42"
      width={size}
      height={size}
      role="img"
      aria-label={label}
    >
      <circle cx={21} cy={21} r={r} fill="none" stroke="#e7ebf0" strokeWidth={6} />
      {parts.map((p, i) => {
        const pct = pcts[i] ?? 0;
        return (
          <circle
            key={p.label}
            cx={21}
            cy={21}
            r={r}
            fill="none"
            stroke={p.color}
            strokeWidth={6}
            strokeDasharray={`${pct} ${100 - pct}`}
            strokeDashoffset={offsets[i]}
          />
        );
      })}
    </svg>
  );
}
