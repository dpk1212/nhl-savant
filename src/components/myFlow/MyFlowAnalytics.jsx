/**
 * My Flow analytics: every graded position, filtered and cut every way.
 * Summary, running profit against the board, weekly bars, breakdowns,
 * and a searchable ledger with CSV export.
 */
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import {
  ALL, applyFilters, breakdown, DIMENSIONS, EMPTY_FILTERS, filterOptions, ledgerCsv, profitCurve, summary, weekly,
} from '../../lib/myFlowAnalytics.js';
import { fmtOdds } from './myFlowCtx.js';

const MARKET = { ml: 'Moneyline', spread: 'Spread', total: 'Total' };
const PAGE = 25;
const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');
const axis = (amt) => (v) => amt(v).replace('+', '').replace(/\.0(u)$/, '$1');
const md = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function Select({ label, value, onChange, options }) {
  return (
    <label className="sfm-sel">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function Tile({ k, v, sub, cls }) {
  return (
    <div className="sfm-tile">
      <span className="sfm-k">{k}</span>
      <b className={cls}>{v}</b>
      {sub ? <span className="sfm-meta">{sub}</span> : null}
    </div>
  );
}

function ChartTip({ active, payload, label, amt, labels }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="sfm-tip">
      <div className="sfm-meta">{labels(label)}</div>
      {payload.map((p) => <div key={p.dataKey} style={{ color: p.color }}>{p.name}: <b>{amt(p.value)}</b></div>)}
    </div>
  );
}

export default function MyFlowAnalytics({ graded, pnlPicks, today, amt }) {
  const [f, setF] = useState(EMPTY_FILTERS);
  const [dim, setDim] = useState('sport');
  const [sortBy, setSortBy] = useState('units');
  const [q, setQ] = useState('');
  const [order, setOrder] = useState('new');
  const [shown, setShown] = useState(PAGE);
  const set = (k) => (v) => { setF((x) => ({ ...x, [k]: v })); setShown(PAGE); };

  const opts = useMemo(() => filterOptions(graded), [graded]);
  const list = useMemo(() => applyFilters(graded, f, today), [graded, f, today]);
  const s = useMemo(() => summary(list), [list]);
  const curve = useMemo(() => profitCurve(list, pnlPicks, today), [list, pnlPicks, today]);
  const weeks = useMemo(() => weekly(list, pnlPicks, today), [list, pnlPicks, today]);
  const rows = useMemo(() => {
    const r = breakdown(list, dim);
    if (sortBy === 'units') return [...r].sort((a, b) => b.units - a.units);
    if (sortBy === 'roi') return [...r].sort((a, b) => (b.roi ?? -999) - (a.roi ?? -999));
    if (sortBy === 'n') return [...r].sort((a, b) => b.n - a.n);
    return r;
  }, [list, dim, sortBy]);
  const ledger = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const l = list.filter((p) => !needle || `${p.selection} ${p.away} ${p.home} ${p.sport} ${p.book}`.toLowerCase().includes(needle));
    const cmp = {
      new: (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0),
      old: (a, b) => (a.date > b.date ? 1 : a.date < b.date ? -1 : 0),
      best: (a, b) => b.profit - a.profit,
      worst: (a, b) => a.profit - b.profit,
    }[order];
    return [...l].sort(cmp);
  }, [list, q, order]);

  const filtered = JSON.stringify(f) !== JSON.stringify(EMPTY_FILTERS);
  const maxRow = Math.max(1, ...rows.map((r) => Math.abs(r.units)));
  const download = () => {
    const blob = new Blob([ledgerCsv(ledger)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `my-flow-${today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  if (!graded.length) {
    return <div className="sfm-empty">Your analytics fill in as your tails and fades are graded.</div>;
  }

  return (
    <div className="sfm-an">
      <div className="sfm-filters">
        <Select label="Period" value={f.period} onChange={set('period')} options={[['week', 'This week'], ['month', 'This month'], ['season', 'Since June 1'], ['all', 'All time']]} />
        <Select label="Sport" value={f.sport} onChange={set('sport')} options={[[ALL, 'All sports'], ...opts.sports.map((x) => [x, x])]} />
        <Select label="Market" value={f.market} onChange={set('market')} options={[[ALL, 'All markets'], ...opts.markets.map((x) => [x, MARKET[x] || x])]} />
        <Select label="Tail or fade" value={f.stance} onChange={set('stance')} options={[[ALL, 'Both'], ['tail', 'Tails'], ['fade', 'Fades']]} />
        <Select label="Strength" value={f.level} onChange={set('level')} options={[[ALL, 'Any strength'], ...opts.levels.map((x) => [x, x])]} />
        <Select label="Timing" value={f.phase} onChange={set('phase')} options={[[ALL, 'Any time'], ['pre_lock', 'Before our lock'], ['post_lock', 'After our lock']]} />
        {filtered ? <button type="button" className="sfm-btn sfm-mini" onClick={() => setF(EMPTY_FILTERS)}>Reset</button> : null}
      </div>

      {!list.length ? <div className="sfm-empty">No graded positions match these filters.</div> : (
        <>
          <div className="sfm-tiles">
            <Tile k="Profit" v={amt(s.units)} cls={tone(s.units)} sub={`${s.n} graded`} />
            <Tile k="Record" v={s.record} sub={s.winPct != null ? `${s.winPct}% wins` : null} />
            <Tile k="ROI" v={s.roi != null ? `${s.roi}%` : '\u2014'} cls={tone(s.roi || 0)} sub={`on ${amt(s.risked, true)} risked`} />
            <Tile k="Average price" v={s.avgOdds != null ? fmtOdds(s.avgOdds) : '\u2014'} sub={s.avgUnits != null ? `${amt(s.avgUnits, true)} average stake` : null} />
            <Tile k="Best win" v={s.best ? amt(s.best.profit) : '\u2014'} cls="w" sub={s.best ? `${s.best.selection}, ${md(s.best.date)}` : null} />
            <Tile k="Worst loss" v={s.worst ? amt(s.worst.profit) : '\u2014'} cls="l" sub={s.worst ? `${s.worst.selection}, ${md(s.worst.date)}` : null} />
          </div>

          <div className="sfm-card">
            <div className="sfm-row"><span className="sfm-k">Running profit</span><span className="sfm-meta"><i className="sfm-key me" /> You <i className="sfm-key bd" /> Sharp Flow</span></div>
            <div style={{ height: 220, marginTop: 8 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 6, right: 6, bottom: 0, left: 4 }}>
                  <CartesianGrid stroke="rgba(180,186,212,0.08)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={md} tick={{ fill: FACE.mut, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={28} />
                  <YAxis tick={{ fill: FACE.mut, fontSize: 11 }} axisLine={false} tickLine={false} width={48} tickFormatter={axis(amt)} />
                  <ReferenceLine y={0} stroke="rgba(180,186,212,0.25)" />
                  <Tooltip content={<ChartTip amt={amt} labels={md} />} />
                  <Line type="monotone" dataKey="board" name="Sharp Flow" stroke={FACE.gold} strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  <Line type="monotone" dataKey="me" name="You" stroke={FACE.green} strokeWidth={2.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="sfm-meta">Sharp Flow at our stakes on the same days, from your first position in this view.</div>
          </div>

          {weeks.length > 1 ? (
            <div className="sfm-card">
              <div className="sfm-row"><span className="sfm-k">By week</span><span className="sfm-meta">Weeks start Monday</span></div>
              <div style={{ height: 180, marginTop: 8 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeks} margin={{ top: 6, right: 6, bottom: 0, left: 4 }} barGap={2}>
                    <CartesianGrid stroke="rgba(180,186,212,0.08)" vertical={false} />
                    <XAxis dataKey="week" tickFormatter={md} tick={{ fill: FACE.mut, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: FACE.mut, fontSize: 11 }} axisLine={false} tickLine={false} width={48} tickFormatter={axis(amt)} />
                    <ReferenceLine y={0} stroke="rgba(180,186,212,0.25)" />
                    <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={<ChartTip amt={amt} labels={(d) => `Week of ${md(d)}`} />} />
                    <Bar dataKey="me" name="You" fill={FACE.green} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="board" name="Sharp Flow" fill={FACE.gold} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          <div className="sfm-card">
            <div className="sfm-row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="sfm-k">Breakdown</span>
              <Select label="Sort" value={sortBy} onChange={setSortBy} options={[['units', 'Profit'], ['roi', 'ROI'], ['n', 'Bets'], ['natural', 'Natural order']]} />
            </div>
            <div className="sfm-pills sfm-scrollx" style={{ marginTop: 10 }}>
              {Object.entries(DIMENSIONS).map(([id, d]) => (
                <button key={id} type="button" className={`sfm-btn sfm-pill${dim === id ? ' on' : ''}`} onClick={() => setDim(id)}>{d.label}</button>
              ))}
            </div>
            <div className="sfm-brk">
              <div className="sfm-brk-h"><span>{DIMENSIONS[dim].label}</span><span>Bets</span><span>Record</span><span>Win %</span><span>ROI</span><span>Profit</span></div>
              {rows.map((r) => (
                <div key={r.label} className="sfm-brk-r">
                  <span className="lab">{r.label}</span>
                  <span>{r.n}</span>
                  <span>{r.record}</span>
                  <span>{r.winPct != null ? `${r.winPct}%` : '\u2014'}</span>
                  <span className={tone(r.roi || 0)}>{r.roi != null ? `${r.roi}%` : '\u2014'}</span>
                  <span className={tone(r.units)}><b>{amt(r.units)}</b></span>
                  <i className="bar"><i style={{ width: `${(Math.abs(r.units) / maxRow) * 100}%`, background: r.units >= 0 ? FACE.green : FACE.coral }} /></i>
                </div>
              ))}
            </div>
          </div>

          <div className="sfm-card">
            <div className="sfm-row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="sfm-k">Every position {'\u00b7'} {ledger.length}</span>
              <button type="button" className="sfm-btn sfm-mini" onClick={download}><Download size={12} /> CSV</button>
            </div>
            <div className="sfm-row" style={{ gap: 8, marginTop: 10 }}>
              <input className="sfm-input wide" placeholder="Search team, sport or book" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} aria-label="Search positions" />
              <Select label="Order" value={order} onChange={setOrder} options={[['new', 'Newest'], ['old', 'Oldest'], ['best', 'Best'], ['worst', 'Worst']]} />
            </div>
            <div className="sfm-ledger">
              {ledger.slice(0, shown).map((p) => (
                <div key={p.id} className="sfm-led">
                  <span className="d">{md(p.date)}</span>
                  <span className="sel">
                    <b>{p.selection}</b>
                    <span className="sfm-meta">{p.stance === 'fade' ? 'Fade' : 'Tail'} {'\u00b7'} {p.sport} {'\u00b7'} {fmtOdds(p.odds)} {'\u00b7'} {amt(p.units, true)}</span>
                  </span>
                  <span className={`r ${p.outcome === 'WIN' ? 'w' : p.outcome === 'LOSS' ? 'l' : ''}`}>{p.outcome === 'PUSH' ? 'Push' : amt(p.profit)}</span>
                </div>
              ))}
            </div>
            {ledger.length > shown ? <button type="button" className="sfm-btn sfm-more2" onClick={() => setShown((x) => x + PAGE)}>Show {Math.min(PAGE, ledger.length - shown)} more</button> : null}
          </div>
        </>
      )}
    </div>
  );
}
