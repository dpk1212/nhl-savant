/**
 * Switch for My Flow (Tail / Fade and the My Flow tab). Off for everyone.
 * Add ?flow=1 to the address once to turn it on in this browser, ?flow=0
 * to turn it off again.
 */
const KEY = 'sf_my_flow';

/** What the address asks for: '1' on, '0' off, null when it says nothing. */
export function flowFromHref(href) {
  const m = /[?&]flow=([01])(?![0-9])/.exec(String(href || ''));
  return m ? m[1] : null;
}

/** On only when the address asks for it, or this browser last did. */
export function resolveMyFlow(href, stored) {
  const asked = flowFromHref(href);
  if (asked) return asked === '1';
  return stored === '1';
}

let cached = null;
export function myFlowOn() {
  if (cached != null) return cached;
  if (typeof window === 'undefined') return false;
  const href = window.location.href;
  let stored = null;
  try {
    const asked = flowFromHref(href);
    if (asked === '1') window.localStorage.setItem(KEY, '1');
    if (asked === '0') window.localStorage.removeItem(KEY);
    stored = window.localStorage.getItem(KEY);
  } catch {
    stored = null;
  }
  cached = resolveMyFlow(href, stored);
  return cached;
}
