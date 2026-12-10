/**
 * Switch for My Flow (Tail / Fade and the My Flow tab). On for every
 * member. ?flow=0 in the address turns it off in this browser (an
 * emergency switch), ?flow=1 turns it back on.
 */
const KEY = 'sf_my_flow';

/** What the address asks for: '1' on, '0' off, null when it says nothing. */
export function flowFromHref(href) {
  const m = /[?&]flow=([01])(?![0-9])/.exec(String(href || ''));
  return m ? m[1] : null;
}

/** On unless the address, or this browser last, asked for it off. */
export function resolveMyFlow(href, stored) {
  const asked = flowFromHref(href);
  if (asked) return asked === '1';
  return stored !== '0';
}

let cached = null;
export function myFlowOn() {
  if (cached != null) return cached;
  if (typeof window === 'undefined') return false;
  const href = window.location.href;
  let stored = null;
  try {
    const asked = flowFromHref(href);
    if (asked === '1') window.localStorage.removeItem(KEY);
    if (asked === '0') window.localStorage.setItem(KEY, '0');
    stored = window.localStorage.getItem(KEY);
  } catch {
    stored = null;
  }
  cached = resolveMyFlow(href, stored);
  return cached;
}
