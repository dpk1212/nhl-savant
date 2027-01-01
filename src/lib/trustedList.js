/**
 * Trusted list. From 2026-11-20.
 *
 * Every morning each wallet gets one score per market, from graded bets
 * dated before that morning. The score has two parts, both in points of
 * edge per bet.
 *
 * Price. How far the Pinnacle fair line moved toward the wallet after it
 * was first seen, with the situation taken out: the average move for that
 * market, that first-sight edge, and that price. Learned on moneylines and
 * spreads in every sport, counted from 8 taped bets, at half weight at 25.
 * Each market then scales it by how much of it has shown up in that
 * market's own line moves so far.
 *
 * Results. The wallet's win rate against its own prices in this market,
 * minus the market's average wallet, kept in proportion to how much
 * lasting wallet-to-wallet spread the market has shown so far.
 *
 * A wallet is rated at 8 bets in the market, or a kept price read. Its
 * standing is the share of scores on earlier rated NHL, NBA, NFL, and
 * CFB bets in that market that sit below it. Standing of 0.80 or more is
 * trusted. The standing needs 300 earlier scores.
 *
 * One bet is one wallet, game, and market: the largest ticket. A copy of
 * the same side and line is dropped. Wins and losses only. The same two
 * teams more than a day apart are two games.
 *
 * To count on a side a trusted wallet also has to be profitable there:
 * 10 or more graded bets in that sport and that market before the
 * morning, and up in units on them at 1 unit a bet at its own prices.
 * The line read alone let a losing wallet onto the moneyline list.
 *
 * Moneylines also read a wider count: every trusted wallet with 10 or
 * more graded bets in that sport and market, up or down. A moneyline
 * that is ahead on the wider count but not on the profitable one is
 * staked at half (v13MlPath.js). A wallet with under 10 bets there
 * counts on neither.
 *
 * A side's count is the trusted wallets on it minus the trusted wallets
 * on the other side. A wallet on both sides counts on its larger ticket.
 *
 * Moneylines read the list in every sport. Spreads read it on NBA, NFL,
 * and CFB. The trusted totals count lost to its own prices on the test,
 * so no totals stake reads it. It is stamped for the record only. Totals
 * read the sport records below instead.
 *
 * Record. From 2026-11-22 a spread side also adds up records. A wallet's
 * record is its spread results against its own prices, every sport,
 * before the morning: wins minus the wins its prices implied, over the
 * luck in that many bets. It needs 10 spread bets. Every wallet with a
 * record is stored, trusted or not, so a side can add the records on it
 * and take away the records against it (trustedSpreadPath.js).
 *
 * Sport record. From 2026-11-23 a total reads one sport at a time. A
 * wallet with 10 or more graded totals bets in a sport has a sport
 * record there: the same sum as the record, on that sport's totals only,
 * and whether it is up in units on them. Every such wallet is stored,
 * trusted or not (trustedTotalPath.js).
 *
 * Sport door. From 2026-11-25, moneylines outside NHL, NBA, NFL, and CFB.
 * The standing is set on those four sports and the price read needs a
 * sharp book, so a wallet that only bets tennis, CS2, LoL, UFC, CBB, MLB,
 * WNBA, or soccer could not get on the list however well it beat its own
 * market. The door reads that market instead. On each of the wallet's
 * earlier moneyline and spread bets in the sport that we first saw before
 * the start, its closing read is the price the last other tracked wallet
 * paid on that same market before the start, turned to the wallet's side,
 * minus the price the wallet paid, held to 10 points either way. The
 * sport score is the average of those reads times reads / (reads + 25).
 * With 12 or more reads and a score of 0.45 points or more, the wallet
 * counts on that sport's moneylines exactly as a trusted wallet does: it
 * still needs 10 graded moneylines there to count and has to be up in
 * units there to count as profitable. A wallet whose stored price is a
 * flat 50 cents on nearly every bet has no reads and gives none.
 *
 * Sport read. From 2026-12-19, moneylines. The price read above pools a
 * wallet's moneylines and spreads in every sport. The sport read is the
 * same number on the wallet's moneylines in one sport only: the average
 * of its line moves there with the situation taken out, times
 * bets / (bets + 25), from 8 taped moneylines in that sport. A wallet
 * with a sport read of 0.296 points or more is skilled on that sport's
 * moneylines, trusted or not. The list stores those wallets and
 * mlSkillRung.js counts them on a side. Nothing else reads them. A sport
 * with no sharp-book tape gives no read.
 *
 * Star level. From 2026-12-28, moneylines. A wallet's level in a sport is
 * how far its graded moneyline results there sit above the prices it
 * paid, in luck swings: the sum of won minus price over the root of the
 * summed price variance, on 30 or more bets dated before the morning.
 * Every wallet with a level is stored, trusted or not, one row a wallet.
 * mlStar.js reads it to sort the moneylines with at most one trusted
 * wallet on the side. Nothing else reads it.
 */

export const TRUSTED_LIST_FROM = '2026-11-20';
export const TRUSTED_LIST_VERSION = 8;
export const TRUSTED_LIST_BAR = 0.8;
export const TRUSTED_LIST_MIN_PRIOR = 300;
/** Graded bets in the sport and market before a trusted wallet counts there. */
export const TRUSTED_SPORT_MIN_BETS = 10;
/** Graded bets in the market, every sport, before a wallet has a record. */
export const TRUSTED_RECORD_MIN_BETS = 10;
/** The markets whose records are stored and added up on a side. */
export const TRUSTED_RECORD_MARKETS = Object.freeze(['SPREAD']);
/** The markets whose records are also stored one sport at a time. */
export const TRUSTED_SPORT_RECORD_MARKETS = Object.freeze(['TOTAL']);
export const TRUSTED_LIST_MARKETS = Object.freeze(['ML', 'SPREAD', 'TOTAL']);
export const TRUSTED_LIST_SPORTS = Object.freeze(['NHL', 'NBA', 'NFL', 'CFB']);

const LINE_MARKETS = new Set(['ML', 'SPREAD']);
const STANDING_SPORTS = new Set(TRUSTED_LIST_SPORTS);
const HALF_WEIGHT = 25;
const MIN_BETS = 8;
const RESULT_MIN_BETS = 5;
const SLOPE_MIN = 500;
const SLOPE_DEFAULT = 0.8;
const SLOPE_MAX = 1.2;

/** First morning the sport door counts a wallet. */
export const SPORT_DOOR_FROM = '2026-11-25';
/** The sport score a wallet needs, as a share of a dollar: 0.45 points. */
export const SPORT_DOOR_BAR = 0.0045;
/** Closing reads in the sport before the score is read at all. */
export const SPORT_DOOR_MIN_READS = 12;
/** The only market the door opens. */
export const SPORT_DOOR_MARKET = 'ML';
const SPORT_DOOR_HALF_WEIGHT = 25;

/** First morning the list carries the sport read. */
export const ML_SKILL_LIST_FROM = '2026-12-19';
/** The only market the sport read is kept on. */
export const ML_SKILL_MARKET = 'ML';
/**
 * The sport read a wallet needs, as a share of a dollar: 0.296 points.
 * It is the top-fifth cut of the pooled price read on every bet before
 * 2026-11-20 (research step 294).
 */
export const ML_SKILL_BAR = 0.00296;

/** First morning the list carries the moneyline star level. */
export const ML_STAR_LIST_FROM = '2026-12-28';
/** The only market the star level is kept on. */
export const ML_STAR_MARKET = 'ML';
/** A level is kept from this many graded moneyline bets in one sport. */
export const ML_STAR_MIN_BETS = 30;
const SPORT_DOOR_CLIP = 0.1;
/** A later ticket has to be this many seconds after the wallet's own. */
const SPORT_DOOR_GAP_SECONDS = 60;
const FLAT_PRICE_MIN_ROWS = 10;
const FLAT_PRICE_SHARE = 0.9;

let listIndex = new Map();

export function isTrustedListLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= TRUSTED_LIST_FROM;
}

export function isSportDoorLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= SPORT_DOOR_FROM;
}

export function isMlSkillListLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= ML_SKILL_LIST_FROM;
}

export function isMlStarListLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= ML_STAR_LIST_FROM;
}

export function setTrustedList(index) {
  listIndex = index instanceof Map ? index : new Map();
}

export function trustedListIndex() {
  return listIndex;
}

/**
 * False when this morning's list did not build. An empty list is not a
 * list, and neither is one that carries records but no trusted wallet.
 */
export function trustedListReady(list = null) {
  const index = list instanceof Map ? list : listIndex;
  for (const info of index.values()) {
    if (info?.trusted === true) return true;
  }
  return false;
}

export function normTrustedSport(sport) {
  const u = String(sport || '').toUpperCase();
  if (u === 'NCAAF' || u === 'NCAAFB') return 'CFB';
  if (u === 'NCAAB' || u === 'NCAAMB') return 'CBB';
  return u;
}

export function normTrustedMarket(market) {
  const u = String(market || '').toUpperCase();
  if (u === 'ML' || u === 'MONEYLINE' || u === 'H2H') return 'ML';
  if (u.includes('SPREAD')) return 'SPREAD';
  if (u.includes('TOTAL')) return 'TOTAL';
  return u;
}

/** NHL, NBA, NFL, CFB: the sports whose scores set the standing. */
export function trustedListSport(sport) {
  return STANDING_SPORTS.has(normTrustedSport(sport));
}

export function trustedWalletId(row) {
  return String(row?.walletShort || row?.wallet || '').slice(-6).toLowerCase();
}

function listKey(market, wallet) {
  return `${market}|${wallet}`;
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function americanToProb(a) {
  if (a == null || !Number.isFinite(a) || a === 0) return null;
  return a < 0 ? -a / (-a + 100) : 100 / (a + 100);
}

function byDate(a, b) {
  if (a.date < b.date) return -1;
  if (a.date > b.date) return 1;
  return 0;
}

function dayNumber(date) {
  const t = Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round(t / 86400000) : null;
}

/** A stored time as seconds: an ISO string, seconds, milliseconds, or a Firestore timestamp. */
function toSeconds(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v <= 0) return null;
    return v > 1e11 ? v / 1000 : v;
  }
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) return n > 0 ? (n > 1e11 ? n / 1000 : n) : null;
    const t = Date.parse(v);
    return Number.isFinite(t) ? t / 1000 : null;
  }
  if (typeof v.toMillis === 'function') {
    const ms = v.toMillis();
    return Number.isFinite(ms) ? ms / 1000 : null;
  }
  return num(v.seconds) ?? num(v._seconds);
}

function walletSix(d) {
  return String(d?.walletShort || d?.wallet || '').slice(-6).toLowerCase();
}

/** The price the wallet paid when we first saw the ticket: the first gate's offer, else the stored price. */
function firstSightPrice(d) {
  const log = Array.isArray(d?.ticketTapeLog) ? d.ticketTapeLog : null;
  const first = log ? log.find((g) => g && g.gate === 'first') : null;
  const offer = first ? americanToProb(num(first.offer)) : null;
  if (offer) return offer;
  if (d?.avgPrice == null || d.avgPrice === '') return null;
  const ap = Number(d.avgPrice);
  return Number.isFinite(ap) ? ap : null;
}

function inPriceRange(p) {
  return p != null && p > 0.02 && p < 0.98;
}

/**
 * Our own price path on every market: each tracked ticket first seen
 * before the start, in the order we saw them. Also the wallets whose
 * stored price is a flat 50 cents on nearly every row. They are not
 * taking a side at a price, so they neither set a close nor get a read.
 */
function houseTape(rows, cut) {
  const priced = new Map();
  for (const d of rows || []) {
    if (!d || d.postponed === true) continue;
    if (cut && String(d.date || '') >= cut) continue;
    if (d.avgPrice == null || d.avgPrice === '') continue;
    const w6 = walletSix(d);
    if (!w6) continue;
    const c = priced.get(w6) || { n: 0, flat: 0 };
    c.n += 1;
    if (Math.abs(Number(d.avgPrice) - 0.5) < 1e-9) c.flat += 1;
    priced.set(w6, c);
  }
  const flat = new Set();
  for (const [w6, c] of priced) {
    if (c.n >= FLAT_PRICE_MIN_ROWS && c.flat / c.n >= FLAT_PRICE_SHARE) flat.add(w6);
  }
  const tape = new Map();
  for (const d of rows || []) {
    if (!d || d.postponed === true) continue;
    if (cut && String(d.date || '') >= cut) continue;
    const cond = d.conditionId ? String(d.conditionId) : null;
    const asset = d.asset ? String(d.asset) : null;
    if (!cond || !asset) continue;
    const w6 = walletSix(d);
    if (!w6 || flat.has(w6)) continue;
    const fs = toSeconds(d.firstSeen);
    const ct = toSeconds(d.commenceTime);
    if (fs == null || ct == null || fs >= ct) continue;
    const p1 = firstSightPrice(d);
    if (!inPriceRange(p1)) continue;
    if (!tape.has(cond)) tape.set(cond, []);
    tape.get(cond).push({ fs, asset, p1, w6 });
  }
  for (const list of tape.values()) {
    list.sort((a, b) => a.fs - b.fs
      || (a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : 0)
      || a.p1 - b.p1
      || (a.w6 < b.w6 ? -1 : a.w6 > b.w6 ? 1 : 0));
  }
  return { tape, flat };
}

/**
 * The closing read on one kept bet: the price the last other tracked
 * wallet paid on that market before the start, turned to this side,
 * minus the price this wallet paid. Null when we first saw the ticket at
 * or after the start, when no other wallet came later, or on a flat wallet.
 */
function houseRead(b, house) {
  if (!b.cond || !b.asset || b.fs == null || b.ct == null || b.fs >= b.ct) return null;
  if (!inPriceRange(b.p1) || house.flat.has(b.w6)) return null;
  let last = null;
  for (const t of house.tape.get(b.cond) || []) {
    if (t.fs > b.fs + SPORT_DOOR_GAP_SECONDS && t.w6 !== b.w6) last = t;
  }
  if (!last) return null;
  return (last.asset === b.asset ? last.p1 : 1 - last.p1) - b.p1;
}

/**
 * Graded position rows to bets. Rows need wallet, date, sport, marketType,
 * gameKey, side, avgPrice, invested, result, and ticketTapeLog. The sport
 * door also reads conditionId, asset, firstSeen, and commenceTime; a row
 * without them has no closing read. With `asOf`, a row dated that morning
 * or later is not read at all, so a later ticket cannot change which
 * earlier ticket is kept.
 */
export function trustedListBets(rows, asOf = null) {
  const raw = [];
  const cut = typeof asOf === 'string' && asOf.length >= 10 ? asOf : null;
  const house = houseTape(rows, cut);
  for (const d of rows || []) {
    if (!d || d.postponed === true) continue;
    if (cut && String(d.date || '') >= cut) continue;
    const r = String(d.result || '').toUpperCase();
    const won = r === 'WIN' ? 1 : r === 'LOSS' ? 0 : null;
    if (won == null) continue;
    const price = Number(d.avgPrice);
    if (!(price > 0 && price < 1)) continue;
    const invested = Number(d.invested);
    if (!(invested > 0)) continue;
    const wallet = String(d.wallet || '').toLowerCase();
    const gameKey = String(d.gameKey || '').toLowerCase();
    if (!wallet || !gameKey) continue;
    const market = normTrustedMarket(d.marketType);
    const line = market === 'SPREAD'
      ? num(d.spreadLine) ?? num(d.entryLine)
      : market === 'TOTAL' ? num(d.totalLine) ?? num(d.entryLine) : null;
    let p0 = null;
    let fair0 = null;
    let h0 = null;
    let fairC = null;
    let hC = null;
    const log = Array.isArray(d.ticketTapeLog) ? d.ticketTapeLog : null;
    if (log) {
      const first = log.find((g) => g && g.gate === 'first');
      if (first) {
        h0 = num(first.hoursOut);
        p0 = americanToProb(num(first.offer));
        if (h0 != null && h0 > 0) fair0 = americanToProb(num(first.fair));
      }
      let best = null;
      for (const g of log) {
        if (!g) continue;
        const h = num(g.hoursOut);
        const fp = americanToProb(num(g.fair));
        if (h == null || h <= 0 || fp == null || g.gate === 'grade') continue;
        if (!best || h < best.h) best = { h, fp };
      }
      if (best) {
        fairC = best.fp;
        hC = best.h;
      }
    }
    const u = String(d.sport || '').toUpperCase();
    raw.push({
      id: d._id ?? d.id ?? null,
      date: String(d.date || ''),
      sport: u === 'NCAAF' || u === 'NCAAFB' ? 'CFB' : u,
      market,
      wallet,
      w6: String(d.walletShort || wallet).slice(-6).toLowerCase(),
      gameKey,
      side: String(d.side || '').toLowerCase(),
      line,
      price,
      won,
      invested,
      p0,
      fair0,
      h0,
      fairC,
      hC,
      cond: d.conditionId ? String(d.conditionId) : null,
      asset: d.asset ? String(d.asset) : null,
      fs: toSeconds(d.firstSeen),
      ct: toSeconds(d.commenceTime),
      p1: firstSightPrice(d),
    });
  }
  raw.sort((a, b) => byDate(a, b) || b.invested - a.invested);
  // One wallet, matchup, and market, in date order. A gap of more than a
  // day starts a new game: the same teams met again.
  const matchups = new Map();
  for (const r of raw) {
    const k = [r.wallet, r.sport, r.gameKey, r.market].join('|');
    if (!matchups.has(k)) matchups.set(k, []);
    matchups.get(k).push(r);
  }
  const bets = [];
  for (const list of matchups.values()) {
    let game = [];
    let last = null;
    const close = () => {
      if (!game.length) return;
      const seen = new Map();
      for (const r of game) {
        const k = `${r.side}|${r.line ?? ''}`;
        if (!seen.has(k)) seen.set(k, r);
      }
      const kept = [...seen.values()];
      kept.sort((a, b) => b.invested - a.invested || (a.date < b.date ? -1 : 1));
      bets.push(kept[0]);
      game = [];
    };
    for (const r of list) {
      const day = dayNumber(r.date);
      if (last != null && day != null && day - last > 1) close();
      game.push(r);
      if (day != null) last = day;
    }
    close();
  }
  const out = bets.filter((b) => TRUSTED_LIST_MARKETS.includes(b.market));
  for (const b of out) {
    b.tape = b.fairC != null && b.fair0 != null && b.p0 != null && b.h0 > 0 && b.hC < b.h0;
    if (b.tape) {
      b.lead = b.fairC - b.fair0;
      b.ev0 = b.fair0 - b.p0;
    }
    b.house = houseRead(b, house);
  }
  out.sort((a, b) => byDate(a, b) || (a.gameKey < b.gameKey ? -1 : 1));
  return out;
}

function edgeBand(b) {
  if (b.ev0 < -0.03) return 0;
  if (b.ev0 < -0.015) return 1;
  if (b.ev0 < -0.005) return 2;
  if (b.ev0 < 0.005) return 3;
  if (b.ev0 < 0.015) return 4;
  if (b.ev0 < 0.03) return 5;
  return 6;
}

function fairBand(b) {
  if (b.fair0 < 0.3) return 0;
  if (b.fair0 < 0.45) return 1;
  if (b.fair0 < 0.55) return 2;
  if (b.fair0 < 0.7) return 3;
  return 4;
}

/**
 * Lasting wallet-to-wallet spread in results. Each wallet's edge is
 * S / n with luck variance V / n². Returns the best-fit mean and spread.
 */
export function fitResultSpread(wallets, minN = RESULT_MIN_BETS) {
  const rows = [];
  for (const w of wallets) {
    if (w.n >= minN) rows.push({ e: w.S / w.n, s2: w.V / (w.n * w.n) });
  }
  if (rows.length < 8) return null;
  const at = (tau) => {
    const t2 = tau * tau;
    let sw = 0;
    let swe = 0;
    for (const r of rows) {
      const w = 1 / (t2 + r.s2);
      sw += w;
      swe += w * r.e;
    }
    const mu = swe / sw;
    let L = 0;
    for (const r of rows) {
      const v = t2 + r.s2;
      L += -0.5 * (Math.log(v) + ((r.e - mu) * (r.e - mu)) / v);
    }
    return { L, mu };
  };
  let best = { tau: 0, ...at(0) };
  for (let tau = 0.001; tau <= 0.2; tau += 0.001) {
    const r = at(tau);
    if (r.L > best.L) best = { tau, ...r };
  }
  return { tau: best.tau, mu: best.mu };
}

function below(sorted, v) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function keptLine(w) {
  if (!w || w.n < MIN_BETS) return null;
  return (w.sum / w.n) * (w.n / (w.n + HALF_WEIGHT));
}

function newState() {
  const state = {
    cells: new Map(), line: new Map(), ids: new Map(), sport: new Map(), house: new Map(),
    sportLine: new Map(),
    rec: {}, slope: {}, prior: {},
  };
  for (const m of TRUSTED_LIST_MARKETS) {
    state.rec[m] = new Map();
    state.slope[m] = { sxx: 0, sxy: 0, n: 0 };
    state.prior[m] = [];
  }
  return state;
}

/** A wallet's record in one sport and market: bets, and units at 1 unit a bet. */
function sportRecord(state, wallet, market, sport) {
  return state.sport.get(wallet)?.get(`${market}|${sport}`) || null;
}

function profitableRecord(r) {
  return !!r && r.n >= TRUSTED_SPORT_MIN_BETS && r.u > 0;
}

/** The sports where this wallet is profitable in this market, sorted. */
function profitableSports(state, wallet, market) {
  const out = [];
  for (const [key, r] of state.sport.get(wallet) || []) {
    const [m, sport] = key.split('|');
    if (m === market && profitableRecord(r)) out.push(sport);
  }
  return out.sort();
}

/**
 * One sport at a time: the wallet's record on that sport's bets in this
 * market, the bets, and whether it is up in units. A sport needs 10 bets.
 */
function sportRecords(state, wallet, market) {
  const out = {};
  for (const [key, r] of state.sport.get(wallet) || []) {
    const [m, sport] = key.split('|');
    if (m !== market || !sport || r.n < TRUSTED_SPORT_MIN_BETS) continue;
    out[sport] = { z: r.V > 0 ? r.S / Math.sqrt(r.V) : null, n: r.n, up: r.u > 0 };
  }
  return out;
}

/** The sports where this wallet has 10 or more bets in this market, up or down, sorted. */
/**
 * The star level: how far a wallet's moneyline results in one sport sit
 * above the prices it paid there, in luck swings (the sum of won minus
 * price, over the root of the summed price variance). Every wallet, on
 * the list or not, one level a sport, from ML_STAR_MIN_BETS graded bets
 * dated before the morning.
 */
function starLevels(state, wallet) {
  const out = {};
  for (const [key, r] of state.sport.get(wallet) || []) {
    const [m, sport] = key.split('|');
    if (m !== ML_STAR_MARKET || !sport || r.n < ML_STAR_MIN_BETS || !(r.V > 0)) continue;
    out[sport] = { z: r.S / Math.sqrt(r.V), n: r.n };
  }
  return out;
}

function playedSports(state, wallet, market) {
  const out = [];
  for (const [key, r] of state.sport.get(wallet) || []) {
    const [m, sport] = key.split('|');
    if (m === market && r.n >= TRUSTED_SPORT_MIN_BETS) out.push(sport);
  }
  return out.sort();
}

/**
 * Results against the wallet's own prices in one market, in units of
 * luck: sum of (won − price) over the square root of sum of
 * price × (1 − price). Null under 10 bets.
 */
function recordOf(r) {
  if (!r || r.n < TRUSTED_RECORD_MIN_BETS || !(r.V > 0)) return null;
  return r.S / Math.sqrt(r.V);
}

function morningParams(state) {
  const par = {};
  for (const m of TRUSTED_LIST_MARKETS) {
    const fit = fitResultSpread([...state.rec[m].values()]);
    const s = state.slope[m];
    par[m] = {
      tau: fit ? fit.tau : 0,
      mu: fit ? fit.mu : 0,
      k: s.n >= SLOPE_MIN && s.sxx > 0
        ? Math.max(0, Math.min(SLOPE_MAX, s.sxy / s.sxx))
        : SLOPE_DEFAULT,
      sorted: [...state.prior[m]].sort((a, b) => a - b),
    };
  }
  return par;
}

function scoreWallet(state, par, wallet, market) {
  const r = state.rec[market].get(wallet);
  const kl = keptLine(state.line.get(wallet));
  const p = par[market];
  let results = 0;
  if (r && r.n >= RESULT_MIN_BETS && p.tau > 0) {
    const s2 = r.V / (r.n * r.n);
    results = ((p.tau * p.tau) / (p.tau * p.tau + s2)) * (r.S / r.n - p.mu);
  }
  const price = kl == null ? 0 : p.k * kl;
  const score = results + price;
  const rated = !!((r && r.n >= MIN_BETS) || kl != null);
  const have = p.sorted.length;
  const standing = have >= TRUSTED_LIST_MIN_PRIOR ? below(p.sorted, score) / have : null;
  return {
    score,
    price,
    results,
    rated,
    n: r ? r.n : 0,
    kl,
    standing,
    trusted: rated && standing != null && standing >= TRUSTED_LIST_BAR,
    record: recordOf(r),
  };
}

/** One day's bets, scored on that morning, then added to the books. */
function absorbDay(state, par, todays, onBet) {
  const scores = [];
  for (const b of todays) {
    const sc = scoreWallet(state, par, b.wallet, b.market);
    b.kl = sc.kl;
    if (b.tape) {
      const c = state.cells.get(`${b.market}|${edgeBand(b)}|${fairBand(b)}`);
      b.resid = b.lead - (c ? c.sum / (c.n + 20) : 0);
    }
    if (STANDING_SPORTS.has(b.sport) && sc.rated) scores.push([b.market, sc.score]);
    if (onBet) onBet(b, sc, sportRecord(state, b.wallet, b.market, normTrustedSport(b.sport)));
  }
  for (const [m, s] of scores) state.prior[m].push(s);
  for (const b of todays) {
    if (b.tape) {
      const k = `${b.market}|${edgeBand(b)}|${fairBand(b)}`;
      const c = state.cells.get(k) || { n: 0, sum: 0 };
      c.n += 1;
      c.sum += b.lead;
      state.cells.set(k, c);
      if (b.kl != null) {
        const s = state.slope[b.market];
        s.n += 1;
        s.sxx += b.kl * b.kl;
        s.sxy += b.kl * b.resid;
      }
      if (LINE_MARKETS.has(b.market)) {
        const w = state.line.get(b.wallet) || { n: 0, sum: 0 };
        w.n += 1;
        w.sum += b.resid;
        state.line.set(b.wallet, w);
      }
      if (b.market === ML_SKILL_MARKET) {
        const sp = normTrustedSport(b.sport);
        if (sp) {
          if (!state.sportLine.has(b.wallet)) state.sportLine.set(b.wallet, new Map());
          const w = state.sportLine.get(b.wallet).get(sp) || { n: 0, sum: 0 };
          w.n += 1;
          w.sum += b.resid;
          state.sportLine.get(b.wallet).set(sp, w);
        }
      }
    }
    state.ids.set(b.wallet, b.w6);
    const r = state.rec[b.market].get(b.wallet) || { n: 0, S: 0, V: 0 };
    r.n += 1;
    r.S += b.won - b.price;
    r.V += b.price * (1 - b.price);
    state.rec[b.market].set(b.wallet, r);
    if (!state.sport.has(b.wallet)) state.sport.set(b.wallet, new Map());
    const sk = `${b.market}|${normTrustedSport(b.sport)}`;
    const sr = state.sport.get(b.wallet).get(sk) || { n: 0, u: 0, S: 0, V: 0 };
    sr.n += 1;
    sr.u += b.won ? (1 - b.price) / b.price : -1;
    sr.S += b.won - b.price;
    sr.V += b.price * (1 - b.price);
    state.sport.get(b.wallet).set(sk, sr);
    if (b.house != null && LINE_MARKETS.has(b.market)) {
      const sp = normTrustedSport(b.sport);
      if (!state.house.has(b.wallet)) state.house.set(b.wallet, new Map());
      const h = state.house.get(b.wallet).get(sp) || { n: 0, sum: 0 };
      h.n += 1;
      h.sum += Math.max(-SPORT_DOOR_CLIP, Math.min(SPORT_DOOR_CLIP, b.house));
      state.house.get(b.wallet).set(sp, h);
    }
  }
}

/** The sport score from a wallet's closing reads in one sport. Null under the minimum reads. */
function sportDoorScore(h) {
  if (!h || h.n < SPORT_DOOR_MIN_READS) return null;
  return (h.sum / h.n) * (h.n / (h.n + SPORT_DOOR_HALF_WEIGHT));
}

/**
 * The sports where this wallet clears the door: `{ SPORT: { score, n } }`.
 * NHL, NBA, NFL, and CFB are never here. Those read the standing.
 */
function sportDoors(state, wallet) {
  const out = {};
  for (const [sport, h] of state.house.get(wallet) || []) {
    if (!sport || STANDING_SPORTS.has(sport)) continue;
    const score = sportDoorScore(h);
    if (score != null && score >= SPORT_DOOR_BAR) out[sport] = { score, n: h.n };
  }
  return out;
}

/**
 * The sports where this wallet's moneyline line read clears the bar:
 * `{ SPORT: { read, n } }`. Under 8 taped moneylines in a sport is no read.
 */
function sportLineReads(state, wallet) {
  const out = {};
  for (const [sport, w] of state.sportLine.get(wallet) || []) {
    const read = keptLine(w);
    if (sport && read != null && read >= ML_SKILL_BAR) out[sport] = { read, n: w.n };
  }
  return out;
}

function walk(bets, asOf, onBet) {
  const state = newState();
  let i = 0;
  while (i < bets.length) {
    const date = bets[i].date;
    if (asOf && date >= asOf) break;
    let j = i;
    while (j < bets.length && bets[j].date === date) j += 1;
    absorbDay(state, morningParams(state), bets.slice(i, j), onBet);
    i = j;
  }
  return state;
}

/**
 * Every bet with the score its wallet carried that morning. For research
 * and for checking the morning list against the walk.
 */
export function scoreTrustedListBets(rows) {
  const bets = trustedListBets(rows);
  const out = [];
  walk(bets, null, (b, sc, sr) => {
    out.push({
      id: b.id,
      date: b.date,
      sport: b.sport,
      market: b.market,
      wallet: b.wallet,
      w6: b.w6,
      gameKey: b.gameKey,
      side: b.side,
      won: b.won,
      price: b.price,
      invested: b.invested,
      score: sc.score,
      rated: sc.rated,
      standing: sc.standing,
      trusted: sc.trusted,
      sportBets: sr ? sr.n : 0,
      sportUnits: sr ? sr.u : 0,
      counts: sc.trusted && profitableRecord(sr),
      record: sc.record,
      sportRecord: sr && sr.n >= TRUSTED_SPORT_MIN_BETS && sr.V > 0 ? sr.S / Math.sqrt(sr.V) : null,
    });
  });
  return out;
}

/**
 * The list for the morning in `asOf`. Key is market|wallet, the wallet's
 * last six. Rated wallets only. `trusted` is the top fifth. `sports` are
 * the sports where the wallet is profitable in that market. A side reads
 * both.
 */
export function buildTrustedList(rows, asOf) {
  const index = new Map();
  if (typeof asOf !== 'string' || asOf.length < 10) return index;
  const state = walk(trustedListBets(rows, asOf), asOf, null);
  const par = morningParams(state);
  for (const market of TRUSTED_LIST_MARKETS) {
    const wallets = new Set(state.rec[market].keys());
    for (const [wallet, w] of state.line) {
      if (keptLine(w) != null) wallets.add(wallet);
    }
    for (const wallet of wallets) {
      const sc = scoreWallet(state, par, wallet, market);
      if (!sc.rated) continue;
      const id = state.ids.get(wallet) || wallet.slice(-6);
      const key = listKey(market, id);
      const had = index.get(key);
      if (had && had.n >= sc.n) continue;
      index.set(key, {
        trusted: sc.trusted,
        standing: sc.standing,
        score: sc.score,
        n: sc.n,
        sports: profitableSports(state, wallet, market),
        played: playedSports(state, wallet, market),
        record: sc.record,
        bySport: TRUSTED_SPORT_RECORD_MARKETS.includes(market) ? sportRecords(state, wallet, market) : {},
      });
    }
  }
  if (isSportDoorLive(asOf)) {
    for (const wallet of state.house.keys()) {
      const reads = sportDoors(state, wallet);
      const door = Object.keys(reads).sort();
      if (!door.length) continue;
      const id = state.ids.get(wallet) || wallet.slice(-6);
      const key = listKey(SPORT_DOOR_MARKET, id);
      if (!index.has(key)) {
        index.set(key, {
          trusted: false,
          standing: null,
          score: null,
          n: state.rec[SPORT_DOOR_MARKET].get(wallet)?.n ?? 0,
          sports: profitableSports(state, wallet, SPORT_DOOR_MARKET),
          played: playedSports(state, wallet, SPORT_DOOR_MARKET),
          record: null,
          bySport: {},
        });
      }
      const info = index.get(key);
      info.door = door;
      info.doorReads = reads;
    }
  }
  if (isMlSkillListLive(asOf)) {
    for (const wallet of state.sportLine.keys()) {
      const reads = sportLineReads(state, wallet);
      const skill = Object.keys(reads).sort();
      if (!skill.length) continue;
      const id = state.ids.get(wallet) || wallet.slice(-6);
      const key = listKey(ML_SKILL_MARKET, id);
      if (!index.has(key)) {
        index.set(key, {
          trusted: false,
          standing: null,
          score: null,
          n: state.rec[ML_SKILL_MARKET].get(wallet)?.n ?? 0,
          sports: profitableSports(state, wallet, ML_SKILL_MARKET),
          played: playedSports(state, wallet, ML_SKILL_MARKET),
          record: null,
          bySport: {},
        });
      }
      const info = index.get(key);
      // Two wallets can share the last six. The sports add up and the
      // better read is kept.
      const had = info.skillReads || {};
      for (const sport of skill) {
        if (!had[sport] || reads[sport].read > had[sport].read) had[sport] = reads[sport];
      }
      info.skillReads = had;
      info.skill = Object.keys(had).sort();
    }
  }
  if (isMlStarListLive(asOf)) {
    for (const wallet of state.sport.keys()) {
      const levels = starLevels(state, wallet);
      if (!Object.keys(levels).length) continue;
      const id = state.ids.get(wallet) || wallet.slice(-6);
      const key = listKey(ML_STAR_MARKET, id);
      if (!index.has(key)) {
        index.set(key, {
          trusted: false,
          standing: null,
          score: null,
          n: state.rec[ML_STAR_MARKET].get(wallet)?.n ?? 0,
          sports: profitableSports(state, wallet, ML_STAR_MARKET),
          played: playedSports(state, wallet, ML_STAR_MARKET),
          record: null,
          bySport: {},
        });
      }
      const info = index.get(key);
      // Two wallets can share the last six. The level on more bets is kept.
      const had = info.star || {};
      for (const [sport, r] of Object.entries(levels)) {
        if (!had[sport] || r.n > had[sport].n) had[sport] = r;
      }
      info.star = had;
    }
  }
  return index;
}

function round(v, places) {
  if (v == null || !Number.isFinite(v)) return null;
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

/**
 * `rows` are the trusted wallets. `records` are every wallet with a
 * spread record, trusted or not. `sportRecords` are every wallet with a
 * totals record in one sport, trusted or not, one row a sport. `stars`
 * are every wallet with a moneyline star level, trusted or not, one row
 * a wallet. The stored morning carries nothing else.
 */
export function serializeTrustedList(index, asOf) {
  const rows = [];
  const records = [];
  const sportRecords = [];
  const doors = [];
  const skills = [];
  const stars = [];
  for (const [key, info] of index?.entries?.() || []) {
    const [market, wallet] = String(key).split('|');
    if (market === ML_STAR_MARKET && info?.star && typeof info.star === 'object') {
      const levels = {};
      for (const [sport, r] of Object.entries(info.star)) {
        if (!Number.isFinite(r?.z)) continue;
        levels[sport] = { z: round(r.z, 3), n: r.n ?? 0 };
      }
      if (Object.keys(levels).length) stars.push({ market, wallet, levels });
    }
    if (market === ML_SKILL_MARKET && Array.isArray(info?.skill) && info.skill.length > 0) {
      const reads = {};
      for (const sport of info.skill) {
        const r = info.skillReads?.[sport];
        reads[sport] = { read: round(r?.read, 5), n: r?.n ?? 0 };
      }
      skills.push({
        market,
        wallet,
        skill: [...info.skill],
        reads,
        trusted: info.trusted === true,
        n: info.n ?? 0,
        sports: Array.isArray(info.sports) ? info.sports : [],
        played: Array.isArray(info.played) ? info.played : [],
      });
    }
    if (market === SPORT_DOOR_MARKET && Array.isArray(info?.door) && info.door.length > 0) {
      const reads = {};
      for (const sport of info.door) {
        const r = info.doorReads?.[sport];
        reads[sport] = { score: round(r?.score, 5), n: r?.n ?? 0 };
      }
      doors.push({
        market,
        wallet,
        door: [...info.door],
        reads,
        trusted: info.trusted === true,
        n: info.n ?? 0,
        sports: Array.isArray(info.sports) ? info.sports : [],
        played: Array.isArray(info.played) ? info.played : [],
      });
    }
    if (TRUSTED_RECORD_MARKETS.includes(market) && Number.isFinite(info?.record)) {
      records.push({ market, wallet, z: round(info.record, 3), n: info.n ?? 0 });
    }
    if (TRUSTED_SPORT_RECORD_MARKETS.includes(market)) {
      for (const [sport, r] of Object.entries(info?.bySport || {})) {
        if (!Number.isFinite(r?.z)) continue;
        sportRecords.push({
          market, wallet, sport, z: round(r.z, 3), n: r.n ?? 0, up: r.up === true,
        });
      }
    }
    if (!info?.trusted) continue;
    rows.push({
      market,
      wallet,
      standing: round(info.standing, 4),
      score: round(info.score, 5),
      n: info.n ?? 0,
      sports: Array.isArray(info.sports) ? info.sports : [],
      played: Array.isArray(info.played) ? info.played : [],
    });
  }
  const order = (a, b) => a.market.localeCompare(b.market) || a.wallet.localeCompare(b.wallet);
  rows.sort(order);
  records.sort(order);
  sportRecords.sort((a, b) => order(a, b) || a.sport.localeCompare(b.sport));
  doors.sort(order);
  skills.sort(order);
  stars.sort(order);
  return { asOf, listVersion: TRUSTED_LIST_VERSION, rows, records, sportRecords, doors, skills, stars };
}

export function hydrateTrustedList(payload) {
  const index = new Map();
  for (const row of payload?.rows || []) {
    if (!row?.market || !row?.wallet) continue;
    index.set(listKey(row.market, row.wallet), {
      trusted: true,
      standing: Number.isFinite(Number(row.standing)) ? Number(row.standing) : null,
      score: Number.isFinite(Number(row.score)) ? Number(row.score) : null,
      n: Number(row.n) || 0,
      sports: Array.isArray(row.sports) ? row.sports.map((x) => normTrustedSport(x)) : [],
      played: Array.isArray(row.played) ? row.played.map((x) => normTrustedSport(x)) : [],
      record: null,
      bySport: {},
    });
  }
  for (const row of payload?.records || []) {
    if (!row?.market || !row?.wallet) continue;
    const z = Number(row.z);
    if (row.z == null || !Number.isFinite(z)) continue;
    const key = listKey(row.market, row.wallet);
    const had = index.get(key);
    if (had) had.record = z;
    else {
      index.set(key, {
        trusted: false, standing: null, score: null, n: Number(row.n) || 0, sports: [], played: [], record: z,
        bySport: {},
      });
    }
  }
  for (const row of payload?.sportRecords || []) {
    if (!row?.market || !row?.wallet || !row?.sport) continue;
    const z = Number(row.z);
    if (row.z == null || !Number.isFinite(z)) continue;
    const key = listKey(row.market, row.wallet);
    if (!index.has(key)) {
      index.set(key, {
        trusted: false, standing: null, score: null, n: 0, sports: [], played: [], record: null, bySport: {},
      });
    }
    const info = index.get(key);
    if (!info.bySport) info.bySport = {};
    info.bySport[normTrustedSport(row.sport)] = { z, n: Number(row.n) || 0, up: row.up === true };
  }
  for (const row of payload?.doors || []) {
    if (row?.market !== SPORT_DOOR_MARKET || !row?.wallet || !Array.isArray(row.door)) continue;
    const door = row.door.map((x) => normTrustedSport(x)).filter((x) => x && !STANDING_SPORTS.has(x));
    if (!door.length) continue;
    const key = listKey(row.market, row.wallet);
    if (!index.has(key)) {
      index.set(key, {
        trusted: false,
        standing: null,
        score: null,
        n: Number(row.n) || 0,
        sports: Array.isArray(row.sports) ? row.sports.map((x) => normTrustedSport(x)) : [],
        played: Array.isArray(row.played) ? row.played.map((x) => normTrustedSport(x)) : [],
        record: null,
        bySport: {},
      });
    }
    const info = index.get(key);
    info.door = door;
    info.doorReads = {};
    for (const sport of door) {
      const r = row.reads?.[sport];
      info.doorReads[sport] = {
        score: Number.isFinite(Number(r?.score)) ? Number(r.score) : null,
        n: Number(r?.n) || 0,
      };
    }
  }
  for (const row of payload?.skills || []) {
    if (row?.market !== ML_SKILL_MARKET || !row?.wallet || !Array.isArray(row.skill)) continue;
    const skill = row.skill.map((x) => normTrustedSport(x)).filter(Boolean);
    if (!skill.length) continue;
    const key = listKey(row.market, row.wallet);
    if (!index.has(key)) {
      index.set(key, {
        trusted: false,
        standing: null,
        score: null,
        n: Number(row.n) || 0,
        sports: Array.isArray(row.sports) ? row.sports.map((x) => normTrustedSport(x)) : [],
        played: Array.isArray(row.played) ? row.played.map((x) => normTrustedSport(x)) : [],
        record: null,
        bySport: {},
      });
    }
    const info = index.get(key);
    info.skill = skill;
    info.skillReads = {};
    for (const sport of skill) {
      const r = row.reads?.[sport];
      info.skillReads[sport] = {
        read: Number.isFinite(Number(r?.read)) ? Number(r.read) : null,
        n: Number(r?.n) || 0,
      };
    }
  }
  for (const row of payload?.stars || []) {
    if (row?.market !== ML_STAR_MARKET || !row?.wallet || !row.levels || typeof row.levels !== 'object') continue;
    const star = {};
    for (const [sport, r] of Object.entries(row.levels)) {
      const sp = normTrustedSport(sport);
      const z = Number(r?.z);
      if (!sp || r?.z == null || !Number.isFinite(z)) continue;
      star[sp] = { z, n: Number(r?.n) || 0 };
    }
    if (!Object.keys(star).length) continue;
    const key = listKey(row.market, row.wallet);
    if (!index.has(key)) {
      index.set(key, {
        trusted: false, standing: null, score: null, n: 0, sports: [], played: [], record: null, bySport: {},
      });
    }
    index.get(key).star = star;
  }
  return index;
}

/** True when the wallet clears the sport door in this sport. Moneyline entries only carry one. */
function throughDoor(info, sport) {
  const sp = normTrustedSport(sport);
  return !!sp && Array.isArray(info?.door) && info.door.includes(sp);
}

/**
 * Trusted, and profitable on 10 or more bets in this sport and market.
 * `wide` drops the profit: trusted with 10 or more bets there. A wallet
 * through the sport door in this sport stands where a trusted one does.
 * `any` drops the sport as well: a trusted wallet counts in every sport,
 * whatever it has bet there, and a door wallet counts as on the wide count.
 */
function countsIn(info, sport, wide = false, any = false) {
  const sp = normTrustedSport(sport);
  if (any === true) {
    if (!sp) return false;
    if (info?.trusted === true) return true;
    return Array.isArray(info?.played) && info.played.includes(sp) && throughDoor(info, sp);
  }
  const where = wide ? info?.played : info?.sports;
  if (!sp || !Array.isArray(where) || !where.includes(sp)) return false;
  return info?.trusted === true || throughDoor(info, sp);
}

export function isTrustedWalletOn(market, wallet, sport, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const info = index.get(listKey(normTrustedMarket(market), String(wallet || '').slice(-6).toLowerCase()));
  return countsIn(info, sport);
}

/**
 * Trusted wallets on this side and on the other side of one market.
 * `positions` are the live positions on that game. A row with a market
 * that is not this market is skipped. A wallet on both sides counts on
 * its larger ticket. A wallet counts only where it is profitable: the
 * row's sport, or `sport` when the row carries none. With `wide`, a
 * trusted wallet with 10 or more bets there counts, up or down. With
 * `any`, every trusted wallet counts, whatever it has bet in the sport
 * (mlConsensus.js).
 *
 * @returns {{ for: string[], against: string[], margin: number }}
 */
export function trustedSideCount({
  market, side, positions, sport = null, list = null, wide = false, any = false,
} = {}) {
  const index = list instanceof Map ? list : listIndex;
  const mkt = normTrustedMarket(market);
  const mySide = String(side || '').toLowerCase();
  const out = { for: [], against: [], margin: 0 };
  if (!mySide || !TRUSTED_LIST_MARKETS.includes(mkt)) return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== mkt) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || !rowSide) continue;
    if (!countsIn(index.get(listKey(mkt, wallet)), raw?.sport || sport, wide === true, any === true)) continue;
    const invested = Number(raw?.invested ?? raw?.size);
    const size = invested > 0 ? invested : 0;
    if (!held.has(wallet)) held.set(wallet, new Map());
    const sides = held.get(wallet);
    sides.set(rowSide, Math.max(sides.get(rowSide) ?? -1, size));
  }
  for (const [wallet, sides] of held) {
    let top = null;
    let topSize = -1;
    for (const [s, size] of sides) {
      if (size > topSize) {
        top = s;
        topSize = size;
      }
    }
    if (top === mySide) out.for.push(wallet);
    else out.against.push(wallet);
  }
  out.for.sort();
  out.against.sort();
  out.margin = out.for.length - out.against.length;
  return out;
}

/** True when the wallet's sport read clears the bar on this sport's moneylines. */
function skilledIn(info, sport) {
  const sp = normTrustedSport(sport);
  return !!sp && Array.isArray(info?.skill) && info.skill.includes(sp);
}

/** True when the list carries at least one wallet with a sport read over the bar. */
export function mlSkillReady(list = null) {
  const index = list instanceof Map ? list : listIndex;
  for (const info of index.values()) {
    if (Array.isArray(info?.skill) && info.skill.length > 0) return true;
  }
  return false;
}

/** Wallets with a sport read over the bar, and how many per sport. */
export function mlSkillSizes(list = null) {
  const index = list instanceof Map ? list : listIndex;
  const out = { wallets: 0, sports: {} };
  for (const info of index.values()) {
    if (!Array.isArray(info?.skill) || !info.skill.length) continue;
    out.wallets += 1;
    for (const sport of info.skill) out.sports[sport] = (out.sports[sport] || 0) + 1;
  }
  return out;
}

/**
 * Skilled moneyline wallets on this side and on the other side of one
 * game: a sport read over the bar in the row's sport, or `sport` when
 * the row carries none. `positions` are the live moneyline positions on
 * that game. A row with a market that is not a moneyline is skipped. A
 * wallet on both sides counts on its larger ticket.
 *
 * @returns {{ for: string[], against: string[], net: number }}
 */
export function mlSkillSideCount({
  side, positions, sport = null, list = null,
} = {}) {
  const index = list instanceof Map ? list : listIndex;
  const mySide = String(side || '').toLowerCase();
  const out = { for: [], against: [], net: 0 };
  if (!mySide) return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== ML_SKILL_MARKET) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || !rowSide) continue;
    if (!skilledIn(index.get(listKey(ML_SKILL_MARKET, wallet)), raw?.sport || sport)) continue;
    const invested = Number(raw?.invested ?? raw?.size);
    const size = invested > 0 ? invested : 0;
    if (!held.has(wallet)) held.set(wallet, new Map());
    const sides = held.get(wallet);
    sides.set(rowSide, Math.max(sides.get(rowSide) ?? -1, size));
  }
  for (const [wallet, sides] of held) {
    let top = null;
    let topSize = -1;
    for (const [s, size] of sides) {
      if (size > topSize) {
        top = s;
        topSize = size;
      }
    }
    if (top === mySide) out.for.push(wallet);
    else out.against.push(wallet);
  }
  out.for.sort();
  out.against.sort();
  out.net = out.for.length - out.against.length;
  return out;
}

/** True when the list carries at least one wallet with a moneyline star level. */
export function mlStarReady(list = null) {
  const index = list instanceof Map ? list : listIndex;
  for (const info of index.values()) {
    if (info?.star && Object.keys(info.star).length > 0) return true;
  }
  return false;
}

/** Wallets with a star level, and how many wallet-sport levels sit at or over `bar`. */
export function mlStarSizes(list = null, bar = 2) {
  const index = list instanceof Map ? list : listIndex;
  const out = { wallets: 0, levels: 0, over: 0 };
  for (const info of index.values()) {
    const levels = Object.values(info?.star || {});
    if (!levels.length) continue;
    out.wallets += 1;
    out.levels += levels.length;
    out.over += levels.filter((r) => r.z >= bar).length;
  }
  return out;
}

/**
 * One wallet's moneyline star level in one sport, or null when it has
 * fewer than ML_STAR_MIN_BETS graded moneyline bets there.
 *
 * @returns {{ z: number, n: number } | null}
 */
export function mlStarLevel(wallet, sport, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const sp = normTrustedSport(sport);
  const id = String(wallet || '').slice(-6).toLowerCase();
  if (!sp || !id) return null;
  const r = index.get(listKey(ML_STAR_MARKET, id))?.star?.[sp];
  return r && Number.isFinite(r.z) ? { z: r.z, n: r.n ?? 0 } : null;
}

/**
 * Every wallet with a star level on this side and on the other side of
 * one game, from the live moneyline positions on it: the level in the
 * row's sport, or `sport` when the row carries none. Home and away rows
 * only. A row with a market that is not a moneyline is skipped. A wallet
 * holding both sides counts on neither, which is how the research
 * counted them (step 326d).
 *
 * @returns {{
 *   for: { wallet: string, z: number, n: number }[],
 *   against: { wallet: string, z: number, n: number }[],
 *   both: string[],
 * }}
 */
export function mlStarSideLevels({
  side, positions, sport = null, list = null,
} = {}) {
  const index = list instanceof Map ? list : listIndex;
  const mySide = String(side || '').toLowerCase();
  const out = { for: [], against: [], both: [] };
  if (mySide !== 'home' && mySide !== 'away') return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== ML_STAR_MARKET) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || (rowSide !== 'home' && rowSide !== 'away')) continue;
    const level = mlStarLevel(wallet, raw?.sport || sport, index);
    if (!level) continue;
    if (!held.has(wallet)) held.set(wallet, { sides: new Set(), level });
    const h = held.get(wallet);
    h.sides.add(rowSide);
    // A row without a sport reads the card's sport. The higher level is kept.
    if (level.z > h.level.z) h.level = level;
  }
  for (const [wallet, h] of held) {
    if (h.sides.size > 1) {
      out.both.push(wallet);
      continue;
    }
    const row = { wallet, z: h.level.z, n: h.level.n };
    if (h.sides.has(mySide)) out.for.push(row);
    else out.against.push(row);
  }
  const order = (a, b) => b.z - a.z || a.wallet.localeCompare(b.wallet);
  out.for.sort(order);
  out.against.sort(order);
  out.both.sort();
  return out;
}

/**
 * The two counts the moneyline confirmation reads (mlConfirm.js), on one
 * side of one game, from the live moneyline positions on it.
 *
 *   trusted   every wallet trusted on the moneyline list this morning.
 *             It does not need 10 bets in the sport or to be up there.
 *   skilled   a sport read over the bar in the row's sport, or `sport`
 *             when the row carries none.
 *
 * Home and away rows only. A wallet holding both sides counts on
 * neither, for both counts: that is how the research counted them
 * (steps 304 to 306), and it is not how `trustedSideCount` and
 * `mlSkillSideCount` count, which take the larger ticket.
 *
 * @returns {{
 *   trustedFor: string[], trustedAgainst: string[], lead: number,
 *   skillFor: string[], skillAgainst: string[], skillNet: number,
 *   both: string[],
 * }}
 */
export function mlConfirmSideCount({
  side, positions, sport = null, list = null,
} = {}) {
  const index = list instanceof Map ? list : listIndex;
  const mySide = String(side || '').toLowerCase();
  const out = {
    trustedFor: [], trustedAgainst: [], lead: 0, skillFor: [], skillAgainst: [], skillNet: 0, both: [],
  };
  if (mySide !== 'home' && mySide !== 'away') return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== ML_SKILL_MARKET) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || (rowSide !== 'home' && rowSide !== 'away')) continue;
    const info = index.get(listKey(ML_SKILL_MARKET, wallet));
    const trusted = info?.trusted === true;
    const skilled = skilledIn(info, raw?.sport || sport);
    if (!trusted && !skilled) continue;
    if (!held.has(wallet)) held.set(wallet, { sides: new Set(), trusted: false, skilled: false });
    const h = held.get(wallet);
    h.sides.add(rowSide);
    h.trusted = h.trusted || trusted;
    h.skilled = h.skilled || skilled;
  }
  for (const [wallet, h] of held) {
    if (h.sides.size > 1) {
      out.both.push(wallet);
      continue;
    }
    const mine = h.sides.has(mySide);
    if (h.trusted) (mine ? out.trustedFor : out.trustedAgainst).push(wallet);
    if (h.skilled) (mine ? out.skillFor : out.skillAgainst).push(wallet);
  }
  for (const k of ['trustedFor', 'trustedAgainst', 'skillFor', 'skillAgainst', 'both']) out[k].sort();
  out.lead = out.trustedFor.length - out.trustedAgainst.length;
  out.skillNet = out.skillFor.length - out.skillAgainst.length;
  return out;
}

/** True when the list carries at least one record in this market. */
export function trustedRecordsReady(market, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const prefix = `${normTrustedMarket(market)}|`;
  for (const [key, info] of index) {
    if (Number.isFinite(info?.record) && String(key).startsWith(prefix)) return true;
  }
  return false;
}

/**
 * The records on this side added up, the records on the other side added
 * up, and the lead: for minus against. Every wallet with a record counts,
 * trusted or not, in every sport. A wallet on both sides counts on its
 * larger ticket. A row with a market that is not this market is skipped.
 *
 * @returns {{ for: number, against: number, lead: number, walletsFor: number, walletsAgainst: number }}
 */
export function trustedRecordLead({ market, side, positions, list = null } = {}) {
  const index = list instanceof Map ? list : listIndex;
  const mkt = normTrustedMarket(market);
  const mySide = String(side || '').toLowerCase();
  const out = { for: 0, against: 0, lead: 0, walletsFor: 0, walletsAgainst: 0 };
  if (!mySide || !TRUSTED_RECORD_MARKETS.includes(mkt)) return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== mkt) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || !rowSide) continue;
    const record = index.get(listKey(mkt, wallet))?.record;
    if (!Number.isFinite(record)) continue;
    const invested = Number(raw?.invested ?? raw?.size);
    const size = invested > 0 ? invested : 0;
    if (!held.has(wallet)) held.set(wallet, { record, sides: new Map() });
    const sides = held.get(wallet).sides;
    sides.set(rowSide, Math.max(sides.get(rowSide) ?? -1, size));
  }
  for (const { record, sides } of held.values()) {
    let top = null;
    let topSize = -1;
    for (const [s, size] of sides) {
      if (size > topSize) {
        top = s;
        topSize = size;
      }
    }
    if (top === mySide) {
      out.for += record;
      out.walletsFor += 1;
    } else {
      out.against += record;
      out.walletsAgainst += 1;
    }
  }
  out.lead = out.for - out.against;
  return out;
}

/** A wallet's sport record in one market: `{ z, n, up }`, or null. */
export function trustedSportRecord(market, wallet, sport, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const info = index.get(listKey(normTrustedMarket(market), String(wallet || '').slice(-6).toLowerCase()));
  const r = info?.bySport?.[normTrustedSport(sport)];
  return r && Number.isFinite(r.z) ? r : null;
}

/** True when the list carries at least one sport record in this market. */
export function trustedSportRecordsReady(market, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const prefix = `${normTrustedMarket(market)}|`;
  for (const [key, info] of index) {
    if (!String(key).startsWith(prefix)) continue;
    for (const r of Object.values(info?.bySport || {})) {
      if (Number.isFinite(r?.z)) return true;
    }
  }
  return false;
}

/** Wallets with a sport record in this market, and how many of them are up in a sport. */
export function trustedSportRecordSizes(market, list = null) {
  const index = list instanceof Map ? list : listIndex;
  const prefix = `${normTrustedMarket(market)}|`;
  const out = { wallets: 0, up: 0 };
  for (const [key, info] of index) {
    if (!String(key).startsWith(prefix)) continue;
    const rows = Object.values(info?.bySport || {}).filter((r) => Number.isFinite(r?.z));
    if (!rows.length) continue;
    out.wallets += 1;
    if (rows.some((r) => r.up === true)) out.up += 1;
  }
  return out;
}

/** Wallets with a stored record, per market. */
export function trustedRecordSizes(list = null) {
  const index = list instanceof Map ? list : listIndex;
  const out = { ML: 0, SPREAD: 0, TOTAL: 0 };
  for (const [key, info] of index) {
    if (!Number.isFinite(info?.record)) continue;
    const market = String(key).split('|')[0];
    if (market in out) out[market] += 1;
  }
  return out;
}

/** Trusted wallets per market on a list. */
export function trustedListSizes(list = null) {
  const index = list instanceof Map ? list : listIndex;
  const out = { ML: 0, SPREAD: 0, TOTAL: 0 };
  for (const [key, info] of index) {
    if (info?.trusted !== true) continue;
    const market = String(key).split('|')[0];
    if (market in out) out[market] += 1;
  }
  return out;
}

/** Trusted wallets per market that are profitable in at least one sport, so can count on a side. */
export function trustedListCounting(list = null) {
  const index = list instanceof Map ? list : listIndex;
  const out = { ML: 0, SPREAD: 0, TOTAL: 0 };
  for (const [key, info] of index) {
    if (info?.trusted !== true || !(Array.isArray(info.sports) && info.sports.length > 0)) continue;
    const market = String(key).split('|')[0];
    if (market in out) out[market] += 1;
  }
  return out;
}

/**
 * Wallets through the sport door: `all` is every one, `added` is the ones
 * the standing had not already trusted, and `sports` is added wallets per sport.
 */
export function sportDoorSizes(list = null) {
  const index = list instanceof Map ? list : listIndex;
  const out = { all: 0, added: 0, sports: {} };
  for (const info of index.values()) {
    if (!Array.isArray(info?.door) || !info.door.length) continue;
    out.all += 1;
    if (info.trusted === true) continue;
    out.added += 1;
    for (const sport of info.door) out.sports[sport] = (out.sports[sport] || 0) + 1;
  }
  return out;
}

/** Written with the count on a moneyline outside the four standing sports, from the door's first day. */
export const SPORT_DOOR_STAMP_FIELDS = Object.freeze([
  'v8_sportDoorFor',
  'v8_sportDoorAgainst',
]);

export const TRUSTED_COUNT_STAMP_FIELDS = Object.freeze([
  'v8_trustedListFor',
  'v8_trustedListAgainst',
  'v8_trustedListMargin',
]);

/**
 * The count on one side, for the record, from the list's first day.
 * Moneylines in every sport. Spreads and totals on NHL, NBA, NFL, and
 * CFB. Empty when the side is outside that or the list did not build.
 */
export function trustedCountStamp({ pickDate, sport, market, side, positions, list = null } = {}) {
  if (!isTrustedListLive(pickDate) || !trustedListReady(list)) return {};
  const mkt = normTrustedMarket(market);
  if (!TRUSTED_LIST_MARKETS.includes(mkt)) return {};
  if (!normTrustedSport(sport)) return {};
  if (mkt !== 'ML' && !trustedListSport(sport)) return {};
  const count = trustedSideCount({ market, side, positions, sport, list });
  const stamp = {
    v8_trustedListFor: count.for,
    v8_trustedListAgainst: count.against,
    v8_trustedListMargin: count.margin,
  };
  if (mkt === SPORT_DOOR_MARKET && !trustedListSport(sport) && isSportDoorLive(pickDate)) {
    // The wallets on the wider count that are there through the door alone.
    const index = list instanceof Map ? list : listIndex;
    const wide = trustedSideCount({
      market, side, positions, sport, list, wide: true,
    });
    const doorOnly = (w) => index.get(listKey(mkt, w))?.trusted !== true;
    stamp.v8_sportDoorFor = wide.for.filter(doorOnly);
    stamp.v8_sportDoorAgainst = wide.against.filter(doorOnly);
  }
  return stamp;
}
