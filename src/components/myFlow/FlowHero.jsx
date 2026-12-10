/**
 * The top of My Flow: the member's number for the period counting up, the
 * running line against Sharp Flow's, and where they stand this week.
 */
import { useMemo } from 'react';
import { Award, Flame, Share2, Trophy } from 'lucide-react';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { profitCurve } from '../../lib/myFlowAnalytics.js';
import { useCountUp } from './useTicker.js';

const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');

function Spark({ points }) {
  if (points.length < 2) return <div className="sfm-hero-spark empty" />;
  const W = 300;
  const H = 72;
  const vals = points.flatMap((p) => [p.me, p.board]);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const x = (i) => (i / (points.length - 1)) * W;
  const y = (v) => H - 4 - ((v - lo) / span) * (H - 8);
  const path = (k) => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(' ');
  const me = path('me');
  const last = points[points.length - 1];
  const up = last.me >= 0;
  return (
    <svg className="sfm-hero-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="sfm-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={up ? FACE.green : FACE.coral} stopOpacity="0.32" />
          <stop offset="1" stopColor={up ? FACE.green : FACE.coral} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(180,186,212,0.18)" strokeDasharray="2 4" />
      <path d={path('board')} fill="none" stroke={FACE.gold} strokeWidth="1.6" strokeDasharray="4 4" opacity="0.85" vectorEffect="non-scaling-stroke" />
      <path d={`${me} L${W} ${H} L0 ${H} Z`} fill="url(#sfm-spark-fill)" />
      <path className="draw" d={me} fill="none" stroke={up ? FACE.green : FACE.coral} strokeWidth="2.4" vectorEffect="non-scaling-stroke" pathLength="1" />
      <circle cx={x(points.length - 1)} cy={y(last.me)} r="3.5" fill={up ? FACE.green : FACE.coral} />
    </svg>
  );
}

/**
 * You and Sharp Flow on one scale: zero marked, the gap between you shaded
 * and labelled. Reads the same whether either number is up or down.
 */
function GapMeter({ me, bd, amt }) {
  const lo = Math.min(0, me, bd);
  const hi = Math.max(0, me, bd);
  const span = hi - lo || 1;
  const pad = span * 0.06;
  const x = (v) => ((v - lo + pad) / (span + 2 * pad)) * 100;
  const xm = x(me);
  const xb = x(bd);
  const x0 = x(0);
  const gap = Math.round((me - bd) * 100) / 100;
  const ahead = gap > 0.005;
  const level = Math.abs(gap) <= 0.005;
  const edge = (v) => (v < 14 ? 'l' : v > 86 ? 'r' : '');
  return (
    <div className="sfm-gap" role="img" aria-label={`You ${amt(me)}, Sharp Flow ${amt(bd)}`}>
      <div className="sfm-gap-track">
        <i className="zero" style={{ left: `${x0}%` }}><span>0</span></i>
        {!level ? <i className={`seg ${ahead ? 'ahead' : 'behind'}`} style={{ left: `${Math.min(xm, xb)}%`, width: `${Math.abs(xm - xb)}%` }} /> : null}
        <span className={`mk me ${me >= 0 ? 'up' : 'down'} ${edge(xm)}`} style={{ left: `${xm}%` }}>
          <em>You <b>{amt(me)}</b></em><i />
        </span>
        <span className={`mk bd ${edge(xb)}`} style={{ left: `${xb}%` }}>
          <i /><em>Sharp Flow <b>{amt(bd)}</b></em>
        </span>
      </div>
    </div>
  );
}

export default function FlowHero({ s, word, period, periods, setPeriod, graded, pnlPicks, since, today, amt, standing, achievements, onShareWeek, onOpenContest }) {
  const me = s.me.units;
  const bd = s.board.units;
  const shown = useCountUp(me);
  const points = useMemo(() => profitCurve(graded.filter((p) => p.date >= since), pnlPicks, today), [graded, pnlPicks, since, today]);
  const earned = achievements.filter((a) => a.tier > 0).length;
  const st = standing?.me?.st || 0;
  let line;
  if (s.me.n === 0) line = 'Your record starts with your first graded tail or fade.';
  else if (me > bd) line = <>You&apos;re beating the board by <b>{amt(me - bd).replace('+', '')}</b> this {word}.</>;
  else if (me < bd) line = <>Sharp Flow is ahead of you by <b>{amt(bd - me).replace('+', '')}</b> this {word}.</>;
  else line = <>You and the board are level this {word}.</>;
  const rankChip = standing?.rank
    ? <><Trophy size={13} /> #{standing.rank} <span>of {standing.of} this week</span></>
    : <><Trophy size={13} /> {standing?.toQualify ? `${standing.toQualify} more to rank` : 'Unranked'} <span>this week</span></>;

  return (
    <section className={`sfm-hero ${me >= 0 ? 'up' : 'down'}`}>
      <div className="sfm-hero-grid" aria-hidden />
      <div className="sfm-row">
        <span className="sfm-k">{word === 'season' ? 'Since June 1' : `This ${word}`}</span>
        <div className="sfm-pills">
          {periods.map((x) => (
            <button key={x.id} type="button" className={`sfm-btn sfm-pill${period === x.id ? ' on' : ''}`} onClick={() => setPeriod(x.id)}>{x.label}</button>
          ))}
        </div>
      </div>
      <div className="sfm-hero-main">
        <div>
          <div className={`sfm-hero-n ${tone(me)}`}>{amt(Math.round(shown * 100) / 100)}</div>
          <div className="sfm-sub">
            {s.me.n ? `${s.me.record}${s.me.roi != null ? ` \u00b7 ROI ${s.me.roi}%` : ''} \u00b7 ${s.me.n} graded` : 'No graded positions yet'}
          </div>
        </div>
        <div className="sfm-hero-chart">
          <Spark points={points} />
          <div className="sfm-hero-key"><span><i className="me" />You</span><span><i className="bd" />Sharp Flow</span></div>
        </div>
      </div>
      <div className="sfm-hero-chips">
        <button type="button" className={`sfm-btn sfm-chipx${standing?.rank && standing.rank <= 3 ? ' gold' : ''}`} onClick={onOpenContest}>{rankChip}</button>
        <span className={`sfm-chipx${st >= 3 ? ' hot' : ''}`}><Flame size={13} /> {st} <span>{st === 1 ? 'day' : 'days'} winning</span></span>
        <button type="button" className="sfm-btn sfm-chipx" onClick={onOpenContest}><Award size={13} /> {earned} <span>of {achievements.length} badges</span></button>
      </div>
      <GapMeter me={me} bd={bd} amt={amt} />
      <div className="sfm-row" style={{ marginTop: 10 }}>
        <div className="sfm-sub" style={{ marginTop: 0 }}>{line}</div>
        {s.me.n ? <button type="button" className="sfm-btn sfm-mini" onClick={onShareWeek}><Share2 size={12} /> Share</button> : null}
      </div>
    </section>
  );
}
