/**
 * Pure data shaping for the public pages. No I/O.
 *
 * Two sources:
 *   - public/sharp-flow-pnl.json picks — the graded record (hourly).
 *   - Firestore sharpFlowPicks/Spreads/Totals docs for today and
 *     yesterday — fresh lock state, start times and lines.
 *
 * The record uses the dashboard's own gate (SharpFlow.jsx v12GradedPicks)
 * so the numbers here match the board.
 */
import { AGS_TIER_META } from '../../src/lib/ags.js';
import { FREE_READ_MIN_GAMES, FREE_READ_SPORTS, FREE_READS_PER_SPORT, FREEZE_MINUTES, PUBLISH_PLAYS_AT_START, RECORD_START, sportMeta } from './config.mjs';

const DAY_MS = 86400000;

export function etDate(ms) {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

/** Shift a YYYY-MM-DD string by whole days (calendar math at noon UTC). */
export function addDays(dateStr, days) {
  const t = Date.parse(`${dateStr}T12:00:00Z`) + days * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** Same as SharpFlow.jsx resolveAgsuTier. */
export function resolveAgsuTier(p) {
  if (typeof p?.v8_agsTier === 'string' && p.v8_agsTier !== 'UNKNOWN' && AGS_TIER_META[p.v8_agsTier]) return p.v8_agsTier;
  if (typeof p?.v8_lockTier === 'string' && AGS_TIER_META[p.v8_lockTier]) return p.v8_lockTier;
  return null;
}

/** Same population as SharpFlow.jsx v12GradedPicks. */
export function isRecordPick(p) {
  return !!(p && p.date && !p.cancelled && p.date >= RECORD_START && !p.tracked && p.outcome && resolveAgsuTier(p));
}

export function tally(picks) {
  let w = 0, l = 0, pu = 0, profit = 0, units = 0;
  for (const p of picks) {
    units += Number(p.units) || 0;
    profit += Number(p.profit) || 0;
    if (p.outcome === 'WIN') w++;
    else if (p.outcome === 'LOSS') l++;
    else if (p.outcome === 'PUSH') pu++;
  }
  const n = w + l + pu;
  return {
    w, l, pu, n,
    profit: Math.round(profit * 100) / 100,
    units: Math.round(units * 100) / 100,
    roi: units > 0 ? Math.round((profit / units) * 1000) / 10 : null,
    winPct: w + l > 0 ? Math.round((w / (w + l)) * 1000) / 10 : null,
    record: `${w}-${l}${pu ? `-${pu}` : ''}`,
  };
}

/** Window start for "last N days", as computeRecentWindowStats does it. */
export function windowStart(today, days) {
  return addDays(today, -days);
}

/**
 * Record tables from the pnl bundle picks.
 * Returns overall + per-sport (all / L7 / L30 / by market) + by month.
 */
export function buildRecord(pnlPicks, today) {
  const graded = (Array.isArray(pnlPicks) ? pnlPicks : []).filter(isRecordPick);
  const l7 = windowStart(today, 7);
  const l30 = windowStart(today, 30);
  const since = (arr, d) => arr.filter((p) => p.date >= d);

  const bySport = {};
  for (const p of graded) {
    if (!sportMeta(p.sport)) continue;
    (bySport[p.sport] ||= []).push(p);
  }
  const sports = {};
  for (const [code, arr] of Object.entries(bySport)) {
    const byMarket = {};
    for (const mt of ['ml', 'spread', 'total']) {
      const m = arr.filter((p) => p.marketType === mt);
      if (m.length) byMarket[mt] = tally(m);
    }
    sports[code] = {
      all: tally(arr),
      l7: tally(since(arr, l7)),
      l30: tally(since(arr, l30)),
      byMarket,
      lastDate: arr.reduce((m, p) => (p.date > m ? p.date : m), ''),
    };
  }

  const byMonth = {};
  for (const p of graded) (byMonth[p.date.slice(0, 7)] ||= []).push(p);
  const months = Object.keys(byMonth).sort().reverse().map((m) => ({ month: m, ...tally(byMonth[m]) }));

  const byMarket = {};
  for (const mt of ['ml', 'spread', 'total']) {
    const m = graded.filter((p) => p.marketType === mt);
    if (m.length) byMarket[mt] = tally(m);
  }

  return {
    since: RECORD_START,
    all: tally(graded),
    l7: tally(since(graded, l7)),
    l30: tally(since(graded, l30)),
    byMarket,
    sports,
    months,
  };
}

function pickCommenceMs(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw?.toMillis === 'function') return raw.toMillis();
  if (typeof raw?._seconds === 'number') return raw._seconds * 1000;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

const num = (v) => (Number.isFinite(v) ? v : null);

/** Units exactly as buildSharpFlowPnl reads them. */
function sideUnits(sd) {
  return Number(sd.finalUnits ?? sd.v8_agsUnitsApplied ?? sd.peak?.units ?? sd.lock?.units ?? 0) || 0;
}

/** Cancelled exactly as buildSharpFlowPnl decides it. */
function sideCancelled(sd) {
  const h = sd.health?.status;
  return !!(sd.superseded || h === 'CANCELLED' || h === 'MUTED' || sd.lockStage === 'SHADOW' || sd.result?.tracked === true);
}

/**
 * Firestore docs ({ id, marketType, ...data }) → public plays and the
 * pre-start board.
 *
 *   plays  — staked LOCKED sides whose game has started. Side, price and
 *            units are final and too late to bet, so they can be printed.
 *   board  — games with a staked LOCKED side that has not started. Each
 *            entry has the matchup, lock time and proven-bettor counts.
 *            Only the day's free-read games (see config) carry the side,
 *            as `read`; no entry ever carries a price or units.
 */
export function normalizeFirestoreDocs(docs, nowMs, {
  freePerSport = FREE_READS_PER_SPORT,
  freeSports = FREE_READ_SPORTS,
  minGames = FREE_READ_MIN_GAMES,
} = {}) {
  const byId = new Map();
  for (const d of docs || []) if (d?.id) byId.set(d.id, d);
  for (const [id, d] of [...byId]) {
    if (!d.sport || !d.gameKey) continue;
    const canonical = `${d.date}_${d.sport}_${d.gameKey}`;
    if (id === `${d.date}_${d.gameKey}` && byId.has(canonical)) byId.delete(id);
  }

  const plays = [];
  const boardByGame = new Map();
  const dayGames = new Map(); // every staked game, started or not
  const freezeMs = FREEZE_MINUTES * 60000;
  const revealAt = (commenceMs) => (PUBLISH_PLAYS_AT_START ? commenceMs : commenceMs - freezeMs);

  for (const d of byId.values()) {
    if (!d?.sides || !sportMeta(d.sport) || !d.date || d.date < RECORD_START) continue;
    const commenceMs = pickCommenceMs(d.commenceTime);
    for (const sd of Object.values(d.sides)) {
      if (!sd || sd.lockStage !== 'LOCKED' || sideCancelled(sd)) continue;
      const units = sideUnits(sd);
      if (!(units > 0)) continue;
      if (!resolveAgsuTier({ v8_agsTier: sd.v8_agsTier, v8_lockTier: sd.v8_lockTier })) continue;
      if (commenceMs == null) continue;

      const key = `${d.date}|${d.sport}|${d.gameKey || `${d.away}@${d.home}`}`;
      if (!dayGames.has(key)) dayGames.set(key, { sport: d.sport, date: d.date, commenceMs, key });

      if (nowMs < revealAt(commenceMs)) {
        const prev = boardByGame.get(key);
        // One entry per game: the biggest staked side speaks for it.
        if (!prev || units > prev._units) {
          boardByGame.set(key, {
            date: d.date, sport: d.sport, away: d.away || null, home: d.home || null,
            commenceMs, lockMs: commenceMs - freezeMs, locked: nowMs >= commenceMs - freezeMs,
            provenFor: Number.isFinite(sd.v8_agsProvenForCount) ? sd.v8_agsProvenForCount : null,
            provenAgainst: Number.isFinite(sd.v8_agsProvenAgCount) ? sd.v8_agsProvenAgCount : null,
            _units: units,
            _key: key,
            _side: { team: sd.team || null, marketType: d.marketType, line: num(sd.peak?.line ?? sd.lock?.line) },
          });
        }
        continue;
      }

      const graded = sd.status === 'COMPLETED' ? (sd.result?.outcome || null) : null;
      let profit = 0;
      if (graded === 'WIN') profit = Number(sd.result?.profit) || 0;
      else if (graded === 'LOSS') profit = -units;
      plays.push({
        date: d.date,
        sport: d.sport,
        marketType: d.marketType,
        team: sd.team || null,
        away: d.away || null,
        home: d.home || null,
        line: num(sd.peak?.line ?? sd.lock?.line),
        odds: num(sd.peak?.odds ?? sd.lock?.odds),
        units,
        outcome: graded,
        profit: Math.round(profit * 100) / 100,
        commenceMs,
      });
    }
  }

  // Free reads are chosen from the whole day's staked games, not just the
  // ones still on the board, so when a free-read game starts the next game
  // does not inherit its place.
  const freeKeys = new Set();
  const bySportDay = {};
  for (const g of dayGames.values()) (bySportDay[`${g.sport}|${g.date}`] ||= []).push(g);
  for (const games of Object.values(bySportDay)) {
    if (!freeSports.includes(games[0].sport) || games.length < minGames) continue;
    games.sort((a, b) => a.commenceMs - b.commenceMs || a.key.localeCompare(b.key));
    for (const g of games.slice(0, freePerSport)) freeKeys.add(g.key);
  }

  const sorted = [...boardByGame.values()].sort((a, b) => a.commenceMs - b.commenceMs || a._key.localeCompare(b._key));
  const board = sorted.map((g) => {
    const { _units, _key, _side, ...pub } = g;
    return {
      ...pub,
      read: freeKeys.has(_key) ? { team: _side.team, marketType: _side.marketType, line: _side.line, away: g.away, home: g.home, sport: g.sport } : null,
    };
  });
  return { plays: sortPlays(plays), board };
}

/**
 * Plays for a past date from the pnl bundle: graded record picks plus any
 * staked side still waiting on a grade (the game has started by then).
 */
export function pnlPlaysForDates(pnlPicks, dates) {
  const want = new Set(dates);
  const out = [];
  for (const p of Array.isArray(pnlPicks) ? pnlPicks : []) {
    if (!want.has(p?.date) || !sportMeta(p.sport)) continue;
    const pending = !p.outcome && !p.cancelled && !p.tracked && (Number(p.units) || 0) > 0
      && p.date >= RECORD_START && resolveAgsuTier(p);
    if (!isRecordPick(p) && !pending) continue;
    out.push({
      date: p.date,
      sport: p.sport,
      marketType: p.marketType,
      team: p.team || null,
      away: p.away || null,
      home: p.home || null,
      line: num(p.line),
      odds: num(p.oddsLock),
      units: Number(p.units) || 0,
      outcome: p.outcome || null,
      profit: Math.round((Number(p.profit) || 0) * 100) / 100,
      commenceMs: null,
    });
  }
  return sortPlays(out);
}

function sortPlays(plays) {
  return plays.sort((a, b) =>
    (a.commenceMs ?? 0) - (b.commenceMs ?? 0)
    || (b.units - a.units)
    || String(a.away).localeCompare(String(b.away)));
}

/** Every (sport, date) with at least one graded or pending public play. */
export function archiveIndex(pnlPicks) {
  const idx = {};
  for (const p of pnlPlaysForDates(pnlPicks, allDates(pnlPicks))) {
    (idx[p.sport] ||= new Set()).add(p.date);
  }
  return Object.fromEntries(Object.entries(idx).map(([s, set]) => [s, [...set].sort()]));
}

function allDates(pnlPicks) {
  const s = new Set();
  for (const p of Array.isArray(pnlPicks) ? pnlPicks : []) if (p?.date >= RECORD_START) s.add(p.date);
  return [...s];
}

export function groupBy(arr, keyFn) {
  const m = {};
  for (const x of arr) (m[keyFn(x)] ||= []).push(x);
  return m;
}
