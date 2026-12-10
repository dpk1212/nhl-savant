/**
 * Analytics events and share referrals. Events go to GA4 through gtag
 * when the page has it, else through Firebase Analytics. A `?ref=handle`
 * on the landing URL (in the query or the hash) is kept for 30 days and
 * attached to the account if the visitor signs up.
 */
import { analytics, logEvent } from '../firebase/config';

const REF_KEY = 'sf_ref';
const REF_DAYS = 30;

export function track(name, params = {}) {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') window.gtag('event', name, params);
    else if (analytics) logEvent(analytics, name, params);
  } catch { /* analytics never blocks the page */ }
}

/** The handle in `ref=` from a URL, cleaned; null when absent. */
export function refFromHref(href) {
  const m = /[?&]ref=([a-z0-9_-]{3,20})(?![a-z0-9_-])/i.exec(String(href || ''));
  return m ? m[1].toLowerCase() : null;
}

/** Call once on load. Keeps the first referrer for 30 days. */
export function captureRef(href = typeof window !== 'undefined' ? window.location.href : '', now = Date.now()) {
  const h = refFromHref(href);
  if (!h) return null;
  try {
    const old = JSON.parse(localStorage.getItem(REF_KEY) || 'null');
    if (!old || !(now - old.at < REF_DAYS * 864e5)) localStorage.setItem(REF_KEY, JSON.stringify({ h, at: now }));
  } catch { /* private mode */ }
  track('referral_visit', { ref: h });
  return h;
}

/** The stored referrer, if still within 30 days. */
export function storedRef(now = Date.now()) {
  try {
    const r = JSON.parse(localStorage.getItem(REF_KEY) || 'null');
    return r && now - r.at < REF_DAYS * 864e5 ? r.h : null;
  } catch {
    return null;
  }
}
