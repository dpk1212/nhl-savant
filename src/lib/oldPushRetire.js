/**
 * Switch off the old address's lock alerts once they are on here.
 *
 * nhlsavant.com and sharpflowhq.com each have their own OneSignal app, and
 * push belongs to the address. A member who had alerts on at nhlsavant.com
 * and turns them on here in the same browser would get every alert twice.
 * Only a page on nhlsavant.com can switch off that browser's old
 * subscription, so once alerts are confirmed on here the browser makes one
 * short trip to nhlsavant.com/retire-push.html and comes straight back.
 *
 * It is exact to this browser. The member's other devices keep their old
 * alerts until alerts are turned on here on those devices too.
 *
 * Flag `sf_old_push` (this address's localStorage):
 *   (unset)  never had alerts on at the old address, as far as we know
 *   '1'      had them on there; the old subscription is still in place
 *   'going'  left for the old address. Never sent twice.
 *   'done'   came back
 */
import { OLD_PUSH_FLAG, noteOldPush, pushIsOnHere } from './pushMoveNotice.js';

export { OLD_PUSH_FLAG, noteOldPush };
export const RETIRE_PAGE = 'https://nhlsavant.com/retire-push.html';
export const RETURN_PARAM = 'sfretired';
const NEW_HOSTS = new Set(['sharpflowhq.com', 'www.sharpflowhq.com']);

function safeStorage(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readOldPushFlag(storage) {
  try {
    return safeStorage(storage)?.getItem(OLD_PUSH_FLAG) ?? null;
  } catch {
    return null;
  }
}

function writeOldPushFlag(value, storage) {
  try {
    safeStorage(storage)?.setItem(OLD_PUSH_FLAG, value);
    return true;
  } catch {
    return false;
  }
}

function withoutReturnParam(search) {
  const kept = String(search || '')
    .replace(/^\?/, '')
    .split('&')
    .filter((part) => part && part.indexOf(`${RETURN_PARAM}=`) !== 0);
  return kept.length ? `?${kept.join('&')}` : '';
}

/**
 * Back from the old address: mark it finished and tidy the address bar.
 * Returns the result code the old address reported, or null if this is not
 * a return.
 */
export function consumeRetireReturn({ location, history, storage } = {}) {
  try {
    const loc = location || window.location;
    const match = /(?:^|[?&])sfretired=([^&]*)/.exec(String(loc.search || ''));
    if (!match) return null;
    writeOldPushFlag('done', storage);
    try {
      (history || window.history).replaceState(
        null,
        '',
        `${loc.pathname}${withoutReturnParam(loc.search)}${loc.hash || ''}`,
      );
    } catch {
      /* the flag is already set */
    }
    return match[1] || '';
  } catch {
    return null;
  }
}

/**
 * Go only when the old subscription is still there, alerts are confirmed on
 * here with a real subscription, and this is the live site on a browser that
 * can make the trip. `status` is the shape from onesignalGetPushStatus().
 */
export function shouldRetireOldPush({ flag, status, hostname, ios }) {
  if (flag !== '1') return false;
  if (!NEW_HOSTS.has(String(hostname || '').toLowerCase())) return false;
  // iPhone alerts live in the Home Screen app, which this trip cannot reach.
  if (ios) return false;
  if (!pushIsOnHere(status)) return false;
  return !!status.subscriptionId;
}

export function retireUrl(hash) {
  const h = String(hash || '');
  return `${RETIRE_PAGE}${/^#\/[A-Za-z0-9/_-]{0,80}$/.test(h) ? h : '#/account'}`;
}

/**
 * Leave for the old address. Marks the trip first so it is never made twice,
 * and does not leave at all if that mark cannot be saved.
 */
export function beginOldPushRetire({ location, storage } = {}) {
  if (!writeOldPushFlag('going', storage)) return false;
  if (readOldPushFlag(storage) !== 'going') return false;
  const loc = location || window.location;
  loc.assign(retireUrl(loc.hash));
  return true;
}

/**
 * Check, and go if it is time. `getStatus` is onesignalGetPushStatus. Right
 * after a member taps Enable the subscription can take a moment to appear,
 * so this looks a few times before giving up until the next visit.
 */
export async function retireOldPushWhenReady({
  getStatus,
  storage,
  location,
  hostname,
  ios,
  tries = 1,
  delayMs = 1000,
  initialDelayMs = 0,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (readOldPushFlag(storage) !== '1') return false;
  if (initialDelayMs > 0) await wait(initialDelayMs);
  for (let i = 0; i < tries; i += 1) {
    if (readOldPushFlag(storage) !== '1') return false;
    let status = null;
    try {
      status = await getStatus();
    } catch {
      status = null;
    }
    const loc = location || window.location;
    const host = hostname ?? loc.hostname;
    if (shouldRetireOldPush({ flag: readOldPushFlag(storage), status, hostname: host, ios })) {
      return beginOldPushRetire({ location: loc, storage });
    }
    if (i < tries - 1) await wait(delayMs);
  }
  return false;
}
