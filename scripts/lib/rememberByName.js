/**
 * Remember a name lookup's answer so the same name is only worked out once.
 *
 * The position scans ask "which team is this?" for every open position of
 * every wallet: about 420,000 positions a cycle, and the same few thousand
 * names over and over. Each miss walked the whole alias table, which made
 * the lookups most of the scan's run time.
 *
 * Only wrap a lookup whose answer depends on the name alone: no clock, no
 * file, no table that changes after load. The answer must be a string or
 * null, so a remembered answer cannot be altered by a caller.
 *
 * Anything that is not a string goes straight to the lookup.
 */

/** Far above the distinct names one scan sees. Past it, start again. */
export const REMEMBER_MAX = 200000;

export function rememberByName(lookup, max = REMEMBER_MAX) {
  const seen = new Map();
  return function remembered(raw) {
    if (typeof raw !== 'string') return lookup(raw);
    if (seen.has(raw)) return seen.get(raw);
    const answer = lookup(raw);
    if (seen.size >= max) seen.clear();
    seen.set(raw, answer);
    return answer;
  };
}
