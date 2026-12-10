/**
 * Pure referral / GA client helpers (no Firebase). Used by track.js and tests.
 * Public SEO refs can be 22–27 chars (e.g. seo_nav_college-basketball_).
 */
export const REF_KEY = 'sf_ref';
export const REF_VISIT_KEY = 'sf_ref_visit';
export const REF_DAYS = 30;
/** Max ref length — must cover live public-page refs (seo_nav_*). */
export const REF_MAX = 40;

/** The handle in `ref=` from a URL, cleaned; null when absent. */
export function refFromHref(href) {
  const m = new RegExp(`[?&]ref=([a-z0-9_-]{3,${REF_MAX}})(?![a-z0-9_-])`, 'i').exec(String(href || ''));
  return m ? m[1].toLowerCase() : null;
}

/**
 * Persist first-touch ref (30 days) and decide whether to fire referral_visit
 * this tab session. Returns { ref, stored, fire } or null.
 */
export function prepareReferralCapture(
  href,
  {
    now = Date.now(),
    localStore = typeof localStorage !== 'undefined' ? localStorage : null,
    sessionStore = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  } = {},
) {
  const h = refFromHref(href);
  if (!h) return null;

  let stored = h;
  try {
    if (localStore) {
      const old = JSON.parse(localStore.getItem(REF_KEY) || 'null');
      if (!old || !(now - old.at < REF_DAYS * 864e5)) {
        localStore.setItem(REF_KEY, JSON.stringify({ h, at: now }));
        stored = h;
      } else {
        stored = old.h;
      }
    }
  } catch { /* private mode */ }

  let fire = true;
  try {
    if (sessionStore) {
      const prev = sessionStore.getItem(REF_VISIT_KEY);
      if (prev === h) fire = false;
      else sessionStore.setItem(REF_VISIT_KEY, h);
    }
  } catch { /* private mode */ }

  return { ref: h, stored, fire };
}

/** Stored first-touch referrer within 30 days. */
export function storedRef(
  now = Date.now(),
  localStore = typeof localStorage !== 'undefined' ? localStorage : null,
) {
  try {
    if (!localStore) return null;
    const r = JSON.parse(localStore.getItem(REF_KEY) || 'null');
    return r && now - r.at < REF_DAYS * 864e5 ? r.h : null;
  } catch {
    return null;
  }
}

/**
 * GA4 client_id from the `_ga` cookie (GA1.1.XXXX.YYYY → XXXX.YYYY).
 */
export function gaClientId(cookie = typeof document !== 'undefined' ? document.cookie : '') {
  try {
    const m = String(cookie || '').match(/(?:^|; )_ga=([^;]*)/);
    if (!m) return null;
    const parts = decodeURIComponent(m[1]).split('.');
    if (parts.length >= 4) return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  } catch { /* ignore */ }
  return null;
}
