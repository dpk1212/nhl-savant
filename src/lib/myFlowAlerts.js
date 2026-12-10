/**
 * Which My Flow alerts a member is owed right now: a lock on a position,
 * a result, and the Sunday-night week. Pure; scripts/sendMyFlowAlerts.mjs
 * reads the docs, sends, and records `alerted` so nothing goes twice.
 */
import { addDaysStr, etDate, fmtAmount, fmtMoney, FREEZE_MS, gradePosition, indexPnl, periodStart, playDropped, summarizeFlow } from './myFlow.js';

/** A lock alert is only useful close to the lock. */
export const LOCK_ALERT_WINDOW_MS = 30 * 60 * 1000;
/** A result alert is news only for a game that started this recently. */
export const RESULT_ALERT_MAX_AGE_MS = 18 * 60 * 60 * 1000;

const odds = (o) => (Number(o) > 0 ? `+${o}` : `${o}`.replace('-', '\u2212'));
function stake(units, show) {
  if (show?.display === 'dollars' && Number(show.unitDollars) > 0) return fmtMoney(units, show.unitDollars).replace('+', '');
  const u = Number(units) || 0;
  return `${u % 1 ? u.toFixed(1) : u}u`;
}
const etTime = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

function etWeekday(ms) {
  return new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
}
function etHour(ms) {
  return Number(new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }));
}

export function planFlowAlerts({ flowDoc, lockedPicks = null, pnlPicks = [], now = Date.now() }) {
  const prefs = flowDoc?.prefs?.alerts || { locks: true, results: true, weekly: true };
  const sent = flowDoc?.alerted || {};
  const show = { display: flowDoc?.prefs?.display, unitDollars: flowDoc?.prefs?.unitDollars };
  const positions = Object.values(flowDoc?.positions || {});
  const pnlIndex = indexPnl(pnlPicks);
  const out = [];

  for (const p of positions) {
    if (p.seed) continue;
    const verb = p.stance === 'tail' ? 'tail' : 'fade';
    if (prefs.locks && Number.isFinite(p.commenceMs)) {
      const lockAt = p.commenceMs - FREEZE_MS;
      const key = `lock_${p.id}`;
      if (now >= lockAt && now < lockAt + LOCK_ALERT_WINDOW_MS && now < p.commenceMs && !sent[key]) {
        out.push({
          key,
          type: 'lock',
          title: `Locked: ${p.selection}`,
          body: `Your ${verb} is in at ${odds(p.odds)}, ${stake(p.units, show)}. Starts ${etTime(p.commenceMs)} ET.`,
        });
      }
    }
    if (prefs.locks && Number.isFinite(p.commenceMs) && now < p.commenceMs && !sent[`dropped_${p.id}`] && playDropped(p, lockedPicks)) {
      out.push({
        key: `dropped_${p.id}`,
        type: 'dropped',
        title: `Sharp Flow dropped ${p.playLabel || p.selection}`,
        body: `We're no longer on this play. Your ${verb} stands and is graded as usual; change or remove it before ${etTime(p.commenceMs)} ET.`,
      });
    }
    if (prefs.results) {
      const g = gradePosition(p, { lockedPicks, pnlIndex });
      const key = `result_${p.id}`;
      const recent = Number.isFinite(p.commenceMs) && now - p.commenceMs < RESULT_ALERT_MAX_AGE_MS;
      if (g.graded && recent && !sent[key]) {
        const head = g.outcome === 'WIN' ? `Won ${fmtAmount(g.profit, show)}` : g.outcome === 'LOSS' ? `Lost ${fmtAmount(g.profit, show)}` : 'Push';
        out.push({
          key,
          type: 'result',
          title: `${head}: ${p.selection}`,
          body: `Your ${verb}${p.vsBoard === 'with' ? ' of Sharp Flow' : ' against Sharp Flow'}, ${[p.away, p.home].filter(Boolean).join(' @ ')}.`,
        });
      }
    }
  }

  if (prefs.weekly && etWeekday(now) === 'Sun' && etHour(now) >= 21) {
    const today = etDate(now);
    const key = `week_${periodStart('week', today)}`;
    if (!sent[key]) {
      const s = summarizeFlow({ positions, pnlPicks, lockedPicks, period: 'week', today });
      if (s.me.n > 0) {
        const diff = s.me.units - s.board.units;
        out.push({
          key,
          type: 'weekly',
          title: `Your week: ${fmtAmount(s.me.units, show)} (${s.me.record})`,
          body: `Sharp Flow went ${fmtAmount(s.board.units, show)}. ${diff >= 0 ? `You beat the board by ${fmtAmount(diff, show).replace('+', '')}.` : `The board was ahead by ${fmtAmount(-diff, show).replace('+', '')}.`}`,
        });
      }
    }
  }
  return out;
}

/** Dates whose live pick docs the planner needs: open positions near today. */
export function docDatesFor(now) {
  const today = etDate(now);
  return [today, addDaysStr(today, -1)];
}
