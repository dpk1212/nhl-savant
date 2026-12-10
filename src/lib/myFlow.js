/**
 * My Flow: a member's tails and fades of Sharp Flow plays, graded, and how
 * they compare with the board. Pure functions; storage lives in
 * myFlowStore.js and the screens in components/myFlow.
 *
 * A position is the member's side of one play:
 *   tail — the play's side at the best price shown when they tapped
 *   fade — the other side at its best price
 * Prices come from the card the member tapped, never from typing.
 */
import { AGS_TIER_META } from './ags.js';
import { stakeLevel } from './stakeLevel.js';
import { sharpName } from './sharpNames.js';

export const FREEZE_MS = 15 * 60 * 1000;
export const UNIT_MIN = 0.25;
export const UNIT_MAX = 5;
export const UNIT_STEP = 0.5;
/** Graded positions needed before Edge shows insights. */
export const INSIGHT_MIN = 10;
/** First day of the current model; the board's record counts from here. */
export const BOARD_START = '2026-06-01';

export function etDate(ms) {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

export function payout(units, odds) {
  const u = Number(units);
  const o = Number(odds);
  if (!Number.isFinite(u) || !Number.isFinite(o) || o === 0) return 0;
  return o > 0 ? u * (o / 100) : u * (100 / Math.abs(o));
}

const round2 = (n) => Math.round(n * 100) / 100;

export function clampUnits(u) {
  const n = Math.round((Number(u) || 0) / 0.25) * 0.25;
  return Math.min(UNIT_MAX, Math.max(UNIT_MIN, n));
}

/** One stepper press: half units at 1u and up, quarters below. */
export function stepUnits(u, dir) {
  const cur = clampUnits(u);
  const step = (dir > 0 ? cur >= 1 : cur > 1) ? UNIT_STEP : 0.25;
  return clampUnits(cur + dir * step);
}

/** Firestore field-safe id for a play key like `2026-12-10_NBA_bos-nyk:home`. */
export function positionId(playKey) {
  return String(playKey || '').replace(/[^A-Za-z0-9_-]/g, '_');
}

/** `${docId}:${sideKey}` → { docId, sideKey }. */
export function splitPlayKey(playKey) {
  const s = String(playKey || '');
  const i = s.lastIndexOf(':');
  return i > 0 ? { docId: s.slice(0, i), sideKey: s.slice(i + 1) } : { docId: s, sideKey: null };
}

/**
 * Fade needs a two-way market and a price on the other side. A soccer
 * moneyline has a draw, so fading one team is not backing the other.
 */
export function canFade(face) {
  if (!face) return false;
  if (face.side === 'draw') return false;
  if (face.sport === 'SOC' && face.marketType === 'ml') return false;
  const o = face.oppBestOdds;
  return typeof o === 'number' && Number.isFinite(o) && o !== 0 && !!face.oppMarketLabel;
}

function proven(face, side) {
  const list = Array.isArray(face?.mapWallets) ? face.mapWallets : [];
  return [...new Set(list.filter((w) => w && w.side === side && w.proven && w.short).map((w) => w.short))];
}

/**
 * What the sheet shows and what is saved, for one stance on one play.
 * Returns { error } when the play cannot take that stance now.
 */
export function buildPosition({ face, play, stance, units, proof = null, now = Date.now() }) {
  if (!face || !play?.key) return { error: 'missing' };
  if (stance !== 'tail' && stance !== 'fade') return { error: 'stance' };
  const commenceMs = Number(face.commenceMs ?? play.commenceMs);
  if (Number.isFinite(commenceMs) && now >= commenceMs) return { error: 'started' };
  if (face.graded || face.outcome) return { error: 'started' };
  if (stance === 'fade' && !canFade(face)) return { error: 'no_fade' };

  // Stake in the member's own unit book (what the row shows); strength on
  // the full book, as on the card.
  const fullUnits = Number(face.fullUnits ?? face.units) || 0;
  const ourUnits = Number(face.units ?? fullUnits) || 0;
  const tail = stance === 'tail';
  const odds = tail
    ? Number(face.bestOdds ?? face.odds)
    : Number(face.oppBestOdds);
  if (!Number.isFinite(odds) || odds === 0) return { error: 'no_price' };
  const { docId, sideKey } = splitPlayKey(play.key);
  const level = stakeLevel(fullUnits);
  const u = clampUnits(units ?? (ourUnits > 0 ? ourUnits : 1));
  return {
    id: positionId(play.key),
    playKey: play.key,
    docId,
    sideKey,
    stance,
    date: /^\d{4}-\d{2}-\d{2}/.test(docId) ? docId.slice(0, 10) : etDate(now),
    sport: face.sport || play.sport || null,
    marketType: face.marketType || 'ml',
    team: play.team || null,
    away: face.away || play.away || null,
    home: face.home || play.home || null,
    commenceMs: Number.isFinite(commenceMs) ? commenceMs : null,
    selection: tail ? (face.ourMarketLabel || face.pickLabel) : face.oppMarketLabel,
    playLabel: face.pickLabel || face.ourMarketLabel || null,
    odds,
    book: tail ? (face.bestBook || face.book || null) : (face.oppBestBook || null),
    units: u,
    ourUnits: ourUnits > 0 ? round2(ourUnits) : 0,
    level: level ? level.name : null,
    phase: Number.isFinite(commenceMs) && now >= commenceMs - FREEZE_MS ? 'post_lock' : 'pre_lock',
    vsBoard: tail ? 'with' : 'against',
    sharpsWith: tail ? proven(face, 'ours') : proven(face, 'against'),
    sharpsAgainst: tail ? proven(face, 'against') : proven(face, 'ours'),
    toWin: round2(payout(u, odds)),
    createdAt: now,
    ...(proof ? { proof } : {}),
  };
}

const norm = (s) => String(s || '').trim().toLowerCase();
export function playMatchKey(p) {
  return [p.date, p.sport, p.marketType, norm(p.away), norm(p.home), norm(p.team)].join('|');
}

/** Same gate as the dashboard's v12GradedPicks, plus ungraded staked plays. */
function resolveTier(p) {
  if (typeof p?.v8_agsTier === 'string' && p.v8_agsTier !== 'UNKNOWN' && AGS_TIER_META[p.v8_agsTier]) return p.v8_agsTier;
  if (typeof p?.v8_lockTier === 'string' && AGS_TIER_META[p.v8_lockTier]) return p.v8_lockTier;
  return null;
}
export function isBoardPlay(p) {
  return !!(p && p.date && p.date >= BOARD_START && !p.cancelled && !p.tracked && resolveTier(p));
}

const flip = (o) => (o === 'WIN' ? 'LOSS' : o === 'LOSS' ? 'WIN' : o);

/**
 * The result of the play's side in the game, whether or not we kept the
 * play. The grader settles every side from the final score, including
 * sides we muted, flipped or dropped (those are marked tracked), so a
 * member's position grades the same either way.
 */
export function playOutcome(pos, { lockedPicks = null, pnlIndex = null } = {}) {
  const doc = lockedPicks?.[pos.docId];
  const sd = doc?.sides?.[pos.sideKey];
  if (sd && sd.status === 'COMPLETED' && sd.result?.outcome) return sd.result.outcome;
  if (doc?.sides && pos.marketType === 'ml' && pos.sport !== 'SOC') {
    for (const [k, other] of Object.entries(doc.sides)) {
      if (k !== pos.sideKey && other?.status === 'COMPLETED' && other.result?.outcome) return flip(other.result.outcome);
    }
  }
  const hit = pnlIndex?.get(playMatchKey(pos));
  return hit?.outcome || null;
}

/**
 * Whether we stopped backing the play the member tapped: muted, flipped to
 * the other side, shadowed or cut to no stake. Read from the live doc.
 */
export function playDropped(pos, lockedPicks) {
  const sd = lockedPicks?.[pos.docId]?.sides?.[pos.sideKey];
  if (!sd) return false;
  const h = sd.health?.status;
  const units = Number(sd.finalUnits ?? sd.v8_agsUnitsApplied ?? sd.peak?.units ?? sd.lock?.units ?? 0) || 0;
  return !!(sd.superseded || h === 'MUTED' || h === 'CANCELLED' || sd.lockStage === 'SHADOW' || sd.lockStage !== 'LOCKED' || !(units > 0));
}

/** The price the member's record uses: their own when they entered one. */
export const priceOf = (pos) => (Number.isFinite(pos.myOdds) ? pos.myOdds : pos.odds);

/** Valid American odds a member can type for their own price. */
export function parseOdds(text) {
  const n = Number(String(text ?? '').replace(/\u2212/g, '-').replace(/\s/g, ''));
  return Number.isInteger(n) && Math.abs(n) >= 100 && Math.abs(n) <= 5000 ? n : null;
}

export function indexPnl(pnlPicks) {
  const m = new Map();
  for (const p of Array.isArray(pnlPicks) ? pnlPicks : []) {
    if (!p?.date || !p.team) continue;
    m.set(playMatchKey(p), p);
  }
  return m;
}

/**
 * The member's result: a fade wins when the play's side loses. A result
 * saved on the position (`settled`) wins over the live lookup, so old
 * positions grade after their docs are gone.
 */
export function gradePosition(pos, ctx) {
  const ours = pos.settled?.side || playOutcome(pos, ctx);
  const dropped = !!pos.dropped || playDropped(pos, ctx?.lockedPicks);
  if (!ours) return { ...pos, outcome: null, profit: 0, graded: false, dropped };
  const outcome = ours === 'PUSH' ? 'PUSH' : pos.stance === 'fade' ? flip(ours) : ours;
  const profit = outcome === 'WIN' ? payout(pos.units, priceOf(pos)) : outcome === 'LOSS' ? -pos.units : 0;
  return { ...pos, outcome, sideOutcome: ours, profit: round2(profit), graded: true, dropped };
}

export function tally(list) {
  let w = 0, l = 0, pu = 0, profit = 0, risked = 0;
  for (const p of list) {
    if (p.outcome === 'WIN') w++;
    else if (p.outcome === 'LOSS') l++;
    else if (p.outcome === 'PUSH') pu++;
    else continue;
    profit += Number(p.profit) || 0;
    risked += Number(p.units) || 0;
  }
  const n = w + l + pu;
  return {
    w, l, pu, n,
    record: `${w}-${l}${pu ? `-${pu}` : ''}`,
    units: round2(profit),
    risked: round2(risked),
    roi: risked > 0 ? Math.round((profit / risked) * 1000) / 10 : null,
  };
}

/** First day of the period, ET. Weeks start on Monday. */
export function periodStart(period, today) {
  if (period === 'season') return BOARD_START;
  const d = new Date(`${today}T12:00:00Z`);
  if (period === 'month') return `${today.slice(0, 8)}01`;
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - dow * 86400000).toISOString().slice(0, 10);
}

/**
 * Everything My Flow shows for one period.
 *   me       — the member's graded positions
 *   board    — Sharp Flow's staked plays over the same days
 *   vsBoard  — tails, fades, plays they skipped, positions with no play
 *   sharps   — record with and against each proven sharp
 *   insights — plain sentences, only once there is enough to say them
 */
export function summarizeFlow({ positions, pnlPicks, lockedPicks = null, period = 'month', today }) {
  const pnlIndex = indexPnl(pnlPicks);
  const since = periodStart(period, today);
  const all = (positions || []).map((p) => gradePosition(p, { lockedPicks, pnlIndex }));
  const open = all.filter((p) => !p.graded).sort((a, b) => (a.commenceMs || 0) - (b.commenceMs || 0));
  const graded = all.filter((p) => p.graded && p.date >= since);

  const board = (Array.isArray(pnlPicks) ? pnlPicks : [])
    .filter((p) => isBoardPlay(p) && p.outcome && p.date >= since && p.date <= today && (Number(p.units) || 0) > 0);

  const firstDay = all.reduce((m, p) => (p.date < m ? p.date : m), '9999');
  const taken = new Set(all.map(playMatchKey));
  const skipped = board.filter((p) => p.date >= firstDay && !taken.has(playMatchKey(p)));

  const tails = graded.filter((p) => p.stance === 'tail');
  const fades = graded.filter((p) => p.stance === 'fade');

  const sharpMap = new Map();
  const bump = (short, key, p) => {
    if (!sharpMap.has(short)) sharpMap.set(short, { short, with: [], against: [] });
    sharpMap.get(short)[key].push(p);
  };
  for (const p of graded) {
    for (const s of p.sharpsWith || []) bump(s, 'with', p);
    for (const s of p.sharpsAgainst || []) bump(s, 'against', p);
  }
  const sharps = [...sharpMap.values()]
    .map((s) => ({ short: s.short, with: tally(s.with), against: tally(s.against) }))
    .sort((a, b) => (b.with.n + b.against.n) - (a.with.n + a.against.n))
    .slice(0, 8);

  const me = tally(graded);
  const levelSplits = ['Max', 'Very strong', 'Strong', 'Solid']
    .map((name) => ({ name, t: tally(tails.filter((p) => p.level === name)) }))
    .filter((x) => x.t.n > 0);

  return {
    since,
    open,
    me,
    board: tally(board),
    vsBoard: {
      tail: tally(tails),
      fade: tally(fades),
      skipped: { ...tally(skipped), plays: skipped.length },
    },
    levelSplits,
    sharps,
    insights: me.n >= INSIGHT_MIN ? buildInsights({ tails: tally(tails), fades: tally(fades), levelSplits, sharps }) : [],
    toUnlock: Math.max(0, INSIGHT_MIN - me.n),
  };
}

const su = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(u).toFixed(1)}u`;

export function buildInsights({ tails, fades, levelSplits, sharps }) {
  const out = [];
  const best = [...levelSplits].filter((x) => x.t.n >= 5 && x.t.units > 0).sort((a, b) => b.t.units - a.t.units)[0];
  if (best) out.push({ tone: 'good', text: `Your best spot: tailing ${best.name} plays, ${best.t.record}, ${su(best.t.units)}.` });
  if (fades.n >= 5 && fades.units < 0) {
    out.push({ tone: 'bad', text: `Fading the board has cost you ${su(fades.units).replace('\u2212', '')} (${fades.record}).` });
  } else if (fades.n >= 5 && fades.units > 0 && tails.units < fades.units) {
    out.push({ tone: 'good', text: `Your fades are beating your tails: ${fades.record}, ${su(fades.units)}.` });
  }
  const stop = sharps.filter((s) => s.against.n >= 4 && s.against.units < 0).sort((a, b) => a.against.units - b.against.units)[0];
  if (stop) out.push({ tone: 'bad', text: `Stop going against ${sharpName(stop.short)}. You're ${stop.against.record} against this sharp.` });
  return out.slice(0, 3);
}

const ADJ = ['sharp', 'quiet', 'steady', 'early', 'cold', 'swift', 'patient', 'bold', 'calm', 'keen', 'late', 'lucky', 'clever', 'deep', 'iron', 'silver'];
const ANIMAL = ['otter', 'heron', 'shark', 'falcon', 'wolf', 'marlin', 'orca', 'lynx', 'raven', 'badger', 'tuna', 'hawk', 'fox', 'bison', 'manta', 'eel'];

/** A stable public name from the account id, e.g. "sharp-otter-4821". */
export function makeHandle(uid) {
  let h = 2166136261;
  for (const ch of String(uid || 'guest')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const a = ADJ[h % ADJ.length];
  const b = ANIMAL[(h >>> 4) % ANIMAL.length];
  const n = 1000 + ((h >>> 8) % 9000);
  return `${a}-${b}-${n}`;
}

/** Sharp Flow's plays on the member's unit book (half-size book halves them). */
export function scalePnlPicks(pnlPicks, factor) {
  if (!Array.isArray(pnlPicks) || !(factor > 0) || factor === 1) return pnlPicks;
  return pnlPicks.map((p) => ({ ...p, units: round2((Number(p.units) || 0) * factor), profit: round2((Number(p.profit) || 0) * factor) }));
}

// ─── Dollars ────────────────────────────────────────────────────────────

/** "+$214", "−$50", "$0" from units at the member's unit size. */
export function fmtMoney(units, unitDollars) {
  const d = Math.round((Number(units) || 0) * (Number(unitDollars) || 0));
  return `${d > 0 ? '+' : d < 0 ? '\u2212' : ''}$${Math.abs(d).toLocaleString('en-US')}`;
}

/** Signed amount in the member's chosen display: units or dollars. */
export function fmtAmount(units, prefs) {
  if (prefs?.display === 'dollars' && Number(prefs.unitDollars) > 0) return fmtMoney(units, prefs.unitDollars);
  const u = Number(units) || 0;
  return `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(u).toFixed(1)}u`;
}

// ─── What if ────────────────────────────────────────────────────────────

/**
 * The member's actual result next to simple strategies on the same days:
 * every board play at our stakes, only Max and Very strong, and their own
 * positions without the fades. Days start at the member's first position.
 */
export function whatIf({ positions, pnlPicks, lockedPicks = null, since, today }) {
  const pnlIndex = indexPnl(pnlPicks);
  const graded = (positions || []).map((p) => gradePosition(p, { lockedPicks, pnlIndex })).filter((p) => p.graded && p.date >= since);
  if (!graded.length) return null;
  const first = graded.reduce((m, p) => (p.date < m ? p.date : m), '9999');
  const board = (Array.isArray(pnlPicks) ? pnlPicks : [])
    .filter((p) => isBoardPlay(p) && p.outcome && p.date >= first && p.date <= today && (Number(p.units) || 0) > 0);
  const strong = board.filter((p) => (Number(p.units) || 0) >= 3);
  return {
    since: first,
    rows: [
      { id: 'all', label: 'Tailed every v13 play', ...tally(board) },
      { id: 'strong', label: 'Tailed only Max and Very strong', ...tally(strong) },
      { id: 'actual', label: 'What you actually did', actual: true, ...tally(graded) },
      { id: 'nofade', label: 'Never faded', ...tally(graded.filter((p) => p.stance === 'tail')) },
    ],
  };
}

// ─── Streak calendar ────────────────────────────────────────────────────

export function addDaysStr(day, n) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** The last `days` days, oldest first: net units per day, and the streaks. */
export function dayStrip({ positions, pnlPicks, lockedPicks = null, today, days = 14 }) {
  const pnlIndex = indexPnl(pnlPicks);
  const net = new Map();
  for (const p of positions || []) {
    const g = gradePosition(p, { lockedPicks, pnlIndex });
    if (!g.graded) continue;
    net.set(g.date, (net.get(g.date) || 0) + g.profit);
  }
  const strip = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDaysStr(today, -i);
    strip.push({ date: d, units: net.has(d) ? round2(net.get(d)) : null });
  }
  let longest = 0, run = 0;
  for (const d of [...net.keys()].sort()) {
    run = net.get(d) > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  for (const d of [...net.keys()].sort().reverse()) {
    if (net.get(d) > 0) current++;
    else break;
  }
  const t = strip.filter((x) => x.units != null);
  return {
    strip,
    current,
    longest,
    units: round2(t.reduce((s, x) => s + x.units, 0)),
    up: t.filter((x) => x.units > 0).length,
    down: t.filter((x) => x.units < 0).length,
  };
}

// ─── Edge and leak ──────────────────────────────────────────────────────

const SPORT_WORD = { CBB: 'college basketball', CFB: 'college football', SOC: 'soccer', ATP: 'tennis', CS2: 'Counter-Strike', LOL: 'League of Legends' };
const MARKET_WORD = { ml: 'moneylines', spread: 'spreads', total: 'totals' };

export function groupLabel(sport, marketType, stance) {
  const what = `${SPORT_WORD[sport] || sport} ${MARKET_WORD[marketType] || marketType}`;
  return stance === 'fade' ? `fading ${what}` : what;
}

/**
 * Best and worst sport-market-stance group with at least `min` graded
 * positions, once the member has INSIGHT_MIN graded in all.
 */
export function edgeAndLeak({ positions, pnlPicks, lockedPicks = null, since, min = 5 }) {
  const pnlIndex = indexPnl(pnlPicks);
  const graded = (positions || []).map((p) => gradePosition(p, { lockedPicks, pnlIndex })).filter((p) => p.graded && p.date >= since);
  if (graded.length < INSIGHT_MIN) return null;
  const groups = new Map();
  for (const p of graded) {
    const k = `${p.sport}|${p.marketType}|${p.stance}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const rows = [...groups.entries()]
    .map(([k, list]) => { const [sport, marketType, stance] = k.split('|'); return { label: groupLabel(sport, marketType, stance), ...tally(list) }; })
    .filter((r) => r.n >= min);
  const edge = rows.filter((r) => r.units > 0).sort((a, b) => b.units - a.units)[0] || null;
  const leak = rows.filter((r) => r.units < 0).sort((a, b) => a.units - b.units)[0] || null;
  return edge || leak ? { edge, leak, n: graded.length } : null;
}
