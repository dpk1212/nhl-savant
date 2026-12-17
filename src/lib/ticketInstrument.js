/**
 * One instrument = family × line × side.
 *
 * Five tickets users actually hold:
 *   ML            — no line
 *   SPREAD MAIN   — book run line (isMain)
 *   SPREAD ALT    — vault entryLine ≠ main
 *   TOTAL MAIN    — book O/U (isMain)
 *   TOTAL ALT     — vault entryLine ≠ main
 *
 * Two venues, one card — the daily footgun:
 *   • Book tape (FAIR / PIN / NOW / chart) = sportsbook quote on that line
 *   • Poly receipt (PM / avgPrice) = vault fill cents on that line
 * Hero/pay American MUST be the book quote for the hero line. Poly never
 * sits next to "+2.5" as if it were juice (see resolvePayOdds / chi_ten).
 * If books have no quote on an alt, tape is empty — we do not borrow MAIN.
 */
import {
  linesClose,
  pickMainSpreadFromBoard,
  pickMainTotalFromBoard,
} from './pinnacleMain.js';
import { positionFitsBoardSport } from './sportSlug.js';
import {
  inheritSpreadMarketHints,
  signedSpreadEntryLine,
} from './spreadLineSign.js';

export { linesClose };

function posMarketKey(p) {
  const slug = String(p?.slug || p?.eventSlug || '').trim().toLowerCase();
  if (slug) return slug;
  const cid = String(p?.conditionId || '').trim().toLowerCase();
  if (cid) return cid;
  return '';
}

/** Keep the invested-majority market so a leaked soccer/UFC leg cannot mix into an ML ticket. */
export function majorityMarketPositions(positions, side, family = 'ML', sport = null) {
  const rows = (positions || []).filter((p) => sameSide(p, side));
  const onSport = sport
    ? rows.filter((p) => positionFitsBoardSport(p, sport))
    : rows;
  const use = onSport.length ? onSport : rows;
  if (family !== 'ML' || use.length <= 1) return use;
  const byKey = new Map();
  for (const p of use) {
    const k = posMarketKey(p) || '_none';
    const cur = byKey.get(k) || { inv: 0, rows: [] };
    cur.inv += Number(p.invested) || 0;
    cur.rows.push(p);
    byKey.set(k, cur);
  }
  let best = null;
  for (const g of byKey.values()) {
    if (!best || g.inv > best.inv) best = g;
  }
  return best?.rows || use;
}

export function americanFromPolyPrice(px) {
  const p = Number(px);
  if (!(p > 0 && p < 1)) return null;
  return p >= 0.5
    ? Math.round(-100 * p / (1 - p))
    : Math.round(100 * (1 - p) / p);
}

const BOOKLESS_ML_SPORTS = new Set(['ATP', 'CS2', 'LOL']);

/**
 * Polymarket complete-set mint / missing fill: API reports 50¢ while the
 * tennis/esports board is a real favorite or dog. Shang ML 2026-11-12
 * stamped avgPrice 0.5 (even money) against curPrice 0.635 (−174).
 */
export function isBooklessMintFill(avgPrice, curPrice, sport, family = 'ML') {
  if (!BOOKLESS_ML_SPORTS.has(String(sport || '').toUpperCase())) return false;
  if (String(family || 'ML').toUpperCase() !== 'ML') return false;
  const avg = Number(avgPrice);
  const cur = Number(curPrice);
  if (!(avg > 0 && avg < 1)) return false;
  if (Math.abs(avg - 0.5) > 0.011) return false;
  if (!(cur > 0.01 && cur < 0.99)) return false;
  return Math.abs(cur - 0.5) >= 0.05;
}

export function isBooklessMlSport(sport) {
  return BOOKLESS_ML_SPORTS.has(String(sport || '').toUpperCase());
}

/**
 * Locked esports / tennis stake. A finite stamp is the price the ticket
 * was staked at. The live Polymarket board is the chart, and it must not
 * replace that number. A missing stamp can still show the board so the
 * card is not blank.
 */
export function booklessLockedStakeOdds(stampedOdds, boardOdds) {
  if (Number.isFinite(stampedOdds) && stampedOdds !== 0) return stampedOdds;
  if (Number.isFinite(boardOdds) && boardOdds !== 0) return boardOdds;
  return null;
}

/** Even-money stamp (−100 / +100) that is not the live board. */
export function isEvenMoneyPlaceholder(stampAmerican, boardAmerican) {
  if (!Number.isFinite(stampAmerican) || stampAmerican === 0) return false;
  if (!Number.isFinite(boardAmerican) || boardAmerican === 0) return false;
  if (Math.abs(Math.abs(stampAmerican) - 100) > 2) return false;
  return Math.abs(Math.round(stampAmerican) - Math.round(boardAmerican)) >= 20;
}

export function classifyFamily(marketType) {
  const m = String(marketType || '').toUpperCase();
  if (m === 'SPREAD' || m === 'SP') return 'SPREAD';
  if (m === 'TOTAL' || m === 'TOT') return 'TOTAL';
  return 'ML';
}

export function classifyVariant(family, ticketLine, mainLine) {
  if (family === 'ML') return 'MAIN';
  if (!Number.isFinite(ticketLine) || !Number.isFinite(mainLine)) return 'MAIN';
  return linesClose(ticketLine, mainLine) ? 'MAIN' : 'ALT';
}

function posLine(p, family, ctx) {
  if (family === 'TOTAL') return Number(p?.entryLine ?? p?.totalLine);
  if (family === 'SPREAD') {
    const signed = signedSpreadEntryLine(p, ctx);
    if (Number.isFinite(signed)) return signed;
    return Number(p?.entryLine ?? p?.spreadLine);
  }
  return null;
}

function sameSide(p, side) {
  return String(p?.side || '').toLowerCase() === String(side || '').toLowerCase();
}

/** Distinct wallets on this side. Rows with no wallet id do not count. */
export function walletsOnSide(positions, side) {
  const ids = new Set();
  for (const p of positions || []) {
    if (!sameSide(p, side)) continue;
    const raw = String(p?.wallet || p?.walletShort || '').trim().toLowerCase();
    if (!raw) continue;
    ids.add(raw.length > 6 ? raw.slice(-6) : raw);
  }
  return ids.size;
}

/** Invested-weight vault line on this side (spreads / totals). */
export function vaultConsensusLine(positions, side, family, ctx = {}) {
  if (family === 'ML') return null;
  const rows = family === 'SPREAD' ? inheritSpreadMarketHints(positions) : positions;
  const byLine = new Map();
  for (const p of rows || []) {
    if (!sameSide(p, side)) continue;
    const ln = posLine(p, family, ctx);
    if (!Number.isFinite(ln)) continue;
    if (family === 'TOTAL' && ln < 1.5) continue;
    byLine.set(ln, (byLine.get(ln) || 0) + (Number(p.invested) || 0));
  }
  let best = null;
  let bestInv = -1;
  for (const [ln, inv] of byLine) {
    if (inv > bestInv) {
      best = ln;
      bestInv = inv;
    }
  }
  return best;
}

/**
 * Vault receipt on this instrument. `line` null = ML (all legs on side).
 */
export function vaultTicket(positions, { side, line = null, family = 'ML', sport = null, ...signCtx } = {}) {
  const rows = family === 'SPREAD' ? inheritSpreadMarketHints(positions) : positions;
  const scoped = majorityMarketPositions(rows, side, family, sport);
  let sumInv = 0;
  let sumPx = 0;
  let mintSkipped = false;
  for (const p of scoped) {
    if (!sameSide(p, side)) continue;
    if (family !== 'ML' && Number.isFinite(line)) {
      const el = posLine(p, family, signCtx);
      if (Number.isFinite(el) && !linesClose(el, line)) continue;
    }
    const inv = Number(p.invested) || 0;
    const px = Number(p.avgPrice);
    if (!(inv > 0) || !(px > 0 && px < 1)) continue;
    if (isBooklessMintFill(px, p.curPrice, sport, family)) {
      mintSkipped = true;
      continue;
    }
    sumInv += inv;
    sumPx += px * inv;
  }
  if (!(sumInv > 0) && mintSkipped) {
    let curInv = 0;
    let curSum = 0;
    for (const p of scoped) {
      if (!sameSide(p, side)) continue;
      const inv = Number(p.invested) || 0;
      const cur = Number(p.curPrice);
      if (!(inv > 0) || !(cur > 0.01 && cur < 0.99)) continue;
      curInv += inv;
      curSum += cur * inv;
    }
    if (curInv > 0) {
      const polyPrice = curSum / curInv;
      const american = americanFromPolyPrice(polyPrice);
      return {
        polyPrice,
        american,
        invested: +curInv.toFixed(2),
        cents: Math.round(polyPrice * 100),
      };
    }
  }
  if (!(sumInv > 0)) {
    return { polyPrice: null, american: null, invested: 0, cents: null };
  }
  const polyPrice = sumPx / sumInv;
  const american = americanFromPolyPrice(polyPrice);
  return {
    polyPrice,
    american,
    invested: +sumInv.toFixed(2),
    cents: Math.round(polyPrice * 100),
  };
}

function spreadLineOf(row, side) {
  if (!row) return null;
  return side === 'away' ? Number(row.awayLine) : Number(row.homeLine);
}

function spreadOddsOf(row, side) {
  if (!row) return null;
  const o = side === 'away' ? row.awayOdds : row.homeOdds;
  return Number.isFinite(o) && o !== 0 ? o : null;
}

function totalOddsOf(row, side) {
  if (!row) return null;
  const o = side === 'under' ? row.underOdds : row.overOdds;
  return Number.isFinite(o) && o !== 0 ? o : null;
}

/** Book MAIN line for this family/side. */
export function mainLineForSide(family, pinnOrMeta, side) {
  if (!pinnOrMeta || family === 'ML') return null;
  if (family === 'SPREAD') {
    const fromLines = pickMainSpreadFromBoard(pinnOrMeta.spreadLines);
    if (fromLines) {
      const ln = spreadLineOf(fromLines, side);
      if (Number.isFinite(ln)) return ln;
    }
    const cur = pinnOrMeta.spreadCurrent;
    const ln = spreadLineOf(cur, side);
    if (Number.isFinite(ln)) return ln;
    return spreadLineOf(pinnOrMeta.spreadOpener, side);
  }
  const fromLines = pickMainTotalFromBoard(pinnOrMeta.totalLines);
  if (fromLines && Number.isFinite(fromLines.line) && fromLines.line >= 1.5) {
    return fromLines.line;
  }
  const cur = pinnOrMeta.totalCurrent?.line;
  if (Number.isFinite(cur) && cur >= 1.5) return cur;
  const op = pinnOrMeta.totalOpener?.line;
  return Number.isFinite(op) && op >= 1.5 ? op : null;
}

function histUpTo(hist, freezeAtMs) {
  if (!Array.isArray(hist)) return [];
  if (!Number.isFinite(freezeAtMs)) return hist;
  const freezeSec = freezeAtMs > 1e12 ? freezeAtMs / 1000 : freezeAtMs;
  return hist.filter((h) => {
    if (!Number.isFinite(h?.t)) return true;
    const sec = h.t > 1e12 ? h.t / 1000 : h.t;
    return sec <= freezeSec;
  });
}

function emptyTape() {
  return {
    open: null,
    now: null,
    fair: null,
    book: null,
    series: [],
    max: null,
  };
}

/**
 * Sportsbook tape on this exact line (UI: pinnacle_history game object).
 */
export function tapeOnLine(pinnGame, { family, side, line = null, freezeAtMs = null } = {}) {
  if (!pinnGame) return emptyTape();
  if (family === 'ML') {
    const hist = histUpTo(pinnGame.history, freezeAtMs);
    const series = hist
      .map((h) => {
        const odds = side === 'away' ? h.away : side === 'draw' ? h.draw : h.home;
        if (!Number.isFinite(odds) || odds === 0) return null;
        return {
          t: Number.isFinite(h.t) ? h.t : null,
          odds,
          max: Number.isFinite(h.max) ? h.max : (h.maxMoneyLine ?? null),
        };
      })
      .filter(Boolean);
    const last = series[series.length - 1] || null;
    const first = series[0] || null;
    const now = last?.odds
      ?? (side === 'away' ? pinnGame.current?.away
        : side === 'draw' ? pinnGame.current?.draw
          : pinnGame.current?.home)
      ?? null;
    return {
      open: first?.odds ?? pinnGame.opener?.[side === 'draw' ? 'draw' : side] ?? null,
      now: Number.isFinite(now) && now !== 0 ? now : null,
      fair: Number.isFinite(now) && now !== 0 ? now : null,
      book: pinnGame.fairBook || null,
      series,
      max: last?.max ?? pinnGame.max ?? pinnGame.maxMoneyLine ?? null,
    };
  }

  if (family === 'SPREAD') {
    const hist = histUpTo(pinnGame.spreadHistory, freezeAtMs);
    const stampedMainHist = hist.filter((h) => h?.isMain);
    const onLine = Number.isFinite(line)
      ? hist.filter((h) => linesClose(spreadLineOf(h, side), line))
      : (stampedMainHist.length ? stampedMainHist : hist);
    const series = onLine
      .map((h) => {
        const odds = spreadOddsOf(h, side);
        if (!Number.isFinite(odds)) return null;
        return {
          t: Number.isFinite(h.t) ? h.t : null,
          odds,
          max: Number.isFinite(h.max) ? h.max : (h.maxSpread ?? null),
        };
      })
      .filter(Boolean);
    const liveRow = Array.isArray(pinnGame.spreadLines)
      ? pinnGame.spreadLines.find((r) => linesClose(spreadLineOf(r, side), line))
      : null;
    const curMatch = Number.isFinite(line)
      && linesClose(spreadLineOf(pinnGame.spreadCurrent, side), line)
      ? pinnGame.spreadCurrent
      : null;
    const now = series[series.length - 1]?.odds
      ?? spreadOddsOf(liveRow, side)
      ?? spreadOddsOf(curMatch, side)
      ?? null;
    const open = series[0]?.odds
      ?? (linesClose(spreadLineOf(pinnGame.spreadOpener, side), line)
        ? spreadOddsOf(pinnGame.spreadOpener, side)
        : null);
    return {
      open: Number.isFinite(open) ? open : null,
      now: Number.isFinite(now) ? now : null,
      fair: Number.isFinite(now) ? now : null,
      book: pinnGame.fairSpreadBook || null,
      series,
      max: series[series.length - 1]?.max ?? liveRow?.max ?? curMatch?.max ?? null,
    };
  }

  const hist = histUpTo(pinnGame.totalHistory, freezeAtMs);
  const stampedMainHist = hist.filter((h) => h?.isMain);
  const onLine = Number.isFinite(line)
    ? hist.filter((h) => linesClose(h.line, line))
    : (stampedMainHist.length ? stampedMainHist : hist);
  const series = onLine
    .map((h) => {
      const odds = totalOddsOf(h, side);
      if (!Number.isFinite(odds)) return null;
      return {
        t: Number.isFinite(h.t) ? h.t : null,
        odds,
        max: Number.isFinite(h.max) ? h.max : (h.maxTotal ?? null),
      };
    })
    .filter(Boolean);
  const liveRow = Array.isArray(pinnGame.totalLines)
    ? pinnGame.totalLines.find((r) => linesClose(r.line, line))
    : null;
  const curMatch = Number.isFinite(line)
    && linesClose(pinnGame.totalCurrent?.line, line)
    ? pinnGame.totalCurrent
    : null;
  const now = series[series.length - 1]?.odds
    ?? totalOddsOf(liveRow, side)
    ?? totalOddsOf(curMatch, side)
    ?? null;
  const open = series[0]?.odds
    ?? (linesClose(pinnGame.totalOpener?.line, line)
      ? totalOddsOf(pinnGame.totalOpener, side)
      : null);
  return {
    open: Number.isFinite(open) ? open : null,
    now: Number.isFinite(now) ? now : null,
    fair: Number.isFinite(now) ? now : null,
    book: pinnGame.fairTotalBook || null,
    series,
    max: series[series.length - 1]?.max ?? liveRow?.max ?? curMatch?.max ?? null,
  };
}

/**
 * Cron snapshot tape (gameMeta). Same-line only — never borrow MAIN onto ALT.
 */
export function tapeFromMeta(meta, { family, side, line = null } = {}) {
  if (!meta) return emptyTape();
  if (family === 'ML') {
    const now = side === 'home' ? meta.mlOdds?.home
      : side === 'draw' ? meta.mlOdds?.draw
        : meta.mlOdds?.away;
    return {
      open: null,
      now: Number.isFinite(now) && now !== 0 ? now : null,
      fair: Number.isFinite(now) && now !== 0 ? now : null,
      book: meta.fairBook || null,
      series: [],
      max: null,
    };
  }
  if (family === 'SPREAD') {
    const cur = meta.spreadCurrent || meta.spreadOpener;
    const curLine = spreadLineOf(cur, side);
    if (Number.isFinite(line) && Number.isFinite(curLine) && !linesClose(curLine, line)) {
      return emptyTape();
    }
    const now = spreadOddsOf(cur, side);
    const open = spreadOddsOf(meta.spreadOpener, side);
    return {
      open: Number.isFinite(open) && (line == null || linesClose(spreadLineOf(meta.spreadOpener, side), line))
        ? open : null,
      now: Number.isFinite(now) ? now : null,
      fair: Number.isFinite(now) ? now : null,
      book: meta.fairSpreadBook || meta.fairBook || null,
      series: [],
      max: null,
    };
  }
  const cur = meta.totalCurrent || meta.totalOpener;
  if (Number.isFinite(line) && Number.isFinite(cur?.line) && !linesClose(cur.line, line)) {
    return emptyTape();
  }
  const now = totalOddsOf(cur, side);
  const open = totalOddsOf(meta.totalOpener, side);
  return {
    open: Number.isFinite(open) && (line == null || linesClose(meta.totalOpener?.line, line))
      ? open : null,
    now: Number.isFinite(now) ? now : null,
    fair: Number.isFinite(now) ? now : null,
    book: meta.fairTotalBook || meta.fairBook || null,
    series: [],
    max: null,
  };
}

/**
 * Canonical instrument for a locked side.
 * Ticket always vault Poly when we have avgPrice. Tape is same-line books.
 */
export function resolveInstrument({
  family,
  side,
  positions = [],
  pinnGame = null,
  meta = null,
  freezeAtMs = null,
  stampedLine = null,
  sport = null,
  polySpread = null,
  awayName = null,
  homeName = null,
} = {}) {
  const fam = classifyFamily(family);
  const pos = fam === 'SPREAD' ? inheritSpreadMarketHints(positions) : positions;
  const signCtx = {
    awayName: awayName || pinnGame?.awayTeam || meta?.away || meta?.awayTeam,
    homeName: homeName || pinnGame?.homeTeam || meta?.home || meta?.homeTeam,
    polySpread: polySpread || meta?.polySpread || null,
  };
  const vaultLine = vaultConsensusLine(pos, side, fam, signCtx);
  const mainLine = mainLineForSide(fam, pinnGame || meta, side);
  // Pre-T-15: live vault wins (wallets can still move 9.5 → 8.5).
  // At/after T-15: sealed stamp is the ticket. Live JSON can keep
  // shifting after freeze — chasing it flips a LOCKED hero (SDP/CIN
  // Under 9.5 ↔ 8.5, 2026-08-31).
  // Two or more wallets on a spread/total: the ticket is the book main.
  // One wallet can still sit on their alt. The heaviest alt must not
  // become the number we freeze (Liberty −3.5 vs main −6.5, 2026-10-02).
  const frozen = Number.isFinite(freezeAtMs);
  const multiWallet = fam !== 'ML' && walletsOnSide(pos, side) > 1;
  // A stamped main stays the ticket when the only wallet is on the other
  // side of that number (Hurricanes −1.5, one wallet on +2.5, 2026-12-17).
  // A same-sign alt still follows that wallet (Liberty −3.5 vs main −6.5).
  const loneFlipOffMain = fam === 'SPREAD'
    && !multiWallet
    && Number.isFinite(vaultLine)
    && Number.isFinite(mainLine)
    && Number.isFinite(stampedLine)
    && linesClose(stampedLine, mainLine)
    && !linesClose(vaultLine, mainLine)
    && Math.sign(vaultLine) !== 0
    && Math.sign(mainLine) !== 0
    && Math.sign(vaultLine) !== Math.sign(mainLine);
  const line = fam === 'ML'
    ? null
    : (frozen && Number.isFinite(stampedLine)
      ? stampedLine
      : (multiWallet && Number.isFinite(mainLine)
        ? mainLine
        : (loneFlipOffMain
          ? stampedLine
          : (Number.isFinite(vaultLine) ? vaultLine
            : (Number.isFinite(stampedLine) ? stampedLine : mainLine)))));
  const variant = classifyVariant(fam, line, mainLine);
  const ticket = vaultTicket(pos, { side, line, family: fam, sport, ...signCtx });
  const tape = pinnGame
    ? tapeOnLine(pinnGame, { family: fam, side, line, freezeAtMs })
    : tapeFromMeta(meta, { family: fam, side, line });
  return {
    family: fam,
    variant,
    line: Number.isFinite(line) ? line : null,
    side,
    mainLine: Number.isFinite(mainLine) ? mainLine : null,
    ticket,
    tape,
  };
}

/**
 * Display ticket juice: vault Poly is the receipt. Stamped lock.odds is
 * only used when vault has no price (sealed / no live positions).
 */
export function ticketAmerican(inst, stampedOdds = null) {
  if (Number.isFinite(inst?.ticket?.american) && inst.ticket.american !== 0) {
    return inst.ticket.american;
  }
  if (Number.isFinite(stampedOdds) && stampedOdds !== 0) return stampedOdds;
  return null;
}

/**
 * Line + juice from ONE instrument. Never pair vault Poly on 8.5 with
 * book MAIN 9 (CIN@CHC 2026-08-28: hero “Under 9 +113”).
 * Vault line wins over a stale MAIN stamp. Juice order:
 *   1) vault Poly on that line
 *   2) same-line book tape
 *   3) stamped odds only when the stamp is on this same line
 * MAIN juice is never glued onto an alt.
 */
export function coherentTicket(inst, { stampedLine = null, stampedOdds = null } = {}) {
  const line = Number.isFinite(inst?.line)
    ? inst.line
    : (Number.isFinite(stampedLine) ? stampedLine : null);
  const mainLine = Number.isFinite(inst?.mainLine) ? inst.mainLine : null;
  const offMain = Number.isFinite(line) && Number.isFinite(mainLine)
    && !linesClose(line, mainLine);
  const stampOnThisLine = Number.isFinite(stampedLine) && Number.isFinite(line)
    && linesClose(stampedLine, line);
  const vaultJuice = Number.isFinite(inst?.ticket?.american) && inst.ticket.american !== 0
    ? inst.ticket.american
    : null;
  const sameLineTape = Number.isFinite(inst?.tape?.now) && inst.tape.now !== 0
    ? inst.tape.now
    : null;
  const stampJuice = Number.isFinite(stampedOdds) && stampedOdds !== 0
    && (stampOnThisLine || (!offMain && !Number.isFinite(stampedLine)))
    ? stampedOdds
    : null;
  // Spread: Poly avgPrice <50% → American +XXX, but books quote the same
  // cover prob as −XXX (CHI@TEN 2026-08-29 Bears +2.5 Poly ~48%/+106 vs PIN −108).
  // Pair hero/ticket juice with same-line book spread, not ML-style Poly American.
  const spreadPolyBookSignClash = inst?.family === 'SPREAD'
    && Number.isFinite(vaultJuice) && vaultJuice !== 0
    && Number.isFinite(sameLineTape) && sameLineTape !== 0
    && Math.sign(vaultJuice) !== Math.sign(sameLineTape);
  const odds = spreadPolyBookSignClash
    ? sameLineTape
    : (vaultJuice
      ?? (offMain ? (sameLineTape ?? stampJuice) : (stampJuice ?? sameLineTape)));
  return {
    line,
    odds: Number.isFinite(odds) && odds !== 0 ? odds : null,
    variant: inst?.variant || null,
    mainLine,
    offMain,
  };
}

/** Stamp / hero juice: ticket first; never MAIN when the ticket is off-main. */
export function stampJuice(bound, mainOdds = null) {
  if (Number.isFinite(bound?.odds) && bound.odds !== 0) return bound.odds;
  if (bound?.offMain) return null;
  return Number.isFinite(mainOdds) && mainOdds !== 0 ? mainOdds : null;
}

/** PIN/NOW tape: same-line first; never MAIN when the ticket is off-main. */
export function stampTape(bound, tapeNow = null, mainOdds = null) {
  if (Number.isFinite(tapeNow) && tapeNow !== 0) return tapeNow;
  if (bound?.offMain) return null;
  return Number.isFinite(mainOdds) && mainOdds !== 0 ? mainOdds : null;
}
