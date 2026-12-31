/**
 * Board score: ours against theirs.
 *
 * Every graded side on our own board (moneyline, spread, total, every
 * sport, from BOARD_SCORE_SINCE) carries the wallets we stamped on it
 * (`v8_trustFor`, the first six). A wallet's record on our board is, for
 * each of those sides, 100 × (won − the chance the card price implied).
 * Its score is the mean of that, shrunk by n / (n + 20). Pushes add
 * nothing. Only sides dated before this morning are read.
 *
 * A card's read is the best score among the wallets on it minus the best
 * score among the wallets against it; a side with no scored wallet counts
 * 0, and a card with no scored wallet on either side has no read.
 *   behind  under −0.50
 *   level   −0.50 up to +3.19
 *   ahead   +3.19 or more
 * Spreads read the team: the spread's wallets pooled with the moneyline
 * wallets on the same team, against the wallets on the other team in both
 * markets. Moneylines and totals read their own market.
 *
 * The stake rule, pool sports only (NHL, NBA, NFL, CFB), after the ladders:
 *   moneyline  ahead → at least 3u, and 2u when the ladder left it at 0
 *              level → as the ladder left it
 *              behind → 0
 *   spread     ahead → at least 3u, and 1u when the ladder left it at 0
 *                      (to 2026-12-30; from 2026-12-31 as the ladder left it)
 *              level → as the ladder left it
 *              behind → 0
 *   total      ahead → as the ladder left it, and 2u when it left it at 0
 *              level, behind → 0
 * (Sizes from 2026-12-01, Dale's call. The first hours of that day ran
 * every rescue at 1u and a 1u cap where the 0s are now.)
 *
 * From 2026-12-31 (Dale's call) the rule no longer raises a spread: an
 * ahead spread stays as the ladder left it, with no 3u floor and no 1u
 * rescue. The spread cut (behind → 0), the split guard, and the team cap
 * are unchanged, and so are moneylines and totals. Research step 358, the
 * window the rule was designed on against the days it ran live, pool
 * sports, every graded side the rule read as ahead, flat 1u:
 *   moneyline  141-92, +44.6u  →  87-58, +15.3u   (60.5% → 60.0%)
 *   spread      95-64, +26.6u  →  21-34, −15.6u   (59.7% → 38.2%)
 *   total       92-59, +27.7u  →  31-37,  −7.7u   (60.9% → 45.6%)
 * Live spread ahead by period: 9-8 | 2-6 | 6-7 | 4-13 (Dec 1–12, 13–18,
 * 19–24, 25–29), and down in NBA, NHL, NFL, and CFB. Spread rescues as
 * staked: 65-42, +20.3u on 107u designed → 15-23, −10.9u on 39u live. The
 * units the spread floor added: 21-13, +8.9u on 46u → 0-4, −7.0u on 7u.
 * The live window is 29 days and 55 ahead spreads: it shows the designed
 * result did not carry, not that it will keep losing at that rate.
 * Rollback: BOARD_SCORE_SPREAD_RAISE_DEFAULT = true, or env
 * BOARD_SCORE_SPREAD_RAISE=1.
 *
 * A rescue skips a price juicier than −425, a side with no price, and a
 * side whose other side in the same market the ladders staked (also when
 * this rule then cut that stake).
 *
 * Split guard: no card is staked against another of our cards in the same
 * game (a moneyline on one team and a spread on the other). A ladder
 * stake beats a rescue; otherwise the higher team score stays, and on a
 * tie the moneyline stays. The loser is 0.
 *
 * Team cap: moneyline + spread on the same team in one game are at most
 * 6u together. The spread is trimmed first.
 *
 * Manual stake, an operator kill, and the T-15 freeze win. A card being
 * written for the first time takes the cuts only; its floor or rescue
 * comes on the next scan. A scan with no book sizes nothing new and holds
 * what the rule already did to a card.
 *
 * Rollback: BOARD_SCORE_STAKES_DEFAULT = false, or env BOARD_SCORE_STAKES=0.
 * The read is still stamped on every card.
 */
import { oddsCap } from './oddsCap.js';

/** First pick date the rule sizes. */
export const BOARD_SCORE_FROM = '2026-12-01';
/** First board date the wallet records read. */
export const BOARD_SCORE_SINCE = '2026-10-06';
/** Version of the wallet book stored in morningRank/board. */
export const BOARD_SCORE_VERSION = 1;
/**
 * Version of the sizes, stamped on every card (v8_boardVersion).
 * 1 (2026-12-01 morning): every rescue 1u, no lead capped at 1u.
 * 2 (2026-12-01, Dale's call): rescue 2u on a moneyline and a total, 1u on
 *   a spread; a spread behind and a total level or behind are 0.
 */
export const BOARD_SCORE_RULE_VERSION = 2;
/** Shrink: score = mean × n / (n + K). */
export const BOARD_SCORE_K = 20;
export const BOARD_SCORE_BEHIND_CUT = -0.5;
export const BOARD_SCORE_AHEAD_CUT = 3.19;
/** Wallets read per side, in the order the card stamps them. */
export const BOARD_SCORE_WALLETS_READ = 6;
export const BOARD_SCORE_SPORTS = Object.freeze(['NHL', 'NBA', 'NFL', 'CFB']);
/** Units a rescue stakes, by market. */
export const BOARD_SCORE_RESCUE_UNITS = Object.freeze({ ML: 2, SPREAD: 1, TOTAL: 2 });
/** Ahead on a moneyline or a spread: at least this. */
export const BOARD_SCORE_FLOOR_UNITS = 3;
/**
 * Behind on a spread, level or behind on a total: at most this. 0 mutes
 * the card (rule MUTE). Above 0 it is a cap (rule CAP).
 */
export const BOARD_SCORE_CAP_UNITS = 0;
/** Moneyline + spread on one team in one game. */
export const BOARD_SCORE_TEAM_CAP_UNITS = 6;
/** A rescue skips a price juicier than this. */
export const BOARD_SCORE_JUICE_ODDS = -425;
/**
 * False, as tested: the floor and the rescue size at any price, dogs
 * included. True runs both through the house dog cap (oddsCap): no rescue
 * on a dog longer than +200, and a floor of 2.5u past +120, 1.5u from
 * +151, 1u at +200. The cap never shrinks the stake that arrived.
 */
export const BOARD_SCORE_DOG_CAP = false;
export const BOARD_SCORE_STAKE_TIER = 'BOARD';
export const BOARD_SCORE_RESCUED_BY = 'board-score';
export const BOARD_SCORE_MUTED_BY = 'board-score';
export const BOARD_SCORE_REASON = 'board_score';
/** Default ON. False stamps the read and sizes nothing. */
export const BOARD_SCORE_STAKES_DEFAULT = true;
/** First pick date the rule stops raising a spread (no floor, no rescue). */
export const BOARD_SCORE_SPREAD_RAISE_OFF_FROM = '2026-12-31';
/**
 * False: from BOARD_SCORE_SPREAD_RAISE_OFF_FROM an ahead spread is left as
 * the ladder sized it. True brings the spread floor and rescue back.
 */
export const BOARD_SCORE_SPREAD_RAISE_DEFAULT = false;
/** Reason stamped on an ahead spread the rule would have raised. */
export const BOARD_SCORE_SPREAD_NO_RAISE_REASON = 'ahead_no_raise';

const MARKETS = new Set(['ML', 'SPREAD', 'TOTAL']);
const OPPOSITE = { home: 'away', away: 'home', over: 'under', under: 'over' };
const SIDE_KEYS = ['home', 'away', 'draw', 'over', 'under'];

/** Pick-doc fields the morning book reads. Nothing else is fetched. */
export const BOARD_SCORE_DOC_FIELDS = Object.freeze([
  'date',
  ...SIDE_KEYS.flatMap((k) => [
    `sides.${k}.status`,
    `sides.${k}.superseded`,
    `sides.${k}.result.outcome`,
    `sides.${k}.lock.odds`,
    `sides.${k}.peak.odds`,
    `sides.${k}.v8_trustFor`,
  ]),
]);

function num(v) {
  if (v == null || v === '' || typeof v === 'boolean') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function round(v, places = 2) {
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

function shortId(wallet) {
  return String(wallet || '').slice(-6).toLowerCase();
}

export function normBoardSport(sport) {
  const s = String(sport || '').toUpperCase();
  return s === 'NCAAF' ? 'CFB' : s;
}

export function normBoardMarket(market) {
  const m = String(market || '').toUpperCase();
  if (m === 'MONEYLINE' || m === 'H2H') return 'ML';
  if (m === 'SPREADS') return 'SPREAD';
  if (m === 'TOTALS') return 'TOTAL';
  return m;
}

/** BOARD_SCORE_FROM, or env BOARD_SCORE_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function boardScoreFrom() {
  const raw = globalThis.process?.env?.BOARD_SCORE_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : BOARD_SCORE_FROM;
}

export function isBoardScoreLive(pickDate) {
  return typeof pickDate === 'string' && pickDate.length >= 10 && pickDate.slice(0, 10) >= boardScoreFrom();
}

export function isBoardScoreSport(sport) {
  return BOARD_SCORE_SPORTS.includes(normBoardSport(sport));
}

/** True when the rule sizes the book. False is stamp-only. */
export function boardScoreStakes() {
  const raw = globalThis.process?.env?.BOARD_SCORE_STAKES ?? null;
  if (raw != null && raw !== '') {
    const v = String(raw).trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
    if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  }
  return BOARD_SCORE_STAKES_DEFAULT;
}

/**
 * BOARD_SCORE_SPREAD_RAISE_OFF_FROM, or env BOARD_SCORE_SPREAD_RAISE_OFF_FROM
 * (YYYY-MM-DD) for a dry run on an earlier slate.
 */
export function boardSpreadRaiseOffFrom() {
  const raw = globalThis.process?.env?.BOARD_SCORE_SPREAD_RAISE_OFF_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : BOARD_SCORE_SPREAD_RAISE_OFF_FROM;
}

/**
 * True when the rule still raises a spread on this pick date: every date
 * before BOARD_SCORE_SPREAD_RAISE_OFF_FROM, and after it only with the
 * rollback on (BOARD_SCORE_SPREAD_RAISE_DEFAULT, or env
 * BOARD_SCORE_SPREAD_RAISE=1). A card with no date is treated as today's.
 */
export function boardSpreadRaises(pickDate) {
  if (typeof pickDate === 'string' && pickDate.length >= 10
      && pickDate.slice(0, 10) < boardSpreadRaiseOffFrom()) return true;
  const raw = globalThis.process?.env?.BOARD_SCORE_SPREAD_RAISE ?? null;
  if (raw != null && raw !== '') {
    const v = String(raw).trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
    if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  }
  return BOARD_SCORE_SPREAD_RAISE_DEFAULT;
}

/** The chance an American price implies, 0 to 1. */
export function boardImplied(odds) {
  const o = num(odds);
  if (!Number.isFinite(o) || o === 0) return null;
  return o > 0 ? 100 / (o + 100) : -o / (-o + 100);
}

// ── The morning book ────────────────────────────────────────────────────

/**
 * One row per side of a pick doc, in the shape the book reads. Takes the
 * doc data (full, or the BOARD_SCORE_DOC_FIELDS projection).
 */
export function boardSideRows(doc) {
  const rows = [];
  const sides = doc?.sides;
  if (!sides || typeof sides !== 'object') return rows;
  for (const sd of Object.values(sides)) {
    if (!sd || typeof sd !== 'object') continue;
    rows.push({
      date: doc.date ?? null,
      status: sd.status ?? null,
      superseded: sd.superseded === true,
      outcome: sd.result?.outcome ?? null,
      odds: sd.lock?.odds != null ? sd.lock.odds : (sd.peak?.odds ?? null),
      wallets: Array.isArray(sd.v8_trustFor)
        ? sd.v8_trustFor.map((w) => (w && typeof w === 'object' ? w.wallet : null)).filter(Boolean)
        : [],
    });
  }
  return rows;
}

/**
 * Wallet → { sum, n } over graded board sides dated before `asOf`.
 * A side counts when it is COMPLETED, a WIN or a LOSS, not superseded,
 * and has a card price. Each wallet counts once per side.
 */
export function buildBoardScoreBook(rows, asOf, { since = BOARD_SCORE_SINCE } = {}) {
  const book = new Map();
  if (typeof asOf !== 'string' || asOf.length < 10) return book;
  for (const r of rows || []) {
    if (!r || typeof r.date !== 'string') continue;
    const date = r.date.slice(0, 10);
    if (date < since || date >= asOf) continue;
    if (r.status !== 'COMPLETED' || r.superseded === true) continue;
    const outcome = String(r.outcome || '').toUpperCase();
    if (outcome !== 'WIN' && outcome !== 'LOSS') continue;
    const p = boardImplied(r.odds);
    if (p == null) continue;
    const x = 100 * ((outcome === 'WIN' ? 1 : 0) - p);
    for (const id of new Set((r.wallets || []).map(shortId).filter(Boolean))) {
      const cur = book.get(id) || { sum: 0, n: 0 };
      cur.sum += x;
      cur.n += 1;
      book.set(id, cur);
    }
  }
  return book;
}

let bookIndex = new Map();

export function setBoardScoreBook(index) {
  bookIndex = index instanceof Map ? index : new Map();
}

export function boardScoreBookSize(index = null) {
  return (index instanceof Map ? index : bookIndex).size;
}

export function serializeBoardScoreBook(index, asOf) {
  const rows = [];
  for (const [wallet, rec] of index instanceof Map ? index : []) {
    if (!(rec?.n > 0)) continue;
    rows.push({ w: wallet, s: round(rec.sum, 4), n: rec.n });
  }
  rows.sort((a, b) => a.w.localeCompare(b.w));
  return { asOf, since: BOARD_SCORE_SINCE, bookVersion: BOARD_SCORE_VERSION, k: BOARD_SCORE_K, rows };
}

export function hydrateBoardScoreBook(payload) {
  const book = new Map();
  for (const r of Array.isArray(payload?.rows) ? payload.rows : []) {
    const n = num(r?.n);
    const s = num(r?.s);
    if (!r?.w || !(n > 0) || !Number.isFinite(s)) continue;
    book.set(String(r.w), { sum: s, n });
  }
  return book;
}

/** A wallet's shrunk score, or null with no graded side. */
export function boardWalletScore(wallet, index = null) {
  const book = index instanceof Map ? index : bookIndex;
  const rec = book.get(shortId(wallet));
  if (!rec || !(rec.n > 0)) return null;
  return rec.sum / (rec.n + BOARD_SCORE_K);
}

// ── The card's read ─────────────────────────────────────────────────────

/**
 * The wallets a card stamps, from this scan's trust read (`pressEval.trust`):
 * the first six for and the first six against, the same lists
 * `v8_trustFor` / `v8_trustAg` carry. Null with no read.
 */
export function boardTrustWallets(trust) {
  if (!trust || typeof trust !== 'object') return null;
  const pick = (list) => (Array.isArray(list)
    ? list.slice(0, BOARD_SCORE_WALLETS_READ).map((w) => shortId(w?.wallet)).filter(Boolean)
    : []);
  return { for: pick(trust.for), ag: pick(trust.ag) };
}

/**
 * The wallets a stored side carries (`v8_trustFor` / `v8_trustAg`). Null
 * when the side is not on our board: missing, or superseded.
 */
export function boardStampWallets(sd) {
  if (!sd || typeof sd !== 'object' || sd.superseded === true) return null;
  const pick = (list) => (Array.isArray(list)
    ? list.slice(0, BOARD_SCORE_WALLETS_READ).map((w) => shortId(w && typeof w === 'object' ? w.wallet : w)).filter(Boolean)
    : []);
  return { for: pick(sd.v8_trustFor), ag: pick(sd.v8_trustAg) };
}

function best(wallets, index) {
  let top = null;
  for (const w of new Set(wallets || [])) {
    const score = boardWalletScore(w, index);
    if (score == null) continue;
    if (!top || score > top.score) top = { wallet: w, score };
  }
  return top;
}

function diff(forWallets, agWallets, index) {
  const f = best(forWallets, index);
  const a = best(agWallets, index);
  if (!f && !a) return { score: null, bestFor: null, bestAg: null };
  return { score: (f ? f.score : 0) - (a ? a.score : 0), bestFor: f, bestAg: a };
}

export function boardGroup(score) {
  if (score == null || !Number.isFinite(score)) return null;
  if (score < BOARD_SCORE_BEHIND_CUT) return 'behind';
  if (score < BOARD_SCORE_AHEAD_CUT) return 'level';
  return 'ahead';
}

/**
 * Read one card.
 *   own    { for, ag }  the wallets on this side in its own market
 *   same   { for, ag }  the same team's side in the sister market, when
 *                       that side is on our board (else null)
 *   other  { for, ag }  the other team's side in the sister market, when
 *                       that side is on our board (else null)
 * The team read pools ours = own.for + same.for + other.ag and
 * theirs = own.ag + same.ag + other.for.
 */
export function readBoardCard({ own = null, same = null, other = null, book = null } = {}) {
  const index = book instanceof Map ? book : bookIndex;
  const o = diff(own?.for, own?.ag, index);
  const tf = [...(own?.for || []), ...(same?.for || []), ...(other?.ag || [])];
  const ta = [...(own?.ag || []), ...(same?.ag || []), ...(other?.for || [])];
  const t = diff(tf, ta, index);
  const pack = (b) => (b ? { wallet: b.wallet, score: round(b.score), n: index.get(b.wallet)?.n ?? null } : null);
  return {
    ready: index.size > 0,
    score: o.score,
    group: boardGroup(o.score),
    bestFor: pack(o.bestFor),
    bestAg: pack(o.bestAg),
    teamScore: t.score,
    teamGroup: boardGroup(t.score),
    paired: !!(same || other),
  };
}

// ── The stake rule ──────────────────────────────────────────────────────

/** The group the market's rule reads: the team on a spread, its own elsewhere. */
export function boardRuleGroup(market, read) {
  if (!read) return null;
  return normBoardMarket(market) === 'SPREAD' ? read.teamGroup : read.group;
}

/**
 * Two of our cards on opposite teams. Returns 'me' or 'peer': the loser.
 * A manual stake on the other card wins. A ladder stake beats a rescue.
 * Then the higher team score stays; on a tie the moneyline stays.
 */
export function boardSplitLoser(me, peer) {
  if (peer?.manual === true) return 'me';
  const mine = me?.rescue === true;
  const theirs = peer?.rescue === true;
  if (mine !== theirs) return mine ? 'me' : 'peer';
  const a = Number.isFinite(me?.team) ? me.team : 0;
  const b = Number.isFinite(peer?.team) ? peer.team : 0;
  if (a !== b) return a > b ? 'peer' : 'me';
  return normBoardMarket(me?.market) === 'SPREAD' ? 'me' : 'peer';
}

/**
 * A card as its doc stores it, for the card on the other side of a pair
 * to read: units staked now, the units the ladders left, the units the
 * rule wanted before the guard and the cap, and whether that stake was a
 * rescue.
 */
export function boardStoredCard(sd) {
  if (!sd || typeof sd !== 'object' || sd.superseded === true) return null;
  const final = num(sd.finalUnits);
  const health = sd.health?.status ?? null;
  const staked = final > 0 && sd.lockStage !== 'SHADOW' && health !== 'MUTED' && health !== 'CANCELLED';
  const units = staked ? final : 0;
  const manual = num(sd.manualStake) > 0;
  const stakeSide = sd.lockStage === 'LOCKED' || sd.lockStage === 'LEAN'
    || (sd.lockStage === 'SHADOW' && !!(sd.lock || sd.peak));
  const ruleUnits = num(sd.v8_boardUnitsRule);
  const stamped = stakeSide && !manual && sd.v8_boardApplied != null
    && sd.v8_boardAction !== 'EXEMPT' && Number.isFinite(ruleUnits);
  const preUnits = num(sd.v8_boardUnitsPre);
  const team = num(sd.v8_boardTeamScore);
  // A stake the early move mute took to 0 after this rule (earlyMoveMute.js)
  // is not a stake this rule wants: it does not hold the other team's card.
  // The same for a spread or total the star sort cancelled (stSort.js).
  const earlyCut = sd.v8_earlyMoveAction === 'MUTE' || sd.v8_stSortAction === 'CANCEL';
  return {
    units,
    unitsPre: stamped && Number.isFinite(preUnits) ? Math.max(0, preUnits) : units,
    unitsRule: earlyCut ? 0 : stamped ? Math.max(0, ruleUnits) : units,
    rescue: !earlyCut && stamped && sd.v8_boardRule === 'RESCUE',
    manual,
    fresh: false,
    team: Number.isFinite(team) ? team : null,
  };
}

/**
 * What the other side of the same market counts for a rescue: the stake
 * on it now, or the stake the ladders left on it before this rule cut it.
 */
export function boardOppositeUnits(card) {
  if (!card) return 0;
  const a = num(card.units);
  const b = num(card.unitsPre);
  return Math.max(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 0);
}

/**
 * What the rule already did to a card, for a scan with no book: the
 * units it left, the units the ladders had then, and the rule that fired.
 */
export function boardHeldCard(sd) {
  if (!sd || typeof sd !== 'object' || sd.v8_boardApplied !== true) return null;
  const units = num(sd.v8_boardUnits);
  const pre = num(sd.v8_boardUnitsPre);
  if (!Number.isFinite(units) || !Number.isFinite(pre) || units === pre) return null;
  const ruleUnits = num(sd.v8_boardUnitsRule);
  return {
    units: Math.max(0, units),
    unitsPre: Math.max(0, pre),
    unitsRule: Number.isFinite(ruleUnits) ? Math.max(0, ruleUnits) : Math.max(0, units),
    rule: sd.v8_boardRule ?? null,
  };
}

/**
 * Size one card.
 *
 *   units          the stake the ladders left (a moneyline: after the V12+
 *                  disable, so a stake that step would strip reads 0)
 *   odds           the book price on the card
 *   read           readBoardCard() for this card
 *   canRescue      false on a superseded side
 *   created        the card is being written for the first time this scan:
 *                  cuts only, no floor and no rescue
 *   oppositeUnits  boardOppositeUnits() of the other side of the same market
 *   peerOpp        the sister-market card on the OTHER team:
 *                  { units, unitsRule, rescue, manual, fresh, team }
 *   peerSame       the sister-market card on the SAME team:
 *                  { units, manual, fresh }
 *   held           boardHeldCard() of the stored side
 *   dogCap         BOARD_SCORE_DOG_CAP unless a replay passes its own
 *
 * `fresh` is true when the peer was already sized this scan. A card that
 * is sized after its peer never ships against it: the peer staked means
 * this card is 0 this scan, and it stamps the stake it wanted so the peer
 * reads it next scan and the rule picks the one that stays. A card sized
 * before its peer applies the rule to what the peer stored.
 *
 * Returns { action, rule, reason, units, unitsPre, unitsRule, rescue,
 * applied, group, stakes }. `applied` is true when the stake changed.
 */
export function applyBoardScore({
  pickDate = null,
  sport = null,
  market = null,
  units = 0,
  odds = null,
  read = null,
  manual = false,
  killed = false,
  canRescue = true,
  created = false,
  oppositeUnits = 0,
  peerOpp = null,
  peerSame = null,
  held = null,
  dogCap = BOARD_SCORE_DOG_CAP,
} = {}) {
  const mkt = normBoardMarket(market);
  const pre = Number.isFinite(num(units)) ? Math.max(0, num(units)) : 0;
  const stakes = boardScoreStakes();
  const group = boardRuleGroup(mkt, read);
  const base = {
    action: 'EXEMPT',
    rule: null,
    reason: null,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    rescue: false,
    applied: false,
    group,
    stakes,
    read: read || null,
    market: mkt,
  };
  if (!isBoardScoreLive(pickDate)) return { ...base, reason: 'not_live' };
  if (!MARKETS.has(mkt)) return { ...base, reason: 'market' };
  if (!isBoardScoreSport(sport)) return { ...base, reason: 'not_pool' };
  if (killed === true) return { ...base, reason: 'killed' };
  if (manual === true) return { ...base, reason: 'manual' };

  // A spread is not raised from BOARD_SCORE_SPREAD_RAISE_OFF_FROM.
  const raises = mkt !== 'SPREAD' || boardSpreadRaises(pickDate);

  // No book this scan. Nothing new is sized. What the rule already did to
  // the card holds: a cut stays a cut and a raise stays a raise. A spread
  // raise from before the raise went off does not hold.
  if (!read || read.ready !== true) {
    if (stakes && held && created !== true && (raises || held.units < held.unitsPre)) {
      const cut = held.units < held.unitsPre;
      const next = cut ? Math.min(pre, held.units) : Math.max(pre, held.units);
      if (next !== pre) {
        return {
          ...base,
          action: 'HOLD',
          rule: held.rule,
          reason: 'no_book_held',
          units: next,
          unitsRule: cut ? Math.min(pre, held.unitsRule) : Math.max(pre, held.unitsRule),
          rescue: held.rule === 'RESCUE',
          applied: true,
        };
      }
    }
    return { ...base, action: 'PASS', reason: 'no_book' };
  }

  const american = odds == null || odds === '' ? NaN : num(odds);
  const sized = (u) => (dogCap === false ? u : oddsCap(u, american));
  let rule = 'PASS';
  let reason = group == null ? 'no_read' : group;
  let out = pre;
  let rescue = false;

  if (pre > 0) {
    if (group === 'ahead' && (mkt === 'ML' || mkt === 'SPREAD')) {
      // With the dog cap on, it never shrinks the stake that arrived.
      const floor = Math.max(pre, sized(BOARD_SCORE_FLOOR_UNITS));
      if (floor > pre) {
        if (!raises) reason = BOARD_SCORE_SPREAD_NO_RAISE_REASON;
        else if (created === true) reason = 'ahead_new_card';
        else { rule = 'FLOOR'; reason = 'ahead_floor'; out = floor; }
      }
    } else if (group === 'behind' && mkt === 'ML') {
      rule = 'MUTE'; reason = 'behind_mute'; out = 0;
    } else if ((group === 'behind' && mkt === 'SPREAD')
        || ((group === 'behind' || group === 'level') && mkt === 'TOTAL')) {
      if (!(BOARD_SCORE_CAP_UNITS > 0)) { rule = 'MUTE'; reason = `${group}_mute`; out = 0; }
      else if (pre > BOARD_SCORE_CAP_UNITS) { rule = 'CAP'; reason = `${group}_cap`; out = BOARD_SCORE_CAP_UNITS; }
    }
  } else if (group === 'ahead') {
    const size = sized(BOARD_SCORE_RESCUE_UNITS[mkt] ?? 0);
    if (!raises) reason = BOARD_SCORE_SPREAD_NO_RAISE_REASON;
    else if (created === true) reason = 'ahead_new_card';
    else if (canRescue !== true) reason = 'ahead_no_rescue';
    else if (!Number.isFinite(american)) reason = 'ahead_no_price';
    else if (american < BOARD_SCORE_JUICE_ODDS) reason = 'ahead_juice';
    else if (num(oppositeUnits) > 0) reason = 'ahead_pick_against';
    else if (!(size > 0)) reason = 'ahead_dog_cap';
    else { rule = 'RESCUE'; reason = 'ahead_rescue'; out = size; rescue = true; }
  }

  const unitsRule = round(out);
  let action = rule;
  let final = unitsRule;

  if (final > 0 && (mkt === 'ML' || mkt === 'SPREAD')) {
    // Split guard: our card on the other team in the sister market.
    if (peerOpp) {
      const me = { market: mkt, rescue, team: read.teamScore };
      const loser = boardSplitLoser(me, peerOpp);
      if (created === true || peerOpp.fresh === true) {
        if (num(peerOpp.units) > 0) {
          action = 'SPLIT';
          reason = loser === 'me' ? 'split_other_team' : 'split_wait';
          final = 0;
        }
      } else if ((num(peerOpp.unitsRule) > 0 || peerOpp.manual === true) && loser === 'me') {
        action = 'SPLIT';
        reason = 'split_other_team';
        final = 0;
      }
    }
    // Team cap: our card on the same team in the sister market. The spread
    // trims itself. A moneyline trims only for a manual spread, or when it
    // is sized after the spread.
    if (final > 0 && peerSame && num(peerSame.units) > 0) {
      const trims = mkt === 'SPREAD' || created === true || peerSame.fresh === true || peerSame.manual === true;
      const room = Math.max(0, BOARD_SCORE_TEAM_CAP_UNITS - num(peerSame.units));
      if (trims && final > room) {
        action = 'TRIM';
        reason = 'team_cap';
        final = round(room);
      }
    }
  }

  const result = {
    ...base,
    action,
    rule,
    reason,
    units: final,
    unitsRule,
    rescue,
    applied: final !== pre,
  };
  if (!stakes) return { ...result, units: pre, applied: false, shadow: true };
  return result;
}

/** True when the rule opened a stake on a side the ladders left at 0. */
export function boardScoreRescued(policy) {
  return policy?.applied === true && policy.rule === 'RESCUE' && policy.units > 0;
}

/** True when the rule took a stake the ladders left to 0. */
export function boardScoreMuted(policy) {
  return policy?.applied === true && policy.unitsPre > 0 && !(policy.units > 0);
}

/** v8_board* fields. Written on every side the rule looked at. */
export function boardScoreStamp(policy) {
  const p = policy || {};
  const r = p.read || null;
  const fin = (v) => (Number.isFinite(v) ? round(v) : null);
  return {
    v8_boardScore: r ? fin(r.score) : null,
    v8_boardTeamScore: r ? fin(r.teamScore) : null,
    v8_boardOwnGroup: r ? r.group : null,
    v8_boardTeamGroup: r ? r.teamGroup : null,
    v8_boardPaired: r ? r.paired === true : null,
    v8_boardGroup: p.group ?? null,
    v8_boardBestFor: r ? r.bestFor : null,
    v8_boardBestAg: r ? r.bestAg : null,
    v8_boardAction: p.action ?? null,
    v8_boardRule: p.rule ?? null,
    v8_boardReason: p.reason ?? null,
    v8_boardUnitsPre: fin(p.unitsPre),
    v8_boardUnitsRule: fin(p.unitsRule),
    v8_boardUnits: fin(p.units),
    v8_boardApplied: p.applied === true,
    v8_boardShadow: p.shadow === true ? true : null,
    v8_boardVersion: BOARD_SCORE_RULE_VERSION,
  };
}

/** The other side of a two-way market, or null. */
export function boardOppositeSide(side) {
  return OPPOSITE[String(side || '').toLowerCase()] || null;
}
