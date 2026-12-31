/**
 * The Signals page, as data. For every game and each of its three markets
 * (moneyline, spread, total) this reads the public market: where the money
 * and the tickets sit, how the sharp book's line has moved, what the
 * exchange price is doing, and which book has the best price.
 *
 * Display only. Nothing here sizes, locks or grades a play, and nothing
 * here reads a wallet: it is the whole market, everyone's money.
 */
import { lookupPinnGame } from '../../scripts/lib/ufcFighters.js';
import { shortTeamNick } from '../utils/teamIdentity.js';
import { collegeSchool, isCollegeSport } from '../utils/collegeSchool.js';
import { resolveOutcomeSide } from '../utils/teamNameMapper.js';

export const SIGNAL_MARKETS = ['ml', 'spread', 'total'];
export const MARKET_LABEL = { ml: 'Moneyline', spread: 'Spread', total: 'Total' };
export const MARKET_SHORT = { ml: 'ML', spread: 'Spread', total: 'Total' };
const SPORT_NAME = { SOC: 'Soccer' };
export const sportName = (s) => SPORT_NAME[s] || s;

/** A money and ticket split is read only on a market with real trading. */
export const FLOW_MIN_TRADES = 25;
export const FLOW_MIN_CASH = 1000;
/** Money share and ticket share this far apart, on opposite sides. */
export const SPLIT_MIN_POINTS = 10;
/** Exchange price move, in cents, that counts as a move. */
export const EXCHANGE_MOVE_MIN = 2;
/** An exchange line this close to the sharp line is the same bet, near enough. */
export const EXCHANGE_LINE_NEAR = 1;
/** An exchange price this far from the sharp line is a bad record, not a signal. */
export const EXCHANGE_GAP_MAX = 15;
/** Sharp moneyline move, in points of win chance, that counts as a move. */
export const LINE_MOVE_MIN = 1;
/** Big bets on one side before they count as agreeing. */
export const BIG_BETS_MIN = 2;
/** A started game stays on the board this long. */
export const LIVE_WINDOW_MS = 6 * 60 * 60 * 1000;
/** Rows shown in a group before the rest fold away. */
export const GROUP_KEEP = 8;

const MINUS = '\u2212';
const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
/** A 0 to 1 exchange price as cents, to a tenth. */
const cents = (p) => Math.round(p * 1000) / 10;

export function impliedProb(american) {
  const a = num(american);
  if (a == null || a === 0) return null;
  return a > 0 ? 100 / (a + 100) : Math.abs(a) / (Math.abs(a) + 100);
}

export function probToAmerican(prob) {
  const p = num(prob);
  if (p == null || p <= 0 || p >= 1) return null;
  return p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p);
}

export function fmtOdds(american) {
  const a = num(american);
  if (a == null || a === 0) return null;
  return a > 0 ? `+${Math.round(a)}` : `${MINUS}${Math.abs(Math.round(a))}`;
}

export function fmtLine(line) {
  const n = num(line);
  if (n == null) return null;
  if (n === 0) return 'PK';
  const v = Number.isInteger(n) ? String(Math.abs(n)) : Math.abs(n).toFixed(1);
  return `${n > 0 ? '+' : MINUS}${v}`;
}

export function fmtTotalLine(line) {
  const n = num(line);
  if (n == null) return null;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function fmtMoney(v) {
  const n = num(v);
  if (n == null) return null;
  const a = Math.abs(n);
  if (a >= 1e6) return `$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `$${Math.round(a / 1e3)}K`;
  if (a >= 1e3) return `$${(a / 1e3).toFixed(1)}K`;
  return `$${Math.round(a)}`;
}

export function fmtCents(prob) {
  const n = num(prob);
  if (n == null) return null;
  const v = Math.round(n * 10) / 10;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}\u00a2`;
}

/** Schools for college, nicknames for the pros. */
const NAME_CACHE = new Map();
export function sideNames(game) {
  const id = `${game.sport}|${game.away}|${game.home}`;
  const hit = NAME_CACHE.get(id);
  if (hit) return hit;
  const college = isCollegeSport(game.sport);
  const name = (team, other) => {
    if (college) return collegeSchool(team, game.sport) || team;
    return shortTeamNick(team, other) || team;
  };
  const out = { away: name(game.away, game.home), home: name(game.home, game.away) };
  if (NAME_CACHE.size > 4000) NAME_CACHE.clear();
  NAME_CACHE.set(id, out);
  return out;
}

const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sameTeam = (a, b) => {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
};
const startOf = (pinn, poly) => {
  const raw = pinn?.commence || poly?.commence || poly?.polyGameTime || null;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/**
 * A game the exchanges list under two spellings arrives as two half rows:
 * one with the exchange trading and no sportsbook line, one with the line
 * and no trading. Join them when the sport and the start match and at
 * least one team is plainly the same.
 */
function joinSplitGames(items) {
  const lone = items.filter((it) => it.poly && !it.pinn);
  if (lone.length === 0) return items;
  const drop = new Set();
  const used = new Set();
  for (const it of items) {
    if (it.poly || !it.pinn) continue;
    const at = startOf(it.pinn, null);
    if (at == null) continue;
    const twin = lone.find((x) => !used.has(x)
      && x.game.sport === it.game.sport
      && Math.abs((startOf(null, x.poly) ?? Infinity) - at) <= 10 * 60 * 1000
      && (sameTeam(x.names.away, it.names.away) || sameTeam(x.names.home, it.names.home)
        || sameTeam(x.game.away, it.game.away) || sameTeam(x.game.home, it.game.home)));
    if (!twin) continue;
    twin.pinn = it.pinn;
    twin.kalshi = twin.kalshi || it.kalshi;
    used.add(twin);
    drop.add(it);
  }
  return drop.size ? items.filter((it) => !drop.has(it)) : items;
}

// One formatter each, made once: building one per game is slow.
const ET = 'America/New_York';
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: ET });
const TIME_FMT = new Intl.DateTimeFormat('en-US', { timeZone: ET, hour: 'numeric', minute: '2-digit' });
const WEEKDAY_FMT = new Intl.DateTimeFormat('en-US', { timeZone: ET, weekday: 'short' });
const etDay = (ms) => DAY_FMT.format(ms);
/** Clock time in the east, like 6:00 PM. */
export const fmtClock = (ms) => (Number.isFinite(ms) ? TIME_FMT.format(ms) : null);

export function fmtStart(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return null;
  const time = TIME_FMT.format(ms);
  if (etDay(ms) === etDay(now)) return time;
  return `${WEEKDAY_FMT.format(ms)} ${time}`;
}

/** 'live' | 'today' | 'tomorrow' | 'later' | 'past' */
export function dayBucket(startMs, now = Date.now()) {
  if (!Number.isFinite(startMs)) return 'later';
  if (now >= startMs) return now - startMs < LIVE_WINDOW_MS ? 'live' : 'past';
  if (startMs - now > 49 * 3600 * 1000) return 'later';
  const d = etDay(startMs);
  if (d === etDay(now)) return 'today';
  if (d === etDay(now + 24 * 3600 * 1000)) return 'tomorrow';
  return 'later';
}

function limitRead(points) {
  const xs = points.filter((v) => Number.isFinite(v) && v > 0);
  if (xs.length < 2) return { can: false, rising: false, open: null, now: xs[xs.length - 1] ?? null };
  const open = Math.min(...xs);
  const now = xs[xs.length - 1];
  const rising = now - open >= 500 || (open > 0 && now >= open * 1.45);
  return { can: true, rising, open, now };
}

/**
 * The exchanges' largest bets in one market, by side. Buys only decide the
 * side; a sale is listed and not counted.
 */
function bigBets(game, market, names) {
  const mine = (game.allWhales || []).filter((w) => (market === 'ml' ? !w.marketType || w.marketType === 'ml' : w.marketType === market));
  const by = {};
  const list = [];
  for (const w of mine) {
    const amount = num(w.amount);
    if (amount == null) continue;
    const key = market === 'total'
      ? (/^over/i.test(String(w.outcome)) ? 'over' : /^under/i.test(String(w.outcome)) ? 'under' : null)
      : resolveOutcomeSide(w.outcome, game.away, game.home);
    const sell = w.side === 'SELL';
    if (key && !sell) {
      by[key] = by[key] || { n: 0, cash: 0 };
      by[key].n += 1;
      by[key].cash += amount;
    }
    list.push({
      amount, key, sell,
      label: market === 'total' ? (key === 'over' ? 'Over' : key === 'under' ? 'Under' : String(w.outcome || '')) : (key ? names[key] : String(w.outcome || '')),
      price: num(w.price), ts: num(w.ts), source: w.source || null,
    });
  }
  const keys = Object.keys(by);
  const top = keys.length ? keys.reduce((a, b) => (by[b].cash > by[a].cash ? b : a)) : null;
  const tied = top && keys.some((k) => k !== top && by[k].cash === by[top].cash);
  return {
    n: list.length,
    cash: list.reduce((t, w) => t + w.amount, 0),
    by,
    side: tied ? null : top,
    list: list.sort((a, b) => b.amount - a.amount).slice(0, 6),
  };
}

function bigCheck(big, L, the = '') {
  const mine = L ? big.by[L.key] : null;
  const met = !!mine && big.side === L.key && mine.n >= BIG_BETS_MIN;
  return check('big', 'Big bets agree', big.n > 0 && !!L && L.key !== 'draw', met, big.n === 0 || !L
    ? 'No big bets yet.'
    : met
      ? `${mine.n} big bets, ${fmtMoney(mine.cash)} in all, are on ${the}${L.name}.`
      : big.side === L.key
        ? `One big bet is on ${the}${L.name}.`
        : big.side ? 'Most of the big-bet money is on the other side.' : 'The big bets are split.');
}

const check = (id, label, can, met, text) => ({ id, label, can: !!can, met: !!(can && met), text });

function finish(read) {
  const checks = read.checks;
  const met = checks.filter((c) => c.met).length;
  const of = checks.length;
  const bucket = !read.lean ? 'quiet' : met >= 3 ? 'strong' : met === 2 ? 'building' : met === 1 ? 'early' : 'quiet';
  const leanSide = read.sides.find((s) => s.key === read.lean) || null;
  const top = checks.find((c) => c.met) || null;
  return { ...read, met: read.lean ? met : 0, of, bucket, leanSide, top };
}

const none = (market) => finish({ market, available: false, sides: [], lean: null, checks: [], books: [], flow: null });

/* ───────────────────────────── Moneyline ───────────────────────────── */

function mlRead(game, pinn, poly, live, names) {
  const threeWay = game.sport === 'SOC' && game.drawMoneyPct != null;
  const cur = pinn?.current || null;
  const opn = pinn?.opener || null;
  const has = cur?.away != null || game.awayProb != null;
  if (!has) return none('ml');

  // Live exchange price, straight from the exchange, two-way games only.
  const tok = poly?.polyMl?.tokenIds;
  let liveAway = null;
  if (!threeWay && Array.isArray(tok) && live) {
    const t0 = num(live[tok[0]]);
    const t1 = num(live[tok[1]]);
    const away0 = poly.polyMl.token0IsAway !== false;
    if (t0 != null) liveAway = cents(away0 ? t0 : 1 - t0);
    else if (t1 != null) liveAway = cents(away0 ? 1 - t1 : t1);
  }
  // A two-way exchange price far from the sharp line means the exchange
  // record is wrong way round or stale. Nothing is read from it.
  const sharpAway = impliedProb(cur?.away);
  const rawAway = liveAway ?? num(game.awayProb);
  const suspect = !threeWay && sharpAway != null && rawAway != null && Math.abs(rawAway - sharpAway * 100) > EXCHANGE_GAP_MAX;
  if (suspect) liveAway = null;
  const exAway = suspect ? null : rawAway;
  const exHome = suspect ? null : liveAway != null ? 100 - liveAway : num(game.homeProb);

  const flowOk = !suspect && game.totalTrades >= FLOW_MIN_TRADES && game.totalCash >= FLOW_MIN_CASH;
  const mk = (key, name, full) => {
    const cap = key === 'away' ? 'Away' : key === 'home' ? 'Home' : 'Draw';
    const moneyPct = num(game[`${key}MoneyPct`]);
    return {
      key, name, full,
      label: key === 'draw' ? 'Draw' : `${name} ML`,
      moneyPct: flowOk ? moneyPct : null,
      ticketPct: flowOk ? num(game[`${key}TicketPct`]) : null,
      cash: flowOk && moneyPct != null ? (game.totalCash * moneyPct) / 100 : null,
      fair: key === 'draw' ? null : num(cur?.[key]),
      open: key === 'draw' ? null : num(opn?.[key]),
      best: key === 'draw' ? null : num(pinn?.[`best${cap}`]),
      bestBook: key === 'draw' ? null : pinn?.[`best${cap}Book`] || null,
      ex: key === 'away' ? exAway : key === 'home' ? exHome : num(game.drawProb),
      exLive: key !== 'draw' && liveAway != null,
      exNear: true,
    };
  };
  const sides = [mk('away', names.away, game.away), ...(threeWay ? [mk('draw', 'Draw', 'Draw')] : []), mk('home', names.home, game.home)];

  const top = (field) => sides.reduce((a, b) => ((b[field] ?? -1) > (a[field] ?? -1) ? b : a)).key;
  const moneyFav = flowOk ? top('moneyPct') : null;
  const ticketFav = flowOk ? top('ticketPct') : null;
  // The sharp line has to move a full point of win chance to count.
  const pNow = impliedProb(cur?.away);
  const pOpen = impliedProb(opn?.away);
  const lineMove = pNow != null && pOpen != null ? (pNow - pOpen) * 100 : null;
  const lineDir = lineMove != null && Math.abs(lineMove) >= LINE_MOVE_MIN ? (lineMove > 0 ? 'away' : 'home') : null;
  const exChange = suspect ? null : num(game.priceChange);
  const exDir = exChange != null && Math.abs(exChange) >= EXCHANGE_MOVE_MIN ? (exChange > 0 ? 'away' : 'home') : null;
  const lean = moneyFav || lineDir || exDir || null;
  const L = sides.find((s) => s.key === lean) || null;

  const split = flowOk && moneyFav !== ticketFav && game.ticketDivergence >= SPLIT_MIN_POINTS;
  const big = bigBets(suspect ? { ...game, allWhales: [] } : game, 'ml', names);
  const fairP = impliedProb(L?.fair);
  const bestP = impliedProb(L?.best);
  const beats = fairP != null && bestP != null && fairP - bestP > 0.0005;
  const lim = limitRead((pinn?.history || []).map((h) => h.max ?? h.maxMoneyLine));

  const checks = [
    check('split', 'Money against the crowd', flowOk, split, !flowOk
      ? 'Too little trading to read a split.'
      : split
        ? `${Math.round(L.moneyPct)}% of the money is on ${L.name} with only ${Math.round(L.ticketPct)}% of the tickets.`
        : 'Money and tickets are on the same side.'),
    check('line', 'Sharp line moving its way', lineMove != null && lean != null && lean !== 'draw', lineDir === lean, lineMove == null || !L
      ? 'No sharp line to read yet.'
      : lineDir == null
        ? 'The sharp line has barely moved.'
        : lineDir === lean
          ? `The sharp line on ${L.name} went from ${fmtOdds(L.open)} to ${fmtOdds(L.fair)}.`
          : `The sharp line moved away from ${L.name}, from ${fmtOdds(L.open)} to ${fmtOdds(L.fair)}.`),
    bigCheck(big, L),
    check('price', 'A book beats the sharp line', fairP != null && bestP != null, beats, fairP == null || bestP == null || !L
      ? 'No sportsbook price to compare.'
      : beats
        ? `${L.bestBook || 'The best book'} has ${fmtOdds(L.best)}. The sharp line is ${fmtOdds(L.fair)}.`
        : 'No book is offering better than the sharp line.'),
  ];

  const sharpKey = pinn?.fairBook || 'pinnacle';
  const books = Object.entries(pinn?.allBooks || {}).map(([key, b]) => {
    const isLive = key === 'polymarket' && liveAway != null;
    return {
      key, name: b.name || key, sharp: key === sharpKey, live: isLive,
      a: { odds: isLive ? probToAmerican(liveAway / 100) : num(b.away) },
      b: { odds: isLive ? probToAmerican(1 - liveAway / 100) : num(b.home) },
    };
  });

  const side = lean === 'home' ? 'home' : 'away';
  const series = (pinn?.history || [])
    .map((h) => ({ t: h.t, v: impliedProb(h[side]) }))
    .filter((p) => p.v != null)
    .map((p) => ({ t: p.t, v: p.v * 100 }));
  const exPts = suspect ? [] : (poly?.priceHistory?.points || []).map(Number).filter(Number.isFinite);
  const exSeries = side === 'away' ? exPts : exPts.map((v) => 100 - v);
  const exNow = side === 'away' ? exAway : exHome;

  return finish({
    market: 'ml', available: true, sides, lean, checks, books,
    colA: names.away, colB: names.home,
    flow: flowOk ? { trades: game.totalTrades, cash: game.totalCash, source: 'both exchanges' } : null,
    // The exchange market this read belongs to, and which side its first token is.
    book: !threeWay && !suspect && Array.isArray(tok) && tok[0]
      ? { token: String(tok[0]), first: poly.polyMl.token0IsAway !== false ? 'away' : 'home', rawLine: null, line: null }
      : null,
    chart: {
      name: (L || sides[0]).name,
      sharp: { points: series.map((p) => p.v), start: fmtOdds(side === 'away' ? opn?.away : opn?.home), end: fmtOdds(side === 'away' ? cur?.away : cur?.home), unit: 'odds' },
      exchange: { points: exNow != null && liveAway != null ? [...exSeries, exNow] : exSeries, start: exSeries.length ? fmtCents(exSeries[0]) : null, end: fmtCents(exNow), live: liveAway != null },
    },
    limit: lim,
    big,
  });
}

/* ────────────────────────────── Spread ─────────────────────────────── */

function spreadRead(game, pinn, live, names) {
  const sc = pinn?.spreadCurrent || null;
  const so = pinn?.spreadOpener || null;
  const ps = game.polySpread || null;
  const bestA = pinn?.bestAwaySpread || null;
  const bestH = pinn?.bestHomeSpread || null;

  // The exchange line belongs to its first outcome.
  const side0 = ps?.outcomes ? resolveOutcomeSide(ps.outcomes[0], game.away, game.home) : null;
  const psLine = num(ps?.line);
  const exAwayLine = psLine != null && side0 ? (side0 === 'away' ? psLine : -psLine) : null;
  const awayLine = num(sc?.awayLine) ?? exAwayLine;
  if (awayLine == null) return none('spread');

  let ex0 = num(ps?.probs?.[0]);
  let exLive = false;
  const tok = ps?.tokenIds;
  if (Array.isArray(tok) && live) {
    const t0 = num(live[tok[0]]);
    const t1 = num(live[tok[1]]);
    if (t0 != null) { ex0 = cents(t0); exLive = true; } else if (t1 != null) { ex0 = cents(1 - t1); exLive = true; }
  }
  const exAway = ex0 == null || !side0 ? null : side0 === 'away' ? ex0 : 100 - ex0;
  const exNear = exAwayLine != null && Math.abs(exAwayLine - awayLine) <= EXCHANGE_LINE_NEAR;

  const mk = (key, name, full) => {
    const mine = key === 'away';
    const line = mine ? awayLine : -awayLine;
    const best = mine ? bestA : bestH;
    return {
      key, name, full, line,
      label: `${name} ${fmtLine(line)}`,
      moneyPct: null, ticketPct: null, cash: null,
      fair: num(mine ? sc?.awayOdds : sc?.homeOdds),
      open: num(mine ? so?.awayOdds : so?.homeOdds),
      openLine: num(mine ? so?.awayLine : so?.homeLine),
      best: num(best?.odds), bestLine: num(best?.line), bestBook: best?.book || null,
      ex: exAway == null ? null : mine ? exAway : 100 - exAway,
      exLine: exAwayLine == null ? null : mine ? exAwayLine : -exAwayLine,
      exLive, exNear,
    };
  };
  const sides = [mk('away', names.away, game.away), mk('home', names.home, game.home)];

  // A line that drops for the away side means the market moved toward it.
  let lineDir = null;
  let lineMoved = false;
  if (sc && so && num(sc.awayLine) != null && num(so.awayLine) != null) {
    const d = sc.awayLine - so.awayLine;
    if (d < 0) { lineDir = 'away'; lineMoved = true; } else if (d > 0) { lineDir = 'home'; lineMoved = true; } else {
      const a = impliedProb(sc.awayOdds);
      const b = impliedProb(so.awayOdds);
      if (a != null && b != null && Math.abs(a - b) >= 0.02) lineDir = a > b ? 'away' : 'home';
    }
  }
  const exChange = num(ps?.priceHistory?.change);
  const exDir = exNear && exChange != null && side0 && Math.abs(exChange) >= EXCHANGE_MOVE_MIN
    ? (exChange > 0 ? side0 : side0 === 'away' ? 'home' : 'away') : null;
  const lean = lineDir || exDir || null;
  const L = sides.find((s) => s.key === lean) || null;

  const fairP = impliedProb(L?.fair);
  const bestP = impliedProb(L?.best);
  const beats = !!L && fairP != null && bestP != null && L.bestLine != null
    && ((L.bestLine === L.line && fairP - bestP > 0.0005) || (L.bestLine > L.line && bestP <= fairP));
  const lim = limitRead((pinn?.history || []).map((h) => h.maxSpread));
  const big = bigBets(game, 'spread', names);

  const checks = [
    check('line', 'Sharp line moving its way', !!(sc && so) && lean != null, lineDir === lean, !(sc && so) || !L
      ? 'No sharp line move yet.'
      : lineMoved
        ? (lineDir === lean
          ? `The sharp line on ${L.name} went from ${fmtLine(L.openLine)} to ${fmtLine(L.line)}.`
          : `The sharp line moved away from ${L.name}, from ${fmtLine(L.openLine)} to ${fmtLine(L.line)}.`)
        : lineDir === lean
          ? `Same number, and the price on ${L.name} shortened from ${fmtOdds(L.open)} to ${fmtOdds(L.fair)}.`
          : lineDir ? `The sharp price moved away from ${L.name}.` : 'The sharp line has barely moved.'),
    check('exchange', 'Exchange price agrees', exNear && exChange != null && lean != null, exDir === lean, exChange == null || !L
      ? 'No exchange market on this spread.'
      : !exNear ? `The exchange is trading a different number, ${L.name} ${fmtLine(L.exLine)}.`
      : exDir === lean
        ? `The exchange price on ${L.name} is up ${Math.abs(exChange)}\u00a2 since it opened.`
        : exDir ? 'The exchange price has moved the other way.' : 'The exchange price has barely moved.'),
    bigCheck(big, L),
    check('price', 'A book beats the sharp line', fairP != null && bestP != null, beats, fairP == null || bestP == null || !L
      ? 'No sportsbook price to compare.'
      : beats
        ? `${L.bestBook || 'The best book'} has ${L.name} ${fmtLine(L.bestLine)} at ${fmtOdds(L.best)}. The sharp line is ${fmtLine(L.line)} at ${fmtOdds(L.fair)}.`
        : 'No book is offering better than the sharp line.'),
  ];

  const sharpKey = pinn?.fairSpreadBook || pinn?.fairBook || 'pinnacle';
  const books = Object.entries(pinn?.allSpreadBooks || {}).map(([key, b]) => {
    const isLive = key === 'polymarket' && exLive && exAwayLine != null && num(b.awayLine) === exAwayLine;
    return {
      key, name: b.name || key, sharp: key === sharpKey, live: isLive,
      a: { odds: isLive ? probToAmerican(exAway / 100) : num(b.away), line: fmtLine(b.awayLine) },
      b: { odds: isLive ? probToAmerican(1 - exAway / 100) : num(b.home), line: fmtLine(b.homeLine) },
    };
  });

  const side = lean === 'home' ? 'home' : 'away';
  const main = (pinn?.spreadHistory || []).filter((h) => h.isMain !== false && num(h.awayLine) != null);
  const pts = main.map((h) => (side === 'away' ? h.awayLine : -h.awayLine));
  const exPts = (ps?.priceHistory?.points || []).map(Number).filter(Number.isFinite);
  const flip = side0 && side0 !== side;
  const exSeries = flip ? exPts.map((v) => 100 - v) : exPts;
  const exNow = side === 'away' ? exAway : exAway == null ? null : 100 - exAway;

  return finish({
    market: 'spread', available: true, sides, lean, checks, books,
    colA: names.away, colB: names.home,
    flow: null,
    book: Array.isArray(tok) && tok[0] && side0
      ? { token: String(tok[0]), first: side0, rawLine: psLine, line: exNear ? null : `${side0 === 'away' ? names.away : names.home} ${fmtLine(psLine)}` }
      : null,
    chart: {
      name: (L || sides[0]).name,
      sharp: { points: pts, start: pts.length ? fmtLine(pts[0]) : null, end: pts.length ? fmtLine(pts[pts.length - 1]) : null, unit: 'line' },
      exchange: { points: exLive && exNow != null ? [...exSeries, exNow] : exSeries, start: exSeries.length ? fmtCents(exSeries[0]) : null, end: fmtCents(exNow), live: exLive, name: exAwayLine != null ? `${(L || sides[0]).name} ${fmtLine((L || sides[0]).exLine)}` : null },
    },
    limit: lim,
    big,
  });
}

/* ─────────────────────────────── Total ─────────────────────────────── */

function totalRead(game, pinn, kalshi, live) {
  const tc = pinn?.totalCurrent || null;
  const to = pinn?.totalOpener || null;
  const pt = game.polyTotal || null;
  const line = num(tc?.line) ?? num(pt?.line);
  if (line == null) return none('total');

  const overFirst = !pt?.outcomes || /^over/i.test(String(pt.outcomes[0]));
  let ex0 = num(pt?.probs?.[0]);
  let exLive = false;
  const tok = pt?.tokenIds;
  if (Array.isArray(tok) && live) {
    const t0 = num(live[tok[0]]);
    const t1 = num(live[tok[1]]);
    if (t0 != null) { ex0 = cents(t0); exLive = true; } else if (t1 != null) { ex0 = cents(1 - t1); exLive = true; }
  }
  const exOver = ex0 == null ? null : overFirst ? ex0 : 100 - ex0;
  const exLine = num(pt?.line);
  const exNear = exLine != null && Math.abs(exLine - line) <= EXCHANGE_LINE_NEAR;

  const tf = kalshi?.totalTradeFlow || null;
  const flowOk = !!tf && tf.tradeCount >= FLOW_MIN_TRADES && tf.sampleCash >= FLOW_MIN_CASH;

  const mk = (key) => {
    const over = key === 'over';
    const best = over ? pinn?.bestOver : pinn?.bestUnder;
    const moneyPct = flowOk ? num(over ? tf.overMoneyPct : tf.underMoneyPct) : null;
    return {
      key, name: over ? 'Over' : 'Under', full: over ? 'Over' : 'Under', line,
      label: `${over ? 'Over' : 'Under'} ${fmtTotalLine(line)}`,
      moneyPct,
      ticketPct: flowOk ? num(over ? tf.overTicketPct : tf.underTicketPct) : null,
      cash: moneyPct != null ? (tf.sampleCash * moneyPct) / 100 : null,
      fair: num(over ? tc?.overOdds : tc?.underOdds),
      open: num(over ? to?.overOdds : to?.underOdds),
      openLine: num(to?.line),
      best: num(best?.odds), bestLine: num(best?.line), bestBook: best?.book || null,
      ex: exOver == null ? null : over ? exOver : 100 - exOver,
      exLine, exLive, exNear,
    };
  };
  const sides = [mk('over'), mk('under')];

  let lineDir = null;
  let lineMoved = false;
  if (tc && to && num(tc.line) != null && num(to.line) != null) {
    const d = tc.line - to.line;
    if (d > 0) { lineDir = 'over'; lineMoved = true; } else if (d < 0) { lineDir = 'under'; lineMoved = true; } else {
      const a = impliedProb(tc.overOdds);
      const b = impliedProb(to.overOdds);
      if (a != null && b != null && Math.abs(a - b) >= 0.02) lineDir = a > b ? 'over' : 'under';
    }
  }
  const exChange = num(pt?.priceHistory?.change);
  const first = overFirst ? 'over' : 'under';
  const exDir = exNear && exChange != null && Math.abs(exChange) >= EXCHANGE_MOVE_MIN
    ? (exChange > 0 ? first : first === 'over' ? 'under' : 'over') : null;
  const moneyFav = flowOk ? (sides[0].moneyPct >= sides[1].moneyPct ? 'over' : 'under') : null;
  const ticketFav = flowOk ? (sides[0].ticketPct >= sides[1].ticketPct ? 'over' : 'under') : null;
  const lean = moneyFav || lineDir || exDir || null;
  const L = sides.find((s) => s.key === lean) || null;

  const split = flowOk && moneyFav !== ticketFav && Math.abs(sides[0].moneyPct - sides[0].ticketPct) >= SPLIT_MIN_POINTS;
  const fairP = impliedProb(L?.fair);
  const bestP = impliedProb(L?.best);
  const better = L && L.bestLine != null ? (L.key === 'over' ? L.bestLine < L.line : L.bestLine > L.line) : false;
  const beats = !!L && fairP != null && bestP != null && L.bestLine != null
    && ((L.bestLine === L.line && fairP - bestP > 0.0005) || (better && bestP <= fairP));
  const lim = limitRead((pinn?.history || []).map((h) => h.maxTotal));
  const big = bigBets(game, 'total', { over: 'Over', under: 'Under' });

  const checks = [
    ...(flowOk ? [check('split', 'Money against the crowd', true, split, split
      ? `${Math.round(L.moneyPct)}% of the money is on the ${L.name} with only ${Math.round(L.ticketPct)}% of the tickets.`
      : 'Money and tickets are on the same side.')] : []),
    check('line', 'Sharp line moving its way', !!(tc && to) && lean != null, lineDir === lean, !(tc && to) || !L
      ? 'No sharp line move yet.'
      : lineMoved
        ? (lineDir === lean
          ? `The sharp total went from ${fmtTotalLine(to.line)} to ${fmtTotalLine(tc.line)}.`
          : `The sharp total moved the other way, from ${fmtTotalLine(to.line)} to ${fmtTotalLine(tc.line)}.`)
        : lineDir === lean
          ? `Same number, and the price on the ${L.name} shortened from ${fmtOdds(L.open)} to ${fmtOdds(L.fair)}.`
          : lineDir ? `The sharp price moved away from the ${L.name}.` : 'The sharp total has barely moved.'),
    check('exchange', 'Exchange price agrees', exNear && exChange != null && lean != null, exDir === lean, exChange == null || !L
      ? 'No exchange market on this total.'
      : !exNear ? `The exchange is trading a different number, ${fmtTotalLine(exLine)}.`
      : exDir === lean
        ? `The exchange price on the ${L.name} is up ${Math.abs(exChange)}\u00a2 since it opened.`
        : exDir ? 'The exchange price has moved the other way.' : 'The exchange price has barely moved.'),
    bigCheck(big, L, 'the '),
    check('price', 'A book beats the sharp line', fairP != null && bestP != null, beats, fairP == null || bestP == null || !L
      ? 'No sportsbook price to compare.'
      : beats
        ? `${L.bestBook || 'The best book'} has ${L.name} ${fmtTotalLine(L.bestLine)} at ${fmtOdds(L.best)}. The sharp line is ${fmtTotalLine(L.line)} at ${fmtOdds(L.fair)}.`
        : 'No book is offering better than the sharp line.'),
  ];

  const sharpKey = pinn?.fairTotalBook || pinn?.fairBook || 'pinnacle';
  const books = Object.entries(pinn?.allTotalBooks || {}).map(([key, b]) => {
    const isLive = key === 'polymarket' && exLive && exLine != null && num(b.line) === exLine;
    return {
      key, name: b.name || key, sharp: key === sharpKey, live: isLive,
      a: { odds: isLive ? probToAmerican(exOver / 100) : num(b.over), line: fmtTotalLine(b.line) },
      b: { odds: isLive ? probToAmerican(1 - exOver / 100) : num(b.under), line: fmtTotalLine(b.line) },
    };
  });

  const main = (pinn?.totalHistory || []).filter((h) => h.isMain !== false && num(h.line) != null);
  const pts = main.map((h) => h.line);
  const exPts = (pt?.priceHistory?.points || []).map(Number).filter(Number.isFinite);
  const wantOver = lean !== 'under';
  const exSeries = wantOver === overFirst ? exPts : exPts.map((v) => 100 - v);
  const exNow = exOver == null ? null : wantOver ? exOver : 100 - exOver;

  return finish({
    market: 'total', available: true, sides, lean, checks, books,
    colA: 'Over', colB: 'Under',
    flow: flowOk ? { trades: tf.tradeCount, cash: tf.sampleCash, source: 'Kalshi' } : null,
    book: Array.isArray(tok) && tok[0]
      ? { token: String(tok[0]), first: overFirst ? 'over' : 'under', rawLine: exLine, line: exNear || exLine == null ? null : `Total ${fmtTotalLine(exLine)}` }
      : null,
    chart: {
      name: 'the total',
      sharp: { points: pts, start: pts.length ? fmtTotalLine(pts[0]) : null, end: pts.length ? fmtTotalLine(pts[pts.length - 1]) : null, unit: 'line' },
      exchange: { points: exLive && exNow != null ? [...exSeries, exNow] : exSeries, start: exSeries.length ? fmtCents(exSeries[0]) : null, end: fmtCents(exNow), live: exLive, name: `${wantOver ? 'Over' : 'Under'}${exLine != null ? ` ${fmtTotalLine(exLine)}` : ''}` },
    },
    limit: lim,
    big,
  });
}

/* ───────────────────────────── The board ───────────────────────────── */

/** Every game, with a read for each of its three markets. */
export function buildSignalRows({ games, pinnacleHistory, polyData, kalshiData, live = null, now = Date.now(), only = null }) {
  const items = joinSplitGames((games || []).map((g) => {
    const pinn = lookupPinnGame(pinnacleHistory, g.sport, g.key) || null;
    const poly = polyData?.[g.sport]?.[g.key] || null;
    // A game only one exchange lists has no full names of its own.
    const game = poly || !pinn?.awayTeam ? g : { ...g, away: pinn.awayTeam, home: pinn.homeTeam };
    return { game, pinn, poly, kalshi: kalshiData?.[g.sport]?.[g.key] || null, names: sideNames(game) };
  }));
  const rows = [];
  for (const { game, pinn, poly, kalshi, names } of items) {
    const startMs = startOf(pinn, poly);
    const day = dayBucket(startMs ?? NaN, now);
    if (day === 'past') continue;
    if (only && !only.has(`${game.sport}_${game.key}`)) continue;
    rows.push({
      key: `${game.sport}_${game.key}`,
      sport: game.sport,
      game, pinn, poly, names,
      startMs,
      day,
      volume: game.volume || 0,
      hasBooks: !!pinn?.current,
      reads: {
        ml: mlRead(game, pinn, poly, live, names),
        spread: spreadRead(game, pinn, live, names),
        total: totalRead(game, pinn, kalshi, live),
      },
    });
  }
  return rows;
}

/** Exchange tokens for the rows on screen, all three markets. */
export function liveTokens(rows, max = 400) {
  const out = [];
  for (const r of rows || []) {
    const p = r.poly;
    for (const m of [p?.polyMl, p?.polySpread, p?.polyTotal]) {
      const t = m?.tokenIds?.[0];
      if (t) out.push(String(t));
      if (out.length >= max) return out;
    }
  }
  return out;
}

const BUCKETS = [
  { id: 'strong', title: 'Strong', note: '3 or more signals agree' },
  { id: 'building', title: 'Building', note: '2 signals agree' },
  { id: 'early', title: 'Early', note: '1 signal' },
];

export const SIGNAL_SORTS = [
  { id: 'signal', label: 'Signal' },
  { id: 'time', label: 'Start time' },
  { id: 'volume', label: 'Volume' },
];

export const SIGNAL_DAYS = [
  { id: 'today', label: 'Today' },
  { id: 'live', label: 'Live' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'later', label: 'Later' },
];

const byStart = (a, b) => (a.startMs ?? Infinity) - (b.startMs ?? Infinity) || b.volume - a.volume;

function fold(id, title, note, level, rows) {
  const keep = rows.length > GROUP_KEEP + 2 ? rows.slice(0, GROUP_KEEP) : rows;
  const folded = rows.slice(keep.length);
  return { id, title, note, level, rows: keep, folded, foldLabel: folded.length ? `Show ${folded.length} more` : null };
}

/**
 * The list for one market: the chosen sports and day, grouped and ordered.
 * `sports` is a Set of sport codes, or null or empty for every sport.
 */
export function planSignals(rows, { market = 'ml', sports = null, day = 'today', sort = 'signal', now = Date.now() } = {}) {
  const all = (rows || []).filter((r) => r.reads[market]?.available);
  const inDay = all.filter((r) => r.day === day);
  const sportCounts = {};
  for (const r of inDay) sportCounts[r.sport] = (sportCounts[r.sport] || 0) + 1;
  const dayCounts = { today: 0, live: 0, tomorrow: 0, later: 0 };
  const chosen = sports && sports.size > 0 ? sports : null;
  for (const r of all) {
    if (!chosen || chosen.has(r.sport)) dayCounts[r.day] = (dayCounts[r.day] || 0) + 1;
  }
  const list = inDay.filter((r) => !chosen || chosen.has(r.sport));
  const read = (r) => r.reads[market];
  const loud = list.filter((r) => read(r).bucket !== 'quiet');
  const quiet = list.filter((r) => read(r).bucket === 'quiet').sort((a, b) => Number(b.hasBooks) - Number(a.hasBooks) || byStart(a, b));

  let groups = [];
  if (sort === 'time') {
    const hour = 3600 * 1000;
    const slots = day === 'today'
      ? [['hour', 'Next hour', (r) => r.startMs != null && r.startMs - now <= hour], ['rest', 'Later today', () => true]]
      : [[day, day === 'live' ? 'Live now' : day === 'tomorrow' ? 'Tomorrow' : 'Later', () => true]];
    const left = [...loud].sort(byStart);
    for (const [id, title, test] of slots) {
      const mine = left.filter(test);
      for (const r of mine) left.splice(left.indexOf(r), 1);
      if (mine.length) groups.push(fold(id, title, `${mine.length} ${mine.length === 1 ? 'game' : 'games'}`, null, mine));
    }
  } else if (sort === 'volume') {
    const mine = [...loud].sort((a, b) => b.volume - a.volume || byStart(a, b));
    if (mine.length) groups.push(fold('volume', 'Most traded', `${mine.length} ${mine.length === 1 ? 'game' : 'games'}`, null, mine));
  } else {
    groups = BUCKETS.map((b) => {
      const mine = loud.filter((r) => read(r).bucket === b.id).sort((a, c) => read(c).met - read(a).met || byStart(a, c));
      return mine.length ? fold(b.id, b.title, `${b.note} \u00b7 ${mine.length} ${mine.length === 1 ? 'game' : 'games'}`, b.id === 'strong' ? 3 : b.id === 'building' ? 2 : 1, mine) : null;
    }).filter(Boolean);
  }

  const volume = list.reduce((s, r) => s + r.volume, 0);
  return {
    groups,
    quiet,
    quietLabel: quiet.length ? `${quiet.length} more with no signal yet` : null,
    first: groups[0]?.rows[0] || quiet[0] || null,
    sportCounts,
    dayCounts,
    summary: { games: list.length, signals: loud.length, strong: loud.filter((r) => read(r).bucket === 'strong').length, volume },
  };
}

/** The number a row leads with: money share, then the line, then the price. */
export function rowHeadline(read) {
  const L = read.leanSide;
  if (!L) {
    const s = read.sides[0];
    if (!s) return null;
    if (read.market === 'ml') return s.fair != null ? { big: fmtOdds(s.fair), cap: `${s.name} sharp line` } : s.ex != null ? { big: fmtCents(s.ex), cap: `${s.name} exchange` } : null;
    return { big: read.market === 'total' ? fmtTotalLine(s.line) : fmtLine(s.line), cap: read.market === 'total' ? 'total' : s.name };
  }
  if (L.moneyPct != null) return { big: `${Math.round(L.moneyPct)}%`, cap: 'of the money' };
  if (read.market === 'ml') {
    if (L.fair != null) return { big: fmtOdds(L.fair), cap: L.open != null && L.open !== L.fair ? `from ${fmtOdds(L.open)}` : 'sharp line' };
    return L.ex != null ? { big: fmtCents(L.ex), cap: 'exchange price' } : null;
  }
  const fmt = read.market === 'total' ? fmtTotalLine : fmtLine;
  if (L.openLine != null && L.openLine !== L.line) return { big: fmt(L.line), cap: `from ${fmt(L.openLine)}` };
  if (L.fair != null) return { big: fmtOdds(L.fair), cap: L.open != null && L.open !== L.fair ? `from ${fmtOdds(L.open)}` : 'sharp price' };
  return L.ex != null && L.exNear ? { big: fmtCents(L.ex), cap: 'exchange price' } : { big: fmt(L.line), cap: read.market === 'total' ? 'total' : 'spread' };
}
