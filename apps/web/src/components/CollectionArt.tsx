/**
 * Illustrations of the collection: every landmark and luxury good is drawn from a small set of
 * shapes in its own colours, on a golden-hour background, so no image files are loaded.
 */
import type { LandmarkId, LuxuryId } from '@tycoon/economy';
import { useId, type ReactNode } from 'react';

const STONE = '#d9b98a';
const DARK = '#6e4a2e';
const WATER = '#2f8f86';
const GREEN = '#5f8f4a';

const water = <rect y="42" width="80" height="14" fill={WATER} />;
const ground = <rect y="46" width="80" height="10" fill="#7d5a38" />;
const hill = <path d="M0 56V46Q20 34 40 38T80 44V56Z" fill={GREEN} />;

function rects(list: readonly (readonly [number, number, number, number])[], fill: string) {
  return list.map(([x, y, w, h], i) => (
    <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />
  ));
}

const minaret = (x: number, top: number) => (
  <>
    <rect x={x} y={top + 6} width="3" height={46 - top - 6} fill="#f3e2c4" />
    <path d={`M${x - 0.5} ${top + 6}L${x + 1.5} ${top}L${x + 3.5} ${top + 6}Z`} fill="#7c8288" />
    <rect x={x - 1} y={top + 14} width="5" height="1.6" fill={DARK} />
  </>
);

const columns = (from: number, count: number, step: number, top: number, fill = '#f0dfc2') =>
  rects(
    Array.from({ length: count }, (_, i) => [from + i * step, top, 3.4, 46 - top] as const),
    fill,
  );

/** A walled castle with crenellated towers. */
const castle = (fill: string) => (
  <>
    {rects(
      [
        [18, 28, 44, 18],
        [14, 20, 10, 26],
        [56, 20, 10, 26],
        [34, 16, 12, 30],
        [14, 17, 3, 3],
        [21, 17, 3, 3],
        [56, 17, 3, 3],
        [63, 17, 3, 3],
        [34, 13, 3, 3],
        [43, 13, 3, 3],
      ],
      fill,
    )}
    <path d="M37 46V38a3 3 0 0 1 6 0V46Z" fill={DARK} />
    {rects(
      [
        [18, 27, 2, 5],
        [60, 27, 2, 5],
        [39, 22, 2, 5],
      ],
      DARK,
    )}
  </>
);

/** Old houses stepping up a slope. */
const houses = (wall: string, roof: string, slope: ReactNode) => (
  <>
    {slope}
    {[
      [8, 30],
      [26, 24],
      [44, 28],
      [60, 22],
    ].map(([x = 0, y = 0]) => (
      <g key={x}>
        <rect x={x} y={y} width="15" height={48 - y} fill={wall} />
        <path d={`M${x - 2} ${y}h19l-3 -5h-13Z`} fill={roof} />
        {rects(
          [
            [x + 2, y + 3, 3, 5],
            [x + 6, y + 3, 3, 5],
            [x + 10, y + 3, 3, 5],
            [x + 4, y + 11, 3, 5],
            [x + 9, y + 11, 3, 5],
          ],
          DARK,
        )}
      </g>
    ))}
  </>
);

const temple = (count: number, step: number, from: number) => (
  <>
    {ground}
    <rect x={from - 3} y="43" width={count * step + 2} height="3" fill={STONE} />
    {columns(from, count, step, 24)}
    <rect x={from - 3} y="21" width={count * step + 2} height="3.5" fill={STONE} />
  </>
);

/** A stone church or monastery with a cone-topped drum. */
const church = (
  <>
    <rect x="26" y="30" width="28" height="16" fill="#c98f5e" />
    <path d="M24 30h32l-6 -5h-20Z" fill={DARK} />
    <rect x="34" y="16" width="12" height="10" fill="#d9a274" />
    <path d="M32 16L40 6L48 16Z" fill={DARK} />
    <path d="M37 46V38a3 3 0 0 1 6 0V46Z" fill={DARK} />
  </>
);

/** A carved portal between two minarets. */
const portal = (tile: string) => (
  <>
    {ground}
    {rects(
      [
        [18, 28, 44, 18],
        [30, 20, 20, 26],
      ],
      STONE,
    )}
    <path d="M34 46V32L40 25L46 32V46Z" fill={DARK} />
    {rects(
      [
        [31, 6, 5, 14],
        [44, 6, 5, 14],
      ],
      tile,
    )}
    <path d="M30.5 6L33.5 2L36.5 6ZM43.5 6L46.5 2L49.5 6Z" fill={DARK} />
  </>
);

const LANDMARK_ART: Record<LandmarkId, ReactNode> = {
  galata_tower: (
    <>
      <path d="M0 56V44h10v-6h10v6h40v-8h10v8h10v12Z" fill="#8a5a3a" />
      <rect x="32" y="20" width="16" height="30" fill={STONE} />
      <rect x="30" y="18" width="20" height="4" fill="#f0dfc2" />
      <path d="M31 18L40 3L49 18Z" fill="#5d6f78" />
      {rects(
        [
          [35, 26, 2, 4],
          [43, 26, 2, 4],
          [39, 34, 2, 4],
        ],
        DARK,
      )}
    </>
  ),
  maidens_tower: (
    <>
      {water}
      <path d="M22 44h36l-4 5H26Z" fill={DARK} />
      <rect x="27" y="34" width="26" height="10" fill="#f0dfc2" />
      <rect x="35" y="18" width="10" height="18" fill="#fff3dc" />
      <path d="M34 18Q40 6 46 18Z" fill="#6f7d84" />
      <rect x="39.5" y="4" width="1" height="8" fill={DARK} />
    </>
  ),
  green_tomb: (
    <>
      {hill}
      <rect x="26" y="26" width="28" height="22" fill="#2fa394" />
      <path d="M26 26Q40 2 54 26Z" fill="#6f7d84" />
      <path d="M36 48V36L40 31L44 36V48Z" fill="#14574f" />
    </>
  ),
  canakkale_bridge: (
    <>
      {water}
      {rects(
        [
          [20, 6, 4, 42],
          [56, 6, 4, 42],
        ],
        '#d8432f',
      )}
      <path d="M0 26L22 8Q40 44 58 8L80 26" fill="none" stroke="#fff3dc" strokeWidth="1.4" />
      <rect y="33" width="80" height="3" fill="#f0dfc2" />
      <path d="M28 18V33M34 26V33M40 28V33M46 26V33M52 18V33" stroke="#fff3dc" strokeWidth="0.7" />
    </>
  ),
  selimiye: (
    <>
      {ground}
      {[12, 23, 54, 65].map((x) => (
        <g key={x}>{minaret(x, 4)}</g>
      ))}
      <rect x="26" y="30" width="28" height="16" fill={STONE} />
      <path d="M27 30Q40 8 53 30Z" fill="#8b9298" />
      <path d="M37 46V38a3 3 0 0 1 6 0V46Z" fill={DARK} />
    </>
  ),
  izmir_clock_tower: (
    <>
      {ground}
      <rect x="28" y="38" width="24" height="8" fill={STONE} />
      <rect x="34" y="14" width="12" height="26" fill="#f0dfc2" />
      <circle cx="40" cy="20" r="4" fill="#fffaf0" stroke={DARK} />
      <path d="M40 17.5V20H42" stroke={DARK} fill="none" />
      <path d="M34 14Q40 3 46 14Z" fill="#6f7d84" />
      <path d="M37 40V33a3 3 0 0 1 6 0V40Z" fill={DARK} />
    </>
  ),
  bodrum_castle: (
    <>
      {castle('#cbb08a')}
      {water}
    </>
  ),
  pergamon: (
    <>
      {hill}
      <rect x="20" y="37" width="40" height="4" fill={STONE} />
      {rects(
        [
          [23, 18, 3.4, 19],
          [31, 18, 3.4, 19],
          [39, 18, 3.4, 19],
          [47, 22, 3.4, 15],
          [54, 28, 3.4, 9],
        ],
        '#f0dfc2',
      )}
      <rect x="21" y="14" width="24" height="4" fill={STONE} />
    </>
  ),
  pamukkale: (
    <>
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <path
            d={`M${i * 9} ${20 + i * 9}Q40 ${14 + i * 9} ${80 - i * 4} ${20 + i * 9}V56H${i * 9}Z`}
            fill={i % 2 === 0 ? '#fffaf0' : '#e9dcc6'}
          />
          <ellipse cx={38 + i * 3} cy={22 + i * 9} rx={24 - i * 3} ry="2.4" fill="#6fd0c4" />
        </g>
      ))}
    </>
  ),
  ephesus: (
    <>
      {ground}
      {columns(18, 6, 8.4, 30)}
      <rect x="15" y="27" width="50" height="3" fill={STONE} />
      {rects(
        [
          [20, 14, 3, 13],
          [30, 14, 3, 13],
          [47, 14, 3, 13],
          [57, 14, 3, 13],
        ],
        '#f0dfc2',
      )}
      <path d="M17 14h19l-9.5 -5ZM44 14h19l-9.5 -5Z" fill={STONE} />
      <rect x="35" y="35" width="8" height="11" fill={DARK} />
    </>
  ),
  stone_bridge: (
    <>
      {water}
      <path
        fillRule="evenodd"
        d="M0 28Q40 18 80 28V48H0ZM5 48V41a6 6 0 0 1 12 0V48ZM22 48V38a7 7 0 0 1 14 0V48ZM43 48V38a7 7 0 0 1 14 0V48ZM62 48V41a6 6 0 0 1 12 0V48Z"
        fill={STONE}
      />
    </>
  ),
  red_tower: (
    <>
      <path d="M24 46V16h32V46Z" fill="#b5502f" />
      <path d="M24 16h5v-3h4v3h5v-3h4v3h5v-3h4v3h5" fill="#b5502f" />
      <path d="M34 16V46M46 16V46" stroke="#8c3a20" />
      {rects(
        [
          [28, 24, 2, 5],
          [39, 24, 2, 5],
          [50, 24, 2, 5],
        ],
        '#4a1f12',
      )}
      {water}
    </>
  ),
  maidens_castle: (
    <>
      {castle('#e2c79b')}
      <path d="M8 46q32 -6 64 0v4H8Z" fill="#c9a05e" />
      <rect y="49" width="80" height="7" fill={WATER} />
    </>
  ),
  side_temple: (
    <>
      {temple(5, 9, 19)}
      <path d="M16 21L39 10L52 16L50 21Z" fill="#f0dfc2" />
    </>
  ),
  aspendos: (
    <>
      {ground}
      <path d="M6 46A34 32 0 0 1 74 46Z" fill={STONE} />
      <path d="M14 46A26 24 0 0 1 66 46Z" fill="#b8935f" />
      <path d="M22 46A18 16 0 0 1 58 46Z" fill={STONE} />
      <path d="M30 46A10 8 0 0 1 50 46Z" fill={DARK} />
      <path d="M40 14V22M22 20L27 27M58 20L53 27" stroke={DARK} />
    </>
  ),
  ankara_castle: (
    <>
      {castle('#c79f73')}
      {hill}
    </>
  ),
  gok_medrese: portal('#2fa394'),
  mevlana: (
    <>
      {ground}
      {minaret(16, 8)}
      {rects(
        [
          [24, 34, 38, 12],
          [36, 20, 14, 16],
        ],
        STONE,
      )}
      <path d="M36 20L43 3L50 20Z" fill="#1fa08a" />
      <path d="M36 20h14v5H36Z" fill="#1fa08a" />
      <path d="M24 34q5 -7 10 0ZM52 34q5 -7 10 0Z" fill="#8b9298" />
    </>
  ),
  goreme: (
    <>
      <path d="M0 56V48Q40 40 80 48V56Z" fill="#c99b67" />
      <path
        d="M10 50Q14 30 18 22Q22 30 27 50ZM30 50Q36 24 41 14Q46 24 52 50ZM55 50Q60 34 64 26Q68 34 72 50Z"
        fill="#e6c79a"
      />
      <path d="M14 24L18 15L23 24ZM36 17L41 6L47 17ZM60 28L64 20L69 28Z" fill={DARK} />
      <path d="M39 34h4v6h-4ZM17 38h3v5h-3ZM63 38h3v5h-3Z" fill={DARK} />
    </>
  ),
  anitkabir: (
    <>
      {ground}
      <rect x="10" y="42" width="60" height="4" fill={STONE} />
      {columns(16, 7, 7.4, 22, '#e8cd9f')}
      <rect x="13" y="17" width="54" height="5.5" fill="#e8cd9f" />
      <rect x="22" y="12" width="36" height="5" fill={STONE} />
    </>
  ),
  sinop_castle: (
    <>
      {castle('#a08a6e')}
      {water}
    </>
  ),
  uzungol: (
    <>
      <path d="M0 44L20 12L38 36L56 8L80 40V56H0Z" fill="#4d7a45" />
      <path d="M20 12L38 36L30 44H0ZM56 8L80 40H60Z" fill="#3b6137" />
      <ellipse cx="40" cy="48" rx="36" ry="7" fill={WATER} />
      {rects(
        [
          [36, 34, 9, 7],
          [49, 24, 2, 17],
        ],
        '#fff3dc',
      )}
      <path d="M35 34q5.5 -7 11 0ZM48.5 24L50 19L51.5 24Z" fill="#8b9298" />
    </>
  ),
  amasya_houses: (
    <>
      <path d="M0 40L24 4L50 30L80 10V56H0Z" fill="#9b7a55" />
      {houses('#fff3dc', '#a5452b', null)}
      <rect y="48" width="80" height="8" fill={WATER} />
    </>
  ),
  safranbolu: houses('#fbe7c6', '#8c3a20', hill),
  sumela: (
    <>
      <path d="M0 0H50Q64 20 60 56H0Z" fill="#7a6a56" />
      <path d="M50 0Q64 20 60 56H80V0Z" fill="#4d7a45" />
      <rect x="22" y="18" width="38" height="18" fill="#f0dfc2" />
      <path d="M20 18h42l-4 -5H24Z" fill="#a5452b" />
      {rects(
        [
          [26, 22, 3, 4],
          [33, 22, 3, 4],
          [40, 22, 3, 4],
          [47, 22, 3, 4],
          [54, 22, 3, 4],
          [26, 29, 3, 4],
          [33, 29, 3, 4],
          [40, 29, 3, 4],
          [47, 29, 3, 4],
          [54, 29, 3, 4],
        ],
        DARK,
      )}
    </>
  ),
  twin_minaret: portal('#b5653a'),
  van_castle: (
    <>
      <path d="M0 56L8 34H70L80 56Z" fill="#a98357" />
      <g transform="translate(8 -4) scale(0.8)">{castle('#d9b98a')}</g>
      <rect y="50" width="80" height="6" fill={WATER} />
    </>
  ),
  akdamar: (
    <>
      {church}
      <path d="M8 46h64l4 5H4Z" fill={GREEN} />
      <rect y="49" width="80" height="7" fill={WATER} />
    </>
  ),
  ani: (
    <>
      {ground}
      {church}
      <path d="M4 46V28h5v4h4v-7h6v21Z" fill={STONE} />
      <path d="M60 46V34h5v-6h6v10h4v8Z" fill={STONE} />
    </>
  ),
  ishak_pasha: (
    <>
      <path d="M0 46L30 20L56 34L80 14V56H0Z" fill="#a4825f" />
      <rect x="12" y="34" width="56" height="13" fill="#d9a274" />
      {minaret(20, 8)}
      <path d="M32 34Q42 14 52 34Z" fill="#c98f5e" />
      <path d="M40 47V41a3 3 0 0 1 6 0V47Z" fill={DARK} />
    </>
  ),
  zeugma: (
    <>
      <rect x="8" y="4" width="64" height="48" fill="#b8874f" />
      <rect
        x="12"
        y="8"
        width="56"
        height="40"
        fill="none"
        stroke="#f0dfc2"
        strokeWidth="2"
        strokeDasharray="3 2"
      />
      <path d="M22 48Q18 20 40 14Q62 20 58 48Z" fill="#7a4a2c" />
      <ellipse cx="40" cy="30" rx="11" ry="14" fill="#efcfa0" />
      <path d="M32 27h6M42 27h6" stroke="#4a2c18" strokeWidth="2.4" />
      <circle cx="35.5" cy="29.5" r="1.5" fill="#1d6b62" />
      <circle cx="45" cy="29.5" r="1.5" fill="#1d6b62" />
      <path d="M40 30v5M37 39q3 2 6 0" stroke="#7a4a2c" fill="none" />
    </>
  ),
  mardin_houses: houses('#e6c48c', '#c9a05e', <path d="M0 56V34L40 14L80 34V56Z" fill="#a98357" />),
  diyarbakir_walls: (
    <>
      {ground}
      <rect y="28" width="80" height="18" fill="#5b4c42" />
      {rects(
        [0, 8, 16, 32, 40, 64, 72].map((x) => [x, 24, 5, 4] as const),
        '#5b4c42',
      )}
      <path d="M22 46V14h16V46ZM46 46V14h16V46Z" fill="#74624f" />
      <path d="M22 14v-4h4v4h4v-4h4v4h4v-4M46 14v-4h4v4h4v-4h4v4h4" fill="#74624f" />
      <path d="M8 46V38a4 4 0 0 1 8 0V46Z" fill="#241911" />
    </>
  ),
  nemrut: (
    <>
      <path d="M0 50L40 4L80 50V56H0Z" fill="#b89468" />
      {[14, 34, 54].map((x) => (
        <g key={x}>
          <path d={`M${x} 52V38Q${x + 6} 30 ${x + 12} 38V52Z`} fill="#efd9b2" />
          <path d={`M${x} 38L${x + 6} 24L${x + 12} 38Z`} fill={STONE} />
          <path
            d={`M${x + 2.5} 42h2.5M${x + 7} 42h2.5M${x + 6} 42v4M${x + 4} 48.5h4`}
            stroke={DARK}
          />
        </g>
      ))}
    </>
  ),
  gobekli_tepe: (
    <>
      <path d="M0 56V44Q40 36 80 44V56Z" fill="#b89468" />
      {rects(
        [
          [18, 24, 5, 26],
          [12, 19, 17, 6],
          [38, 14, 6, 36],
          [30, 8, 22, 7],
          [59, 24, 5, 26],
          [53, 19, 17, 6],
        ],
        '#efd9b2',
      )}
      <path d="M40 24q4 3 0 6t0 6" stroke={DARK} fill="none" />
    </>
  ),
};

const car = (body: string, roof: ReactNode) => (
  <>
    <rect y="44" width="80" height="12" fill="#5a3f2a" />
    {roof}
    <path d="M6 42Q7 31 22 31H60Q74 32 75 42Z" fill={body} />
    <path d="M8 39H74" stroke="#fff3dc" strokeWidth="1.2" />
    <circle cx="71" cy="36" r="2" fill="#fff1b0" />
    {[21, 60].map((x) => (
      <g key={x}>
        <circle cx={x} cy="43" r="6.5" fill="#1d1510" />
        <circle cx={x} cy="43" r="3" fill="#d8cbb8" />
      </g>
    ))}
  </>
);

const picture = (scene: ReactNode) => (
  <>
    <rect width="80" height="56" fill="#4a2f1d" />
    <rect x="12" y="6" width="56" height="44" fill="#ffc83a" />
    <rect x="14.5" y="8.5" width="51" height="39" fill="#a86d10" />
    <svg x="17" y="11" width="46" height="34" viewBox="0 0 46 34">
      {scene}
    </svg>
  </>
);

const hull = (fill: string, y = 38) => <path d={`M6 ${y}H76L68 ${y + 10}H14Z`} fill={fill} />;

const mansion = (wall: string, roof: string, floors: number) => {
  const top = 44 - floors * 11;
  return (
    <>
      {rects([[16, top, 48, 46 - top]], wall)}
      <path d={`M11 ${top}H69L60 ${top - 8}H20Z`} fill={roof} />
      {Array.from({ length: floors }, (_, f) => (
        <g key={f}>
          {rects(
            [20, 28, 48, 56].map((x) => [x, top + 3 + f * 11, 4, 6] as const),
            '#ffd98a',
          )}
        </g>
      ))}
      <path d="M36 46V37a4 4 0 0 1 8 0V46Z" fill={DARK} />
    </>
  );
};

const LUXURY_ART: Record<LuxuryId, ReactNode> = {
  car_roadster: car('#c0392b', <path d="M36 31L42 23" stroke="#fff3dc" strokeWidth="1.6" />),
  car_coupe: car('#2fa394', <path d="M24 31Q32 19 44 20Q54 21 58 31Z" fill="#1d5c54" />),
  car_limousine: car('#2a211b', <path d="M18 31L23 20H56L62 31Z" fill="#d8cbb8" />),
  car_racer: car(
    '#ffc83a',
    <>
      <path d="M34 31Q38 24 48 25L54 31Z" fill="#fff3dc" />
      <path d="M4 25h12v3h-4v6h-3v-6H4Z" fill="#c98a00" />
    </>,
  ),
  painting_harbour: picture(
    <>
      <rect width="46" height="34" fill="#f2b36b" />
      <rect y="20" width="46" height="14" fill={WATER} />
      <circle cx="34" cy="14" r="5" fill="#fff1b0" />
      <path d="M10 22h14l-3 4h-8ZM17 21V8l8 12Z" fill="#fffaf0" />
    </>,
  ),
  painting_portrait: picture(
    <>
      <rect width="46" height="34" fill="#54402f" />
      <path d="M8 34Q10 22 23 22T38 34Z" fill="#8c2f39" />
      <ellipse cx="23" cy="14" rx="6" ry="8" fill="#e8bf95" />
      <path d="M16 14Q15 3 23 3T30 14Q28 8 23 8T16 14Z" fill="#2a1a10" />
    </>,
  ),
  painting_miniature: picture(
    <>
      <rect width="46" height="34" fill="#f5e3bd" />
      <path d="M0 34Q12 20 24 27T46 22V34Z" fill="#6f9c57" />
      <rect x="24" y="8" width="15" height="17" fill="#c0392b" />
      <path d="M22 8Q31.5 -3 41 8Z" fill="#2fa394" />
      <path d="M8 26V14M4 16q4 -9 8 0q-4 4 -8 0Z" stroke="#4d7a45" fill="#4d7a45" />
    </>,
  ),
  painting_bosphorus: picture(
    <>
      <rect width="46" height="34" fill="#d9774a" />
      <path d="M0 18Q10 8 20 16T46 12V24H0Z" fill="#7a4a3a" />
      <rect y="22" width="46" height="12" fill="#2a6f6a" />
      <path d="M4 21L12 6Q22 24 34 6L42 21" stroke="#ffe7b0" fill="none" />
      <path d="M0 20H46" stroke="#ffe7b0" />
    </>,
  ),
  yacht_gulet: (
    <>
      {rects(
        [
          [26, 8, 1.6, 30],
          [48, 12, 1.6, 26],
        ],
        DARK,
      )}
      <path d="M28 10L44 34H28ZM50 14L62 34H50ZM25 12L12 35H25Z" fill="#fff3dc" />
      {hull('#8c5a2f')}
      {water}
    </>
  ),
  yacht_sail: (
    <>
      <rect x="39" y="3" width="1.6" height="36" fill="#d8cbb8" />
      <path d="M42 4L64 35H42ZM38 6L20 35H38Z" fill="#fffaf0" />
      <path d="M42 24h14l6 8H42Z" fill="#c0392b" />
      {hull('#fffaf0')}
      {water}
    </>
  ),
  yacht_motor: (
    <>
      <path d="M22 38L30 26H54L62 38Z" fill="#fffaf0" />
      <path d="M32 29H52L55 33H29Z" fill="#1d5c54" />
      <path d="M36 26L40 20H50L54 26Z" fill="#e9dcc6" />
      {hull('#fffaf0')}
      <path d="M9 41H74" stroke="#ffc83a" strokeWidth="1.5" />
      {water}
    </>
  ),
  yacht_mega: (
    <>
      <path d="M12 36V28H66L72 36ZM18 28V20H56L62 28ZM26 20V13H46L52 20Z" fill="#fffaf0" />
      <path d="M16 31H64M22 23H56M30 16H47" stroke="#1d5c54" strokeWidth="2.2" />
      <path d="M36 13V6h6" stroke="#d8cbb8" fill="none" strokeWidth="1.4" />
      <path d="M2 36H79L70 47H10Z" fill="#3b2a1e" />
      <path d="M5 39H76" stroke="#ffc83a" strokeWidth="1.5" />
      {water}
    </>
  ),
  mansion_stone: (
    <>
      {hill}
      {mansion('#d9b98a', '#a5452b', 2)}
      {ground}
    </>
  ),
  mansion_palace: (
    <>
      {mansion('#fff3dc', '#8b9298', 3)}
      <path d="M32 3Q40 -6 48 3Z" fill="#8b9298" />
      {ground}
      <path d="M4 46q4 -10 8 0ZM68 46q4 -10 8 0Z" fill={GREEN} />
    </>
  ),
  mansion_island: (
    <>
      {mansion('#fbe7c6', '#2fa394', 2)}
      <path d="M2 46h76l-4 5H6Z" fill="#e2c79b" />
      <path
        d="M8 46V28M8 28q-7 0 -7 5M8 28q7 0 7 5M8 28q-4 -5 -7 -2M8 28q4 -5 7 -2"
        stroke={GREEN}
        fill="none"
        strokeWidth="2"
      />
      <rect y="50" width="80" height="6" fill={WATER} />
    </>
  ),
  mansion_yali: (
    <>
      {hill}
      {mansion('#b5402f', '#6e2a1c', 3)}
      <rect x="6" y="44" width="68" height="3" fill="#f0dfc2" />
      <rect y="47" width="80" height="9" fill={WATER} />
    </>
  ),
};

function Frame({ children }: { children: ReactNode }) {
  const id = useId();
  return (
    <svg className="collection-art" viewBox="0 0 80 56" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c8603a" />
          <stop offset="0.6" stopColor="#f2a955" />
          <stop offset="1" stopColor="#ffe0a0" />
        </linearGradient>
      </defs>
      <rect width="80" height="56" fill={`url(#${id})`} />
      {children}
    </svg>
  );
}

export function LandmarkArt({ id }: { id: LandmarkId }) {
  return <Frame>{LANDMARK_ART[id]}</Frame>;
}

export function LuxuryArt({ id }: { id: LuxuryId }) {
  return <Frame>{LUXURY_ART[id]}</Frame>;
}
