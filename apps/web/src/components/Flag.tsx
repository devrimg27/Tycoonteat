/** Small flags drawn from plain shapes (emoji flags do not show on every device). */
import type { ReactNode } from 'react';
import type { CountryId } from '@tycoon/economy';

/** A five-pointed star of radius `r` around (x, y), turned by `turn` degrees. */
function star(x: number, y: number, r: number, turn = 0): string {
  return Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? r : r * 0.382;
    const angle = ((i * 36 - 90 + turn) * Math.PI) / 180;
    return `${(x + radius * Math.cos(angle)).toFixed(2)},${(y + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
}

function bands(colors: readonly [string, string, string], upright: boolean): ReactNode {
  return colors.map((fill, i) =>
    upright ? (
      <rect key={i} x={i * 10} width={10} height={20} fill={fill} />
    ) : (
      <rect key={i} y={(i * 20) / 3} width={30} height={20 / 3 + 0.05} fill={fill} />
    ),
  );
}

const LEAF =
  'M15 3.600l1.300 2.500 1.700-.9-.6 3.700 1.900-1.900.4 1.100 2.200-.4-.8 2.200.9.6-3.200 2.700.4 1.200-3.700-.5.1 2.600h-1.200l.1-2.600-3.700.5.4-1.200-3.200-2.700.9-.6-.8-2.200 2.200.4.4-1.100 1.900 1.900-.6-3.700 1.700.9z';

const ART: Record<CountryId, ReactNode> = {
  tr: (
    <>
      <rect width={30} height={20} fill="#e30a17" />
      <circle cx={11} cy={10} r={5} fill="#fff" />
      <circle cx={12.3} cy={10} r={4} fill="#e30a17" />
      <polygon points={star(17.6, 10, 2.5, -90)} fill="#fff" />
    </>
  ),
  us: (
    <>
      <rect width={30} height={20} fill="#fff" />
      {[0, 2, 4, 6, 8, 10, 12].map((i) => (
        <rect key={i} y={(i * 20) / 13} width={30} height={20 / 13} fill="#b22234" />
      ))}
      <rect width={13} height={140 / 13} fill="#3c3b6e" />
      {[2, 5, 8, 11].flatMap((x) =>
        [2, 5.4, 8.8].map((y) => (
          <polygon key={`${x}-${y}`} points={star(x, y, 1.1)} fill="#fff" />
        )),
      )}
    </>
  ),
  cn: (
    <>
      <rect width={30} height={20} fill="#de2910" />
      <polygon points={star(5.5, 6, 3.2)} fill="#ffde00" />
      {[
        [10.5, 2.3],
        [12.6, 4.5],
        [12.6, 7.5],
        [10.5, 9.7],
      ].map(([x, y]) => (
        <polygon key={`${x}-${y}`} points={star(x as number, y as number, 1.1)} fill="#ffde00" />
      ))}
    </>
  ),
  de: bands(['#000', '#dd0000', '#ffce00'], false),
  jp: (
    <>
      <rect width={30} height={20} fill="#fff" />
      <circle cx={15} cy={10} r={6} fill="#bc002d" />
    </>
  ),
  in: (
    <>
      {bands(['#ff9933', '#fff', '#138808'], false)}
      <circle cx={15} cy={10} r={2.6} fill="none" stroke="#000080" strokeWidth={0.6} />
      <path
        d="M15 7.400v5.200M12.400 10h5.200M13.200 8.200l3.600 3.600M16.800 8.200l-3.600 3.600"
        stroke="#000080"
        strokeWidth={0.3}
      />
    </>
  ),
  gb: (
    <>
      <rect width={30} height={20} fill="#012169" />
      <path d="M0 0l30 20M30 0L0 20" stroke="#fff" strokeWidth={4} />
      <path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" strokeWidth={1.5} />
      <path d="M15 0v20M0 10h30" stroke="#fff" strokeWidth={6.6} />
      <path d="M15 0v20M0 10h30" stroke="#c8102e" strokeWidth={4} />
    </>
  ),
  fr: bands(['#0055a4', '#fff', '#ef4135'], true),
  it: bands(['#009246', '#fff', '#ce2b37'], true),
  ca: (
    <>
      <rect width={30} height={20} fill="#fff" />
      <rect width={7.5} height={20} fill="#d80621" />
      <rect x={22.5} width={7.5} height={20} fill="#d80621" />
      <path d={LEAF} fill="#d80621" />
    </>
  ),
  br: (
    <>
      <rect width={30} height={20} fill="#009c3b" />
      <path d="M15 2.200L27.300 10 15 17.800 2.700 10z" fill="#ffdf00" />
      <circle cx={15} cy={10} r={4.1} fill="#002776" />
      <path d="M11.100 9.100q4.200-.8 7.700 2" fill="none" stroke="#fff" strokeWidth={0.8} />
    </>
  ),
  ru: bands(['#fff', '#0039a6', '#d52b1e'], false),
  es: (
    <>
      <rect width={30} height={20} fill="#aa151b" />
      <rect y={5} width={30} height={10} fill="#f1bf00" />
      <rect x={7} y={7.8} width={3.2} height={4.2} rx={1} fill="#aa151b" />
    </>
  ),
};

export function Flag({ country, size = 24 }: { country: CountryId; size?: number }) {
  return (
    <svg
      className="flag"
      viewBox="0 0 30 20"
      width={size}
      height={(size * 2) / 3}
      aria-hidden="true"
      data-flag={country}
    >
      {ART[country]}
    </svg>
  );
}
