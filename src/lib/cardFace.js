/**
 * Preview switch for the new locked-card face. Members see the current card
 * unless this is on. Add ?face=2 to the address once to turn it on in this
 * browser, ?face=1 to turn it off again.
 */
const KEY = 'sf_card_face';

/** What the address asks for: '2' on, '1' off, null when it says nothing. */
export function faceFromHref(href) {
  const m = /[?&]face=([12])(?![0-9])/.exec(String(href || ''));
  return m ? m[1] : null;
}

/** On when the address asks for it, else whatever this browser last chose. */
export function resolveFaceV2(href, stored) {
  const asked = faceFromHref(href);
  if (asked) return asked === '2';
  return stored === '2';
}

let cached = null;
export function cardFaceV2() {
  if (cached != null) return cached;
  if (typeof window === 'undefined') return false;
  const href = window.location.href;
  let stored = null;
  try {
    const asked = faceFromHref(href);
    if (asked === '2') window.localStorage.setItem(KEY, '2');
    if (asked === '1') window.localStorage.removeItem(KEY);
    stored = window.localStorage.getItem(KEY);
  } catch {
    stored = null;
  }
  cached = resolveFaceV2(href, stored);
  return cached;
}
