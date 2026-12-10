/**
 * The My Flow tab: the member's record against Sharp Flow's, their open
 * tails and fades, and where their edge is. Units or dollars, share
 * images, alert settings, notifications, and the Beat the Sharps contest
 * always in view. On a wide screen Today and Edge sit side by side.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Settings, Share2, X } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import {
  dayStrip, edgeAndLeak, etDate, fmtAmount, FREEZE_MS, gradePosition, indexPnl,
  INSIGHT_MIN, parseOdds, periodStart, priceOf, summarizeFlow, whatIf,
} from '../../lib/myFlow.js';
import { sharpName } from '../../lib/sharpNames.js';
import MyFlowSettings from './MyFlowSettings.jsx';
import { DEFAULT_PREFS } from '../../lib/myFlowStore.js';
import { drawSlip, drawWeek, refLink, shareCanvas } from '../../lib/myFlowShareCard.js';
import { useMyFlow, fmtOdds } from './myFlowCtx.js';
import MyFlowAnalytics from './MyFlowAnalytics.jsx';
import BeatTheSharps from './BeatTheSharps.jsx';
import FlowHero from './FlowHero.jsx';
import ContestBanner from './ContestBanner.jsx';
import Inbox, { InboxBell } from './Inbox.jsx';
import { track } from '../../lib/track.js';
import { gradedPositions } from '../../lib/myFlowAnalytics.js';
import { FADE, useMyFlowStyles } from './myFlowCss.js';

const PERIODS = [
  { id: 'week', label: 'Week', word: 'week' },
  { id: 'month', label: 'Month', word: 'month' },
  { id: 'season', label: 'Season', word: 'season' },
];
const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'edge', label: 'Edge' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'beat', label: 'Beat the Sharps' },
];
const UNIT_CHOICES = [10, 25, 50, 100, 250];
const WIDE = '(min-width: 980px)';

const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');
const etTime = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return undefined;
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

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
    p.dropped ? 'Sharp Flow dropped it' : null,
    p.vsBoard === 'with' ? `With v13${p.level ? ` \u00b7 ${p.level}` : ''}` : 'Against v13',
    p.sharpsWith?.length ? `With ${p.sharpsWith.length} sharp${p.sharpsWith.length === 1 ? '' : 's'}` : null,
    p.sharpsAgainst?.length ? `Against ${p.sharpsAgainst.length}` : null,
  ].filter(Boolean);
}

function PriceEdit({ p, onSave, onCancel }) {
  const [v, setV] = useState(Number.isFinite(p.myOdds) ? String(p.myOdds) : '');
  const parsed = parseOdds(v);
  return (
    <div className="sfm-priceedit">
      <span className="sfm-meta">Your price at your book</span>
      <input className="sfm-input" inputMode="text" placeholder={String(p.odds)} value={v} onChange={(e) => setV(e.target.value.slice(0, 6))} aria-label="Your price" autoFocus />
      <button type="button" className="sfm-btn sfm-mini" disabled={v !== '' && parsed == null} onClick={() => onSave(v === '' ? null : parsed)}>Save</button>
      <button type="button" className="sfm-btn sfm-mini" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function Position({ p, now, amt, onShare, onPrice, onRemove }) {
  const [editing, setEditing] = useState(false);
  const game = [p.away, p.home].filter(Boolean).join(' @ ');
  const own = Number.isFinite(p.myOdds);
  let st;
  if (p.graded) {
    st = p.outcome === 'PUSH' ? <span>Push</span>
      : <span className={p.outcome === 'WIN' ? 'w' : 'l'} style={{ fontWeight: 700 }}>{p.outcome === 'WIN' ? 'Won' : 'Lost'} {amt(p.profit)}</span>;
  } else if (!Number.isFinite(p.commenceMs)) st = <span>Open</span>;
  else if (now >= p.commenceMs) st = <span className="w" style={{ fontWeight: 700 }}>In play</span>;
  else if (now >= p.commenceMs - FREEZE_MS) st = <span className="g" style={{ fontWeight: 700 }}>Locked</span>;
  else st = <span>Locks {etTime(p.commenceMs - FREEZE_MS)} ET</span>;
  return (
    <div className="sfm-pos">
      <div className="sfm-row">
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <Stance s={p.stance} /><span className="p">{p.selection}</span>
        </span>
        <span className="u">{amt(p.units, true)}</span>
      </div>
      <div className="sfm-row" style={{ fontSize: 12, color: FACE.mut, marginTop: 4 }}>
        <span>{[p.sport, game, own ? `${fmtOdds(priceOf(p))} your price` : `${fmtOdds(p.odds)} at tap`].filter(Boolean).join(' \u00b7 ')}</span>
        {st}
      </div>
      <div className="sfm-row" style={{ marginTop: 6 }}>
        <div className="sfm-tags" style={{ marginTop: 0 }}>{tagsFor(p).map((t) => <span key={t} className={`sfm-tag${t.startsWith('Sharp Flow dropped') ? ' warn' : ''}`}>{t}</span>)}{own ? <span className="sfm-tag">Your price</span> : null}</div>
        <span style={{ display: 'flex', gap: 6 }}>
          {onPrice && !editing ? <button type="button" className="sfm-btn sfm-mini" onClick={() => setEditing(true)}>{own ? 'Edit price' : 'Different price?'}</button> : null}
          {onShare ? <button type="button" className="sfm-btn sfm-mini" onClick={onShare}><Share2 size={12} /> Share</button> : null}
          {onRemove && !p.graded && !(Number.isFinite(p.commenceMs) && now >= p.commenceMs)
            ? <button type="button" className="sfm-btn sfm-mini bad" onClick={onRemove} aria-label={`Remove ${p.selection}`}><X size={12} /> Remove</button>
            : null}
        </span>
      </div>
      {editing ? <PriceEdit p={p} onCancel={() => setEditing(false)} onSave={(o) => { setEditing(false); onPrice(p, o); }} /> : null}
    </div>
  );
}

function UnitPicker({ prefs, onPick }) {
  const [custom, setCustom] = useState('');
  return (
    <div className="sfm-unitpick">
      <span className="sfm-sub" style={{ marginTop: 0 }}>How much is one unit for you?</span>
      <div className="sfm-pills" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        {UNIT_CHOICES.map((d) => (
          <button key={d} type="button" className={`sfm-btn sfm-pill${prefs.unitDollars === d ? ' on' : ''}`} onClick={() => onPick(d)}>${d}</button>
        ))}
        <input
          className="sfm-input"
          inputMode="numeric"
          placeholder="Other"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
          onKeyDown={(e) => { if (e.key === 'Enter' && Number(custom) > 0) onPick(Number(custom)); }}
          aria-label="Unit size in dollars"
        />
      </div>
    </div>
  );
}

function Header({ handle, prefs, setPrefs, onSettings, onInbox, unread, children }) {
  const [picking, setPicking] = useState(false);
  const dollars = prefs.display === 'dollars' && prefs.unitDollars > 0;
  const setDisplay = (d) => {
    if (d === 'dollars' && !prefs.unitDollars) { setPicking(true); return; }
    setPicking(false);
    setPrefs({ ...prefs, display: d });
  };
  const pick = (d) => { setPicking(false); setPrefs({ ...prefs, display: 'dollars', unitDollars: d }); };
  return (
    <>
      <div className="sfm-h">
        <div>
          <h1>My Flow</h1>
          <div className="who">
            {handle || ' '}
            {prefs.unitDollars ? <div><button type="button" className="sfm-btn sfm-link" onClick={() => setPicking((x) => !x)}>${prefs.unitDollars} per unit</button></div> : null}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="sfm-toggle" role="tablist" aria-label="Show amounts in">
            <button type="button" role="tab" aria-selected={!dollars} className={`sfm-btn${!dollars ? ' on' : ''}`} onClick={() => setDisplay('units')}>Units</button>
            <button type="button" role="tab" aria-selected={dollars} className={`sfm-btn${dollars ? ' on' : ''}`} onClick={() => setDisplay('dollars')}>$</button>
          </div>
          <InboxBell unread={unread} onOpen={onInbox} />
          <button type="button" className="sfm-btn sfm-gear" aria-label="My Flow settings" onClick={onSettings}><Settings size={16} /></button>
        </div>
      </div>
      {picking ? <UnitPicker prefs={prefs} onPick={pick} /> : null}
      {children}
    </>
  );
}

const lineText = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(Math.round((Number(u) || 0) * 100) / 100)}u`;

/** First visits: three steps, ticked off as they happen, until the first result. */
function Welcome({ step, standing, onGoToPlays }) {
  const steps = [
    { t: 'Tail or fade a play', b: 'Tap the fin on any locked play to tail it at our stake. Hold it to change the stake, or tap the arrow to fade.' },
    { t: 'It settles after the final', b: 'Every position is graded against the game, wins and losses alike, and lands here with a notification.' },
    { t: 'Beat the line', b: standing?.line ? `Finish the week ahead of Sharp Flow's own plays, ${lineText(standing.line.units)} so far this week, to climb Beat the Sharps.` : 'Finish the week ahead of Sharp Flow\u2019s own plays to climb Beat the Sharps.' },
  ];
  return (
    <div className="sfm-welcome">
      <div className="sfm-k" style={{ color: FACE.gold }}>Get started</div>
      <ol>
        {steps.map((x, i) => (
          <li key={x.t} className={i < step ? 'done' : i === step ? 'now' : ''}>
            <span className="n">{i < step ? '\u2713' : i + 1}</span>
            <span className="tx"><b>{x.t}</b><span>{x.b}</span></span>
          </li>
        ))}
      </ol>
      {step === 0 && onGoToPlays ? <button type="button" className="sfm-btn sfm-cta" onClick={onGoToPlays}>See today&apos;s plays</button> : null}
    </div>
  );
}

function Today({ s, now, amt, onGoToPlays, onShareSlip, onSharePos, onPrice, onRemove, welcome }) {
  return (
    <>
      {welcome ? <Welcome step={welcome.step} standing={welcome.standing} onGoToPlays={onGoToPlays} /> : null}
      <div className="sfm-row" style={{ margin: '12px 2px 8px' }}>
        <span className="sfm-k">Open {'\u00b7'} {s.open.length} {'\u00b7'} {amt(s.open.reduce((a, p) => a + p.units, 0), true)}</span>
        {s.open.length ? <button type="button" className="sfm-btn sfm-mini" onClick={onShareSlip}><Share2 size={12} /> Share tonight</button> : null}
      </div>
      {s.open.length ? s.open.map((p) => <Position key={p.id} p={p} now={now} amt={amt} onPrice={onPrice} onShare={() => onSharePos(p)} onRemove={() => onRemove(p)} />) : (
        <div className="sfm-empty">
          Nothing open. Tail or fade a play from the locked page and it shows up here.
          {onGoToPlays ? <div><button type="button" className="sfm-btn" onClick={onGoToPlays}>See today&apos;s plays</button></div> : null}
        </div>
      )}
      {s.recent.length ? (
        <>
          <div className="sfm-k" style={{ margin: '18px 2px 8px' }}>Settled</div>
          {s.recent.map((p) => <Position key={p.id} p={p} now={now} amt={amt} onPrice={onPrice} onShare={() => onSharePos(p)} />)}
        </>
      ) : null}
    </>
  );
}

function Strip({ d, amt }) {
  const max = Math.max(1, ...d.strip.map((x) => Math.abs(x.units || 0)));
  return (
    <div className="sfm-card" style={{ marginTop: 0 }}>
      <div className="sfm-row">
        <span className="sfm-k">Last 14 days</span>
        <span className="sfm-meta">{d.up}-{d.down} days {'\u00b7'} <b className={tone(d.units)}>{amt(d.units)}</b></span>
      </div>
      <div className="sfm-cal">
        {d.strip.map((x) => {
          const op = x.units == null ? 1 : 0.35 + 0.65 * (Math.abs(x.units) / max);
          const bg = x.units == null ? 'rgba(255,255,255,0.06)' : x.units > 0 ? FACE.green : x.units < 0 ? FACE.coral : FACE.mut;
          return <i key={x.date} title={`${shortDate(x.date)}: ${x.units == null ? 'no positions' : amt(x.units)}`} style={{ background: bg, opacity: op }} />;
        })}
      </div>
      <div className="sfm-meta" style={{ marginTop: 8 }}>
        {d.current > 0 ? `${d.current} winning ${d.current === 1 ? 'day' : 'days'} in a row. ` : ''}Longest run: {d.longest} winning {d.longest === 1 ? 'day' : 'days'}.
      </div>
    </div>
  );
}

function WhatIf({ w, amt }) {
  const max = Math.max(1, ...w.rows.map((r) => Math.abs(r.units)));
  return (
    <div className="sfm-card">
      <div className="sfm-k">What if you had&hellip;</div>
      {w.rows.map((r) => (
        <div key={r.id} className="sfm-wf">
          <div className="sfm-row">
            <span style={{ fontWeight: r.actual ? 800 : 500 }}>{r.label}</span>
            <b className={tone(r.units)}>{r.n ? amt(r.units) : '\u2014'}</b>
          </div>
          <div className="bar"><i style={{ width: `${(Math.abs(r.units) / max) * 100}%`, background: r.actual ? (r.units >= 0 ? FACE.green : FACE.coral) : (r.units >= 0 ? FACE.gold : FACE.coral) }} /></div>
        </div>
      ))}
      <div className="sfm-meta" style={{ marginTop: 8 }}>Since your first position on {shortDate(w.since)}. The board&apos;s plays at our stakes; yours at yours.</div>
    </div>
  );
}

function Edge({ s, flowData, amt }) {
  const [lens, setLens] = useState('v13');
  const v = s.vsBoard;
  const maxSharp = Math.max(1, ...s.sharps.flatMap((x) => [Math.abs(x.with.units), Math.abs(x.against.units)]));
  const { strip, w, el } = flowData;
  return (
    <>
      <div className="sfm-pills" style={{ marginBottom: 12 }}>
        <button type="button" className={`sfm-btn sfm-pill${lens === 'v13' ? ' on' : ''}`} onClick={() => setLens('v13')}>vs v13</button>
        <button type="button" className={`sfm-btn sfm-pill${lens === 'sharps' ? ' on' : ''}`} onClick={() => setLens('sharps')}>vs Sharps</button>
      </div>
      {lens === 'v13' ? (
        <>
          <Strip d={strip} amt={amt} />
          {el ? (
            <div className="sfm-ins">
              {el.edge ? <>Your edge is <b>{el.edge.label}</b>: <b className="w">{el.edge.record}, {amt(el.edge.units)}</b>. </> : null}
              {el.leak ? <>Your leak is <b>{el.leak.label}</b>: <b className="l">{el.leak.record}, {amt(el.leak.units)}</b>.</> : null}
              <div className="sfm-meta" style={{ marginTop: 6 }}>Based on {el.n} graded positions</div>
            </div>
          ) : (
            <div className="sfm-card">
              {s.me.n < INSIGHT_MIN ? (
                <>
                  <div className="sfm-sub" style={{ marginTop: 0 }}>{s.me.n} of {INSIGHT_MIN} graded to unlock your edge</div>
                  <div className="sfm-prog"><i style={{ width: `${(s.me.n / INSIGHT_MIN) * 100}%` }} /></div>
                </>
              ) : (
                <div className="sfm-sub" style={{ marginTop: 0 }}>No edge or leak yet. One shows once a single sport, market and stance has 5 graded positions.</div>
              )}
            </div>
          )}
          <div className="sfm-quad" style={{ marginTop: 12 }}>
            <div className="sfm-q"><div className="sfm-meta"><Stance s="tail" /> v13 plays</div><div className={`n ${tone(v.tail.units)}`}>{amt(v.tail.units)}</div><div className="sfm-meta">{v.tail.n ? `${v.tail.record}${v.tail.roi != null ? ` \u00b7 ROI ${v.tail.roi}%` : ''}` : 'None yet'}</div></div>
            <div className="sfm-q"><div className="sfm-meta"><Stance s="fade" /> v13 plays</div><div className={`n ${tone(v.fade.units)}`}>{amt(v.fade.units)}</div><div className="sfm-meta">{v.fade.n ? `${v.fade.record}${v.fade.roi != null ? ` \u00b7 ROI ${v.fade.roi}%` : ''}` : 'None yet'}</div></div>
            <div className="sfm-q gold" style={{ gridColumn: '1 / -1' }}>
              <div className="sfm-meta">v13 plays you skipped</div>
              <div className="n g">{amt(v.skipped.units)}</div>
              <div className="sfm-meta">{v.skipped.plays} {v.skipped.plays === 1 ? 'play' : 'plays'}{v.skipped.n ? ` \u00b7 ${v.skipped.record}` : ''} since your first position, at our stakes</div>
            </div>
          </div>
          {w ? <WhatIf w={w} amt={amt} /> : null}
          {s.levelSplits.length ? (
            <div className="sfm-card">
              <div className="sfm-k">Your tails by strength</div>
              {s.levelSplits.map((x) => (
                <div key={x.name} className="sfm-row" style={{ fontSize: 13, marginTop: 8 }}>
                  <span>{x.name}</span><span>{x.t.record} <b className={tone(x.t.units)}>{amt(x.t.units)}</b></span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : (
        s.sharps.length ? (
          <div className="sfm-card" style={{ marginTop: 0 }}>
            <div className="sfm-row"><span className="sfm-k">You and the sharps</span><span className="sfm-meta">against {'\u25C2'} {'\u25B8'} with</span></div>
            {s.sharps.map((x) => (
              <div key={x.short}>
                <div className="sfm-div">
                  <span className="sfm-name"><b>{sharpName(x.short)}</b><span className="sfm-meta">{'\u2026'}{x.short}</span></span>
                  <div className="sfm-half"><i style={{ right: 0, width: `${(Math.abs(x.against.units) / maxSharp) * 100}%`, background: x.against.units >= 0 ? FADE : FACE.coral }} /></div>
                  <div className="sfm-half"><i style={{ left: 0, width: `${(Math.abs(x.with.units) / maxSharp) * 100}%`, background: x.with.units >= 0 ? FACE.green : FACE.coral }} /></div>
                </div>
                <div className="sfm-divn">
                  <span>{x.against.n ? `${x.against.record} \u00b7 ${amt(x.against.units)}` : '\u2014'}</span>
                  <span>{x.with.n ? `${x.with.record} \u00b7 ${amt(x.with.units)}` : '\u2014'}</span>
                </div>
              </div>
            ))}
            {s.insights.filter((i) => i.text.startsWith('Stop')).map((i) => <div key={i.text} className="sfm-ins bad">{i.text}</div>)}
          </div>
        ) : <div className="sfm-empty">Sharps show up here once your tails and fades on their games are graded.</div>
      )}
    </>
  );
}

export default function MyFlowPage({ member = true, onGoToPlays = null, now: nowProp = null }) {
  useMyFlowStyles();
  const flow = useMyFlow();
  const wide = useWide();
  const [period, setPeriod] = useState('month');
  const [tab, setTab] = useState('today');
  const [settings, setSettings] = useState(false);
  const [inbox, setInbox] = useState(false);
  const [inboxSeen, setInboxSeen] = useState(0);
  const now = nowProp ?? Date.now();
  const loadedOnce = flow?.loaded;
  useEffect(() => { track('my_flow_open'); }, []);
  useEffect(() => {
    if (loadedOnce) flow.markSeen();
    // Mark results seen once per visit to the tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedOnce]);
  const today = etDate(now);
  const prefs = flow?.prefs || DEFAULT_PREFS;
  const setPrefs = flow?.setPrefs || (() => {});

  const data = useMemo(() => {
    if (!flow) return null;
    const args = { positions: flow.positions, pnlPicks: flow.pnlPicks, lockedPicks: flow.lockedPicks };
    const s = summarizeFlow({ ...args, period, today });
    const pnlIndex = indexPnl(flow.pnlPicks);
    s.recent = flow.positions
      .map((p) => gradePosition(p, { lockedPicks: flow.lockedPicks, pnlIndex }))
      .filter((p) => p.graded)
      .sort((a, b) => (b.commenceMs || 0) - (a.commenceMs || 0))
      .slice(0, 10);
    const since = periodStart(period, today);
    return {
      s,
      graded: gradedPositions(args),
      week: period === 'week' ? s : summarizeFlow({ ...args, period: 'week', today }),
      strip: dayStrip({ ...args, today }),
      w: whatIf({ ...args, since, today }),
      el: edgeAndLeak({ ...args, since }),
    };
  }, [flow, period, today]);

  if (!flow) return null;
  if (!member) {
    return <div className="sfm sfm-page"><div className="sfm-empty">My Flow is for members. Tail and fade any play and see how you do against the board.</div></div>;
  }

  const amt = (u, plain = false) => {
    const t = fmtAmount(u, prefs);
    return plain ? t.replace(/^\+/, '') : t;
  };
  const share = async (draw, args, filename, msg, contentType) => {
    const canvas = document.createElement('canvas');
    draw(canvas, { handle: flow.handle, amount: amt, ...args });
    const r = await shareCanvas(canvas, { filename, text: `${msg} ${refLink(flow.handle)}` });
    track('share', {
      method: r === 'shared' ? 'native' : r === 'downloaded' ? 'download' : (r || 'native'),
      content_type: contentType,
    });
    if (r === 'downloaded') flow.showToast('Image saved. Post it anywhere.');
  };
  const { s } = data;
  const onShareWeek = () => share(drawWeek, { label: period, me: s.me, board: s.board }, 'my-flow.png', `My ${period === 'season' ? 'season' : period} on Sharp Flow.`, 'my_flow_week');
  const onShareSlip = () => share(drawSlip, { dateLabel: shortDate(today), positions: s.open }, 'my-flow-tonight.png', 'Tonight on Sharp Flow.', 'my_flow_slip');
  const onSharePos = (p) => flow.share(p.id);

  const onPrice = (p, odds) => flow.updatePosition(p.id, { myOdds: odds == null ? null : odds });
  const todayView = (
    <Today
      s={s} now={now} amt={amt} onPrice={onPrice}
      onGoToPlays={onGoToPlays} onShareSlip={onShareSlip} onSharePos={onSharePos} onRemove={(p) => flow.removePosition(p)}
      welcome={data.graded.length ? null : { step: flow.positions.length ? 1 : 0, standing: flow.standing }}
    />
  );
  const edgeView = <Edge s={s} flowData={data} amt={amt} />;
  const tabs = wide ? TABS.filter((t) => t.id !== 'edge') : TABS;
  const active = wide && tab === 'edge' ? 'today' : tab;
  const openContest = () => {
    setTab('beat');
    requestAnimationFrame(() => document.querySelector('[data-testid="my-flow"] .sfm-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className={`sfm sfm-page${wide ? ' wide' : ''}`} data-testid="my-flow">
      <Header
        handle={flow.handle} prefs={prefs} setPrefs={setPrefs} onSettings={() => setSettings(true)}
        unread={flow.inboxUnread} onInbox={() => { setInboxSeen(prefs.inboxSeenAt || 0); setInbox(true); flow.markInboxSeen(); track('my_flow_inbox', { unread: flow.inboxUnread }); }}
      >
        <FlowHero
          s={s} word={PERIODS.find((x) => x.id === period).word} period={period} periods={PERIODS} setPeriod={setPeriod}
          graded={data.graded} pnlPicks={flow.pnlPicks} since={periodStart(period, today)} today={today} amt={amt}
          standing={flow.standing} achievements={flow.achievements} onShareWeek={onShareWeek} onOpenContest={openContest}
        />
      </Header>
      {settings ? <MyFlowSettings onClose={() => setSettings(false)} /> : null}
      {inbox ? (
        <Inbox
          items={flow.inbox} seenAt={inboxSeen} amt={amt}
          onClose={() => setInbox(false)}
          onShare={(id) => { setInbox(false); flow.share(id); }}
        />
      ) : null}
      {active !== 'beat' ? <ContestBanner standing={flow.standing} onOpen={openContest} /> : null}
      <div className="sfm-tabs" role="tablist">
        {tabs.map((t) => {
          const on = active === t.id;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} className={`sfm-btn${on ? ' on' : ''}`} onClick={() => setTab(t.id)}>
              {wide && t.id === 'today' ? 'Today and Edge' : t.label}
            </button>
          );
        })}
      </div>
      {!flow.loaded ? (
        <div className="sfm-skel" aria-label="Loading your positions"><i /><i /><i /></div>
      ) : active === 'analytics' ? (
        <MyFlowAnalytics graded={data.graded} pnlPicks={flow.pnlPicks} today={today} amt={amt} />
      ) : active === 'beat' ? (
        <BeatTheSharps graded={data.graded} pnlPicks={flow.pnlPicks} today={today} thisWeek={data.week} amt={amt} standing={flow.standing} onShareAchievement={flow.shareAchievement} />
      ) : wide ? (
        <div className="sfm-cols"><div>{todayView}</div><div>{edgeView}</div></div>
      ) : active === 'today' ? todayView : edgeView}
    </div>
  );
}
