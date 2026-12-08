/**
 * Where a ticket stands against its lock. Tickets lock 15 minutes before
 * the start, the same gate the cron uses. Display only.
 */
export const LOCK_LEAD_MS = 15 * 60 * 1000;
const SOON_MS = 60 * 60 * 1000;
const WINDOW_MS = 6 * 60 * 60 * 1000;

export function lockClock(commenceMs, now = Date.now()) {
  if (!Number.isFinite(commenceMs)) return null;
  const lockEpoch = commenceMs - LOCK_LEAD_MS;
  const remMs = Math.max(0, lockEpoch - now);
  const state = remMs <= 0 ? 'locked' : remMs <= SOON_MS ? 'soon' : 'open';
  // The line fills over the last six hours before the lock.
  const progress = state === 'locked' ? 1 : Math.max(0, Math.min(1, 1 - remMs / WINDOW_MS));
  return { lockEpoch, remMs, state, progress };
}
