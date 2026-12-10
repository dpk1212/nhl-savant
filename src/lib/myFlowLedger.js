/**
 * The server's ledger of a member's positions, kept by the hourly board
 * build in flow_ledger/{uid} where no member can write. It is what the
 * public board ranks:
 *   - A position counts only if the server stamped it before the game
 *     started (stampedAt from firestore.rules; the start from the pick doc).
 *   - Once a game starts the entry is frozen; later edits are ignored.
 *   - A position removed before the start leaves the ledger; one removed
 *     after it stays.
 *   - Results come from the pick docs and the season record, never from
 *     the member's own doc, and at the stamped price, never "my price".
 *   - A price better than any the pick doc recorded for that side is
 *     replaced by the best recorded one.
 * Pure.
 */
import { gradePosition, playOutcome } from './myFlow.js';

/** Grace for clock skew between the stamp and the recorded start. */
export const START_GRACE_MS = 60 * 1000;
/** How much better than the best recorded price a stamp may be. */
const PRICE_SLACK = 0.06;

const dec = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o));
const am = (o) => { const n = Number(o); return Number.isFinite(n) && n !== 0 ? Math.round(n) : null; };

export function stampMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v._seconds === 'number') return v._seconds * 1000 + Math.round((v._nanoseconds || 0) / 1e6);
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** The side a position is on, and the other side, in the pick doc. */
function sidesFor(pos, pick) {
  const sides = pick?.sides || {};
  const ours = sides[pos.sideKey] || null;
  const otherKey = Object.keys(sides).find((k) => k !== pos.sideKey && k !== 'draw');
  return { ours, other: otherKey ? sides[otherKey] : null };
}

/** The best price the pick doc recorded for the side the member took. */
export function bestRecorded(pos, pick) {
  const { ours, other } = sidesFor(pos, pick);
  const side = pos.stance === 'fade' ? other : ours;
  const xs = [side?.lock?.odds, side?.peak?.odds, side?.open?.odds, side?.odds, side?.bestOdds].map(am).filter(Boolean);
  if (!xs.length) return null;
  return xs.reduce((b, x) => (dec(x) > dec(b) ? x : b));
}

/** The stamped price, held to what the market actually offered. */
export function fairPrice(pos, pick) {
  const o = am(pos.odds);
  const best = bestRecorded(pos, pick);
  if (!o) return best;
  if (best && dec(o) > dec(best) + PRICE_SLACK) return best;
  return o;
}

function entryFrom(pos, pick, at, cm) {
  return {
    id: pos.id,
    docId: pos.docId,
    sideKey: pos.sideKey,
    playKey: pos.playKey || null,
    date: pos.date,
    sport: pos.sport || null,
    marketType: pos.marketType || 'ml',
    team: pos.team || null,
    away: pos.away || null,
    home: pos.home || null,
    selection: pos.selection || null,
    stance: pos.stance,
    units: Number(pos.units) || 0,
    odds: fairPrice(pos, pick),
    level: pos.level || null,
    vsBoard: pos.vsBoard || (pos.stance === 'tail' ? 'with' : 'against'),
    sharpsWith: Array.isArray(pos.sharpsWith) ? pos.sharpsWith.slice(0, 12) : [],
    sharpsAgainst: Array.isArray(pos.sharpsAgainst) ? pos.sharpsAgainst.slice(0, 12) : [],
    stampedAt: at,
    commenceMs: cm,
    side: null,
  };
}

/**
 * prev: { entries: { [id]: entry }, wipeSeen } or null.
 * positions: the member's position docs (stampedAt as a timestamp).
 * picks: { [docId]: pick doc }. wipeAt: the member's last wipe, ms or null.
 * Returns { ledger, changed }.
 */
export function updateLedger({ prev = null, positions = [], picks = {}, pnlIndex = null, wipeAt = null, now = Date.now() }) {
  let entries = { ...(prev?.entries || {}) };
  let changed = false;
  if (wipeAt && wipeAt > (prev?.wipeSeen || 0)) { entries = {}; changed = true; }
  const seen = new Set();
  for (const p of positions) {
    if (!p?.id || (p.stance !== 'tail' && p.stance !== 'fade')) continue;
    seen.add(p.id);
    const pick = picks[p.docId] || null;
    const cm = stampMs(pick?.commenceTime) ?? (Number.isFinite(p.commenceMs) ? p.commenceMs : null);
    const at = stampMs(p.stampedAt);
    const old = entries[p.id];
    if (old && now >= old.commenceMs) continue;
    const valid = Number.isFinite(at) && Number.isFinite(cm) && at <= cm + START_GRACE_MS && (!wipeAt || at > wipeAt);
    if (!valid) {
      if (old) { delete entries[p.id]; changed = true; }
      continue;
    }
    const next = entryFrom(p, pick, at, cm);
    if (JSON.stringify(next) !== JSON.stringify(old || null)) { entries[p.id] = next; changed = true; }
  }
  for (const [id, e] of Object.entries(entries)) {
    if (!seen.has(id) && now < e.commenceMs) { delete entries[id]; changed = true; }
  }
  for (const e of Object.values(entries)) {
    if (e.side) continue;
    const side = playOutcome(e, { lockedPicks: picks, pnlIndex });
    if (side) { e.side = side; changed = true; }
  }
  return { ledger: { entries, wipeSeen: wipeAt || prev?.wipeSeen || 0 }, changed };
}

/** Ledger entries as graded positions, for the board and achievements. */
export function ledgerPositions(ledger) {
  return Object.values(ledger?.entries || {}).map((e) => {
    const p = { ...e, settled: e.side ? { side: e.side } : null, createdAt: e.stampedAt };
    return gradePosition(p, { lockedPicks: null, pnlIndex: null });
  });
}

