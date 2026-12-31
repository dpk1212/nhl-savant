/**
 * Live exchange prices for the Signals page, read by the browser straight
 * from Polymarket's public price service. One small request covers every
 * game on screen, moneyline, spread and total.
 *
 * It is separate from everything else on the site: no scan, no database
 * read, nothing a play is sized or locked on. If the exchange cannot be
 * reached the page keeps the prices it was published with.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

export const POLY_MIDPOINTS_URL = 'https://clob.polymarket.com/midpoints';
export const LIVE_EVERY_MS = 15000;
/** After this long without an answer the prices are no longer called live. */
export const LIVE_STALE_MS = 60000;
const CHUNK = 200;

/** Midpoint price for each token, as a number from 0 to 1. */
export async function fetchPolyMids(tokenIds, { fetchImpl = fetch, signal } = {}) {
  const ids = [...new Set((tokenIds || []).map(String).filter(Boolean))];
  const out = {};
  for (let i = 0; i < ids.length; i += CHUNK) {
    const res = await fetchImpl(POLY_MIDPOINTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ids.slice(i, i + CHUNK).map((token_id) => ({ token_id }))),
      signal,
    });
    if (!res.ok) throw new Error(`exchange prices ${res.status}`);
    const data = await res.json();
    for (const [id, mid] of Object.entries(data || {})) {
      const v = Number(mid);
      if (Number.isFinite(v) && v > 0 && v < 1) out[id] = v;
    }
  }
  return out;
}

/**
 * Polls while the tab is visible. Returns the latest prices and when they
 * arrived. Prices are dropped once the exchange has been silent for a
 * minute, so an old price is never shown as a live one.
 */
export function useLiveExchange(tokenIds, { enabled = true, everyMs = LIVE_EVERY_MS } = {}) {
  const key = useMemo(() => [...new Set((tokenIds || []).map(String))].sort().join(','), [tokenIds]);
  const [state, setState] = useState({ prices: null, at: null });
  const busy = useRef(false);
  const last = useRef(0);

  useEffect(() => {
    if (!enabled || !key || typeof fetch !== 'function') return undefined;
    const ids = key.split(',');
    let dead = false;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const pull = async () => {
      if (busy.current || document.visibilityState !== 'visible') return;
      busy.current = true;
      try {
        const prices = await fetchPolyMids(ids, { signal: ctl?.signal });
        if (!dead && Object.keys(prices).length > 0) {
          last.current = Date.now();
          setState((cur) => ({ prices: { ...(cur.prices || {}), ...prices }, at: last.current }));
        }
      } catch {
        if (!dead && last.current && Date.now() - last.current > LIVE_STALE_MS) {
          last.current = 0;
          setState({ prices: null, at: null });
        }
      } finally {
        busy.current = false;
      }
    };
    pull();
    const id = setInterval(pull, everyMs);
    const onVisible = () => { if (document.visibilityState === 'visible') pull(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      dead = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      ctl?.abort();
    };
  }, [enabled, key, everyMs]);

  return enabled ? state : { prices: null, at: null };
}

/** Seconds since `at`, ticking once a second. Null when there is no time. */
export function useAge(at) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!at) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [at]);
  return at ? Math.max(0, Math.round((now - at) / 1000)) : null;
}
