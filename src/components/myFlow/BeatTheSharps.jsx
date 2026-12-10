/**
 * Beat the Sharps: the member against the board week by week, their
 * rivals among the proven sharps, head-to-head with each, and tiered
 * achievements. The public leaderboard and weekly contest come later.
 */
import { useMemo, useState } from 'react';
import { FinMark } from '../brand/Brand';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { boardWeeks, headToHead } from '../../lib/myFlowAnalytics.js';
import { achievements } from '../../lib/myFlowAchievements.js';
import { sharpName } from '../../lib/sharpNames.js';

const TIER = { bronze: '#C9935A', silver: '#C9CDE0', gold: FACE.gold };
const tone = (u) => (u > 0.05 ? 'w' : u < -0.05 ? 'l' : '');
const md = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function Medal({ a }) {
  const ring = a.tierName ? TIER[a.tierName] : 'rgba(180,186,212,0.22)';
  return (
    <span className="sfm-medal" style={{ borderColor: ring, opacity: a.tier ? 1 : 0.55 }} aria-hidden>
      <FinMark width={18} color={a.tier ? FACE.gold : FACE.mut} />
    </span>
  );
}

function Rival({ kind, r, line, cls }) {
  return (
    <div className="sfm-rival">
      <span className="sfm-k">{kind}</span>
      {r ? (
        <>
          <b>{sharpName(r.short)}</b>
          <span className="sfm-meta">{'\u2026'}{r.short}</span>
          <span className={`sfm-sub ${cls || ''}`} style={{ marginTop: 2 }}>{line(r)}</span>
        </>
      ) : <span className="sfm-meta">Not yet</span>}
    </div>
  );
}

export default function BeatTheSharps({ graded, pnlPicks, today, thisWeek, amt }) {
  const [showAll, setShowAll] = useState(false);
  const h2h = useMemo(() => headToHead(graded), [graded]);
  const weeks = useMemo(() => boardWeeks(graded, pnlPicks, today), [graded, pnlPicks, today]);
  const ach = useMemo(() => achievements(graded, pnlPicks, today), [graded, pnlPicks, today]);
  const earned = ach.filter((a) => a.tier > 0).length;
  const gap = thisWeek.board.units - thisWeek.me.units;
  const rows = showAll ? h2h.rows : h2h.rows.slice(0, 6);

  return (
    <div className="sfm-bts">
      <div className="sfm-card" style={{ marginTop: 0 }}>
        <div className="sfm-row"><span className="sfm-k">This week</span><span className="sfm-meta">Ends Sunday 11:59 PM ET</span></div>
        <div className="sfm-row" style={{ marginTop: 8, alignItems: 'flex-end' }}>
          <div>
            <div className={`sfm-big ${tone(thisWeek.me.units)}`} style={{ fontSize: 34 }}>{amt(thisWeek.me.units)}</div>
            <div className="sfm-sub">{thisWeek.me.n ? `${thisWeek.me.record} this week` : 'No graded positions yet this week'}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="sfm-meta">Sharp Flow</div>
            <div className="g" style={{ fontWeight: 800, fontSize: 20 }}>{amt(thisWeek.board.units)}</div>
          </div>
        </div>
        <div className="sfm-sub" style={{ marginTop: 10 }}>
          {thisWeek.me.n === 0 ? 'Tail or fade a play to get on the board this week.'
            : gap > 0 ? <><b>{amt(gap).replace('+', '')}</b> to beat the sharps this week.</>
              : <>You&apos;re beating the sharps by <b>{amt(-gap).replace('+', '')}</b> this week.</>}
        </div>
        {weeks.played ? (
          <>
            <div className="sfm-weeks">
              {weeks.rows.slice(-12).map((w) => (
                <i key={w.week} className={w.beat ? 'on' : ''} title={`Week of ${md(w.week)}: you ${amt(w.me)}, Sharp Flow ${amt(w.board)}`} />
              ))}
            </div>
            <div className="sfm-meta" style={{ marginTop: 6 }}>Beat the board {weeks.beaten} of {weeks.played} weeks (weeks with 5 or more graded)</div>
          </>
        ) : null}
      </div>

      {h2h.nemesis && h2h.ally && h2h.nemesis.short === h2h.ally.short ? (
        <div className="sfm-ins" style={{ marginTop: 12 }}>
          {sharpName(h2h.ally.short)} is your best ally and your nemesis: {h2h.ally.withWon}-{h2h.ally.withLost} with him, {h2h.ally.beat}-{h2h.ally.lostTo} against. Ride with this sharp, don&apos;t fade him.
        </div>
      ) : null}
      <div className="sfm-rivals">
        <Rival kind="Favorite target" r={h2h.target} cls="w" line={(r) => `Beat ${r.beat}, lost to ${r.lostTo}`} />
        <Rival kind="Nemesis" r={h2h.nemesis} cls="l" line={(r) => `Lost to ${r.lostTo}, beat ${r.beat}`} />
        <Rival kind="Best ally" r={h2h.ally} cls="w" line={(r) => `${r.withWon}-${r.withLost} together`} />
      </div>

      {h2h.rows.length ? (
        <div className="sfm-card">
          <div className="sfm-row"><span className="sfm-k">Head to head</span><span className="sfm-meta">when the sharp was on the other side</span></div>
          {rows.map((r) => {
            const vs = r.beat + r.lostTo;
            return (
              <div key={r.short} className="sfm-h2h">
                <span className="sfm-name"><b>{sharpName(r.short)}</b><span className="sfm-meta">{'\u2026'}{r.short}</span></span>
                {vs ? (
                  <div className="score">
                    <span className="w">Beat {r.beat}</span>
                    <i className="bar"><i style={{ width: `${(r.beat / vs) * 100}%` }} /></i>
                    <span className="l">Lost {r.lostTo}</span>
                  </div>
                ) : <span className="sfm-meta">Never on the other side of you</span>}
                <span className="sfm-meta">With: {r.withWon}-{r.withLost} {r.withUnits ? <span className={tone(r.withUnits)}>({amt(r.withUnits)})</span> : null}</span>
              </div>
            );
          })}
          {h2h.rows.length > 6 ? <button type="button" className="sfm-btn sfm-more2" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Show fewer' : `Show all ${h2h.rows.length} sharps`}</button> : null}
        </div>
      ) : <div className="sfm-empty">Your rivals show up once you have graded positions on games the sharps played.</div>}

      <div className="sfm-row" style={{ margin: '20px 2px 10px' }}>
        <span className="sfm-k">Achievements</span>
        <span className="sfm-meta">{earned} of {ach.length} earned</span>
      </div>
      <div className="sfm-ach">
        {ach.map((a) => (
          <div key={a.id} className={`sfm-achv${a.tier ? ' on' : ''}`}>
            <Medal a={a} />
            <div className="t">
              <div className="sfm-row" style={{ gap: 6 }}>
                <b>{a.name}</b>
                {a.tierName ? <span className="tier" style={{ color: TIER[a.tierName] }}>{a.single ? 'EARNED' : a.tierName.toUpperCase()}</span> : null}
              </div>
              <div className="sfm-meta">
                {a.maxed ? `${a.value} ${a.unit}` : `${a.value} of ${a.next} ${a.unit}`}
              </div>
              {!a.maxed ? <div className="sfm-prog" style={{ marginTop: 6 }}><i style={{ width: `${a.progress * 100}%` }} /></div> : null}
            </div>
          </div>
        ))}
      </div>

      <div className="sfm-card" style={{ borderStyle: 'dashed' }}>
        <div className="sfm-k">Coming next</div>
        <div className="sfm-sub">A public leaderboard and a weekly Beat the Sharps contest, with Sharp Flow as the line to clear.</div>
      </div>
    </div>
  );
}
