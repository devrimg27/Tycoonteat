/**
 * Procedural portrait of an NPC plot owner. The look comes from the owner's name (stable across
 * sessions), the expression from their trait and remaining patience. Placeholder art.
 */
import type { OwnerTrait } from '@tycoon/economy';

const SKIN = ['#f2c9a0', '#e0ac7e', '#c68a5c', '#f6d7b8'] as const;
const HAIR = ['#2b1d14', '#5a3a22', '#8a8a8a', '#1b2430', '#b06a2c'] as const;
const SHIRT = ['#1f6fb2', '#2e9e6b', '#7b5ea7', '#d9542b', '#3f4b5b'] as const;

/** Small stable hash of a string. */
export function nameHash(name: string): number {
  let h = 7;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

export type Mood = 'happy' | 'neutral' | 'annoyed' | 'angry';

/** Mood from the share of patience left. */
export function moodFor(patience: number, maxPatience: number): Mood {
  if (patience <= 0) return 'angry';
  if (patience * 3 <= maxPatience) return 'annoyed';
  if (patience * 3 <= maxPatience * 2) return 'neutral';
  return 'happy';
}

const MOUTH: Record<Mood, string> = {
  happy: 'M26 44 q6 6 12 0',
  neutral: 'M26 45 h12',
  annoyed: 'M26 47 q6 -4 12 0',
  angry: 'M25 48 q7 -7 14 0',
};

export function OwnerAvatar({
  name,
  trait,
  mood,
  size = 64,
}: {
  name: string;
  trait: OwnerTrait;
  mood: Mood;
  size?: number;
}) {
  const h = nameHash(name);
  const skin = SKIN[h % SKIN.length] as string;
  const hair = HAIR[(h >>> 3) % HAIR.length] as string;
  const shirt = SHIRT[(h >>> 6) % SHIRT.length] as string;
  const moustache = (h >>> 9) % 2 === 0;
  const browTilt = trait === 'stubborn' || mood === 'angry' ? 3 : trait === 'hasty' ? -2 : 0;
  return (
    <svg
      className={`owner-avatar mood-${mood}`}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <circle cx={32} cy={32} r={32} fill={mood === 'angry' ? '#fbe6df' : '#e3eef8'} />
      <path d="M8 64 c2 -14 12 -18 24 -18 s22 4 24 18z" fill={shirt} />
      <circle cx={32} cy={30} r={15} fill={skin} />
      <path
        d="M17 28 c0 -12 8 -16 15 -16 s15 4 15 16 c-3 -6 -8 -8 -15 -8 s-12 2 -15 8z"
        fill={hair}
      />
      <path
        d={`M23 ${26 - browTilt / 2} l7 ${browTilt}`}
        stroke={hair}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <path
        d={`M41 ${26 - browTilt / 2} l-7 ${browTilt}`}
        stroke={hair}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      {trait === 'suspicious' ? (
        <g stroke="#1b2430" strokeWidth={1.6} fill="none">
          <rect x={22} y={29} width={8} height={5} rx={2} />
          <rect x={34} y={29} width={8} height={5} rx={2} />
          <path d="M30 31 h4" />
          <path d="M24 32 h4 M36 32 h4" strokeWidth={1.2} />
        </g>
      ) : (
        <g fill="#1b2430">
          <circle cx={26} cy={32} r={1.8} />
          <circle cx={38} cy={32} r={1.8} />
        </g>
      )}
      {moustache && <path d="M25 40 q7 -4 14 0 q-7 2 -14 0z" fill={hair} />}
      <path d={MOUTH[mood]} stroke="#7a3b2e" strokeWidth={2} fill="none" strokeLinecap="round" />
      {mood === 'angry' && (
        <g fill="#e2725b" opacity={0.6}>
          <circle cx={21} cy={38} r={3} />
          <circle cx={43} cy={38} r={3} />
        </g>
      )}
      {trait === 'hasty' && mood !== 'happy' && (
        <path d="M48 20 q3 5 0 7 q-3 -2 0 -7z" fill="#6fb6e6" />
      )}
    </svg>
  );
}
