/**
 * Analytics events and share referrals. Events go to GA4 through gtag
 * when the page has it, else through Firebase Analytics. A `?ref=handle`
 * on the landing URL (in the query or the hash) is kept for 30 days and
 * attached to the account if the visitor signs up.
 */
import { analytics, logEvent } from '../firebase/config';
import {
  REF_MAX,
  refFromHref,
  prepareReferralCapture,
  storedRef as storedRefCore,
  gaClientId as gaClientIdCore,
} from './trackRef.js';

export { REF_MAX, refFromHref };

export function track(name, params = {}) {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') window.gtag('event', name, params);
    else if (analytics) logEvent(analytics, name, params);
  } catch { /* analytics never blocks the page */ }
}

/** Call once on load. Keeps the first referrer for 30 days; referral_visit once per tab session. */
export function captureRef(href = typeof window !== 'undefined' ? window.location.href : '', now = Date.now()) {
  const prep = prepareReferralCapture(href, { now });
  if (!prep) return null;
  if (prep.fire) track('referral_visit', { ref: prep.ref, ref_stored: prep.stored });
  return prep.ref;
}

/** The stored referrer, if still within 30 days. */
export function storedRef(now = Date.now()) {
  return storedRefCore(now);
}

/** GA4 client_id from `_ga` for Stripe checkout metadata → Measurement Protocol. */
export function gaClientId() {
  return gaClientIdCore();
}
