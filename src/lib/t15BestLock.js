/**
 * T-15 lock ticket = the pending hero.
 * Spreads and totals keep the hero number when a book is on it, or when the
 * live number is still inside the 2-point window. The price is the best
 * American on that number.
 * Outside that window, the hero walks to the live number the books are on.
 * A book on the fair book's main does not replace a hero number still in the window.
 * Flagged (vault / Poly) stays a separate Firestore snapshot.
 * Moneylines have no second number: best American on the ML.
 */
import { shopRailHidden } from './shopRailHidden.js';

export const T15_BEST_LOCK_FROM = '2026-09-19';

export function isT15BestLockLive(pickDate) {
  return String(pickDate || '') >= T15_BEST_LOCK_FROM;
}

function bookHidden(key, name) {
  const blob = `${key || ''} ${name || ''}`.toLowerCase();
  if (blob.includes('kalshi') || blob.includes('poly')) return true;
  return shopRailHidden(key) || shopRailHidden(name);
}

function finiteOdds(o) {
  return Number.isFinite(o) && o !== 0;
}

function betterSpread(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.line !== b.line) return a.line > b.line ? a : b;
  return a.odds > b.odds ? a : b;
}

function betterTotal(a, b, side) {
  if (!a) return b;
  if (!b) return a;
  if (a.line !== b.line) {
    if (side === 'over') return a.line < b.line ? a : b;
    return a.line > b.line ? a : b;
  }
  return a.odds > b.odds ? a : b;
}

function betterMl(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a.odds > b.odds ? a : b;
}

const MAX_ABS_ODDS = 1000;

function quotesOnMainline(quotes, anchorLine) {
  const sane = quotes.filter((q) => finiteOdds(q.odds) && Math.abs(q.odds) < MAX_ABS_ODDS);
  if (Number.isFinite(anchorLine)) {
    return sane.filter((q) => Number.isFinite(q.line) && Math.abs(q.line - anchorLine) <= 0.051);
  }
  const lines = sane.map((q) => q.line).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (lines.length < 2) return sane;
  const mid = lines[Math.floor((lines.length - 1) / 2)];
  return sane.filter((q) => !Number.isFinite(q.line) || Math.abs(q.line - mid) <= 2);
}

/** The number the pending card already shows. Missing means there is no hero line yet. */
function heroAnchor(flagged) {
  const n = Number(flagged?.line);
  return Number.isFinite(n) ? n : null;
}

/** Best American on the hero number. A quote on another number does not compete. */
function bestOnHeroLine(quotes, heroLine) {
  const onLine = quotesOnMainline(quotes, heroLine);
  let best = null;
  for (const q of onLine) {
    if (!best || q.odds > best.odds) best = q;
  }
  return best;
}

function pinOnLine(quotes, line) {
  if (!Number.isFinite(line)) return null;
  return quotes.find((q) => /pinn/i.test(String(q.book || ''))
    && Number.isFinite(q.line)
    && Math.abs(q.line - line) <= 0.051) || null;
}

/** Same 2-point window as the shop. Inside it, a missing exact number stays the receipt. */
const HOLE_WINDOW_PTS = 2;

function gapTowardSide(ticket, main, marketType, side) {
  const mt = String(marketType || '').toLowerCase();
  const s = String(side || '').toLowerCase();
  if (mt === 'total' || mt === 'tot') {
    const towardOver = main - ticket;
    const under = s === 'under' || s === 'away';
    return under ? -towardOver : towardOver;
  }
  if (mt === 'spread' || mt === 'sp') return ticket - main;
  return null;
}

function insideLineWindow(ticket, main, marketType, side) {
  const pts = gapTowardSide(ticket, main, marketType, side);
  if (!Number.isFinite(pts)) return false;
  return pts >= -0.001 && pts <= HOLE_WINDOW_PTS + 0.001;
}

/**
 * The ticket number is gone and the live number is outside the window.
 * Walk to the live line the books are actually on. A move inside the window
 * stays the receipt, and one book is not a board.
 */
function walkOutsideWindow(quotes, heroLine, marketType, side, liveLine) {
  if (!Number.isFinite(heroLine)) return null;
  const groups = new Map();
  for (const q of quotes) {
    if (!Number.isFinite(q.line) || !finiteOdds(q.odds)) continue;
    if (Math.abs(q.odds) >= 1000) continue;
    if (Math.abs(q.line - heroLine) <= 0.051) continue;
    const key = q.line.toFixed(3);
    const group = groups.get(key) || { line: q.line, books: [] };
    const name = String(q.book || '').toLowerCase();
    if (name && group.books.some((b) => String(b.book || '').toLowerCase() === name)) continue;
    group.books.push(q);
    groups.set(key, group);
  }
  let bestGroup = null;
  const target = Number(liveLine);
  for (const group of groups.values()) {
    if (group.books.length < 2) continue;
    if (!bestGroup || group.books.length > bestGroup.books.length) {
      bestGroup = group;
      continue;
    }
    if (group.books.length === bestGroup.books.length && Number.isFinite(target)
        && Math.abs(group.line - target) < Math.abs(bestGroup.line - target)) {
      bestGroup = group;
    }
  }
  if (!bestGroup) return null;
  if (insideLineWindow(heroLine, bestGroup.line, marketType, side)) return null;
  let best = null;
  for (const q of bestGroup.books) {
    if (!best || q.odds > best.odds) best = q;
  }
  if (!best) return null;
  const pin = quotes.find((q) => /pinn/i.test(String(q.book || ''))
    && Number.isFinite(q.line)
    && Math.abs(q.line - bestGroup.line) <= 0.051
    && finiteOdds(q.odds)
    && Math.abs(q.odds) < 1000);
  return {
    line: bestGroup.line,
    odds: best.odds,
    book: best.book || null,
    pinnacleOdds: Number.isFinite(pin?.odds) ? pin.odds : null,
    oddsSource: 't15_best_available',
    source: 't15_best_available',
  };
}

function snapshotFromFlagged(flagged) {
  if (!flagged || typeof flagged !== 'object') return null;
  const line = Number.isFinite(Number(flagged.line)) ? Number(flagged.line) : null;
  const odds = finiteOdds(Number(flagged.odds)) ? Number(flagged.odds) : null;
  if (line == null && odds == null) return null;
  return {
    line,
    odds,
    book: flagged.book || null,
    pinnacleOdds: finiteOdds(Number(flagged.pinnacleOdds)) ? Number(flagged.pinnacleOdds) : null,
    oddsSource: flagged.oddsSource || 'flagged_fallback',
    source: 'flagged_fallback',
  };
}

/**
 * @returns {{ line: number|null, odds: number|null, book: string|null, pinnacleOdds: number|null, oddsSource: string, source: string } | null}
 */
export function bestAvailableTicket({
  pinnGame = null,
  marketType = 'ml',
  side = 'home',
  flagged = null,
} = {}) {
  const mt = String(marketType || 'ml').toLowerCase();
  const s = String(side || '').toLowerCase();
  const fallback = snapshotFromFlagged(flagged);

  if (!pinnGame || typeof pinnGame !== 'object') return fallback;

  if (mt === 'spread' || mt === 'sp') {
    const quotes = [];
    for (const [k, b] of Object.entries(pinnGame.allSpreadBooks || {})) {
      if (!b || bookHidden(k, b.name)) continue;
      const line = s === 'away' ? Number(b.awayLine) : Number(b.homeLine);
      const odds = s === 'away' ? Number(b.away) : Number(b.home);
      if (!Number.isFinite(line) || !finiteOdds(odds)) continue;
      quotes.push({ line, odds, book: b.name || k, pinnacleOdds: null });
    }
    const stamped = s === 'away' ? pinnGame.bestAwaySpread : pinnGame.bestHomeSpread;
    if (stamped && Number.isFinite(Number(stamped.line)) && finiteOdds(Number(stamped.odds))
        && !bookHidden(stamped.book, stamped.book)) {
      quotes.push({
        line: Number(stamped.line),
        odds: Number(stamped.odds),
        book: stamped.book || null,
        pinnacleOdds: null,
      });
    }
    const cur = pinnGame.spreadCurrent;
    if (cur) {
      const line = s === 'away' ? Number(cur.awayLine) : Number(cur.homeLine);
      const odds = s === 'away' ? Number(cur.awayOdds) : Number(cur.homeOdds);
      if (Number.isFinite(line) && finiteOdds(odds)) {
        quotes.push({
          line,
          odds,
          book: pinnGame.fairSpreadBook || 'Pinnacle',
          pinnacleOdds: odds,
        });
      }
    }
    for (const row of (Array.isArray(pinnGame.spreadLines) ? pinnGame.spreadLines : [])) {
      const line = s === 'away' ? Number(row?.awayLine) : Number(row?.homeLine);
      const odds = s === 'away' ? Number(row?.awayOdds) : Number(row?.homeOdds);
      if (!Number.isFinite(line) || !finiteOdds(odds)) continue;
      const book = row.fairBook || pinnGame.fairSpreadBook || 'Pinnacle';
      if (bookHidden(book, book)) continue;
      quotes.push({
        line,
        odds,
        book,
        pinnacleOdds: /pinn/i.test(String(book)) ? odds : null,
      });
    }
    const heroLine = heroAnchor(flagged);
    let best = null;
    if (heroLine != null) {
      best = bestOnHeroLine(quotes, heroLine);
      if (!best) {
        const liveLine = cur && Number.isFinite(Number(s === 'away' ? cur.awayLine : cur.homeLine))
          ? Number(s === 'away' ? cur.awayLine : cur.homeLine)
          : null;
        const walked = walkOutsideWindow(quotes, heroLine, mt, s, liveLine);
        if (walked) return walked;
        return fallback;
      }
    } else {
      const anchor = cur && Number.isFinite(Number(s === 'away' ? cur.awayLine : cur.homeLine))
        ? Number(s === 'away' ? cur.awayLine : cur.homeLine)
        : null;
      for (const q of quotesOnMainline(quotes, anchor)) best = betterSpread(best, q);
      if (!best) return fallback;
    }
    const pin = pinOnLine(quotes, best.line);
    return {
      line: best.line,
      odds: best.odds,
      book: best.book || null,
      pinnacleOdds: pin?.odds ?? best.pinnacleOdds ?? null,
      oddsSource: 't15_best_available',
      source: 't15_best_available',
    };
  }

  if (mt === 'total' || mt === 'tot') {
    const wantOver = s === 'over' || s === 'home';
    const quotes = [];
    for (const [k, b] of Object.entries(pinnGame.allTotalBooks || {})) {
      if (!b || bookHidden(k, b.name)) continue;
      const line = Number(b.line);
      const odds = wantOver ? Number(b.over) : Number(b.under);
      if (!Number.isFinite(line) || line < 1.5 || !finiteOdds(odds)) continue;
      quotes.push({ line, odds, book: b.name || k, pinnacleOdds: null });
    }
    const stamped = wantOver ? pinnGame.bestOver : pinnGame.bestUnder;
    if (stamped && Number.isFinite(Number(stamped.line)) && finiteOdds(Number(stamped.odds))
        && !bookHidden(stamped.book, stamped.book)) {
      quotes.push({
        line: Number(stamped.line),
        odds: Number(stamped.odds),
        book: stamped.book || null,
        pinnacleOdds: null,
      });
    }
    const cur = pinnGame.totalCurrent;
    if (cur && Number.isFinite(Number(cur.line)) && Number(cur.line) >= 1.5) {
      const odds = wantOver ? Number(cur.overOdds) : Number(cur.underOdds);
      if (finiteOdds(odds)) {
        quotes.push({
          line: Number(cur.line),
          odds,
          book: pinnGame.fairTotalBook || 'Pinnacle',
          pinnacleOdds: odds,
        });
      }
    }
    for (const row of (Array.isArray(pinnGame.totalLines) ? pinnGame.totalLines : [])) {
      const line = Number(row?.line);
      const odds = wantOver ? Number(row?.overOdds) : Number(row?.underOdds);
      if (!Number.isFinite(line) || line < 1.5 || !finiteOdds(odds)) continue;
      const book = row.fairBook || pinnGame.fairTotalBook || 'Pinnacle';
      if (bookHidden(book, book)) continue;
      quotes.push({
        line,
        odds,
        book,
        pinnacleOdds: /pinn/i.test(String(book)) ? odds : null,
      });
    }
    const heroLine = heroAnchor(flagged);
    let best = null;
    if (heroLine != null) {
      best = bestOnHeroLine(quotes, heroLine);
      if (!best) {
        const liveLine = cur && Number.isFinite(Number(cur.line)) ? Number(cur.line) : null;
        const walked = walkOutsideWindow(quotes, heroLine, mt, s, liveLine);
        if (walked) return walked;
        return fallback;
      }
    } else {
      const anchor = cur && Number.isFinite(Number(cur.line)) ? Number(cur.line) : null;
      for (const q of quotesOnMainline(quotes, anchor)) best = betterTotal(best, q, wantOver ? 'over' : 'under');
      if (!best) return fallback;
    }
    const pin = pinOnLine(quotes, best.line);
    return {
      line: best.line,
      odds: best.odds,
      book: best.book || null,
      pinnacleOdds: pin?.odds ?? best.pinnacleOdds ?? null,
      oddsSource: 't15_best_available',
      source: 't15_best_available',
    };
  }

  const quotes = [];
  for (const [k, b] of Object.entries(pinnGame.allBooks || {})) {
    if (!b || bookHidden(k, b.name)) continue;
    const odds = s === 'away' ? Number(b.away)
      : s === 'draw' ? Number(b.draw)
        : Number(b.home);
    if (!finiteOdds(odds)) continue;
    quotes.push({ line: null, odds, book: b.name || k, pinnacleOdds: null });
  }
  const stampedOdds = s === 'away' ? pinnGame.bestAway
    : s === 'draw' ? pinnGame.bestDraw
      : pinnGame.bestHome;
  const stampedBook = s === 'away' ? pinnGame.bestAwayBook
    : s === 'draw' ? pinnGame.bestDrawBook
      : pinnGame.bestHomeBook;
  if (finiteOdds(Number(stampedOdds))) {
    quotes.push({
      line: null,
      odds: Number(stampedOdds),
      book: stampedBook || null,
      pinnacleOdds: null,
    });
  }
  const cur = pinnGame.current;
  const pinOdds = s === 'away' ? Number(cur?.away)
    : s === 'draw' ? Number(cur?.draw)
      : Number(cur?.home);
  if (finiteOdds(pinOdds)) {
    quotes.push({
      line: null,
      odds: pinOdds,
      book: pinnGame.fairBook || 'Pinnacle',
      pinnacleOdds: pinOdds,
    });
  }
  let best = null;
  for (const q of quotes.filter((q) => finiteOdds(q.odds) && Math.abs(q.odds) < MAX_ABS_ODDS)) best = betterMl(best, q);
  if (!best) return fallback;
  return {
    line: null,
    odds: best.odds,
    book: best.book || null,
    pinnacleOdds: finiteOdds(pinOdds) ? pinOdds : (best.pinnacleOdds ?? null),
    oddsSource: 't15_best_available',
    source: 't15_best_available',
  };
}

/**
 * Every visible book on the ticket at the moment it seals.
 * The card paints this list after lock instead of the live tape.
 */
export function snapshotBookRail({
  pinnGame = null,
  marketType = 'ml',
  side = 'home',
  ticketLine = null,
} = {}) {
  if (!pinnGame || typeof pinnGame !== 'object') return [];
  const mt = String(marketType || 'ml').toLowerCase();
  const s = String(side || '').toLowerCase();
  const line = Number.isFinite(Number(ticketLine)) ? Number(ticketLine) : null;
  const rows = [];
  const seen = new Set();

  const push = (name, odds, rowLine, { sharp = false } = {}) => {
    if (!name || bookHidden(name, name) || !finiteOdds(Number(odds))) return;
    const key = String(name).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      name,
      odds: Number(odds),
      line: Number.isFinite(Number(rowLine)) ? Number(rowLine) : null,
      sharp,
    });
  };

  if (mt === 'total' || mt === 'tot') {
    const wantOver = s === 'over' || s === 'home';
    const pin = pinnGame.totalCurrent;
    if (pin && (line == null || Math.abs(Number(pin.line) - line) <= 0.051)) {
      push(pinnGame.fairTotalBook || 'Pinnacle', wantOver ? pin.overOdds : pin.underOdds, pin.line, { sharp: true });
    }
    for (const [k, b] of Object.entries(pinnGame.allTotalBooks || {})) {
      if (!b || bookHidden(k, b.name)) continue;
      if (line != null && !(Number.isFinite(Number(b.line)) && Math.abs(Number(b.line) - line) <= 0.051)) continue;
      push(b.name || k, wantOver ? b.over : b.under, b.line);
    }
  } else if (mt === 'spread' || mt === 'sp') {
    const pin = pinnGame.spreadCurrent;
    const pinLine = s === 'away' ? Number(pin?.awayLine) : Number(pin?.homeLine);
    const pinOdds = s === 'away' ? Number(pin?.awayOdds) : Number(pin?.homeOdds);
    if (pin && (line == null || (Number.isFinite(pinLine) && Math.abs(pinLine - line) <= 0.051))) {
      push(pinnGame.fairSpreadBook || 'Pinnacle', pinOdds, pinLine, { sharp: true });
    }
    for (const [k, b] of Object.entries(pinnGame.allSpreadBooks || {})) {
      if (!b || bookHidden(k, b.name)) continue;
      const rowLine = s === 'away' ? Number(b.awayLine) : Number(b.homeLine);
      const odds = s === 'away' ? Number(b.away) : Number(b.home);
      if (line != null && !(Number.isFinite(rowLine) && Math.abs(rowLine - line) <= 0.051)) continue;
      push(b.name || k, odds, rowLine);
    }
  } else {
    const pin = pinnGame.current;
    const pinOdds = s === 'away' ? Number(pin?.away) : s === 'draw' ? Number(pin?.draw) : Number(pin?.home);
    push(pinnGame.fairBook || 'Pinnacle', pinOdds, null, { sharp: true });
    for (const [k, b] of Object.entries(pinnGame.allBooks || {})) {
      if (!b || bookHidden(k, b.name)) continue;
      const odds = s === 'away' ? Number(b.away) : s === 'draw' ? Number(b.draw) : Number(b.home);
      push(b.name || k, odds, null);
    }
  }

  let bestIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].sharp) continue;
    if (bestIdx < 0 || rows[i].odds > rows[bestIdx].odds) bestIdx = i;
  }
  if (bestIdx >= 0) rows[bestIdx] = { ...rows[bestIdx], best: true };
  return rows.slice(0, 12);
}

export function isSealedT15Lock(sd = {}) {
  return sd?.v8_lockBestAtT15 === true
    || String(sd?.lock?.oddsSource || '').includes('t15_best');
}

/**
 * Same ticket the locked card paints: a shop already written, else the
 * pending hero (that number, best price on it), else lock/peak.
 */
export function resolveLockDisplayTicket({
  sd = {},
  pinnGame = null,
  marketType = 'ml',
  side = 'home',
  pickDate = null,
} = {}) {
  const peak = sd.peak || {};
  const lock = sd.lock || {};
  const flagged = (sd.flagged && typeof sd.flagged === 'object')
    ? sd.flagged
    : flaggedSnapshotFromPeakLock(peak, lock);
  const notified = sd.lockAlertSentAt != null || !!sd.lockAlertMessageId;

  if ((notified || isSealedT15Lock(sd))
      && (Number.isFinite(Number(lock.line)) || finiteOdds(Number(lock.odds)))) {
    return {
      line: Number.isFinite(Number(lock.line)) ? Number(lock.line) : null,
      odds: finiteOdds(Number(lock.odds)) ? Number(lock.odds) : null,
      book: lock.book || null,
      source: 'sealed',
    };
  }

  if (isT15BestLockLive(pickDate)) {
    const best = bestAvailableTicket({
      pinnGame,
      marketType,
      side,
      flagged,
    });
    if (best && (Number.isFinite(best.line) || finiteOdds(best.odds))) {
      return {
        line: Number.isFinite(best.line) ? best.line : null,
        odds: finiteOdds(best.odds) ? best.odds : null,
        book: best.book || null,
        source: best.source || 't15_best_available',
      };
    }
  }

  const line = Number.isFinite(Number(lock.line)) ? Number(lock.line)
    : (Number.isFinite(Number(peak.line)) ? Number(peak.line) : null);
  const odds = finiteOdds(Number(lock.odds)) ? Number(lock.odds)
    : (finiteOdds(Number(peak.odds)) ? Number(peak.odds) : null);
  return {
    line,
    odds,
    book: lock.book || peak.book || null,
    source: 'peak_or_lock',
  };
}

export function lockTicketTeamLabel({
  marketType = 'ml',
  side = 'home',
  line = null,
  fallbackTeam = null,
} = {}) {
  const mt = String(marketType || '').toLowerCase();
  const s = String(side || '').toLowerCase();
  if (mt === 'total' || mt === 'tot') {
    const mkt = s === 'over' ? 'Over' : 'Under';
    return Number.isFinite(Number(line)) ? `${mkt} ${line}` : (fallbackTeam || mkt);
  }
  return fallbackTeam || null;
}

/** OneSignal / lock-alert heading body — same number as the locked hero. */
export function formatLockAlertPickText({
  market = 'ML',
  sideKey = 'home',
  line = null,
  team = null,
  away = '',
  home = '',
} = {}) {
  const mkt = String(market || 'ML').toUpperCase();
  if (mkt === 'TOTAL' && (sideKey === 'over' || sideKey === 'under')) {
    const side = sideKey === 'over' ? 'Over' : 'Under';
    const lineStr = line != null && line !== '' ? ` ${line}` : '';
    return `${away || ''} @ ${home || ''} ${side}${lineStr}`.replace(/\s+/g, ' ').trim();
  }
  if (mkt === 'SPREAD') {
    const n = Number(line);
    const lineStr = Number.isFinite(n) ? ` ${n > 0 ? '+' : ''}${n}` : '';
    return `${team || sideKey}${lineStr}`.replace(/\s+/g, ' ').trim();
  }
  return `${team || sideKey} ML`.trim();
}

export function flaggedSnapshotFromPeakLock(peak = {}, lock = {}) {
  const line = Number.isFinite(Number(peak.line)) ? Number(peak.line)
    : (Number.isFinite(Number(lock.line)) ? Number(lock.line) : null);
  const odds = finiteOdds(Number(peak.odds)) ? Number(peak.odds)
    : (finiteOdds(Number(lock.odds)) ? Number(lock.odds) : null);
  return {
    line,
    odds,
    pinnacleOdds: finiteOdds(Number(peak.pinnacleOdds)) ? Number(peak.pinnacleOdds)
      : (finiteOdds(Number(lock.pinnacleOdds)) ? Number(lock.pinnacleOdds) : null),
    book: peak.book || lock.book || null,
    oddsSource: peak.oddsSource || lock.oddsSource || null,
    polyPrice: peak.polyPrice ?? lock.polyPrice ?? null,
    team: peak.team || lock.team || null,
  };
}

/** A lock the T-15 shop already wrote. The later seal must leave it. */
export function lockIsT15Shop(lock) {
  const src = String(lock?.oddsSource || '');
  if (!src.includes('t15_best')) return false;
  // The source must be the shop. A bookless shop names Polymarket as the
  // book on purpose. A receipt is still poly_avgPrice and is not a shop.
  return !/poly/i.test(src);
}

const BOOKLESS_ML_SPORTS = new Set(['ATP', 'CS2', 'LOL']);

/** Board probability (0–1 or 0–100) → American. Not a wallet's average fill. */
export function boardAmerican(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n <= 0) return null;
  const p = n > 1 ? n / 100 : n;
  if (!(p > 0 && p < 1)) return null;
  return p >= 0.5
    ? -Math.round((p / (1 - p)) * 100)
    : Math.round(((1 - p) / p) * 100);
}

export function sideBoardProb(game, side) {
  if (!game || typeof game !== 'object') return null;
  const s = String(side || '').toLowerCase();
  const raw = s === 'away' ? game.awayProb
    : s === 'draw' ? game.drawProb
    : s === 'home' ? game.homeProb
    : null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Tennis and esports have no sportsbook. The live Polymarket board is the
 * T-15 price, the same role the best book plays on every other sport.
 */
export function booklessT15Shop({ sport, marketType, boardProb } = {}) {
  const mt = String(marketType || '').toLowerCase();
  if (mt !== 'ml' && mt !== 'moneyline') return null;
  if (!BOOKLESS_ML_SPORTS.has(String(sport || '').toUpperCase())) return null;
  const odds = boardAmerican(boardProb);
  if (!finiteOdds(odds)) return null;
  return {
    line: null,
    odds,
    book: 'Polymarket',
    pinnacleOdds: odds,
    oddsSource: 't15_best_available',
    source: 't15_best_available',
  };
}

function storedTicket(sd) {
  const peak = sd?.peak || {};
  const lock = sd?.lock || {};
  const line = Number.isFinite(Number(lock.line)) ? Number(lock.line)
    : (Number.isFinite(Number(peak.line)) ? Number(peak.line) : null);
  const odds = finiteOdds(Number(lock.odds)) ? Number(lock.odds)
    : (finiteOdds(Number(peak.odds)) ? Number(peak.odds) : null);
  return {
    write: false,
    line,
    odds,
    book: lock.book || peak.book || null,
    pinnacleOdds: null,
    team: lock.team || peak.team || null,
    books: null,
    flagged: null,
  };
}

/**
 * The line the lock alert sends, and whether to write it onto `lock` first.
 * Shop only before first pitch. A shop that already landed stays.
 * No book quote leaves the Polymarket receipt so a later seal can still upgrade it.
 * A missing board fails open to the stored line.
 */
export function planLockAlertSeal({
  sd = {},
  pinnGame = null,
  marketType = 'ml',
  side = 'home',
  pickDate = null,
  gameStarted = false,
  sport = null,
  boardProb = null,
} = {}) {
  const stored = storedTicket(sd);
  if (gameStarted) return { ...stored, reason: 'game_started' };

  const lock = sd.lock || {};
  if ((sd.v8_lockBestAtT15 === true || lockIsT15Shop(lock))
      && (stored.line != null || stored.odds != null)) {
    return {
      ...stored,
      line: Number.isFinite(Number(lock.line)) ? Number(lock.line) : stored.line,
      odds: finiteOdds(Number(lock.odds)) ? Number(lock.odds) : stored.odds,
      book: lock.book || stored.book,
      reason: 'already_sealed',
    };
  }

  if (!isT15BestLockLive(pickDate)) return { ...stored, reason: 'pre_cutover' };

  const peak = sd.peak || {};
  const flagged = (sd.flagged && typeof sd.flagged === 'object')
    ? sd.flagged
    : flaggedSnapshotFromPeakLock(peak, lock);
  const best = bestAvailableTicket({ pinnGame, marketType, side, flagged });
  const bestIsBook = !!(best
    && best.source === 't15_best_available'
    && !/poly/i.test(`${best.book || ''} ${best.oddsSource || ''}`)
    && (Number.isFinite(best.line) || finiteOdds(best.odds)));
  const live = booklessT15Shop({ sport, marketType, boardProb });
  if (live) {
    return {
      write: true,
      reason: 'shop',
      line: null,
      odds: live.odds,
      book: live.book,
      pinnacleOdds: live.pinnacleOdds,
      oddsSource: 't15_best_available',
      team: peak.team || lock.team || null,
      books: [{ name: 'Polymarket', odds: live.odds, line: null, sharp: true }],
      flagged,
    };
  }
  if (!bestIsBook) return { ...stored, reason: 'no_book' };

  return {
    write: true,
    reason: 'shop',
    line: Number.isFinite(best.line) ? best.line : null,
    odds: finiteOdds(best.odds) ? best.odds : null,
    book: best.book || null,
    pinnacleOdds: finiteOdds(Number(best.pinnacleOdds)) ? Number(best.pinnacleOdds) : null,
    oddsSource: 't15_best_available',
    team: lockTicketTeamLabel({
      marketType,
      side,
      line: best.line,
      fallbackTeam: peak.team || lock.team || null,
    }),
    books: snapshotBookRail({
      pinnGame,
      marketType,
      side,
      ticketLine: best.line,
    }),
    flagged,
  };
}

/** Firestore side fields for a shop the alert is about to send. */
export function lockAlertSealSidePatch(plan, sd = {}, now = Date.now()) {
  if (!plan?.write) return null;
  const lock = sd.lock || {};
  const peak = sd.peak || {};
  const flagged = (sd.flagged && typeof sd.flagged === 'object') ? sd.flagged : plan.flagged;
  return {
    v8_ticketSealedAt: sd.v8_ticketSealedAt || now,
    v8_lockBestAtT15: true,
    ...(flagged ? { flagged } : {}),
    lock: {
      ...lock,
      line: plan.line ?? lock.line ?? null,
      odds: plan.odds ?? lock.odds ?? null,
      pinnacleOdds: plan.pinnacleOdds ?? lock.pinnacleOdds ?? peak.pinnacleOdds ?? null,
      team: plan.team || lock.team || peak.team || null,
      book: plan.book ?? lock.book ?? null,
      oddsSource: 't15_best_available',
      books: Array.isArray(plan.books) ? plan.books : (lock.books || []),
      sealedAt: now,
    },
  };
}

/** A notified receipt may take a better price on that same number. It may not take a different number. */
export function notifiedLineHolds(best, lock) {
  const named = Number(lock?.line);
  const next = Number(best?.line);
  if (!Number.isFinite(named) || !Number.isFinite(next)) return true;
  return Math.abs(named - next) <= 0.051;
}

/** True when the seal would take a live book on this number. A dead print is not that book. */
export function lockShopHasNumber(pinnGame, marketType, side, line) {
  if (!Number.isFinite(line)) return true;
  const best = bestAvailableTicket({
    pinnGame,
    marketType,
    side,
    flagged: { line, odds: 100, book: 'Polymarket', oddsSource: 'poly_avgPrice' },
  });
  return best?.source === 't15_best_available'
    && Number.isFinite(best.line)
    && Math.abs(best.line - line) <= 0.051;
}
