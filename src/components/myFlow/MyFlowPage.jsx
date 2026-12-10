/**
 * The My Flow tab: the member's record against Sharp Flow's, their open
 * tails and fades, and where their edge is. Board and Contest come in a
 * later stage. Display only: positions are written by the Tail / Fade sheet.
 */
import { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { etDate, FREEZE_MS, gradePosition, indexPnl, INSIGHT_MIN, summarizeFlow } from '../../lib/myFlow.js';
import { useMyFlow, fmtOdds, fmtU } from './myFlowCtx.js';
import { FADE, useMyFlowStyles } from './myFlowCss.js';

const PERIODS = [
  { id: 'week', label: 'Week', word: 'week' },
  { id: 'month', label: 'Month', word: 'month' },
  { id: 'season', label: 'Season', word: 'season' },
];
const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'edge', label: 'Edge' },
  { id: 'board', label: 'Board', soon: true },
  { id: 'contest', label: 'Contest', soon: true },
];

const su = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(u).toFixed(1)}u`;
const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');
const etTime = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

function Stance({ s }) {
  const t = s === 'tail';
  return (
    <span className={`sfm-chip ${t ? 't' : 'f'}`} style={{ height: 22, padding: '0 7px', fontSize: 10 }}>
      {t ? <FinMark width={10} color={FACE.gold} /> : <ArrowLeftRight size={11} strokeWidth={2.6} />}
      {t ? 'TAIL' : 'FADE'}
    </span>
  );
}

function tagsFor(p) {
  return [
    p.vsBoard === 'with' ? `With v13${p.level ? ` \u00b7 ${p.level}` : ''}` : 'Against v13',
    p.sharpsWith?.length ? `With ${p.sharpsWith.length} sharp${p.sharpsWith.length === 1 ? '' : 's'}` : null,
    p.sharpsAgainst?.length ? `Against ${p.sharpsAgainst.length}` : null,
  ].filter(Boolean);
}

function status(p, now) {
  if (p.graded) {
    if (p.outcome === 'PUSH') return <span>Push</span>;
    return <span className={p.outcome === 'WIN' ? 'w' : 'l'} style={{ fontWeight: 700 }}>{p.outcome === 'WIN' ? 'Won' : 'Lost'} {su(p.profit)}</span>;
  }
  if (!Number.isFinite(p.commenceMs)) return <span>Open</span>;
  if (now >= p.commenceMs) return <span className="w" style={{ fontWeight: 700 }}>In play</span>;
  if (now >= p.commenceMs - FREEZE_MS) return <span className="g" style={{ fontWeight: 700 }}>Locked</span>;
  return <span>Locks {etTime(p.commenceMs - FREEZE_MS)} ET</span>;
}

function Position({ p, now }) {
  const game = [p.away, p.home].filter(Boolean).join(' @ ');
  return (
    <div className="sfm-pos">
      <div className="sfm-row">
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <Stance s={p.stance} /><span className="p">{p.selection}</span>
        </span>
        <span className="u">{fmtU(p.units)}</span>
      </div>
      <div className="sfm-row m" style={{ fontSize: 12, color: FACE.mut, marginTop: 4 }}>
        <span>{[p.sport, game, `${fmtOdds(p.odds)} at tap`].filter(Boolean).join(' \u00b7 ')}</span>
        {status(p, now)}
      </div>
      <div className="sfm-tags">{tagsFor(p).map((t) => <span key={t} className="sfm-tag">{t}</span>)}</div>
    </div>
  );
}

function Header({ handle, s, period, setPeriod }) {
  const word = PERIODS.find((x) => x.id === period).word;
  const me = s.me.units;
  const bd = s.board.units;
  const max = Math.max(Math.abs(me), Math.abs(bd), 1);
  const w = (u) => `${Math.max(2, (Math.abs(u) / max) * 100)}%`;
  let line;
  if (s.me.n === 0) line = 'Your record starts with your first graded tail or fade.';
  else if (me > bd) line = <>You&apos;re beating the board by <b>{(me - bd).toFixed(1)}u</b> this {word}.</>;
  else if (me < bd) line = <>Sharp Flow is ahead of you by <b>{(bd - me).toFixed(1)}u</b> this {word}.</>;
  else line = <>You and the board are level this {word}.</>;
  return (
    <>
      <div className="sfm-h">
        <div>
          <h1>My Flow</h1>
          <div className="who">{handle || ' '}</div>
        </div>
        <span className="pv">PREVIEW</span>
      </div>
      <div className="sfm-card">
        <div className="sfm-row">
          <span className="sfm-k">{word === 'season' ? 'Since June 1' : `This ${word}`}</span>
          <div className="sfm-pills">
            {PERIODS.map((x) => (
              <button key={x.id} type="button" className={`sfm-btn sfm-pill${period === x.id ? ' on' : ''}`} onClick={() => setPeriod(x.id)}>{x.label}</button>
            ))}
          </div>
        </div>
        <div className={`sfm-big ${tone(me)}`}>{su(me)}</div>
        <div className="sfm-sub">
          {s.me.n ? `${s.me.record}${s.me.roi != null ? ` \u00b7 ROI ${s.me.roi}%` : ''} \u00b7 ${s.me.n} graded` : 'No graded positions yet'}
        </div>
        <div className="sfm-vs"><span>You</span><div className="tr"><div className="fl" style={{ width: w(me), background: me >= 0 ? FACE.green : FACE.coral }} /></div><b className={tone(me)}>{su(me)}</b></div>
        <div className="sfm-vs"><span className="g">Sharp Flow</span><div className="tr"><div className="fl" style={{ width: w(bd), background: FACE.gold }} /></div><b className="g">{su(bd)}</b></div>
        <div className="sfm-sub" style={{ marginTop: 8 }}>{line}</div>
      </div>
    </>
  );
}

function Today({ s, now, onGoToPlays }) {
  return (
    <>
      <div className="sfm-row" style={{ margin: '4px 2px 8px' }}>
        <span className="sfm-k">Open {'\u00b7'} {s.open.length} {s.open.length === 1 ? 'position' : 'positions'} {'\u00b7'} {fmtU(s.open.reduce((a, p) => a + p.units, 0))}</span>
      </div>
      {s.open.length ? s.open.map((p) => <Position key={p.id} p={p} now={now} />) : (
        <div className="sfm-empty">
          Nothing open. Tail or fade a play from the locked page and it shows up here.
          {onGoToPlays ? <div><button type="button" className="sfm-btn" onClick={onGoToPlays}>See today&apos;s plays</button></div> : null}
        </div>
      )}
      {s.recent.length ? (
        <>
          <div className="sfm-k" style={{ margin: '18px 2px 8px' }}>Settled</div>
          {s.recent.map((p) => <Position key={p.id} p={p} now={now} />)}
        </>
      ) : null}
    </>
  );
}

function Edge({ s }) {
  const [lens, setLens] = useState('v13');
  const v = s.vsBoard;
  const maxSharp = Math.max(1, ...s.sharps.flatMap((x) => [Math.abs(x.with.units), Math.abs(x.against.units)]));
  return (
    <>
      <div className="sfm-pills" style={{ marginBottom: 14 }}>
        <button type="button" className={`sfm-btn sfm-pill${lens === 'v13' ? ' on' : ''}`} onClick={() => setLens('v13')}>vs v13</button>
        <button type="button" className={`sfm-btn sfm-pill${lens === 'sharps' ? ' on' : ''}`} onClick={() => setLens('sharps')}>vs Sharps</button>
      </div>
      {lens === 'v13' ? (
        <>
          <div className="sfm-quad">
            <div className="sfm-q"><div className="sfm-meta"><Stance s="tail" /> v13 plays</div><div className={`n ${tone(v.tail.units)}`}>{su(v.tail.units)}</div><div className="sfm-meta">{v.tail.n ? `${v.tail.record}${v.tail.roi != null ? ` \u00b7 ROI ${v.tail.roi}%` : ''}` : 'None yet'}</div></div>
            <div className="sfm-q"><div className="sfm-meta"><Stance s="fade" /> v13 plays</div><div className={`n ${tone(v.fade.units)}`}>{su(v.fade.units)}</div><div className="sfm-meta">{v.fade.n ? `${v.fade.record}${v.fade.roi != null ? ` \u00b7 ROI ${v.fade.roi}%` : ''}` : 'None yet'}</div></div>
            <div className="sfm-q gold" style={{ gridColumn: '1 / -1' }}>
              <div className="sfm-meta">v13 plays you skipped</div>
              <div className="n g">{su(v.skipped.units)}</div>
              <div className="sfm-meta">{v.skipped.plays} {v.skipped.plays === 1 ? 'play' : 'plays'}{v.skipped.n ? ` \u00b7 ${v.skipped.record}` : ''} since your first position</div>
            </div>
          </div>
          {s.levelSplits.length ? (
            <div className="sfm-card">
              <div className="sfm-k">Your tails by strength</div>
              {s.levelSplits.map((x) => (
                <div key={x.name} className="sfm-row" style={{ fontSize: 13, marginTop: 8 }}>
                  <span>{x.name}</span><span>{x.t.record} <b className={tone(x.t.units)}>{su(x.t.units)}</b></span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : (
        s.sharps.length ? (
          <div className="sfm-card">
            <div className="sfm-row"><span className="sfm-k">You and the sharps</span><span className="sfm-meta">against {'\u25C2'} {'\u25B8'} with</span></div>
            {s.sharps.map((x) => (
              <div key={x.short}>
                <div className="sfm-div">
                  <b>{'\u2026'}{x.short}</b>
                  <div className="sfm-half"><i style={{ right: 0, width: `${(Math.abs(x.against.units) / maxSharp) * 100}%`, background: x.against.units >= 0 ? FADE : FACE.coral }} /></div>
                  <div className="sfm-half"><i style={{ left: 0, width: `${(Math.abs(x.with.units) / maxSharp) * 100}%`, background: x.with.units >= 0 ? FACE.green : FACE.coral }} /></div>
                </div>
                <div className="sfm-divn">
                  <span>{x.against.n ? `${x.against.record} \u00b7 ${su(x.against.units)}` : '\u2014'}</span>
                  <span>{x.with.n ? `${x.with.record} \u00b7 ${su(x.with.units)}` : '\u2014'}</span>
                </div>
              </div>
            ))}
          </div>
        ) : <div className="sfm-empty">Sharps show up here once your tails and fades on their games are graded.</div>
      )}
      {s.insights.length ? s.insights.map((x) => (
        <div key={x.text} className={`sfm-ins${x.tone === 'bad' ? ' bad' : ''}`}>{x.text}</div>
      )) : (
        <div className="sfm-card">
          <div className="sfm-row"><span className="sfm-sub" style={{ marginTop: 0 }}>{s.me.n} of {INSIGHT_MIN} graded to unlock your edge</span></div>
          <div className="sfm-prog"><i style={{ width: `${Math.min(100, (s.me.n / INSIGHT_MIN) * 100)}%` }} /></div>
        </div>
      )}
    </>
  );
}

export default function MyFlowPage({ member = true, onGoToPlays = null, now: nowProp = null }) {
  useMyFlowStyles();
  const flow = useMyFlow();
  const [period, setPeriod] = useState('month');
  const [tab, setTab] = useState('today');
  const now = nowProp ?? Date.now();
  const today = etDate(now);

  const s = useMemo(() => {
    if (!flow) return null;
    const base = summarizeFlow({
      positions: flow.positions,
      pnlPicks: flow.pnlPicks,
      lockedPicks: flow.lockedPicks,
      period,
      today,
    });
    const pnlIndex = indexPnl(flow.pnlPicks);
    const recent = flow.positions
      .map((p) => gradePosition(p, { lockedPicks: flow.lockedPicks, pnlIndex }))
      .filter((p) => p.graded)
      .sort((a, b) => (b.commenceMs || 0) - (a.commenceMs || 0))
      .slice(0, 10);
    return { ...base, recent };
  }, [flow, period, today]);

  if (!flow) return null;
  if (!member) {
    return <div className="sfm sfm-page"><div className="sfm-empty">My Flow is for members. Tail and fade any play and see how you do against the board.</div></div>;
  }
  return (
    <div className="sfm sfm-page" data-testid="my-flow">
      <Header handle={flow.handle} s={s} period={period} setPeriod={setPeriod} />
      <div className="sfm-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} disabled={t.soon} className={`sfm-btn${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}{t.soon ? <small>SOON</small> : null}
          </button>
        ))}
      </div>
      {!flow.loaded ? <div className="sfm-empty">Loading your positions…</div>
        : tab === 'today' ? <Today s={s} now={now} onGoToPlays={onGoToPlays} />
          : <Edge s={s} />}
    </div>
  );
}
