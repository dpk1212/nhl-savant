/**
 * The proof behind a play, taken from the locked card at the moment a
 * member tails or fades it and saved on the position, so a share made
 * after the game still carries it: the sharp money and the sharps'
 * records, the Pinnacle tape with its limits, and Sharp Flow's own record
 * on plays like it. Counts and records only; no wallet ids. Pure.
 */
import { buildMoneyRiver } from '../components/sharpFlow/cards/moneyRiver.js';
import { cellKey, marketLabel, recordLabel, unitsLabel } from './cardRecords.js';
import { stakeLevel } from './stakeLevel.js';

const LEVEL_RANGE = { 1: 'up to 1u', 2: '1.5\u20132.5u', 3: '3\u20133.5u', 4: '4\u20135u' };
const TAPE_POINTS = 24;
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const odds = (v) => { const n = num(v); return n && n !== 0 ? Math.round(n) : null; };

/** At most `n` points, always keeping the first and last. */
function thin(list, n) {
  if (list.length <= n) return list;
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[Math.round((i * (list.length - 1)) / (n - 1))]);
  return out;
}

function tapeOf(f) {
  const path = Array.isArray(f?.pinPath) ? f.pinPath.filter((p) => odds(p?.odds)) : [];
  if (path.length < 2) return null;
  const pts = thin(path, TAPE_POINTS).map((p) => ({ o: odds(p.odds), m: num(p.max) && p.max > 0 ? Math.round(p.max) : null, t: num(p.t) ? (p.t > 1e12 ? Math.round(p.t / 1000) : Math.round(p.t)) : null }));
  const open = pts[0].o;
  const now = odds(f.currentFairOdds ?? f.nowOdds) ?? pts[pts.length - 1].o;
  const maxes = pts.map((p) => p.m).filter(Boolean);
  const maxNow = num(f.pinnMax) ?? (maxes.length ? maxes[maxes.length - 1] : null);
  return {
    pts,
    open,
    now,
    maxOpen: maxes.length ? maxes[0] : null,
    maxNow: maxNow && maxNow > 0 ? Math.round(maxNow) : null,
    movePp: num(f.pinnMovePp),
    clvPct: num(f.clvPct),
  };
}

function cellOf(c) {
  return c && c.n ? { rec: recordLabel(c), units: unitsLabel(c), u: Math.round(c.units * 10) / 10, n: c.n, seq: String(c.seq || '').slice(-20) } : null;
}

/**
 * face: the locked card's data. records: lib/cardRecords' snapshot, or null.
 */
export function proofFromFace(face, records = null, now = Date.now()) {
  if (!face) return null;
  const river = buildMoneyRiver(face);
  const ours = river?.sides?.ours || null;
  const theirs = river?.sides?.against || null;
  const stats = Object.fromEntries((river?.panel?.stats || []).map((s) => [s.label, s.value]));
  const ratios = (ours?.sharps || []).map((w) => Number(w.sizeRatio)).filter((x) => Number.isFinite(x) && x > 0);
  const sharp = ours && (ours.sharpUsd > 0 || ours.sharps.length) ? {
    usd: Math.round(ours.sharpUsd || 0),
    pct: ours.sharpPct ?? null,
    n: ours.sharps.length,
    oppUsd: Math.round(theirs?.sharpUsd || 0),
    oppN: theirs?.sharps?.length || 0,
    win: stats.Win || null,
    record: stats.Record || null,
    l30: stats['L30 ROI'] || null,
    lifetime: stats.Lifetime || null,
    dots: Array.isArray(river?.panel?.dots) ? river.panel.dots.map((d) => (d === 'win' ? 'W' : 'L')).join('') : '',
    size: ratios.length ? Math.round(Math.max(...ratios) * 10) / 10 : null,
  } : null;

  const lv = stakeLevel(face.fullUnits ?? face.units);
  const key = cellKey(face.sport, face.marketType);
  const ourRecord = records ? {
    days: records.days,
    label: marketLabel(face.sport, face.marketType, true),
    cell: cellOf(records.byCell?.[key]),
    level: lv ? { name: lv.name, range: LEVEL_RANGE[lv.level], ...(cellOf(records.byLevel?.[lv.level]) || {}) } : null,
    all: cellOf(records.all),
  } : null;

  const tape = tapeOf(face);
  if (!sharp && !tape && !ourRecord) return null;
  return {
    v: 1,
    at: now,
    sharp,
    tape,
    ours: ourRecord,
    book: face.bestBook || face.book || null,
    lockOdds: odds(face.lockOdds ?? face.gotOdds),
  };
}

const usd = (v) => {
  const n = Math.round(Number(v) || 0);
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
  return `$${n}`;
};
const am = (o) => (o > 0 ? `+${o}` : `\u2212${Math.abs(o)}`);

/** Plain lines and numbers the cards print, from a proof. */
export function proofLines(p, { stance = 'tail', myOdds = null } = {}) {
  if (!p) return null;
  const s = p.sharp;
  const t = p.tape;
  const out = {};
  if (s) {
    out.money = s.usd > 0 ? usd(s.usd) : null;
    out.moneyPct = Number.isFinite(s.pct) ? `${s.pct}%` : null;
    out.sharpsN = s.n;
    out.oppMoney = s.oppUsd > 0 ? usd(s.oppUsd) : null;
    out.unopposed = s.n > 0 && !s.oppN && !(s.oppUsd > 0);
    out.win = s.win;
    out.record = s.record;
    out.l30 = s.l30;
    out.lifetime = s.lifetime ? s.lifetime.replace(/^-/, '\u2212') : null;
    out.dots = s.dots || '';
    out.size = Number.isFinite(s.size) && s.size >= 1.5 ? `${s.size}\u00d7` : null;
    out.sharpWord = s.n === 1 ? 'A sharp' : s.n > 1 ? `${s.n} sharps` : null;
  }
  if (t) {
    out.tapeFrom = am(t.open);
    out.tapeTo = am(t.now);
    const moved = t.now !== t.open;
    out.tapeMoved = moved;
    out.limitFrom = t.maxOpen ? usd(t.maxOpen) : null;
    out.limitTo = t.maxNow ? usd(t.maxNow) : null;
    out.limitUp = t.maxOpen && t.maxNow ? t.maxNow > t.maxOpen : null;
    out.clv = Number.isFinite(t.clvPct) ? `${t.clvPct > 0 ? '+' : ''}${Math.round(t.clvPct * 10) / 10}%` : null;
  }
  const o = p.ours;
  if (o) {
    out.recDays = o.days;
    out.cellLabel = o.label;
    out.cell = o.cell;
    out.level = o.level && o.level.rec ? o.level : null;
    out.levelName = o.level?.name || null;
    out.all = o.all;
  }
  // The member's price against where the market went, when both are known.
  const mine = Number.isFinite(myOdds) ? myOdds : null;
  if (mine && t && stance === 'tail') {
    const dec = (x) => (x > 0 ? 1 + x / 100 : 1 + 100 / Math.abs(x));
    out.beatClose = dec(mine) > dec(t.now) ? am(t.now) : null;
  }
  return out;
}
