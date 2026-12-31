/**
 * Liquidity for the open game: money already matched, money waiting in
 * open orders behind each side, and how the open orders have built up.
 */
import { useMemo } from 'react';
import { SIGNAL_MARKETS, fmtClock, fmtMoney } from '../../../lib/signalsBoard.js';
import { useAge } from '../../../lib/signalsLive.js';
import {
  depthRead, recordedKalshi, recordedTape, sessionSamples, useDepth, useOpenHistory,
} from '../../../lib/signalsDepth.js';
import { Flash, Lines } from './signalBits.jsx';

function change(from, to) {
  if (!(from > 0) || to == null) return null;
  const d = to - from;
  if (Math.abs(d) < Math.max(100, from * 0.01)) return 'level';
  return `${d > 0 ? '+' : '\u2212'}${fmtMoney(Math.abs(d))}`;
}

export default function SignalLiquidity({ row, read, live = true }) {
  const tokens = useMemo(
    () => SIGNAL_MARKETS.map((m) => row.reads[m]?.book?.token).filter(Boolean),
    [row],
  );
  const { rest, filled, at } = useDepth(tokens, { enabled: live });
  const history = useOpenHistory(tokens.length > 0);
  const age = useAge(at);

  const token = read.book?.token || null;
  const d = useMemo(() => (token ? depthRead({
    read,
    rest: rest?.[token] || null,
    filled: filled?.[token] || null,
    recorded: recordedTape(history, row, read),
    seen: sessionSamples(token),
    kalshi: recordedKalshi(history, row, read),
  }) : null), [token, read, rest, filled, history, row, at]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return null;
  const [a, b] = d.sides;
  const max = a ? Math.max(a.open, b.open, 1) : 1;
  const first = d.series[0];
  const last = d.series[d.series.length - 1];
  const on = d.live && age != null;
  const graphed = d.series.length > 1;

  return (
    <section className="sfs-sec sfs-liq" data-testid="signals-liquidity">
      <div className="k">
        Liquidity{read.book.line ? ` \u00b7 ${read.book.line}` : ''}
        <em>
          {on ? <><i className="sfs-dot on" style={{ display: 'inline-block', marginRight: 6 }} />Polymarket, live {age < 2 ? 'now' : `${age}s ago`}</>
            : d.asOf ? `Polymarket, as of ${fmtClock(d.asOf)} ET` : 'Polymarket'}
        </em>
      </div>

      <div className="pair">
        <div>
          <div className="k">Filled</div>
          <div className="v">{d.filled != null ? <Flash v={fmtMoney(d.filled)}>{fmtMoney(d.filled)}</Flash> : '\u2013'}</div>
          <div className="s">{d.filled == null ? 'Not available right now' : d.day != null ? `${fmtMoney(d.day)} in the last 24 hours` : 'Matched on this market'}</div>
        </div>
        <div>
          <div className="k">Open orders</div>
          <div className="v">{d.total != null ? <Flash v={fmtMoney(d.total)}>{fmtMoney(d.total)}</Flash> : '\u2013'}</div>
          <div className="s">{d.total == null ? 'Not available right now' : d.near != null ? `${fmtMoney(d.near)} within 5\u00a2 of the price` : 'Waiting to be matched'}</div>
        </div>
      </div>

      {a ? (
        <>
          <div className="sub">Open orders by side</div>
          <div className="rows">
            {d.sides.map((s) => (
              <Row key={s.key} s={s} max={max} lean={s.key === read.lean} />
            ))}
          </div>
        </>
      ) : null}

      {a ? (
        <>
          <div className="sub">
            Open orders over time
            <em>{graphed ? `Since ${fmtClock(first.t)} ET` : 'Starts building now'}</em>
          </div>
          <div className="graph">
            <Lines pts={d.series} goldIsB={d.leanIsB} live={on} />
            <div className="ax"><span>{graphed ? fmtClock(first.t) : ''}</span><span>{graphed ? (on ? 'Now' : fmtClock(last.t)) : ''}</span></div>
          </div>
          <div className="key">
            {d.sides.map((s, i) => {
              const k = i === 0 ? 'a' : 'b';
              const ch = graphed ? change(first[k], last[k]) : null;
              const gold = (i === 1) === d.leanIsB;
              return (
                <div key={s.key}>
                  <i className={gold ? 'gold' : ''} />
                  <span>{s.name}</span>
                  <b>{fmtMoney(s.open)}{ch ? <small>{ch === 'level' ? 'level' : ch}</small> : null}</b>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      <div className="note">
        Filled is money already matched. Open orders are bets waiting to be matched, counted as the dollars behind each side.
        {d.kalshi ? ` Kalshi had ${fmtMoney(d.kalshi.a)} open on ${a?.name || 'one side'} and ${fmtMoney(d.kalshi.b)} on ${b?.name || 'the other'} at ${fmtClock(d.kalshi.at)} ET.` : ''}
        {a && !d.recorded ? ' The graph adds a point every 15 seconds while this card is open.' : ''}
      </div>
    </section>
  );
}

function Row({ s, max, lean }) {
  return (
    <>
      <span className={lean ? 'n lean' : 'n'}>{s.name}</span>
      <span className="tr"><i className={lean ? 'lean' : ''} style={{ width: `${Math.max(2, (s.open / max) * 100)}%` }} /></span>
      <b>{fmtMoney(s.open)}</b>
    </>
  );
}
