/**
 * "Turn lock alerts back on" after the move to sharpflowhq.com.
 *
 * Browsers tie push to the site address, so alerts allowed on nhlsavant.com
 * do not carry over. The forward in index.html notes when a visitor had
 * alerts allowed there and hands that over as this flag. Only those
 * visitors ever see the notice.
 */
export const PUSH_MOVE_FLAG = 'sf_move_push';
/** Had alerts on at the old address, and that subscription is still there. See oldPushRetire.js. */
export const OLD_PUSH_FLAG = 'sf_old_push';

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

/**
 * The notice flag also says this browser had alerts on at the old address.
 * Keep that fact on its own flag, because the notice flag goes away as soon
 * as alerts are on here, which is when oldPushRetire.js needs it.
 */
export function noteOldPush(storage) {
  try {
    const s = safeStorage(storage);
    if (s && s.getItem(PUSH_MOVE_FLAG) === '1' && s.getItem(OLD_PUSH_FLAG) === null) {
      s.setItem(OLD_PUSH_FLAG, '1');
    }
  } catch {
    /* private mode */
  }
}

/** Alerts are on here now, or the visitor closed the notice. Never show it again. */
export function clearPushMoveNotice(storage) {
  noteOldPush(storage);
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
