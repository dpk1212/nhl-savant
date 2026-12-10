/**
 * Beat the Sharps, the weekly contest: the clock, the podium, every
 * member's week against Sharp Flow's (the line), and the standings with
 * the line drawn through them. Last week and the season table too.
 * Units as staked, handles only.
 */
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Crown, Flame } from 'lucide-react';
import { countdownParts, monogram, QUALIFY, SEASON_MIN, SORTS, sortRows, winPct } from '../../lib/myFlowBoard.js';
import { useNow } from './useTicker.js';

const sign = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(Math.round((Number(u) || 0) * 100) / 100)}u`;
const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');

export function Avatar({ handle, size = 32, ring = null }) {
  const m = monogram(handle);
  return (
    <span
      className="sfm-av"
      style={{
        width: size, height: size, fontSize: size * 0.38,
        background: `linear-gradient(135deg, hsl(${m.hue} 55% 42%), hsl(${(m.hue + 40) % 360} 60% 26%))`,
        boxShadow: ring ? `0 0 0 2px #0A0E27, 0 0 0 4px ${ring}` : undefined,
      }}
      aria-hidden
    >
      {m.letters}
    </span>
  );
}

function Clock({ endsAt }) {
  const now = useNow(1000);
  const { d, h, m, s } = countdownParts(endsAt - now);
  const p = (n) => String(n).padStart(2, '0');
  return (
    <div className="sfm-clock" role="timer" aria-label={`Ends in ${d} days ${h} hours ${m} minutes`}>
      {[[d, 'days'], [p(h), 'hrs'], [p(m), 'min'], [p(s), 'sec']].map(([v, l]) => (
        <span key={l}><b>{v}</b><small>{l}</small></span>
      ))}
    </div>
  );
}

const MEDAL = ['#F5B82E', '#D5D9E8', '#D9A06A'];

function Podium({ rows }) {
  const top = rows.filter((r) => r.rank).slice(0, 3);
  if (!top.length) return null;
  const order = [top[1], top[0], top[2]];
  return (
    <div className="sfm-podium">
      {order.map((r, i) => {
        if (!r) return <div key={i} className="col empty" />;
        const place = r.rank;
        return (
          <div key={r.h} className={`col p${place}${r.me ? ' me' : ''}`}>
            {place === 1 ? <Crown size={20} className="crown" /> : null}
            <Avatar handle={r.h} size={place === 1 ? 60 : 48} ring={MEDAL[place - 1]} />
            <b className="h">{r.me ? 'You' : r.h}</b>
            <span className={`u ${tone(r.u)}`}>{sign(r.u)}</span>
            <span className="sfm-meta">{r.rec}</span>
            <div className="plinth" style={{ '--c': MEDAL[place - 1] }}><span>{place}</span></div>
          </div>
        );
      })}
    </div>
  );
}

/** Each member's week as a bar from zero, with Sharp Flow's week as a gold rule. */
function LineChart({ rows, line }) {
  const list = rows.filter((r) => r.rank).slice(0, 10);
  const me = rows.find((r) => r.me && r.rank && r.rank > 10);
  if (me) list.push(me);
  if (!list.length) return null;
  const vals = [0, line.units, ...list.map((r) => r.u)];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pad = (hi - lo || 1) * 0.08;
  const x = (v) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  const zero = x(0);
  return (
    <div className="sfm-lc">
      <div className="sfm-lc-in">
      <div className="sfm-lc-line" style={{ left: `${x(line.units)}%` }}><span>Sharp Flow {sign(line.units)}</span></div>
      {list.map((r) => {
        const a = Math.min(zero, x(r.u));
        const w = Math.max(0.8, Math.abs(x(r.u) - zero));
        const above = r.u > line.units;
        return (
          <div key={r.h} className={`sfm-lc-row${r.me ? ' me' : ''}`}>
            <span className="lab"><span className="rk">{r.rank}</span>{r.me ? 'You' : r.h}</span>
            <span className="track">
              <i className="zero" style={{ left: `${zero}%` }} />
              <i className={`bar${above ? ' above' : ''}${r.u < 0 ? ' neg' : ''}`} style={{ left: `${a}%`, width: `${w}%` }} />
            </span>
            <b className={tone(r.u)}>{sign(r.u)}</b>
          </div>
        );
      })}
      </div>
    </div>
  );
}

function metric(r, by) {
  if (by === 'roi') return Number.isFinite(r.roi) ? `${r.roi > 0 ? '+' : ''}${r.roi}%` : '\u2014';
  if (by === 'win') { const p = winPct(r.rec); return p == null ? '\u2014' : `${p}%`; }
  if (by === 'st') return `${r.st || 0}d`;
  return sign(r.u);
}

function Row({ r, by = 'u' }) {
  return (
    <div className={`sfm-st-row${r.me ? ' me' : ''}${r.rank ? '' : ' prov'}${r.rank && r.rank <= 3 ? ` top${r.rank}` : ''}`}>
      <span className="rk">{r.rank || '\u2013'}</span>
      <span className="mv">
        {r.mv > 0 ? <span className="w"><ArrowUp size={11} />{r.mv}</span> : r.mv < 0 ? <span className="l"><ArrowDown size={11} />{-r.mv}</span> : null}
      </span>
      <Avatar handle={r.h} size={28} />
      <span className="who">
        <b>{r.h}</b>
        {r.me ? <span className="you">You</span> : null}
        {r.st >= 3 ? <span className="hot"><Flame size={11} />{r.st}</span> : null}
      </span>
      <span className="rec">{r.rec}</span>
      <b className={`u ${by === 'u' ? tone(r.u) : ''}`}>{metric(r, by)}</b>
    </div>
  );
}

function Standings({ rows: base, lineAt, line: baseLine, limit }) {
  const [all, setAll] = useState(false);
  const [by, setBy] = useState('u');
  const rows = useMemo(() => sortRows(base, by), [base, by]);
  const line = by === 'u' ? baseLine : null;
  const ranked = rows.filter((r) => r.rank);
  const prov = rows.filter((r) => !r.rank);
  const cap = all ? ranked.length : limit;
  const shown = ranked.slice(0, cap);
  const me = ranked.find((r) => r.me);
  const pinned = me && me.rank > cap ? me : null;
  const out = [];
  shown.forEach((r, i) => {
    if (line && i === lineAt) out.push(<LineRow key="line" line={line} />);
    out.push(<Row key={r.h} r={r} by={by} />);
  });
  if (line && lineAt === shown.length && shown.length === ranked.length) out.push(<LineRow key="line" line={line} />);
  return (
    <div className="sfm-st">
      <div className="sfm-pills sfm-st-sort" role="tablist" aria-label="Sort standings">
        {SORTS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={by === x.id} className={`sfm-btn sfm-pill${by === x.id ? ' on' : ''}`} onClick={() => setBy(x.id)}>{x.label}</button>
        ))}
      </div>
      <div className="sfm-st-h"><span>#</span><span /><span /><span>Member</span><span>Record</span><span>{SORTS.find((x) => x.id === by).label}</span></div>
      {out}
      {pinned ? <><div className="sfm-st-gap">{'\u22ef'}</div><Row r={pinned} by={by} /></> : null}
      {ranked.length > limit ? <button type="button" className="sfm-btn sfm-more2" onClick={() => setAll((x) => !x)}>{all ? 'Show top' : `Show all ${ranked.length}`}</button> : null}
      {prov.length ? (
        <>
          <div className="sfm-k" style={{ margin: '14px 2px 4px' }}>Not ranked yet {'\u00b7'} {QUALIFY} graded to rank</div>
          {prov.slice(0, all ? prov.length : 5).map((r) => <Row key={r.h} r={r} by={by} />)}
        </>
      ) : null}
    </div>
  );
}

function LineRow({ line }) {
  return (
    <div className="sfm-st-line" role="separator">
      <span>The line {'\u00b7'} Sharp Flow {sign(line.units)} {line.record ? `(${line.record})` : ''}</span>
    </div>
  );
}

export default function Contest({ standing }) {
  const [view, setView] = useState('week');
  const board = standing?.board || null;
  const isMe = useMemo(() => {
    const h = standing?.me?.h;
    const k = standing?.key;
    return (r) => r.h === h || (!!k && r.k === k);
  }, [standing]);
  const season = useMemo(() => (board?.season || []).map((r) => ({ ...r, me: isMe(r) })), [board, isMe]);
  const lastTop = useMemo(() => (board?.lastWeek?.top || []).map((r) => ({ ...r, me: isMe(r) })), [board, isMe]);
  if (!standing) return null;
  const { week, line, rows, lineAt, rank, of, beating, entrants, me, toQualify } = standing;
  const beatingPct = of ? Math.round((beating / of) * 100) : 0;
  return (
    <section className="sfm-contest">
      <div className="sfm-ct-head">
        <div className="sfm-ct-glow" aria-hidden />
        <div className="sfm-ct-k">Beat the Sharps {'\u00b7'} Week {week.number}</div>
        <h2>Finish the week ahead of <span className="g">Sharp Flow</span>.</h2>
        <p className="sfm-sub">Every member against the line: our own plays at full stakes, graded the same way as yours.</p>
        <Clock endsAt={week.endsAt} />
        <div className="sfm-ct-stats">
          <div><span className="sfm-k">The line</span><b className="g">{sign(line.units)}</b><span className="sfm-meta">Sharp Flow {line.record || ''}</span></div>
          <div><span className="sfm-k">Your rank</span><b>{rank ? `#${rank}` : '\u2014'}</b><span className="sfm-meta">{rank ? `of ${of}` : me ? `${toQualify} more to rank` : `${QUALIFY} graded to rank`}</span></div>
          <div><span className="sfm-k">Beating it</span><b>{beating}</b><span className="sfm-meta">{of ? `${beatingPct}% of ranked` : 'No ranks yet'}</span></div>
          <div><span className="sfm-k">Entrants</span><b>{entrants}</b><span className="sfm-meta">this week</span></div>
        </div>
      </div>

      <div className="sfm-pills sfm-ct-tabs" role="tablist">
        {[['week', 'This week'], ['last', 'Last week'], ['season', 'Season']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={`sfm-btn sfm-pill${view === id ? ' on' : ''}`} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>

      {view === 'week' ? (
        <>
          {standing.live ? <div className="sfm-ct-note">Standings publish every hour. For now it&apos;s you against the line.</div> : null}
          <Podium rows={rows} />
          <div className="sfm-card">
            <div className="sfm-row"><span className="sfm-k">Against the line</span><span className="sfm-meta">top 10{rows.some((r) => r.me && r.rank > 10) ? ' and you' : ''}</span></div>
            <LineChart rows={rows} line={line} />
            {!rows.some((r) => r.rank) ? <div className="sfm-empty" style={{ padding: '14px 6px 4px' }}>No ranks yet this week. {QUALIFY} graded tails or fades gets you one.</div> : null}
          </div>
          {rows.length ? <div className="sfm-card"><Standings rows={rows} lineAt={lineAt} line={line} limit={25} /></div> : null}
        </>
      ) : view === 'last' ? (
        board?.lastWeek ? (
          <>
            <Podium rows={lastTop} />
            <div className="sfm-card">
              <div className="sfm-k">{board.lastWeek.label}</div>
              <div className="sfm-sub">
                {board.lastWeek.beating} of {board.lastWeek.entrants} beat the line. Sharp Flow went {sign(board.lastWeek.line.units)} ({board.lastWeek.line.record}).
              </div>
            </div>
          </>
        ) : <div className="sfm-empty">Last week&apos;s finish shows up once standings publish.</div>
      ) : (
        season.length ? (
          <>
            <Podium rows={season} />
            <div className="sfm-card"><Standings rows={season} lineAt={null} line={null} limit={25} /></div>
          </>
        ) : <div className="sfm-empty">The season table needs {SEASON_MIN} graded positions to enter.</div>
      )}
      <p className="sfm-ct-rules">Free for members. Units as staked, graded after every final. Weeks run Monday to Sunday ET; a rank needs {QUALIFY} graded positions. Hide yourself from the board in settings.</p>
    </section>
  );
}
