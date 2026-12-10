/**
 * An achievement as a struck medal: a metal rim in the tier's colour, a
 * navy face with the achievement's mark, and three pips for the tiers.
 * Not yet earned: a dark rim with a progress ring toward bronze.
 */
import { useId } from 'react';
import {
  ArrowLeftRight, CalendarCheck, Crown, Dog, Flame, Handshake, Layers, Sparkles, Swords, Target, TrendingUp,
} from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { METAL, TIER_COLOR } from './medalTokens.js';

const ICON = {
  record: Layers, board: TrendingUp, slayer: Swords, giant: Crown, streak: Flame, perfect: Sparkles,
  contrarian: ArrowLeftRight, dog: Dog, green: CalendarCheck, ally: Handshake, score: Target,
};

export default function Medallion({ a, size = 64, shine = false }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const tier = a.tierName || 'none';
  const [d1, l1, d2, l2] = METAL[tier];
  const earned = a.tier > 0;
  const Icon = ICON[a.id];
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <span className={`sfm-medallion${earned ? ' on' : ''}${shine ? ' shine' : ''}`} style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <defs>
          <linearGradient id={`m${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={l1} />
            <stop offset="0.35" stopColor={d1} />
            <stop offset="0.6" stopColor={l2} />
            <stop offset="1" stopColor={d2} />
          </linearGradient>
          <radialGradient id={`f${uid}`} cx="0.35" cy="0.3" r="0.9">
            <stop offset="0" stopColor={earned ? '#1C2459' : '#151A3D'} />
            <stop offset="1" stopColor="#080B22" />
          </radialGradient>
        </defs>
        {!earned ? (
          <>
            <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="5" />
            <circle
              cx="50" cy="50" r={r} fill="none" stroke="#F5B82E" strokeWidth="5" strokeLinecap="round"
              strokeDasharray={`${c * (a.progress || 0)} ${c}`} transform="rotate(-90 50 50)" opacity="0.85"
            />
          </>
        ) : (
          <circle cx="50" cy="50" r="47" fill={`url(#m${uid})`} />
        )}
        <circle cx="50" cy="50" r={earned ? 39 : 37} fill={`url(#f${uid})`} stroke={earned ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.08)'} strokeWidth="1.5" />
        {earned ? <circle cx="50" cy="50" r="34" fill="none" stroke={`url(#m${uid})`} strokeWidth="1" strokeDasharray="1.2 3.2" opacity="0.9" /> : null}
        {[0, 1, 2].map((i) => (
          <circle key={i} cx={42 + i * 8} cy="76" r="2.4" fill={a.tier > i ? (a.single ? TIER_COLOR.gold : TIER_COLOR[['bronze', 'silver', 'gold'][i]]) : 'rgba(255,255,255,0.16)'} style={{ display: a.single && i !== 1 ? 'none' : undefined }} />
        ))}
      </svg>
      <span className="ic" style={{ color: earned ? l2 : '#5A6290' }}>
        {Icon ? <Icon size={size * 0.34} strokeWidth={2.2} /> : <FinMark width={size * 0.34} color={earned ? '#F5B82E' : '#5A6290'} />}
      </span>
    </span>
  );
}
