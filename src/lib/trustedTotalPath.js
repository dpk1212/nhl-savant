/**
 * Trusted total path. It runs last on a total, after every other rung.
 *
 * From 2026-11-23 it owns the stake on every sport's total. No other rung
 * stakes a total on its own: what the rungs before it wrote is replaced.
 *
 * Four reads, from this morning's list (trustedList.js) and the positions
 * on the game right now. A wallet on both sides counts on its larger
 * ticket.
 *
 *   Count. A list wallet has 10 or more graded totals bets in this sport
 *   before the morning and is up in units on them. The list wallets on
 *   this side, minus the list wallets on the other side.
 *
 *   Records. Every wallet with 10 or more graded totals bets in this
 *   sport has a sport record: its results there against its own prices.
 *   The records on this side added up, minus the records on the other
 *   side added up.
 *
 *   Steam. How far the price had shortened since the open when each
 *   wallet on this side was first seen, in percent: the `first` row of
 *   its ticket tape. The middle wallet's number, the lower one of two.
 *   A wallet first seen after the start has no read.
 *
 *   Against. Every tracked wallet on the other side, on the list or not.
 *
 * The gate is the count ahead by 1 or more and steam of 1% or more.
 * Outside the gate the side is 0. The v12 score is not read: a side the
 * score did not pick is staked the same, and the caller opens and locks
 * it so the board shows it.
 *
 * The ladder, inside the gate:
 *
 *   3u  steam 1% up to 8%, and no tracked wallet on the other side
 *   2u  steam 1% up to 8%, wallets on the other side, records ahead by 1
 *       or more
 *   0   steam 1% up to 8%, wallets on the other side, records ahead by
 *       under 1
 *   1u  steam 8% or more, and no list wallet on the other side. This
 *       rung is stamped and not staked: the side is 0 until
 *       TRUSTED_TOTAL_HEAVY_STAKES is true.
 *   0   steam 8% or more with a list wallet on the other side
 *   0   no price at all, or a price juicier than −425
 *   0   a manual stake on the other side of the game
 *
 * A morning with no list, or a list with no totals sport records, is 0 on
 * every total: the older rungs do not stake in its place.
 *
 * The read is live until the T-15 freeze: a wallet that arrives on the
 * other side takes a 3u side to 2u or 0, and a side the path staked on
 * an earlier scan and no longer stakes is muted (`staked`), so the lock
 * and the card follow the bet down.
 *
 * Manual stake, an operator kill, the T-15 freeze, and a graded ticket
 * stay at the caller.
 *
 * One size, from 2026-12-31 (Dale's call). The ladder above is replaced
 * for picks dated TRUSTED_TOTAL_ONE_SIZE_FROM or later:
 *
 *   2u  the count ahead by 1 or more and a steam read under 8%
 *   0   no steam read, steam of 8% or more, behind or level on the count
 *
 * The 1% steam floor, the 3u rung, and the records test are gone: a side
 * whose price did not shorten, or shortened against it, is staked like
 * one that did, opposed or not. The count gate, the no-read zero, the 8%
 * rung (stamped, not staked), the price checks, and the manual-against
 * zero do not change. The board score, the early move mute, and the
 * spread and total star sort still run after this path.
 *
 * Where it came from (research steps 362 to 364). Count ahead by 1 or
 * more, flat 1u, on the period the ladder was built on (in-season
 * sports, Sep 1 – Nov 21, fair price plus 2.2 points of vig) and on the
 * cards since (Nov 23 – Dec 30, lock price):
 *
 *                              built on            live
 *   shortened 1% up to 8%      110-71, +27.1u      68-66, −1.5u
 *   under 1%                   109-111, −10.7u     74-52, +19.9u
 *   the two together           219-182, +16.4u     142-118, +18.3u
 *   no steam read              128-156, −35.5u     46-59, −16.8u
 *
 * The 1% split flipped between the two periods and the two together won
 * 54.6% in both. The ladder cells flipped the same way: unopposed 65-43
 * then 30-35, opposed with records ahead 82-71 then 75-60, opposed with
 * records short 72-68 then 37-23.
 *
 * Replayed on the live total book with the board score and the early
 * move mute kept (research/skill/363a_total_gate.py): as it ran 98
 * cards, 53-45, +7.5u on 231u (+7.3u Nov 23 – Dec 12, +10.3u Dec 13 –
 * 18, −5.8u Dec 19 – 24, −4.3u Dec 25 – 30), worst day −11.2u. One size:
 * 181 cards, 100-81, +26.9u on 362u (+16.7u, +7.9u, +1.1u, +1.1u), worst
 * day −10.0u.
 *
 * What is not proven. The one size was read on the same 38 days it was
 * replayed on, and +14.5u of the +19.3u gain is the NBA. On the period
 * the ladder was built on, path only, one size is 219-182, +32.7u on
 * 802u against the ladder's +79.4u on 304u, and that is the period the
 * ladder was fitted to. The two together are 361-300 over both periods,
 * about 2.5 luck swings, and 16-19 on Dec 25 – 30. Total stake rises by
 * about 57%. A moneyline star, a totals star, a skilled wallet, and two
 * or more wallets ahead did not sort these cards (step 364: a moneyline
 * star on the side 18-20, none 123-94), so no size is set on them here.
 *
 * Rollback: TRUSTED_TOTAL_ONE_SIZE_DEFAULT = false, or env
 * TRUSTED_TOTAL_ONE_SIZE=0. The ladder above sizes again.
 *
 * The star ladder, on the same date (Dale's call). A totals star is a
 * wallet at TRUSTED_TOTAL_STAR_LEVEL (1.5) or more on its own totals in
 * the sport: the sport record the list already carries, 10 or more
 * graded totals dated before the morning, trusted or not. On a side the
 * one size stakes, with no totals star on the other side:
 *
 *   3u  one totals star on the side
 *   4u  two or more
 *   2u  none, or a star on the other side
 *
 * A star never opens a side the count and the steam read do not: it
 * sizes a staked total only. The spread and total star sort still adds
 * its 1u for a moneyline star, to its own cap of 4u.
 *
 * Where it came from (research steps 366 and 367). The count-ahead group
 * with a read under 8%, stars on the side and none against, flat 1u, on
 * the period before the path (Sep 1 – Nov 21), the live cards before
 * the cuts, and the one-size book after the cuts (Nov 23 – Dec 30):
 *
 *   no star      147-123, +9.8u    68-62, +2.5u    49-47, −1.8u
 *   one star     50-38, +7.6u      43-43, −1.4u    28-23, +4.0u
 *   two or more  9-5, +2.9u        12-7, +4.6u     12-6, +5.6u
 *
 * Replayed with the cuts kept: one size +26.9u on 362u; this ladder
 * +42.0u on 443u (+21.9u, +8.5u, +6.9u, +4.7u), worst day −11.0u.
 *
 * What is not proven. Two stars is 33 cards over both periods. One star
 * did not beat no star on the live cards before the cuts. Outside the
 * count-ahead group two stars went 3-11, which is why a star opens
 * nothing. At a level of 1.0 two stars did not carry (14-9, then 19-21).
 * The research level was built from each wallet's tickets; the live one
 * is the list's sport record, the same sum on the list's graded bets.
 *
 * Rollback: TRUSTED_TOTAL_STAR_LADDER_DEFAULT = false, or env
 * TRUSTED_TOTAL_STAR_LADDER=0. Every staked total is 2u again.
 *
 * One wallet, one unit, from 2027-01-02 (Dale's call). The 2u size is
 * one trusted wallet saying yes, and on Jan 2 sixteen of seventeen 2u
 * CBB totals had that wallet and no other tracked wallet on the side.
 * For picks dated TRUSTED_TOTAL_ALONE_FROM or later, on a side the one
 * size stakes:
 *
 *   4u  two or more totals stars, none against        (unchanged)
 *   3u  one totals star, none against                 (unchanged)
 *   1u  no star rung, and the list wallet is the only tracked wallet on
 *       the side
 *   2u  no star rung, and two or more tracked wallets on the side
 *
 * "Tracked wallets on the side" is the walletsFor read: every tracked
 * wallet whose larger ticket is on this side, on the list or not. It
 * opens nothing and zeroes nothing. The read is live until the T-15
 * freeze, so a second wallet arriving takes 1u to 2u.
 *
 * Where it came from (research steps 400 and 401). Count ahead with a
 * read under 8%, every graded side, Nov 23 – Jan 1, flat 1u at the lock
 * price, to Dec 21 | from Dec 22:
 *
 *                          CBB                        every sport
 *   one tracked wallet     21-19, +0.3u (19-14|2-5)   24-26, −3.8u (22-17|2-9)
 *   two or more            45-31, +11.6u (30-24|15-7) 133-99, +30.0u (92-75|41-24)
 *
 * Shipped as it ran, every sport: one 12-13, −1.8u; two or more 37-23,
 * +12.5u. At 2u on every side the CBB gate is +23.8u on 232u, and with
 * the lone wallet at 1u +23.5u on 192u. Every sport: +52.4u on 564u,
 * then +56.2u on 514u. The star rung is left out of both: no star stamp
 * before Dec 31. This rung function on the stamped reads, stars where
 * stamped (research/skill/401d_replay.mjs): CBB +25.7u on 236u, then
 * +25.4u on 196u; every sport +53.2u on 571u, then +57.0u on 521u. It
 * moved 50 sides from 2u to 1u and changed nothing else.
 *
 * What is not proven. Lone-wallet sides won through Dec 21 (CBB by week
 * 5-3, 4-6, 6-2, 4-3, then 0-2, 2-3). The fall is 7 CBB cards and 11 in
 * every sport. Outside CBB it is 10 sides (NBA 0-2, NHL 3-5). Counting
 * list wallets instead of tracked ones does not sort: CBB one 33-26, two
 * or more 33-24. The wallet's own bet size, its dollars, and its record
 * did not sort either. It makes the same money on less stake; it is not
 * shown to make more.
 *
 * Rollback: TRUSTED_TOTAL_ALONE_DEFAULT = false, or env
 * TRUSTED_TOTAL_ALONE=0. A lone wallet is 2u again.
 */

import {
  normTrustedMarket, normTrustedSport, trustedListReady, trustedSportRecord,
  trustedSportRecordsReady, trustedWalletId,
} from './trustedList.js';

/** First pick date the path owns the totals stake. */
export const TRUSTED_TOTAL_FROM = '2026-11-23';
export const TRUSTED_TOTAL_GATE_AHEAD = 1;
/** Percent the price had shortened since the open when the side's wallets were first seen. */
export const TRUSTED_TOTAL_STEAM_MIN = 1;
export const TRUSTED_TOTAL_STEAM_HEAVY = 8;
export const TRUSTED_TOTAL_RECORDS = 1;
export const TRUSTED_TOTAL_TOP_UNITS = 3;
export const TRUSTED_TOTAL_MID_UNITS = 2;
export const TRUSTED_TOTAL_HEAVY_UNITS = 1;
/** The 1u rung on steam of 8% or more. False: stamped, not staked. */
export const TRUSTED_TOTAL_HEAVY_STAKES = false;
export const TRUSTED_TOTAL_JUICE = -425;
export const TRUSTED_TOTAL_STAKE_TIER = 'LIST-TOTAL';
export const TRUSTED_TOTAL_RESCUED_BY = 'list-total';
export const TRUSTED_TOTAL_MUTED_BY = 'list-total';
export const TRUSTED_TOTAL_PROMOTED_BY = 'list-total';
/** First pick date the ladder is one size: no 1% floor, no 3u rung, no records test. */
export const TRUSTED_TOTAL_ONE_SIZE_FROM = '2026-12-31';
export const TRUSTED_TOTAL_ONE_SIZE_DEFAULT = true;
export const TRUSTED_TOTAL_ONE_SIZE_UNITS = 2;
export const TRUSTED_TOTAL_ONE_SIZE_REASON = 'ahead_read';
/**
 * A totals star: a wallet whose own totals in the sport sit this many
 * luck swings above the prices it paid, on the sport record the list
 * already carries (10 or more graded totals in the sport, dated before
 * the morning). Trusted or not, up in units or not.
 */
export const TRUSTED_TOTAL_STAR_LEVEL = 1.5;
/** The star ladder on top of the one size: 3u with one star, 4u with two or more. */
export const TRUSTED_TOTAL_STAR_LADDER_DEFAULT = true;
export const TRUSTED_TOTAL_STAR_UNITS = 3;
export const TRUSTED_TOTAL_TWO_STAR_UNITS = 4;
export const TRUSTED_TOTAL_STAR_REASON = 'ahead_read_star';
export const TRUSTED_TOTAL_TWO_STAR_REASON = 'ahead_read_two_stars';
/**
 * One wallet, one unit: a staked total below the star rungs whose list
 * wallet is the only tracked wallet on the side.
 */
export const TRUSTED_TOTAL_ALONE_FROM = '2027-01-02';
export const TRUSTED_TOTAL_ALONE_DEFAULT = true;
export const TRUSTED_TOTAL_ALONE_UNITS = 1;
export const TRUSTED_TOTAL_ALONE_REASON = 'ahead_read_alone';

/** True from the first pick date the path owns the stake. */
export function trustedTotalLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= TRUSTED_TOTAL_FROM;
}

/** The first one-size pick date. Env TRUSTED_TOTAL_ONE_SIZE_FROM (YYYY-MM-DD) replaces it. */
export function trustedTotalOneSizeFrom() {
  const raw = globalThis.process?.env?.TRUSTED_TOTAL_ONE_SIZE_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())
    ? raw.trim()
    : TRUSTED_TOTAL_ONE_SIZE_FROM;
}

/**
 * True when a pick of this date is sized at one size. A date before
 * the first one-size date, or no date, is the ladder. Env
 * TRUSTED_TOTAL_ONE_SIZE=0 puts the ladder back and =1 forces one size.
 */
export function trustedTotalOneSize(pickDate) {
  if (typeof pickDate !== 'string' || pickDate.length < 10) return false;
  if (pickDate.slice(0, 10) < trustedTotalOneSizeFrom()) return false;
  const raw = globalThis.process?.env?.TRUSTED_TOTAL_ONE_SIZE ?? null;
  if (raw != null && raw !== '') {
    const v = String(raw).trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
    if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  }
  return TRUSTED_TOTAL_ONE_SIZE_DEFAULT;
}

/**
 * True when the star ladder sizes on top of the one size. Env
 * TRUSTED_TOTAL_STAR_LADDER=0 leaves every staked total at the one size
 * and =1 forces the ladder. It never runs where the one size does not.
 */
export function trustedTotalStarLadder(pickDate) {
  if (!trustedTotalOneSize(pickDate)) return false;
  const raw = globalThis.process?.env?.TRUSTED_TOTAL_STAR_LADDER ?? null;
  if (raw != null && raw !== '') {
    const v = String(raw).trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
    if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  }
  return TRUSTED_TOTAL_STAR_LADDER_DEFAULT;
}

/** The first one-wallet pick date. Env TRUSTED_TOTAL_ALONE_FROM (YYYY-MM-DD) replaces it. */
export function trustedTotalAloneFrom() {
  const raw = globalThis.process?.env?.TRUSTED_TOTAL_ALONE_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())
    ? raw.trim()
    : TRUSTED_TOTAL_ALONE_FROM;
}

/**
 * True when a lone wallet is sized at 1u. Env TRUSTED_TOTAL_ALONE=0
 * leaves it at the one size and =1 forces it. It never runs where the
 * one size does not, or before its first date.
 */
export function trustedTotalAlone(pickDate) {
  if (!trustedTotalOneSize(pickDate)) return false;
  if (pickDate.slice(0, 10) < trustedTotalAloneFrom()) return false;
  const raw = globalThis.process?.env?.TRUSTED_TOTAL_ALONE ?? null;
  if (raw != null && raw !== '') {
    const v = String(raw).trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
    if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  }
  return TRUSTED_TOTAL_ALONE_DEFAULT;
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Steam since the open on a position's first sight, in percent. Null
 * when the tape has no first row, the row was written at or after the
 * start, or the row carries no number.
 */
export function firstSightSteam(row) {
  let log = row?.ticketTapeLog;
  if (typeof log === 'string') {
    try { log = JSON.parse(log); } catch { log = null; }
  }
  if (!Array.isArray(log)) return null;
  const first = log.find((g) => g && g.gate === 'first');
  if (!first) return null;
  const hours = finite(first.hoursOut);
  if (hours == null || !(hours > 0)) return null;
  return finite(first.sinceOpenPct);
}

/** The middle value, the lower one of two. Null on an empty list. */
function lowerMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1];
}

/**
 * The four reads on one side of one total. `positions` are the live
 * positions on that game. A row with a market that is not a total is
 * skipped.
 *
 * @returns {{
 *   walletsFor: number, walletsAgainst: number,
 *   listFor: string[], listAgainst: string[], margin: number,
 *   recordFor: number, recordAgainst: number, recordLead: number,
 *   steam: number|null, steamReads: number,
 *   starsFor: string[], starsAgainst: string[],
 * }}
 */
export function trustedTotalRead({ side, positions, sport, list = null } = {}) {
  const mySide = String(side || '').toLowerCase();
  const out = {
    walletsFor: 0, walletsAgainst: 0, listFor: [], listAgainst: [], margin: 0,
    recordFor: 0, recordAgainst: 0, recordLead: 0, steam: null, steamReads: 0,
    starsFor: [], starsAgainst: [],
  };
  if (!mySide) return out;
  // One row a wallet: its largest ticket on the game.
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== 'TOTAL') continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || !rowSide) continue;
    const invested = Number(raw?.invested ?? raw?.size);
    const size = invested > 0 ? invested : 0;
    const had = held.get(wallet);
    if (!had || size > had.size) held.set(wallet, { side: rowSide, size, row: raw });
  }
  const steams = [];
  for (const [wallet, top] of held) {
    const mine = top.side === mySide;
    const rec = trustedSportRecord('TOTAL', wallet, top.row?.sport || sport, list);
    if (mine) {
      out.walletsFor += 1;
      const steam = firstSightSteam(top.row);
      if (steam != null) steams.push(steam);
    } else {
      out.walletsAgainst += 1;
    }
    if (!rec) continue;
    const star = Number.isFinite(rec.z) && rec.z >= TRUSTED_TOTAL_STAR_LEVEL;
    if (mine) {
      out.recordFor += rec.z;
      if (rec.up) out.listFor.push(wallet);
      if (star) out.starsFor.push(wallet);
    } else {
      out.recordAgainst += rec.z;
      if (rec.up) out.listAgainst.push(wallet);
      if (star) out.starsAgainst.push(wallet);
    }
  }
  out.listFor.sort();
  out.listAgainst.sort();
  out.starsFor.sort();
  out.starsAgainst.sort();
  out.margin = out.listFor.length - out.listAgainst.length;
  out.recordLead = out.recordFor - out.recordAgainst;
  out.steam = lowerMedian(steams);
  out.steamReads = steams.length;
  return out;
}

/**
 * The rung a read lands on, before the price. `units` is the stake;
 * `rung` is the ladder size, which is the stake except on the 1u rung
 * while it is stamped only. `pickDate` picks the ladder: one size from
 * TRUSTED_TOTAL_ONE_SIZE_FROM (1u for a lone wallet from
 * TRUSTED_TOTAL_ALONE_FROM), the steam ladder before it and with no
 * date.
 */
export function trustedTotalRung(read, pickDate = null) {
  if (read.margin < TRUSTED_TOTAL_GATE_AHEAD) {
    const reason = read.margin < 0
      ? 'behind'
      : (read.listFor.length || read.listAgainst.length ? 'not_ahead' : 'no_list_wallet');
    return { rung: 0, units: 0, reason };
  }
  if (read.steam == null) return { rung: 0, units: 0, reason: 'no_open_read' };
  if (trustedTotalOneSize(pickDate)) {
    if (read.steam < TRUSTED_TOTAL_STEAM_HEAVY) {
      // The star ladder: totals stars on this side and none on the other.
      const stars = trustedTotalStarLadder(pickDate) && !(read.starsAgainst?.length > 0)
        ? (read.starsFor?.length || 0)
        : 0;
      if (stars >= 2) {
        return { rung: TRUSTED_TOTAL_TWO_STAR_UNITS, units: TRUSTED_TOTAL_TWO_STAR_UNITS, reason: TRUSTED_TOTAL_TWO_STAR_REASON };
      }
      if (stars === 1) {
        return { rung: TRUSTED_TOTAL_STAR_UNITS, units: TRUSTED_TOTAL_STAR_UNITS, reason: TRUSTED_TOTAL_STAR_REASON };
      }
      // One wallet, one unit: the list wallet is the only tracked wallet on the side.
      if (trustedTotalAlone(pickDate) && read.walletsFor === 1) {
        return { rung: TRUSTED_TOTAL_ALONE_UNITS, units: TRUSTED_TOTAL_ALONE_UNITS, reason: TRUSTED_TOTAL_ALONE_REASON };
      }
      return {
        rung: TRUSTED_TOTAL_ONE_SIZE_UNITS,
        units: TRUSTED_TOTAL_ONE_SIZE_UNITS,
        reason: TRUSTED_TOTAL_ONE_SIZE_REASON,
      };
    }
  } else if (read.steam < TRUSTED_TOTAL_STEAM_MIN) {
    return { rung: 0, units: 0, reason: 'not_shortened' };
  } else if (read.steam < TRUSTED_TOTAL_STEAM_HEAVY) {
    if (read.walletsAgainst === 0) {
      return { rung: TRUSTED_TOTAL_TOP_UNITS, units: TRUSTED_TOTAL_TOP_UNITS, reason: 'unopposed' };
    }
    if (read.recordLead >= TRUSTED_TOTAL_RECORDS) {
      return { rung: TRUSTED_TOTAL_MID_UNITS, units: TRUSTED_TOTAL_MID_UNITS, reason: 'opposed_records_ahead' };
    }
    return { rung: 0, units: 0, reason: 'opposed_records_short' };
  }
  if (read.listAgainst.length === 0) {
    return TRUSTED_TOTAL_HEAVY_STAKES
      ? { rung: TRUSTED_TOTAL_HEAVY_UNITS, units: TRUSTED_TOTAL_HEAVY_UNITS, reason: 'heavy_steam' }
      : { rung: TRUSTED_TOTAL_HEAVY_UNITS, units: 0, reason: 'heavy_steam_stamp_only' };
  }
  return { rung: 0, units: 0, reason: 'heavy_steam_opposed' };
}

/**
 * True when the ladder stakes this side at a fair price. The caller uses
 * it to open a side the v12 score did not pick. The price is read later,
 * when the path runs with the ticket.
 */
export function trustedTotalOpensSide({
  pickDate = null, sport = null, market = 'TOTAL', side = null, positions = null, list = null,
} = {}) {
  if (!trustedTotalLive(pickDate)) return false;
  if (normTrustedMarket(market) !== 'TOTAL') return false;
  if (!normTrustedSport(sport)) return false;
  if (!trustedListReady(list) || !trustedSportRecordsReady('TOTAL', list)) return false;
  return trustedTotalRung(trustedTotalRead({ side, positions, sport, list }), pickDate).units > 0;
}

/**
 * American odds first. With no American number, a price between 0 and 1.
 * Null when there is no number at all.
 */
function priceRead(odds, price) {
  const o = Number(odds);
  if (odds != null && odds !== '' && Number.isFinite(o) && o !== 0) {
    return { juiced: o < TRUSTED_TOTAL_JUICE };
  }
  const p = Number(price);
  if (p > 0 && p < 1) return { juiced: p > 425 / 525 };
  return null;
}

/**
 * A side the path leaves at 0: a mute when a stake arrived, or when the
 * side still carries the path's own stake from an earlier scan.
 */
function zero(out, pre, reason, staked = false) {
  if (pre > 0 || staked === true) return { ...out, fires: true, action: 'MUTE', reason, units: 0 };
  return { ...out, action: 'PASS', reason: `${reason}_no_stake` };
}

/**
 * @returns {{
 *   fires: boolean, action: 'STAKE'|'MUTE'|'PASS'|'EXEMPT', reason: string,
 *   units: number, unitsPre: number, rung: number,
 *   margin: number, wallets: string[], against: string[],
 *   walletsFor: number, walletsAgainst: number,
 *   recordFor: number|null, recordAgainst: number|null, recordLead: number|null,
 *   steam: number|null, steamReads: number,
 *   stars: string[], starsAgainst: string[],
 *   odds: number|null, price: number|null,
 * }}
 */
export function applyTrustedTotalPath({
  units = 0,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  odds = null,
  price = null,
  manual = false,
  killed = false,
  manualAgainst = false,
  staked = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const oddsN = odds != null && odds !== '' && Number.isFinite(Number(odds)) ? Number(odds) : null;
  const priceN = price > 0 && price < 1 ? Number(price) : null;
  const base = {
    fires: false,
    units: pre,
    unitsPre: pre,
    rung: 0,
    margin: 0,
    wallets: [],
    against: [],
    walletsFor: 0,
    walletsAgainst: 0,
    recordFor: null,
    recordAgainst: null,
    recordLead: null,
    steam: null,
    steamReads: 0,
    stars: [],
    starsAgainst: [],
    odds: oddsN,
    price: priceN,
  };
  if (manual === true) return { ...base, action: 'EXEMPT', reason: 'manual' };
  if (killed === true) return { ...base, action: 'EXEMPT', reason: 'killed' };
  if (!trustedTotalLive(pickDate)) return { ...base, action: 'EXEMPT', reason: 'not_live' };
  if (normTrustedMarket(market) !== 'TOTAL') return { ...base, action: 'PASS', reason: 'not_total' };
  if (!trustedListReady(list)) return zero(base, pre, 'no_list', staked);
  if (!trustedSportRecordsReady('TOTAL', list)) return zero(base, pre, 'no_records', staked);
  const read = trustedTotalRead({ side, positions, sport, list });
  const out = {
    ...base,
    margin: read.margin,
    wallets: read.listFor,
    against: read.listAgainst,
    walletsFor: read.walletsFor,
    walletsAgainst: read.walletsAgainst,
    recordFor: read.recordFor,
    recordAgainst: read.recordAgainst,
    recordLead: read.recordLead,
    steam: read.steam,
    steamReads: read.steamReads,
    stars: read.starsFor,
    starsAgainst: read.starsAgainst,
  };
  const step = trustedTotalRung(read, pickDate);
  out.rung = step.rung;
  if (!(step.units > 0)) return zero(out, pre, step.reason, staked);
  // A manual stake on the other side is the bet on this game.
  if (manualAgainst === true) return zero(out, pre, 'manual_against', staked);
  const p = priceRead(odds, price);
  if (!p) return zero(out, pre, 'no_price', staked);
  if (p.juiced) return zero(out, pre, 'juice', staked);
  return { ...out, fires: true, action: 'STAKE', reason: step.reason, units: step.units };
}

export const TRUSTED_TOTAL_STAMP_FIELDS = Object.freeze([
  'v8_trustedTotal',
  'v8_trustedTotalAction',
  'v8_trustedTotalReason',
  'v8_trustedTotalUnits',
  'v8_trustedTotalRung',
  'v8_trustedTotalMargin',
  'v8_trustedTotalWallets',
  'v8_trustedTotalAgainst',
  'v8_trustedTotalWalletsFor',
  'v8_trustedTotalWalletsAgainst',
  'v8_trustedTotalRecordFor',
  'v8_trustedTotalRecordAgainst',
  'v8_trustedTotalRecordLead',
  'v8_trustedTotalSteam',
  'v8_trustedTotalSteamReads',
  'v8_trustedTotalStars',
  'v8_trustedTotalStarsAgainst',
  'v8_trustedTotalOdds',
  'v8_unitsPreTrustedTotal',
]);

function round2(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

/**
 * Every field, on every total side the path looked at, so a side that
 * stops firing does not keep the last stake's stamp. Empty when the path
 * did not look (another market, an earlier date).
 */
export function trustedTotalStamp(policy) {
  if (!policy || policy.reason === 'not_live' || policy.reason === 'not_total') return {};
  return {
    v8_trustedTotal: policy.action === 'STAKE' || policy.action === 'MUTE',
    v8_trustedTotalAction: policy.action,
    v8_trustedTotalReason: policy.reason,
    v8_trustedTotalUnits: policy.units,
    v8_trustedTotalRung: policy.rung ?? 0,
    v8_trustedTotalMargin: policy.margin ?? 0,
    v8_trustedTotalWallets: Array.isArray(policy.wallets) ? policy.wallets : [],
    v8_trustedTotalAgainst: Array.isArray(policy.against) ? policy.against : [],
    v8_trustedTotalWalletsFor: policy.walletsFor ?? 0,
    v8_trustedTotalWalletsAgainst: policy.walletsAgainst ?? 0,
    v8_trustedTotalRecordFor: round2(policy.recordFor),
    v8_trustedTotalRecordAgainst: round2(policy.recordAgainst),
    v8_trustedTotalRecordLead: round2(policy.recordLead),
    v8_trustedTotalSteam: round2(policy.steam),
    v8_trustedTotalSteamReads: policy.steamReads ?? 0,
    v8_trustedTotalStars: Array.isArray(policy.stars) ? policy.stars : [],
    v8_trustedTotalStarsAgainst: Array.isArray(policy.starsAgainst) ? policy.starsAgainst : [],
    v8_trustedTotalOdds: policy.odds ?? null,
    v8_unitsPreTrustedTotal: policy.unitsPre,
  };
}
