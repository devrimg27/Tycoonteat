/**
 * Placeholder illustration of a project: a building whose floors rise with construction progress,
 * with scaffolding and a crane while the site is active.
 */
export function BuildingArt({
  floors,
  progressBp,
  color,
  width = 120,
  height = 96,
}: {
  floors: number;
  progressBp: number;
  color: string;
  width?: number;
  height?: number;
}) {
  const shown = Math.max(1, Math.min(floors, 9));
  const floorH = 8;
  const built = progressBp >= 10_000 ? shown : Math.floor((shown * progressBp) / 10_000);
  const baseY = 88;
  const x = 34;
  const w = 44;
  const active = progressBp < 10_000;
  return (
    <svg
      className={`building-art${active ? ' active' : ''}`}
      viewBox="0 0 120 96"
      width={width}
      height={height}
      aria-hidden="true"
    >
      <rect x={0} y={baseY} width={120} height={8} fill="#c9b99a" />
      <rect x={0} y={baseY - 2} width={120} height={2} fill="#8fbf7a" />
      {Array.from({ length: shown }, (_, i) => {
        const y = baseY - (i + 1) * floorH;
        const done = i < built;
        return (
          <g key={i}>
            {done ? (
              <>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={floorH}
                  fill={color}
                  stroke="#fff"
                  strokeWidth={0.6}
                />
                {[0, 1, 2, 3].map((k) => (
                  <rect key={k} x={x + 5 + k * 10} y={y + 2} width={5} height={4} fill="#fff7d6" />
                ))}
              </>
            ) : (
              <rect
                x={x}
                y={y}
                width={w}
                height={floorH}
                fill="none"
                stroke="#9aa5b1"
                strokeDasharray="2 2"
              />
            )}
          </g>
        );
      })}
      {active && (
        <g className="building-crane" stroke="#e0a800" strokeWidth={2.2} fill="none">
          <path d={`M92 ${baseY} V14 M70 16 H112 M104 16 v12`} />
          <rect x={100} y={28} width={8} height={5} fill="#e0a800" />
        </g>
      )}
      {!active && (
        <path
          d={`M${x - 2} ${baseY - shown * floorH} h${w + 4}`}
          stroke="#1b2430"
          strokeWidth={2}
        />
      )}
    </svg>
  );
}
