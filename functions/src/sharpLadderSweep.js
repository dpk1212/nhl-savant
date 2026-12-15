'use strict';

/**
 * The Sharp Ladder sweep: bring every member with a subscription up to date
 * from Stripe's own record of their bills.
 *
 * One run does three jobs:
 *   - the nightly check (picks up refunds, disputes and anything a webhook
 *     missed, because each member is rebuilt from every paid bill)
 *   - the first credit for current members, the night the switch is turned on
 *   - a count of where everyone stands, saved for checking
 *
 * It obeys the same switch as everything else. Off: it does nothing at all.
 * Shadow: records only. On: it changes Stripe only for members the switch
 * covers. One member failing never stops the rest.
 */

const { readConfig, syncMember, CONFIG } = require('./sharpLadderSync');

const LAST_SWEEP = 'last_sweep';
const PER_MONTH = { week: 52 / 12, month: 1, year: 1 / 12 };

/** Members with access and a Stripe subscription. */
async function listMembers(db) {
  const snap = await db.collection('users').where('isActive', '==', true).get();
  const out = [];
  for (const doc of snap.docs) {
    const data = doc.data() || {};
    if (typeof data.subscriptionId === 'string' && data.subscriptionId) out.push({ uid: doc.id, subscriptionId: data.subscriptionId });
  }
  return out;
}

function emptyTotals(mode) {
  return {
    mode,
    members: 0,
    looked: 0,
    onLadder: 0,
    offLadder: {},
    plans: {},
    positions: {},
    wouldChange: 0,
    changed: 0,
    errors: 0,
    unreadable: 0,
    // What the ladder takes off list, per month, across everyone on it.
    monthlyDiscountCents: 0,
  };
}

const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

function tally(totals, r) {
  if (!r || !r.done || !r.state) return;
  const s = r.state;
  totals.looked += 1;
  if (r.wants != null) totals.wouldChange += 1;
  if (r.applied) totals.changed += 1;
  if (r.error) totals.errors += 1;
  if (s.unreadable > 0) totals.unreadable += 1;
  if (!s.eligible) { bump(totals.offLadder, s.reason || 'other'); return; }
  totals.onLadder += 1;
  bump(totals.plans, s.plan);
  bump(totals.positions, `${s.plan}:${s.position}`);
  if (s.nextBillCents != null && s.listCents != null) {
    totals.monthlyDiscountCents += Math.round((s.listCents - s.nextBillCents) * (PER_MONTH[s.plan] || 0));
  }
}

/**
 * Run the sweep. Returns the totals, which are also saved to
 * ladder_config/last_sweep (no member details in it).
 */
async function sweep({ db, stripe, now = Date.now(), log = console, concurrency = 3 }) {
  const config = await readConfig(db);
  if (config.mode === 'off') return { mode: 'off', members: 0 };

  const members = await listMembers(db);
  const totals = emptyTotals(config.mode);
  totals.members = members.length;

  let next = 0;
  async function worker() {
    for (;;) {
      const i = next; next += 1;
      if (i >= members.length) return;
      const m = members[i];
      try {
        tally(totals, await syncMember({ db, stripe, uid: m.uid, subscriptionId: m.subscriptionId, full: true, now, log }));
      } catch (err) {
        totals.errors += 1;
        log.error(`[ladder] sweep could not read ${m.uid}: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, 8)) }, worker));

  const saved = { ...totals, at: new Date(now).toISOString() };
  try {
    await db.collection(CONFIG.collection).doc(LAST_SWEEP).set(saved);
  } catch (err) {
    log.error(`[ladder] sweep totals not saved: ${String(err?.message || err).slice(0, 200)}`);
  }
  return saved;
}

module.exports = { LAST_SWEEP, listMembers, sweep };
