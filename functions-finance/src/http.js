'use strict';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * JSON over HTTP with a timeout and a few retries. Public endpoints only; no keys.
 * Throws after the last try so the caller can count the failure.
 */
async function request(url, { method = 'GET', body, timeoutMs = 8000, tries = 3 } = {}) {
  let last = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        signal: ctl.signal,
        body: body == null ? undefined : JSON.stringify(body),
        headers: {
          accept: 'application/json',
          'user-agent': 'sharpflow-finance-collector',
          ...(body == null ? {} : { 'content-type': 'application/json' }),
        },
      });
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status} ${String(url).split('?')[0]}`);
      last.status = res.status;
      const retryable = res.status === 429 || res.status === 408 || res.status >= 500;
      if (!retryable) break;
      await sleep((res.status === 429 ? 1500 : 300) * (attempt + 1));
    } catch (err) {
      last = err;
      await sleep(300 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last || new Error(`request failed ${String(url).split('?')[0]}`);
}

/** Run fn over items, a few at a time. Results keep the input order; a failure becomes { error }. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i], i); } catch (error) { out[i] = { error }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

module.exports = { request, mapLimit, sleep };
