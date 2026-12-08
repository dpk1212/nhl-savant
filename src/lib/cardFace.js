/**
 * Switch for the plays page and the new locked-card face. On for everyone.
 * Add ?face=1 to the address once to go back to the old card in this
 * browser, ?face=2 to return to the new one.
 */
const KEY = 'sf_card_face';

/** What the address asks for: '2' on, '1' off, null when it says nothing. */
export function faceFromHref(href) {
  const m = /[?&]face=([12])(?![0-9])/.exec(String(href || ''));
  return m ? m[1] : null;
}

/** Off only when the address asks for the old card, or this browser last did. */
export function resolveFaceV2(href, stored) {
  const asked = faceFromHref(href);
  if (asked) return asked === '2';
  return stored !== '1';
}

let cached = null;
export function cardFaceV2() {
  if (cached != null) return cached;
  if (typeof window === 'undefined') return true;
  const href = window.location.href;
  let stored = null;
  try {
    const asked = faceFromHref(href);
    if (asked === '1') window.localStorage.setItem(KEY, '1');
    if (asked === '2') window.localStorage.removeItem(KEY);
    stored = window.localStorage.getItem(KEY);
  } catch {
    stored = null;
  }
  cached = resolveFaceV2(href, stored);
  return cached;
}
