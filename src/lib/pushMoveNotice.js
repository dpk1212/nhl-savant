/**
 * "Turn lock alerts back on" after the move to sharpflowhq.com.
 *
 * Browsers tie push to the site address, so alerts allowed on nhlsavant.com
 * do not carry over. The forward in index.html notes when a visitor had
 * alerts allowed there and hands that over as this flag. Only those
 * visitors ever see the notice.
 */
export const PUSH_MOVE_FLAG = 'sf_move_push';

function safeStorage(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function pushMoveNoticePending(storage) {
  try {
    return safeStorage(storage)?.getItem(PUSH_MOVE_FLAG) === '1';
  } catch {
    return false;
  }
}

/** Alerts are on here now, or the visitor closed the notice. Never show it again. */
export function clearPushMoveNotice(storage) {
  try {
    safeStorage(storage)?.removeItem(PUSH_MOVE_FLAG);
  } catch {
    /* private mode */
  }
}

/** `status` is the shape returned by onesignalGetPushStatus(). */
export function pushIsOnHere(status) {
  return !!status && status.optedIn === true && status.permission === true;
}

export function shouldShowPushMoveNotice({ pending, status, pathname }) {
  if (!pending) return false;
  if (pushIsOnHere(status)) return false;
  // The Account page has the Enable card itself.
  if (String(pathname || '').startsWith('/account')) return false;
  return true;
}

export function isIosDevice(nav) {
  const n = nav || (typeof navigator === 'undefined' ? null : navigator);
  if (!n) return false;
  if (/iPad|iPhone|iPod/.test(n.userAgent || '')) return true;
  return n.platform === 'MacIntel' && Number(n.maxTouchPoints) > 1;
}
