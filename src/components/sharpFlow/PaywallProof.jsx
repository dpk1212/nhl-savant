/**
 * Two pictures for the phone paywall: the season line under the profit
 * number, and a grid of the most recent graded plays. Display only. The
 * numbers come from the same graded picks as the headline record.
 */
import { chartPaths } from '../../lib/paywallProof.js';

const GREEN = '#10B981';
const RED = '#EF4444';
const GOLD = '#F5B82E';
const MIST = '#B4BAD4';

export function SeasonChart({ series, up = true }) {
  const W = 300;
  const H = 76;
  const c = chartPaths(series, W, H, 5);
  if (!c) return null;
  const tone = up ? GREEN : RED;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Profit since launch, day by day"
      data-testid="paywall-season-chart"
      style={{ display: 'block', width: '100%', height: H, marginTop: '0.85rem', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id="sf-paywall-season" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.28" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      {c.zeroY != null && (
        <line x1="0" x2={W} y1={c.zeroY} y2={c.zeroY} stroke="rgba(180,186,212,0.25)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
      )}
      <path d={c.area} fill="url(#sf-paywall-season)" />
      <path d={c.line} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={c.end.x} cy={c.end.y} r="3.5" fill={GOLD} stroke="#0A0E27" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function ResultDots({ results, total }) {
  if (!Array.isArray(results) || results.length < 10) return null;
  const wins = results.filter((r) => r === 'W').length;
  const losses = results.filter((r) => r === 'L').length;
  const fill = { W: GREEN, L: RED, P: 'rgba(180,186,212,0.35)' };
  const key = (color, label) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
      <span style={{ width: 8, height: 8, borderRadius: 2, background: color }} />
      {label}
    </span>
  );
  return (
    <div
      data-testid="paywall-result-dots"
      style={{
        marginBottom: '1.5rem', padding: '0.95rem 1rem 0.9rem', borderRadius: '12px',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(15,23,42,0.55) 100%)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.7rem' }}>
        <span style={{ fontSize: '0.58rem', fontWeight: 900, letterSpacing: '0.12em', color: GOLD }}>
          ◆ LAST {results.length} GRADED PLAYS
        </span>
        <span style={{ display: 'inline-flex', gap: '0.7rem', fontSize: '0.6rem', fontWeight: 700, color: MIST, fontVariantNumeric: 'tabular-nums' }}>
          {key(GREEN, `${wins} won`)}
          {key(RED, `${losses} lost`)}
        </span>
      </div>
      <div
        aria-hidden="true"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(15, 1fr)', gap: '4px' }}
      >
        {results.map((r, i) => (
          <span key={i} style={{ aspectRatio: '1 / 1', borderRadius: 3, background: fill[r], opacity: r === 'L' ? 0.85 : 1 }} />
        ))}
      </div>
      <div style={{ marginTop: '0.65rem', fontSize: '0.64rem', color: MIST, lineHeight: 1.45 }}>
        {Number.isFinite(total) && total > results.length
          ? `The most recent ${results.length} of ${total.toLocaleString('en-US')} graded. `
          : ''}
        Every pick is posted, and the losses stay up.
      </div>
    </div>
  );
}
