/** A tiny price line for the quote board (no axes: the shape and the colour tell the story). */
export function sparkPoints(values: readonly bigint[], width: number, height: number): string {
  const start = values[0];
  if (start === undefined) return '';
  let min = start;
  let max = start;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      // Flat series sit in the middle; others fill the height with a 2 px margin.
      const y =
        span === 0n ? height / 2 : 2 + (Number(((max - v) * 1_000n) / span) / 1_000) * (height - 4);
      return `${(i * step).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function Sparkline({
  values,
  width = 120,
  height = 32,
}: {
  values: readonly bigint[];
  width?: number;
  height?: number;
}) {
  const first = values[0];
  const last = values[values.length - 1];
  const tone =
    first === undefined || last === undefined || last === first
      ? 'flat'
      : last > first
        ? 'up'
        : 'down';
  return (
    <svg
      className={`sparkline ${tone}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline
        points={sparkPoints(values, width, height)}
        fill="none"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
