/**
 * Liquidity for one game on the Signals page.
 *
 * Filled is the money already matched on the market. Open orders are bets
 * waiting to be matched, counted as the dollars behind each side. Both are
 * read by the browser from Polymarket's public services for the one game
 * that is open. The history of open orders comes from the order-book job,
 * which writes one point every cycle, and the page adds a point every 15
 * seconds while the card is open.
 *
 * Nothing here is read by a scan, a play, or a stake.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { polyResting } from './orderBookLiquidity.js';

export const POLY_BOOKS_URL = 'https://clob.polymarket.com/books';
export const POLY_MARKETS_URL = 'https://gamma-api.polymarket.com/markets';
export const DEPTH_EVERY_MS = 15000;
export const FILLED_EVERY_MS = 60000;
export const HISTORY_EVERY_MS = 5 * 60 * 1000;
export const DEPTH_STALE_MS = 60000;
const SAMPLES_KEEP = 480;
const SERIES_KEEP = 240;

/** Open-order money for each token: { own, other, ownNear, otherNear, mid }. */
export async function fetchPolyBooks(tokenIds, { fetchImpl = fetch, signal } = {}) {
  const ids = [...new Set((tokenIds || []).map(String).filter(Boolean))];
  if (ids.length === 0) return {};
  const res = await fetchImpl(POLY_BOOKS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ids.map((token_id) => ({ token_id }))),
    signal,
  });
  if (!res.ok) throw new Error(`exchange books ${res.status}`);
  const out = {};
  for (const book of (await res.json()) || []) {
    const rest = polyResting(book);
    if (book?.asset_id && rest) out[String(book.asset_id)] = rest;
  }
  return out;
}

/** Money matched on each token's market: { filled, day }. */
export async function fetchPolyFilled(tokenIds, { fetchImpl = fetch, signal } = {}) {
  const ids = [...new Set((tokenIds || []).map(String).filter(Boolean))];
  if (ids.length === 0) return {};
  const qs = ids.map((id) => `clob_token_ids=${encodeURIComponent(id)}`).join('&');
  const res = await fetchImpl(`${POLY_MARKETS_URL}?${qs}`, { signal });
  if (!res.ok) throw new Error(`exchange markets ${res.status}`);
  const out = {};
  for (const m of (await res.json()) || []) {
    const filled = Number(m?.volumeNum ?? m?.volume);
    if (!Number.isFinite(filled)) continue;
    const day = Number(m?.volume24hr);
    let tokens = m?.clobTokenIds;
    if (typeof tokens === 'string') {
      try { tokens = JSON.parse(tokens); } catch { tokens = []; }
    }
    for (const t of Array.isArray(tokens) ? tokens : []) {
      out[String(t)] = { filled, day: Number.isFinite(day) ? day : null };
    }
  }
  return out;
}

/* Points seen while the page has been open, by token: [ms, own, other]. */
const samples = new Map();

export function recordSample(token, rest, at = Date.now()) {
  if (!token || !rest) return;
  const list = samples.get(token) || [];
  list.push([at, rest.own, rest.other]);
  if (list.length > SAMPLES_KEEP) list.splice(0, list.length - SAMPLES_KEEP);
  samples.set(token, list);
}

export function sessionSamples(token) {
  return samples.get(token) || [];
}

/**
 * The recorded points for one market, as [ms, first side, second side] in
 * the order the card shows its sides. Null when nothing was recorded, or
 * the exchange has since moved to a different number.
 */
export function recordedTape(doc, row, read) {
  const bk = read?.book;
  const g = doc?.games?.[`${row?.sport}|${row?.game?.key}`];
  if (!bk || !g) return null;
  const firstIsA = bk.first === read.sides[0]?.key;
  if (read.market === 'ml') {
    const pts = g.ml?.poly;
    return Array.isArray(pts) && pts.length ? pts.map((p) => [p[0] * 1000, p[1], p[2]]) : null;
  }
  const rec = g[read.market];
  if (!rec || !Array.isArray(rec.poly) || rec.poly.length === 0 || Number(rec.line) !== Number(bk.rawLine)) return null;
  return rec.poly.map((p) => (firstIsA ? [p[0] * 1000, p[1], p[2]] : [p[0] * 1000, p[2], p[1]]));
}

/** Kalshi's last recorded open-order money on the moneyline, away then home. */
export function recordedKalshi(doc, row, read) {
  if (read?.market !== 'ml') return null;
  const pts = doc?.games?.[`${row?.sport}|${row?.game?.key}`]?.ml?.kalshi;
  const last = Array.isArray(pts) && pts.length ? pts[pts.length - 1] : null;
  return last ? { at: last[0] * 1000, a: last[1], b: last[2] } : null;
}

/**
 * Everything the card shows for one market's liquidity.
 * `rest` is the live book, `filled` the live matched money, `recorded` the
 * points from the order-book job, `seen` the points from this visit.
 */
export function depthRead({ read, rest = null, filled = null, recorded = null, seen = null, kalshi = null }) {
  const bk = read?.book;
  const a = read?.sides?.[0];
  const b = read?.sides?.[read.sides.length - 1];
  if (!bk || !a || !b || a.key === b.key) return null;
  const firstIsA = bk.first === a.key;
  const order = (own, other) => (firstIsA ? [own, other] : [other, own]);

  const pts = [];
  for (const p of recorded || []) pts.push({ t: p[0], a: p[1], b: p[2] });
  const cut = pts.length ? pts[pts.length - 1].t : 0;
  const recordedN = pts.length;
  for (const s of seen || []) {
    if (s[0] <= cut) continue;
    const [x, y] = order(s[1], s[2]);
    pts.push({ t: s[0], a: x, b: y });
  }
  const live = pts.length > recordedN ? pts.slice(recordedN) : [];
  const thin = live.length > SERIES_KEEP
    ? live.filter((_, i) => i % Math.ceil(live.length / SERIES_KEEP) === 0 || i === live.length - 1)
    : live;
  const series = [...pts.slice(0, recordedN), ...thin];

  let now = null;
  if (rest) {
    const [oa, ob] = order(rest.own, rest.other);
    const [na, nb] = order(rest.ownNear, rest.otherNear);
    now = { a: oa, b: ob, nearA: na, nearB: nb, at: null };
  } else if (recordedN > 0) {
    const last = pts[recordedN - 1];
    now = { a: last.a, b: last.b, nearA: null, nearB: null, at: last.t };
  }
  if (!now && !filled) return null;

  const side = (s, open, near) => ({ key: s.key, name: read.market === 'total' ? s.label : s.name, open, near });
  const total = now ? now.a + now.b : null;
  return {
    live: !!rest,
    asOf: now?.at ?? null,
    sides: now ? [side(a, now.a, now.nearA), side(b, now.b, now.nearB)] : [],
    total,
    near: now && now.nearA != null ? now.nearA + now.nearB : null,
    filled: filled?.filled ?? null,
    day: filled?.day ?? null,
    series,
    from: series.length > 1 ? series[0].t : null,
    recorded: recordedN > 1,
    kalshi: kalshi && (kalshi.a > 0 || kalshi.b > 0) ? kalshi : null,
    leanIsB: read.lean === b.key,
  };
}

/**
 * Polls the open card's books every 15 seconds and its matched money once
 * a minute, while the tab is visible. Drops the book after a minute of
 * silence so an old number is never shown as live.
 */
export function useDepth(tokenIds, { enabled = true } = {}) {
  const key = useMemo(() => [...new Set((tokenIds || []).map(String))].sort().join(','), [tokenIds]);
  const [state, setState] = useState({ rest: null, filled: null, at: null });
  const busy = useRef(false);
  const last = useRef(0);
  const filledAt = useRef(0);

  useEffect(() => {
    if (!enabled || !key || typeof fetch !== 'function') return undefined;
    const ids = key.split(',');
    let dead = false;
    filledAt.current = 0;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const pull = async () => {
      if (busy.current || document.visibilityState !== 'visible') return;
      busy.current = true;
      try {
        const rest = await fetchPolyBooks(ids, { signal: ctl?.signal });
        if (!dead && Object.keys(rest).length > 0) {
          const at = Date.now();
          last.current = at;
          for (const [token, r] of Object.entries(rest)) recordSample(token, r, at);
          setState((cur) => ({ ...cur, rest: { ...(cur.rest || {}), ...rest }, at }));
        }
      } catch {
        if (!dead && last.current && Date.now() - last.current > DEPTH_STALE_MS) {
          last.current = 0;
          setState((cur) => ({ ...cur, rest: null, at: null }));
        }
      }
      try {
        if (!dead && Date.now() - filledAt.current >= FILLED_EVERY_MS) {
          const filled = await fetchPolyFilled(ids, { signal: ctl?.signal });
          if (!dead && Object.keys(filled).length > 0) {
            filledAt.current = Date.now();
            setState((cur) => ({ ...cur, filled: { ...(cur.filled || {}), ...filled } }));
          }
        }
      } catch { /* the matched total stays as it was */ }
      busy.current = false;
    };
    pull();
    const id = setInterval(pull, DEPTH_EVERY_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') pull(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      dead = true;
      busy.current = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      ctl?.abort();
    };
  }, [enabled, key]);

  return enabled ? state : { rest: null, filled: null, at: null };
}

let historyDoc = null;
let historyAt = 0;
let historyBusy = null;

function loadHistory() {
  if (historyDoc && Date.now() - historyAt < HISTORY_EVERY_MS) return Promise.resolve(historyDoc);
  if (historyBusy) return historyBusy;
  historyBusy = fetch(`/orderbook_liquidity.json?t=${Math.floor(Date.now() / HISTORY_EVERY_MS)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((doc) => {
      if (doc?.open) {
        historyDoc = { updatedAt: doc.updatedAt || null, games: doc.open.games || {} };
        historyAt = Date.now();
      }
      return historyDoc;
    })
    .catch(() => historyDoc)
    .finally(() => { historyBusy = null; });
  return historyBusy;
}

/** The recorded open-order points, reloaded every five minutes. */
export function useOpenHistory(enabled = true) {
  const [doc, setDoc] = useState(historyDoc);
  useEffect(() => {
    if (!enabled || typeof fetch !== 'function') return undefined;
    let dead = false;
    const pull = () => loadHistory().then((d) => { if (!dead && d) setDoc(d); });
    pull();
    const id = setInterval(pull, HISTORY_EVERY_MS);
    return () => { dead = true; clearInterval(id); };
  }, [enabled]);
  return doc;
}
