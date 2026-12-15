'use strict';

/**
 * Stripe writes each webhook event in the format of the endpoint's API
 * version, not the version this code's Stripe client is pinned to. Our live
 * endpoint is on a newer version in which two fields moved:
 *
 *   invoice.subscription             -> invoice.parent.subscription_details.subscription
 *   subscription.current_period_end  -> subscription.items.data[n].current_period_end
 *
 * These helpers read either format. No Stripe calls, no database.
 */

const ACTIVE_STATUSES = ['active', 'trialing'];

function idOf(v) {
  if (!v) return null;
  if (typeof v === 'string') return v;
  return typeof v.id === 'string' ? v.id : null;
}

/** The subscription a bill belongs to, or null for a one-off bill. */
function invoiceSubscriptionId(invoice) {
  if (!invoice) return null;
  const line = invoice.lines?.data?.[0];
  return (
    idOf(invoice.subscription) ||
    idOf(invoice.parent?.subscription_details?.subscription) ||
    idOf(line?.subscription) ||
    idOf(line?.parent?.subscription_item_details?.subscription) ||
    null
  );
}

/** End of the current paid period, in seconds, or null. */
function subscriptionPeriodEnd(subscription) {
  if (!subscription) return null;
  const top = subscription.current_period_end;
  if (Number.isFinite(top) && top > 0) return top;
  const item = subscription.items?.data?.[0]?.current_period_end;
  return Number.isFinite(item) && item > 0 ? item : null;
}

/** Does Stripe say this subscription gives access right now? */
function subscriptionGivesAccess(subscription) {
  return ACTIVE_STATUSES.includes(subscription?.status);
}

module.exports = { invoiceSubscriptionId, subscriptionPeriodEnd, subscriptionGivesAccess };
