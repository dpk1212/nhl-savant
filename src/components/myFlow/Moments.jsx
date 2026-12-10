/**
 * The moment something is earned: a full-screen card, one at a time, for a
 * new achievement tier or the result of the week against the line. Calm
 * motion, skipped under reduced motion. Share or dismiss.
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Share2, Trophy } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import Medallion from './Medallion.jsx';
import { TIER_COLOR } from './medalTokens.js';
import { useMyFlowStyles } from './myFlowCss.js';

const SPARKS = Array.from({ length: 14 }, (_, i) => ({ a: (i / 14) * 360 + (i % 2 ? 9 : 0), d: 110 + (i % 3) * 26, s: 9 + (i % 3) * 3, t: (i % 4) * 40 }));

function Sparks({ color }) {
  return (
    <span className="sfm-sparks" aria-hidden>
      {SPARKS.map((p, i) => (
        <i key={i} style={{ '--a': `${p.a}deg`, '--d': `${p.d}px`, animationDelay: `${p.t}ms` }}>
          <FinMark width={p.s} color={i % 3 ? color : '#F4F1E8'} />
        </i>
      ))}
    </span>
  );
}

const sign = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(Math.round(u * 100) / 100)}u`;

function AchMoment({ a, rarity, onShare }) {
  const tier = a.single ? 'gold' : a.tierName;
  const color = TIER_COLOR[tier];
  const pct = rarity?.[a.id]?.[(a.tier || 1) - 1];
  return (
    <>
      <div className="sfm-mo-stage">
        <span className="sfm-mo-rays" style={{ '--c': color }} />
        <Sparks color={color} />
        <span className="sfm-mo-medal"><Medallion a={a} size={150} shine /></span>
      </div>
      <div className="sfm-mo-k" style={{ color }}>Achievement unlocked</div>
      <h2 className="sfm-mo-t">{a.name}</h2>
      <span className="sfm-mo-tier" style={{ color, borderColor: color }}>{a.single ? 'EARNED' : tier.toUpperCase()}</span>
      <p className="sfm-mo-b">{a.value} {a.unit}</p>
      {Number.isFinite(pct) ? <p className="sfm-mo-r">{pct <= 50 ? `Only ${pct < 1 ? 'under 1' : Math.round(pct)}% of members have this.` : `${Math.round(pct)}% of members have this.`}</p> : null}
      {!a.maxed ? (
        <div className="sfm-mo-next">
          <div className="sfm-row"><span>Next: {['Bronze', 'Silver', 'Gold'][a.tier] || 'Gold'}</span><span>{a.value} / {a.next}</span></div>
          <div className="sfm-prog"><i style={{ width: `${a.progress * 100}%` }} /></div>
        </div>
      ) : null}
      <div className="sfm-mo-acts">
        <button type="button" className="sfm-btn sfm-cta" onClick={onShare}><Share2 size={16} /> Share</button>
      </div>
    </>
  );
}

function WeekMoment({ m }) {
  const max = Math.max(Math.abs(m.mine.u), Math.abs(m.line.units), 1);
  const color = m.beat ? '#F5B82E' : '#B4BAD4';
  return (
    <>
      <div className="sfm-mo-stage">
        <span className="sfm-mo-rays" style={{ '--c': color }} />
        {m.beat ? <Sparks color={color} /> : null}
        <span className="sfm-mo-trophy" style={{ color, borderColor: color }}><Trophy size={64} strokeWidth={1.8} /></span>
      </div>
      <div className="sfm-mo-k" style={{ color }}>{m.week.label} {'\u00b7'} final</div>
      <h2 className="sfm-mo-t">{m.beat ? 'You beat the sharps.' : 'The line held this week.'}</h2>
      {m.place ? <span className="sfm-mo-tier" style={{ color, borderColor: color }}>FINISHED #{m.place}</span> : null}
      <div className="sfm-mo-vs">
        <div className="sfm-row"><span>You {'\u00b7'} {m.mine.rec}</span><b className={m.mine.u >= 0 ? 'w' : 'l'}>{sign(m.mine.u)}</b></div>
        <div className="bar"><i style={{ width: `${(Math.abs(m.mine.u) / max) * 100}%`, background: m.mine.u >= 0 ? '#2FD57E' : '#F07167' }} /></div>
        <div className="sfm-row"><span className="g">Sharp Flow {'\u00b7'} the line</span><b className="g">{sign(m.line.units)}</b></div>
        <div className="bar"><i style={{ width: `${(Math.abs(m.line.units) / max) * 100}%`, background: '#F5B82E' }} /></div>
      </div>
      <p className="sfm-mo-b">{m.beat ? 'A new week starts now. Same line to clear.' : 'A new week starts now. The line resets to zero.'}</p>
    </>
  );
}

export default function Moments({ moment, rarity, onShareAchievement, onDone, left }) {
  useMyFlowStyles();
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);
  return createPortal(
    <div className="sfm sfm-moment" role="dialog" aria-modal="true" aria-label={moment.kind === 'ach' ? `Achievement: ${moment.a.name}` : 'Your week'}>
      <div className="sfm-mo-scrim" onClick={onDone} />
      <div className="sfm-mo-card" key={moment.key}>
        {moment.kind === 'ach'
          ? <AchMoment a={moment.a} rarity={rarity} onShare={() => onShareAchievement(moment.a)} />
          : <WeekMoment m={moment} />}
        <button type="button" className="sfm-btn sfm-mo-done" onClick={onDone}>{left ? `Next (${left} more)` : 'Done'}</button>
      </div>
    </div>,
    document.body,
  );
}
