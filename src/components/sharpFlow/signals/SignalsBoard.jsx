/**
 * The Signals page: every game's market, read three ways. Pick moneyline,
 * spread or total, pick the sports, and the games with the most going on
 * rise to the top. The full read for one game is one tap away, and sits
 * beside the list on a wide screen.
 *
 * Exchange prices come live from the exchange (see signalsLive.js).
 * Everything else is the published market data.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronUp } from 'lucide-react';
import {
  MARKET_LABEL, SIGNAL_DAYS, SIGNAL_MARKETS, SIGNAL_SORTS,
  buildSignalRows, fmtClock, fmtMoney, liveTokens, planSignals, rowHeadline, sportName,
} from '../../../lib/signalsBoard.js';
import { useAge, useLiveExchange } from '../../../lib/signalsLive.js';
import { useSignalsStyles } from './signalsCss.js';
import SignalRow from './SignalRow.jsx';
import SignalCard from './SignalCard.jsx';

const WIDE_FROM = 940;
const QUIET_KEEP = 30;
const MARKET_KEY = 'sf_signals_market';
const SPORTS_KEY = 'sf_signals_sports';

function readStore(key, fallback) {
  try {
    const v = window.localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode */ }
}

function useWidth(ref) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Height of the filter bar, so the card pane can stick just under it. */
function useBarHeight(ref, on) {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    setH(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, on]);
  return on ? h : 0;
}

/** Height of the site nav when it stays on screen, so the bar can sit under it. */
function useNavHeight(on) {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const measure = () => {
      const nav = document.querySelector('nav');
      const pos = nav ? getComputedStyle(nav).position : '';
      setH(nav && (pos === 'sticky' || pos === 'fixed') ? nav.offsetHeight : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [on]);
  return h;
}

/** The clock the page reads, moved on once a minute. */
function useNow(fixed) {
  const [now, setNow] = useState(() => fixed ?? Date.now());
  useEffect(() => {
    if (fixed != null) return undefined;
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [fixed]);
  return fixed ?? now;
}


function LivePill({ at, linesAt }) {
  const age = useAge(at);
  const on = age != null;
  return (
    <span className={on ? 'sfs-live on' : 'sfs-live'} data-testid="signals-live">
      <i className={on ? 'sfs-dot on' : 'sfs-dot'} />
      {on ? <>Exchange prices live <em>{age < 2 ? 'now' : `${age}s ago`}</em></> : <>Prices as published{linesAt ? <em>{fmtClock(linesAt)}</em> : null}</>}
    </span>
  );
}

function Tick() {
  return <svg className="tick" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.4l2.6 2.6L11 4.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function SignalsBoard({
  games, pinnacleHistory, polyData, kalshiData,
  active = true, live: liveOn = true, now: fixedNow = null,
}) {
  useSignalsStyles();
  const ref = useRef(null);
  const width = useWidth(ref);
  const wide = width >= WIDE_FROM;
  const barRef = useRef(null);
  const navH = useNavHeight(wide);
  const barH = useBarHeight(barRef, wide);
  const now = useNow(fixedNow);

  const [market, setMarketRaw] = useState(() => {
    const m = readStore(MARKET_KEY, 'ml');
    return SIGNAL_MARKETS.includes(m) ? m : 'ml';
  });
  const [sports, setSportsRaw] = useState(() => new Set(String(readStore(SPORTS_KEY, '')).split(',').filter(Boolean)));
  const [dayPick, setDayPick] = useState(null);
  const [sort, setSort] = useState('signal');
  const [openKey, setOpenKey] = useState(null);
  const [unfolded, setUnfolded] = useState(() => new Set());
  const scrollBack = useRef(0);

  const setMarket = useCallback((m) => { setMarketRaw(m); writeStore(MARKET_KEY, m); }, []);
  const setSports = useCallback((next) => { setSportsRaw(next); writeStore(SPORTS_KEY, [...next].join(',')); }, []);

  // The published data alone decides which games are on screen, so the
  // list never reorders because a price ticked.
  const base = useMemo(
    () => buildSignalRows({ games, pinnacleHistory, polyData, kalshiData, now }),
    [games, pinnacleHistory, polyData, kalshiData, now],
  );
  const day = useMemo(() => {
    const counts = planSignals(base, { market, sports, day: 'today', now }).dayCounts;
    if (dayPick && counts[dayPick] > 0) return dayPick;
    return SIGNAL_DAYS.find((d) => counts[d.id] > 0)?.id || dayPick || 'today';
  }, [base, market, sports, dayPick, now]);

  const shown = useMemo(
    () => base.filter((r) => r.day === day && (sports.size === 0 || sports.has(r.sport))),
    [base, day, sports],
  );
  const tokens = useMemo(() => liveTokens(shown), [shown]);
  const { prices, at } = useLiveExchange(tokens, { enabled: active && liveOn });

  // Same games, same order of work, with the live prices laid over them.
  const rows = useMemo(() => {
    if (!prices) return shown;
    const keep = new Set(shown.map((r) => r.key));
    return buildSignalRows({ games, pinnacleHistory, polyData, kalshiData, live: prices, now, only: keep });
  }, [shown, prices, games, pinnacleHistory, polyData, kalshiData, now]);

  const plan = useMemo(() => planSignals(rows, { market, sports, day, sort, now }), [rows, market, sports, day, sort, now]);
  const counts = useMemo(() => planSignals(base, { market, sports, day, now }), [base, market, sports, day, now]);
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);

  const linesAt = useMemo(() => {
    let max = 0;
    for (const r of shown) {
      const h = r.pinn?.history;
      const raw = h?.length ? Number(h[h.length - 1].t) : 0;
      const t = raw > 0 && raw < 1e11 ? raw * 1000 : raw || 0;
      if (t > max) max = t;
    }
    return max || null;
  }, [shown]);

  const sportList = useMemo(() => {
    const all = new Set(Object.keys(counts.sportCounts));
    for (const s of sports) all.add(s);
    return [...all].sort((a, b) => (counts.sportCounts[b] || 0) - (counts.sportCounts[a] || 0) || a.localeCompare(b));
  }, [counts, sports]);

  const toggleSport = (s) => {
    const next = new Set(sports);
    if (next.has(s)) next.delete(s); else next.add(s);
    setSports(next);
  };

  const visible = openKey && byKey.has(openKey) && byKey.get(openKey).reads[market]?.available;
  const selected = visible ? openKey : (wide ? plan.first?.key || null : null);
  const chosen = selected ? byKey.get(selected) : null;

  const open = useCallback((key) => {
    if (!wide) scrollBack.current = window.scrollY;
    setOpenKey(key);
    if (!wide) requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'start' }));
  }, [wide]);
  const back = useCallback(() => {
    setOpenKey(null);
    requestAnimationFrame(() => window.scrollTo(0, scrollBack.current));
  }, []);
  const unfold = (id) => setUnfolded((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const s = plan.summary;
  const dayWord = day === 'today' ? 'today' : day === 'live' ? 'live now' : day === 'tomorrow' ? 'tomorrow' : 'coming up';
  const card = chosen ? (
    <SignalCard row={chosen} market={market} onMarket={setMarket} at={at} linesAt={linesAt} now={now} live={active && liveOn} />
  ) : null;

  if (!wide && chosen) {
    return (
      <div className="sfs" ref={ref} data-testid="signals-board">
        <div className="sfs-open">
          <button type="button" className="sfs-more" onClick={back}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><ChevronLeft size={16} />Back to the list</span>
            <span>{MARKET_LABEL[market]}</span>
          </button>
          {card}
        </div>
      </div>
    );
  }

  return (
    <div className="sfs" ref={ref} data-testid="signals-board" style={{ '--sfs-top': `${navH}px`, '--sfs-pane-top': `${navH + barH + 12}px` }}>
      <div className="sfs-head">
        <div className="t">
          <h2 className="sfs-title">Signals</h2>
          <p className="sfs-sum">
            <b>{s.games}</b> {s.games === 1 ? 'game' : 'games'} {dayWord}
            {s.signals > 0 ? <> · <b>{s.signals}</b> with a signal</> : null}
            {s.strong > 0 ? <> · <b>{s.strong}</b> strong</> : null}
            {s.volume > 0 ? <> · {fmtMoney(s.volume)} traded</> : null}
          </p>
          <p className="sfs-hint">Where the money, the sharp line and the exchanges point on every game.</p>
        </div>
        <LivePill at={at} linesAt={linesAt} />
      </div>

      <div className={wide ? 'sfs-bar stick' : 'sfs-bar'} ref={barRef}>
        <div className="sfs-seg" role="tablist" aria-label="Market">
          {SIGNAL_MARKETS.map((m) => (
            <button key={m} type="button" role="tab" aria-selected={market === m} className={market === m ? 'on' : ''} onClick={() => setMarket(m)} data-testid={`signals-market-${m}`}>
              {MARKET_LABEL[m]}
            </button>
          ))}
        </div>

        <div className="sfs-scroll" role="group" aria-label="Sports">
          <button type="button" className={sports.size === 0 ? 'sfs-chip on' : 'sfs-chip'} aria-pressed={sports.size === 0} onClick={() => setSports(new Set())}>
            All sports
          </button>
          {sportList.map((sp) => {
            const on = sports.has(sp);
            return (
              <button key={sp} type="button" className={on ? 'sfs-chip on' : 'sfs-chip'} aria-pressed={on} onClick={() => toggleSport(sp)} data-testid={`signals-sport-${sp}`}>
                {on ? <Tick /> : null}{sportName(sp)}<i>{counts.sportCounts[sp] || 0}</i>
              </button>
            );
          })}
        </div>

        <div className="sfs-scroll">
          {SIGNAL_DAYS.map((d) => (counts.dayCounts[d.id] > 0 || d.id === day ? (
            <button key={d.id} type="button" className={`sfs-tab${d.id === day ? ' on' : ''}${d.id === 'live' ? ' live' : ''}`} onClick={() => setDayPick(d.id)}>
              {d.id === 'live' ? <i className="sfs-dot on" /> : null}{d.label}<i>{counts.dayCounts[d.id] || 0}</i>
            </button>
          ) : null))}
          <span className="sfs-push" />
          <span className="sfs-lab">Sort</span>
          {SIGNAL_SORTS.map((o) => (
            <button key={o.id} type="button" className={sort === o.id ? 'sfs-tab on' : 'sfs-tab'} onClick={() => setSort(o.id)}>{o.label}</button>
          ))}
        </div>
      </div>

      <div className={wide ? 'sfs-cols wide' : 'sfs-cols'}>
        <div>
          {plan.groups.length === 0 && plan.quiet.length === 0 ? (
            <div className="sfs-empty">
              <b>No {MARKET_LABEL[market].toLowerCase()} markets here yet</b>
              Try another day or add a sport.
            </div>
          ) : null}

          {plan.groups.map((g) => {
            const openAll = unfolded.has(g.id);
            const list = openAll ? [...g.rows, ...g.folded] : g.rows;
            return (
              <section key={g.id} data-testid={`signals-group-${g.id}`}>
                <div className="sfs-grp">
                  {g.level ? <span className="sfs-pips">{[1, 2, 3].map((i) => <i key={i} className={i <= g.level ? 'on' : ''} />)}</span> : null}
                  <span className="lab">{g.title}</span>
                  <span className="n">{g.note}</span>
                </div>
                {list.map((r) => (
                  <SignalRow key={r.key} row={r} read={r.reads[market]} head={rowHeadline(r.reads[market])} on={selected === r.key} onOpen={open} now={now} />
                ))}
                {g.folded.length > 0 ? (
                  <button type="button" className="sfs-more" onClick={() => unfold(g.id)}>
                    <span>{openAll ? 'Show fewer' : g.foldLabel}</span>
                    {openAll ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                ) : null}
              </section>
            );
          })}

          {plan.quiet.length > 0 ? (
            <section data-testid="signals-group-quiet">
              {plan.groups.length === 0 ? (
                <div className="sfs-grp">
                  <span className="lab">No signal yet</span>
                  <span className="n">{plan.quiet.length} {plan.quiet.length === 1 ? 'game' : 'games'}</span>
                </div>
              ) : (
                <button type="button" className="sfs-more gap" onClick={() => unfold('quiet')}>
                  <span>{unfolded.has('quiet') ? 'Hide games with no signal' : plan.quietLabel}</span>
                  {unfolded.has('quiet') ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              )}
              {(unfolded.has('quiet') || plan.groups.length === 0 ? plan.quiet.slice(0, unfolded.has('quiet-all') ? plan.quiet.length : QUIET_KEEP) : []).map((r) => (
                <SignalRow key={r.key} row={r} read={r.reads[market]} head={rowHeadline(r.reads[market])} on={selected === r.key} onOpen={open} now={now} quiet />
              ))}
              {(unfolded.has('quiet') || plan.groups.length === 0) && plan.quiet.length > QUIET_KEEP && !unfolded.has('quiet-all') ? (
                <button type="button" className="sfs-more" onClick={() => unfold('quiet-all')}>
                  <span>Show {plan.quiet.length - QUIET_KEEP} more</span>
                  <ChevronDown size={16} />
                </button>
              ) : null}
            </section>
          ) : null}
        </div>

        {wide ? <aside className="sfs-pane">{card}</aside> : null}
      </div>
    </div>
  );
}
