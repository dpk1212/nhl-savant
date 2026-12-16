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
 * covers. One member failing never stops the rest. Remove: it takes the
 * ladder discount off everyone instead (see removeAll).
 */

const L = require('./sharpLadder');
const G = require('./sharpLadderLedger');
const { readConfig, syncMember, CONFIG, MEMBERS } = require('./sharpLadderSync');

const LAST_SWEEP = 'last_sweep';
// A subscription in one of these states can no longer be billed or changed.
const OVER = ['canceled', 'incomplete_expired'];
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
  if (config.mode === 'remove') {
    const removed = { ...(await removeAll({ stripe, log })), at: new Date(now).toISOString() };
    await saveTotals(db, removed, log);
    return removed;
  }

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

  totals.away = await markMissingAway({ db, members, now, log });

  const saved = { ...totals, at: new Date(now).toISOString() };
  await saveTotals(db, saved, log);
  return saved;
}

/**
 * Records of people who are no longer active members (their subscription
 * ended and the webhook's own mark was missed, or they are past due): mark
 * them away, so the account page shows no ladder price. The webhook marks a
 * member the moment their subscription ends; this is the nightly catch-all.
 * Returns how many were marked. Never throws.
 */
async function markMissingAway({ db, members, now = Date.now(), log = console }) {
  // No active members at all is far more likely a failed read than the truth.
  if (!members.length) return 0;
  let marked = 0;
  try {
    const active = new Set(members.map((m) => m.uid));
    const snap = await db.collection(MEMBERS).get();
    for (const doc of snap.docs) {
      if (active.has(doc.id) || (doc.data() || {}).away === true) continue;
      await db.collection(MEMBERS).doc(doc.id).set({ away: true, priceSet: false, awayAt: new Date(now).toISOString() }, { merge: true });
      marked += 1;
    }
  } catch (err) {
    log.error(`[ladder] sweep could not mark former members: ${String(err?.message || err).slice(0, 200)}`);
  }
  return marked;
}

async function saveTotals(db, saved, log) {
  try {
    await db.collection(CONFIG.collection).doc(LAST_SWEEP).set(saved);
  } catch (err) {
    log.error(`[ladder] sweep totals not saved: ${String(err?.message || err).slice(0, 200)}`);
  }
}

/**
 * The way back out: take the ladder discount off every subscription in
 * Stripe, so everyone's next bill is what it would be with no ladder.
 *
 * Runs when the switch is { mode: 'remove' }. In that mode the webhook keeps
 * records but never changes Stripe, so nothing puts a discount back.
 *
 * It reads Stripe's own list of subscriptions, not ours, so a subscription
 * we have lost track of is still found. Outside discounts are kept exactly
 * as they are. A subscription with a discount we cannot read is skipped and
 * counted. Running it twice is safe: the second run finds nothing.
 */
async function removeAll({ stripe, log = console }) {
  const totals = { mode: 'remove', subscriptions: 0, withLadder: 0, removed: 0, skipped: 0, errors: 0 };
  for await (const sub of stripe.subscriptions.list({ status: 'all', limit: 100, expand: ['data.discounts'] })) {
    if (OVER.includes(sub.status)) continue;
    totals.subscriptions += 1;
    const onSub = G.discountsOn(sub).filter((d) => d.on === 'subscription');
    const ladder = onSub.filter((d) => L.isLadderCoupon(d.couponId));
    if (!ladder.length) continue;
    totals.withLadder += 1;
    const outside = onSub.filter((d) => !L.isLadderCoupon(d.couponId));
    if (onSub.some((d) => !d.id || d.couponId === 'unknown')) { totals.skipped += 1; continue; }
    try {
      await stripe.subscriptions.update(
        sub.id,
        { discounts: outside.length ? outside.map((d) => ({ discount: d.id })) : '', proration_behavior: 'none' },
        { idempotencyKey: `ladder-remove:${sub.id}:${ladder.map((d) => d.id).sort().join('+')}` },
      );
      totals.removed += 1;
    } catch (err) {
      totals.errors += 1;
      log.error(`[ladder] could not take the ladder discount off a subscription: ${String(err?.message || err).slice(0, 200)}`);
    }
  }
  return totals;
}

module.exports = { LAST_SWEEP, listMembers, sweep, removeAll, markMissingAway };
