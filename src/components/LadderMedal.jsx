/**
 * The Sharp Ladder medal: a struck coin with a ladder on its face, one rung
 * lit per level reached. Used by the account card and by ladder moments.
 */
import { useId } from 'react';

/** Metal for each tier: [dark, light, dark, light] stops. */
const LADDER_METAL = [
  ['#232A55', '#4A5290', '#2A3160', '#5A63A6'],
  ['#7A4A20', '#E6B07A', '#9A6332', '#F3C998'],
  ['#7D8196', '#F2F4FA', '#9CA1B8', '#FFFFFF'],
  ['#A97A08', '#FFE08A', '#D9A21C', '#FFF1C2'],
  ['#B8860B', '#FFF1C2', '#F5B82E', '#FFFBEA'],
  ['#A7A28C', '#FFFFFF', '#D8D4C2', '#F4F1E8'],
];
const UNLIT = ['#1B2147', '#2A3160', '#1B2147', '#2A3160'];

/** A struck medal with a ladder on its face; one rung lit per tier reached. */
export default function LadderMedal({ index, size, lit }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = lit ? LADDER_METAL[Math.max(0, index)] : UNLIT;
  const rail = lit ? m[1] : 'rgba(255,255,255,0.14)';
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id={`m${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m[1]} />
          <stop offset="0.35" stopColor={m[0]} />
          <stop offset="0.6" stopColor={m[3]} />
          <stop offset="1" stopColor={m[2]} />
        </linearGradient>
        <radialGradient id={`f${uid}`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor={lit ? '#1C2459' : '#151A3D'} />
          <stop offset="1" stopColor="#080B22" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill={`url(#m${uid})`} />
      <circle cx="50" cy="50" r="39" fill={`url(#f${uid})`} stroke="rgba(0,0,0,0.35)" strokeWidth="1.5" />
      {lit ? <circle cx="50" cy="50" r="34" fill="none" stroke={`url(#m${uid})`} strokeWidth="1" strokeDasharray="1.2 3.2" /> : null}
      <rect x="35" y="27" width="2.6" height="46" rx="1.3" fill={rail} />
      <rect x="62.4" y="27" width="2.6" height="46" rx="1.3" fill={rail} />
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <rect key={n} x="38" y={66 - n * 7} width="24" height="3.4" rx="1.2" fill={lit && n <= index ? m[3] : 'rgba(255,255,255,0.14)'} />
      ))}
    </svg>
  );
}
