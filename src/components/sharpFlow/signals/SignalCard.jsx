/**
 * The full read for one game: pick a market, see the lean, the prices,
 * where the money and tickets sit, which signals agree, how the line has
 * moved, every book, and the biggest bets.
 */
import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Minus, Zap } from 'lucide-react';
import TeamCrest from '../cards/TeamCrest.jsx';
import { BookLogo, EXCHANGE_BOOK_KEYS } from '../cards/bookLogo.jsx';
import {
  MARKET_LABEL, SIGNAL_MARKETS, fmtCents, fmtClock, fmtLine, fmtMoney, fmtOdds, fmtStart, fmtTotalLine, sportName,
} from '../../../lib/signalsBoard.js';
import { useAge } from '../../../lib/signalsLive.js';
import { Flash, Pips, Spark } from './signalBits.jsx';
import SignalLiquidity from './SignalLiquidity.jsx';

const BOOKS_KEEP = 6;

function ago(ts, now) {
  if (!ts) return '';
  const m = Math.max(0, Math.round((now - ts) / 60000));
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

function MarketTile({ id, read, on, onPick }) {
  const L = read.leanSide;
  const s = read.sides[0];
  const idle = !read.available ? 'Not posted' : id === 'total' ? fmtTotalLine(s?.line) : id === 'spread' ? `${s?.name} ${fmtLine(s?.line)}` : 'No lean yet';
  return (
    <button type="button" className={on ? 'on' : ''} disabled={!read.available} aria-pressed={on} onClick={() => onPick(id)} data-testid={`signals-card-market-${id}`}>
      <span className="k">{MARKET_LABEL[id]}</span>
      <span className={L ? 'v' : 'v none'}>{L ? L.label : idle}</span>
      <Pips met={read.met} of={read.of || 4} small />
    </button>
  );
}

function Split({ read }) {
  return (
    <div className="sfs-split">
      {read.sides.map((s) => (
        <div className="side" key={s.key}>
          <div className="h">
            <span>{s.key === 'draw' ? 'Draw' : read.market === 'total' ? s.label : s.name}</span>
            {s.key === read.lean ? <i>LEAN</i> : null}
            {s.cash != null ? <em>{fmtMoney(s.cash)}</em> : null}
          </div>
          <div className="sfs-bars">
            <span>Money</span>
            <span className="tr"><i className={s.key === read.lean ? 'money' : 'money dim'} style={{ width: `${Math.max(2, s.moneyPct || 0)}%` }} /></span>
            <b>{Math.round(s.moneyPct || 0)}%</b>
            <span>Tickets</span>
            <span className="tr"><i style={{ width: `${Math.max(2, s.ticketPct || 0)}%` }} /></span>
            <b>{Math.round(s.ticketPct || 0)}%</b>
          </div>
        </div>
      ))}
    </div>
  );
}

function Books({ read }) {
  const [all, setAll] = useState(false);
  const rank = (b) => (b.sharp ? 0 : EXCHANGE_BOOK_KEYS.some((k) => b.key.startsWith(k)) || /betfair|matchbook/.test(b.key) ? 2 : 1);
  const books = [...read.books].sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name));
  if (books.length === 0) return null;
  const [sa, sb] = [read.sides[0], read.sides[read.sides.length - 1]];
  const isBest = (b, cell, side) => !b.sharp && side?.best != null && side.bestBook === b.name && cell.odds === side.best;
  const list = all ? books : books.slice(0, BOOKS_KEEP);
  const cell = (b, c, side) => (
    <span className={`od${c.odds == null ? ' nil' : isBest(b, c, side) ? ' best' : ''}`}>
      {c.odds == null ? '–' : <>{c.line ? <small>{c.line}</small> : null}{fmtOdds(c.odds)}</>}
    </span>
  );
  return (
    <section className="sfs-sec">
      <div className="k">Every book<em>Best major book in green</em></div>
      <div className="sfs-books">
        <span className="hd" style={{ textAlign: 'left' }}>Book</span>
        <span className={read.lean === sa.key ? 'hd on' : 'hd'}>{read.colA}</span>
        <span className={read.lean === sb.key ? 'hd on' : 'hd'}>{read.colB}</span>
        {list.map((b) => (
          <BookRow key={b.key} b={b} a={cell(b, b.a, sa)} c={cell(b, b.b, sb)} />
        ))}
      </div>
      {books.length > BOOKS_KEEP ? (
        <button type="button" className="sfs-link" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer books' : `Show all ${books.length} books`}
          {all ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      ) : null}
    </section>
  );
}

function BookRow({ b, a, c }) {
  return (
    <>
      <span className="bk">
        <span className="lg"><BookLogo name={b.name} size={20} /></span>
        <span>{b.name}</span>
        {b.sharp ? <i className="tag">SHARP</i> : null}
        {b.live ? <i className="tag live">LIVE</i> : null}
      </span>
      {a}
      {c}
    </>
  );
}

export default function SignalCard({ row, market, onMarket, at, linesAt, now, live = true }) {
  const age = useAge(at);
  const read = row.reads[market]?.available ? row.reads[market] : row.reads[SIGNAL_MARKETS.find((m) => row.reads[m].available) || 'ml'];
  const shownMarket = read.market;
  const L = read.leanSide;
  const total = shownMarket === 'total';
  const fmt = total ? fmtTotalLine : fmtLine;
  const the = total ? 'the ' : '';
  const when = row.day === 'live' ? 'Live now' : fmtStart(row.startMs, now) || 'Time to come';
  const focus = L || read.sides[0] || null;
  const anyLive = read.sides.some((s) => s.exLive) && age != null;
  const bestLine = focus && shownMarket !== 'ml' && focus.bestLine != null && focus.bestLine !== focus.line ? fmt(focus.bestLine) : null;
  const lim = read.limit;

  return (
    <article className="sfs-card" data-testid="signals-card">
      <div className="pad">
        <div className="top">
          <span className="sp">{sportName(row.sport).toUpperCase()}</span>
          <span>{when}</span>
          <span className={anyLive ? 'sfs-live on' : 'sfs-live'}>
            <i className={anyLive ? 'sfs-dot on' : 'sfs-dot'} />
            {anyLive ? <>Live <em>{age < 2 ? 'now' : `${age}s ago`}</em></> : 'As published'}
          </span>
        </div>
        <h3>{row.game.away} @ {row.game.home}</h3>

        <div className="sfs-mk" role="tablist" aria-label="Market">
          {SIGNAL_MARKETS.map((m) => <MarketTile key={m} id={m} read={row.reads[m]} on={shownMarket === m} onPick={onMarket} />)}
        </div>

        <div className="sfs-hero">
          {!L ? null : total
            ? <span className="sfs-tile" style={{ width: 52, height: 52, borderRadius: 14, fontSize: 20 }}>{L.key === 'over' ? 'O' : 'U'}</span>
            : L.key === 'draw' ? <span className="sfs-tile" style={{ width: 52, height: 52, borderRadius: 14, fontSize: 18 }}>X</span>
              : <TeamCrest name={L.full} sport={row.sport} size={52} />}
          <div className="m">
            <div className="k">{L ? 'The market leans' : MARKET_LABEL[shownMarket]}</div>
            <div className={L ? 'pick' : 'pick none'}>{L ? L.label : 'No lean yet'}</div>
          </div>
          <div className="u">
            <b>{read.met}<small> of {read.of}</small></b>
            <em>signals agree</em>
            <Pips met={read.met} of={read.of} />
          </div>
        </div>

        {read.top ? (
          <div className="sfs-say"><Zap size={15} color="#F5B82E" /><span><b>{read.top.label}.</b> {read.top.text}</span></div>
        ) : (
          <div className="sfs-say calm"><span>{L ? `The market leans ${the}${L.name}, and nothing else backs it yet.` : 'Nothing is moving on this market yet.'}</span></div>
        )}

        {focus ? (
          <div className="sfs-tiles">
            <div>
              <div className="k">Best book</div>
              <div className="v">
                {focus.bestBook ? <span className="lg"><BookLogo name={focus.bestBook} size={18} /></span> : null}
                {focus.best != null ? fmtOdds(focus.best) : '–'}
              </div>
              <div className="s">{focus.best != null ? `${bestLine ? `${focus.name} ${bestLine} · ` : ''}${focus.bestBook || 'Best book'}` : 'No book price yet'}</div>
            </div>
            <div>
              <div className="k">Sharp line</div>
              <div className="v">{focus.fair != null ? fmtOdds(focus.fair) : '–'}</div>
              <div className="s">
                {focus.fair == null ? 'Not posted yet'
                  : shownMarket !== 'ml' && focus.openLine != null && focus.openLine !== focus.line ? `${fmt(focus.line)}, opened ${fmt(focus.openLine)}`
                    : focus.open != null && focus.open !== focus.fair ? `Opened ${fmtOdds(focus.open)}` : 'Unchanged since open'}
              </div>
            </div>
            <div>
              <div className="k">{focus.exLive && age != null ? <i className="sfs-dot on" /> : null}Exchange</div>
              <div className="v">{focus.ex != null ? <Flash v={fmtCents(focus.ex)}>{fmtCents(focus.ex)}</Flash> : '–'}</div>
              <div className="s">
                {focus.ex == null ? 'No exchange market'
                  : `${shownMarket !== 'ml' && focus.exLine != null && focus.exLine !== focus.line ? `At ${fmt(focus.exLine)} · ` : ''}Polymarket`}
              </div>
            </div>
          </div>
        ) : null}

        {read.flow ? (
          <section className="sfs-sec">
            <div className="k">Money and tickets<em>{read.flow.trades.toLocaleString()} trades · {fmtMoney(read.flow.cash)} · {read.flow.source}</em></div>
            <Split read={read} />
          </section>
        ) : null}

        {read.book ? <SignalLiquidity key={`liq_${row.key}_${shownMarket}`} row={row} read={read} live={live} /> : null}

        {read.checks.length > 0 ? (
          <section className="sfs-sec">
            <div className="k">The signals<em>{read.met} of {read.of} agree</em></div>
            <div className="sfs-checks">
              {read.checks.map((c) => (
                <div key={c.id} className={`sfs-check${c.met ? ' met' : c.can ? '' : ' off'}`}>
                  <span className="ic">{c.met ? <Check size={13} strokeWidth={3} /> : <Minus size={12} />}</span>
                  <div><b>{c.label}</b><span>{c.text}</span></div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {read.chart && (read.chart.sharp.points.length > 1 || read.chart.exchange.points.length > 1) ? (
          <section className="sfs-sec">
            <div className="k">Since it opened{lim?.now ? <em>Sharp limit {fmtMoney(lim.now)}{lim.can && lim.open && lim.open !== lim.now ? `, opened ${fmtMoney(lim.open)}` : ''}</em> : null}</div>
            <div className="sfs-charts">
              <div className="sfs-chart">
                <div className="k">Sharp line · {total ? 'total' : read.chart.name}</div>
                <Spark points={read.chart.sharp.points} />
                <div className="ends"><span>{read.chart.sharp.start || '–'}</span><b>{read.chart.sharp.end || '–'}</b></div>
              </div>
              <div className="sfs-chart">
                <div className="k">{read.chart.exchange.live && age != null ? <i className="sfs-dot on" /> : null}Exchange price · {read.chart.exchange.name || read.chart.name}</div>
                <Spark points={read.chart.exchange.points} live={read.chart.exchange.live && age != null} />
                <div className="ends"><span>{read.chart.exchange.start || '–'}</span><b>{read.chart.exchange.end || '–'}</b></div>
              </div>
            </div>
          </section>
        ) : null}

        <Books key={`${row.key}_${shownMarket}`} read={read} />

        {read.big?.list?.length ? (
          <section className="sfs-sec">
            <div className="k">Biggest bets<em>{read.big.n} {read.big.n === 1 ? 'bet' : 'bets'} · {fmtMoney(read.big.cash)}</em></div>
            <div className="sfs-bets">
              {read.big.list.map((w, i) => (
                <BetRow key={`${w.ts}_${w.amount}_${i}`} w={w} lean={read.lean} now={now} />
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <div className="sfs-foot">
        {anyLive ? 'Exchange price live from Polymarket, refreshed every 15 seconds. ' : ''}
        {linesAt ? `Sportsbook lines as of ${fmtClock(linesAt)} ET. ` : ''}
        This is the whole market, not a Sharp Flow play.
      </div>
    </article>
  );
}

function BetRow({ w, lean, now }) {
  return (
    <>
      <span className="amt">{fmtMoney(w.amount)}</span>
      <span className={w.key && w.key === lean && !w.sell ? 'on lean' : 'on'}>{w.sell ? 'Sold ' : ''}{w.label}</span>
      <span className="pr">{w.price != null ? `${Math.round(w.price)}\u00a2` : ''}</span>
      <span className="ago">{ago(w.ts, now)}</span>
    </>
  );
}
