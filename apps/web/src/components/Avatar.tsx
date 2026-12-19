/** The company's boss: a site manager in a hard hat and a high-visibility vest (vector art). */
export function BossAvatar({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <radialGradient id="boss-sky" cx="50%" cy="35%" r="70%">
          <stop offset="0" stopColor="#5fa8e8" />
          <stop offset="1" stopColor="#173f73" />
        </radialGradient>
        <linearGradient id="boss-hat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe27a" />
          <stop offset="1" stopColor="#e9a300" />
        </linearGradient>
        <linearGradient id="boss-vest" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff9a3c" />
          <stop offset="1" stopColor="#e2611a" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill="url(#boss-sky)" />
      {/* Shoulders: shirt, vest and reflective stripes. */}
      <path d="M6 64c2-13 12-19 26-19s24 6 26 19z" fill="#2d5f9a" />
      <path d="M10 64c2-11 9-16 15-17l7 9 7-9c6 1 13 6 15 17z" fill="url(#boss-vest)" />
      <path d="M13 58h11M40 58h11" stroke="#f1f5f8" strokeWidth="3" />
      <path d="M27 47l5 9 5-9" fill="#f4f1ea" />
      {/* Neck and face. */}
      <rect x="27" y="38" width="10" height="9" rx="3" fill="#d99b74" />
      <ellipse cx="32" cy="30" rx="12.5" ry="14" fill="#f0b98f" />
      <ellipse cx="19.5" cy="31" rx="2.5" ry="3.5" fill="#e2a47b" />
      <ellipse cx="44.5" cy="31" rx="2.5" ry="3.5" fill="#e2a47b" />
      <path d="M22 37c3 7 17 7 20 0-2 6-5 9-10 9s-8-3-10-9z" fill="#6b4630" />
      <circle cx="27.5" cy="30" r="1.6" fill="#2b2b2b" />
      <circle cx="36.5" cy="30" r="1.6" fill="#2b2b2b" />
      <path
        d="M24.5 26.5q3-2 6 0M33.5 26.5q3-2 6 0"
        stroke="#6b4630"
        strokeWidth="1.6"
        fill="none"
      />
      <path
        d="M28 37q4 3 8 0"
        stroke="#8a3d2a"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
      {/* Hard hat with a brim and a ridge. */}
      <path d="M18 23c0-9 6-14 14-14s14 5 14 14z" fill="url(#boss-hat)" />
      <rect x="15" y="21.5" width="34" height="4" rx="2" fill="#f2b705" />
      <path d="M32 9v14" stroke="#ffef9e" strokeWidth="3" />
      <path d="M20 21c1-5 4-8 7-9" stroke="#fff6c4" strokeWidth="1.5" fill="none" opacity="0.8" />
    </svg>
  );
}
