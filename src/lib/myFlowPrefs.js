/** A member's My Flow settings, and when a saved position needs a new server stamp. Pure. */

export const DEFAULT_PREFS = {
  display: 'units',
  unitDollars: null,
  alerts: { locks: true, results: true, weekly: true },
  hidden: false,
  seenAt: null,
  seenAch: null,
  seenWeek: null,
  inboxSeenAt: null,
  feed: [],
};

export function readPrefs(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const dollars = Number(p.unitDollars);
  return {
    display: p.display === 'dollars' ? 'dollars' : 'units',
    unitDollars: Number.isFinite(dollars) && dollars > 0 ? Math.round(dollars) : null,
    alerts: { ...DEFAULT_PREFS.alerts, ...(p.alerts || {}) },
    hidden: p.hidden === true,
    seenAt: Number.isFinite(p.seenAt) ? p.seenAt : null,
    seenAch: p.seenAch && typeof p.seenAch === 'object' ? p.seenAch : null,
    seenWeek: typeof p.seenWeek === 'string' ? p.seenWeek : null,
    inboxSeenAt: Number.isFinite(p.inboxSeenAt) ? p.inboxSeenAt : null,
    feed: Array.isArray(p.feed) ? p.feed.filter((f) => f && typeof f.id === 'string' && Number.isFinite(f.at)).slice(-30) : [],
  };
}

/** The fields that set what a position is; changing one re-stamps it. */
export const CORE_FIELDS = ['stance', 'units', 'odds', 'selection', 'playKey', 'docId', 'sideKey', 'commenceMs', 'marketType'];

/** Whether saving `next` over `prev` changes what the position is. */
export function needsStamp(next, prev) {
  if (!prev) return true;
  return CORE_FIELDS.some((k) => JSON.stringify(next?.[k] ?? null) !== JSON.stringify(prev?.[k] ?? null));
}
