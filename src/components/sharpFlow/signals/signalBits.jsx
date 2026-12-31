import { useEffect, useRef, useState } from 'react';

/** How many of a market's signals agree, as gold pips. */
export function Pips({ met, of, small = false }) {
  if (!of) return null;
  return (
    <span className={small ? 'sfs-pips sm' : 'sfs-pips'} role="img" aria-label={`${met} of ${of} signals`}>
      {Array.from({ length: of }, (_, i) => <i key={i} className={i < met ? 'on' : ''} />)}
    </span>
  );
}

/** Briefly tints its content gold when the value changes. */
export function Flash({ v, children }) {
  const last = useRef(v);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (last.current !== v) {
      last.current = v;
      setN((x) => x + 1);
    }
  }, [v]);
  return <span key={n} className={n > 0 ? 'sfs-flash' : undefined}>{children}</span>;
}

/** A small line chart. Gold line, soft fill, a dot on the latest point. */
export function Spark({ points, live = false }) {
  const xs = (points || []).filter((v) => Number.isFinite(v));
  if (xs.length < 2) {
    return (
      <svg viewBox="0 0 100 46" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="23" x2="100" y2="23" stroke="rgba(180,186,212,0.25)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const span = hi - lo || 1;
  const x = (i) => (i / (xs.length - 1)) * 100;
  const y = (v) => (hi === lo ? 23 : 41 - ((v - lo) / span) * 36);
  const line = xs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const end = y(xs[xs.length - 1]);
  return (
    <svg viewBox="0 0 100 46" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sfs-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F5B82E" stopOpacity="0.22" />
          <stop offset="1" stopColor="#F5B82E" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L100,46 L0,46 Z`} fill="url(#sfs-fill)" />
      <path d={line} fill="none" stroke="#F5B82E" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <line x1="100" y1={end} x2="100" y2={end} stroke={live ? '#2FD57E' : '#F5B82E'} strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * Two lines over time on one dollar scale: the lean side in gold, the
 * other side in mist. `pts` is [{ t, a, b }], oldest first.
 */
export function Lines({ pts, goldIsB = false, live = false }) {
  const xs = (pts || []).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.a) && Number.isFinite(p.b));
  if (xs.length < 2) {
    return (
      <svg viewBox="0 0 100 70" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="35" x2="100" y2="35" stroke="rgba(180,186,212,0.25)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  const t0 = xs[0].t;
  const span = xs[xs.length - 1].t - t0 || 1;
  const all = xs.flatMap((p) => [p.a, p.b]);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
  const min = Math.max(0, lo - pad);
  const max = hi + pad;
  const x = (p) => ((p.t - t0) / span) * 100;
  const y = (v) => 66 - ((v - min) / (max - min)) * 62;
  const path = (k) => xs.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(2)},${y(p[k]).toFixed(2)}`).join(' ');
  const gold = goldIsB ? 'b' : 'a';
  const mist = goldIsB ? 'a' : 'b';
  const end = xs[xs.length - 1];
  return (
    <svg viewBox="0 0 100 70" preserveAspectRatio="none" aria-hidden="true">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1="0" y1={4 + f * 62} x2="100" y2={4 + f * 62} stroke="rgba(180,186,212,0.09)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      <path d={path(mist)} fill="none" stroke="#B4BAD4" strokeOpacity="0.75" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path d={path(gold)} fill="none" stroke="#F5B82E" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <line x1="100" y1={y(end[mist])} x2="100" y2={y(end[mist])} stroke="#B4BAD4" strokeWidth="5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <line x1="100" y1={y(end[gold])} x2="100" y2={y(end[gold])} stroke={live ? '#2FD57E' : '#F5B82E'} strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
