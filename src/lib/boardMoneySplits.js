/**
 * Wide board money for locked-card battle bars.
 *
 * Accuracy rules (2026-08-21 audit + loser feed):
 *   1. Count ONLY the pick's own market. A moneyline card is ML tickets only,
 *      a spread card is spread tickets only, a total is O/U only.
 *      Never fold another market into these bars.
 *   2. Never paint ML sampleCash as Over/Under or as a spread. TOTAL exchange
 *      uses Kalshi totalTradeFlow (O/U only). ML exchange uses away/home
 *      tradeFlow. Spread has no separate flow tape, so it does not borrow
 *      the moneyline's.
 *   3. Full = wallets + whales (deduped by wallet|side) + exchange residual
 *      (exchange minus whale $ already counted — no double-count).
 *      TOTAL whales with outcome Over/Under come from Kalshi total markets.
 *   4. Losing = tracked open positions we can confirm as non-winners:
 *        WR50 · null/unranked · CONFIRMED_BLEEDER · POSITIONS_ONLY_NEGATIVE
 *        · PICKS_ONLY_NEGATIVE (even if whitelistTier was CONFIRMED/FLAT).
 *      Never anonymous Kalshi/Poly whale prints.
 *   5. Confirmed = CONFIRMED tier AND not a loser verdict (no bleeders).
 *   6. Min ticket matches Vault battle field ($250).
 *
 * Whales + exchange still feed Full (board money), not Losing.
 *
 * Display-only — never changes AGS / staking / units.
 */

/** Match Vault battle scatter floor (SharpFlow BATTLE_MIN_INVESTED). */
export const BOARD_MONEY_MIN_INVESTED = 250;

/** Profile verdicts that mean we track this wallet as a loser. */
export const TRACKED_LOSER_VERDICTS = new Set([
  'CONFIRMED_BLEEDER',
  'POSITIONS_ONLY_NEGATIVE',
  'PICKS_ONLY_NEGATIVE',
]);

function splitOf(ours, theirs) {
  const o = Math.max(0, Number(ours) || 0);
  const t = Math.max(0, Number(theirs) || 0);
  const total = o + t;
  return {
    ours: Math.round(o),
    theirs: Math.round(t),
    total: Math.round(total),
    oursPct: total > 0 ? Math.round((o / total) * 100) : null,
  };
}

function marketKeyOf(marketType) {
  const m = String(marketType || '').toLowerCase();
  if (m === 'total' || m === 'totals') return 'TOTAL';
  if (m === 'spread' || m === 'spreads') return 'SPREAD';
  return 'ML';
}

function profileBits(wallet, sport, getWalletProfile) {
  if (!wallet || !getWalletProfile) {
    return { tier: null, verdict: null, tracked: false };
  }
  const short = String(wallet).slice(-6).toLowerCase();
  const p = getWalletProfile(short);
  if (!p) return { tier: null, verdict: null, tracked: false };
  const verdict = p.verdict || p.latest?.verdict || null;
  return {
    tier: p?.bySport?.[sport]?.whitelistTier || null,
    verdict: typeof verdict === 'string' ? verdict : null,
    tracked: true,
  };
}

/** True when we can confirm this tracked wallet is a loser for board money. */
export function isTrackedLoserRow(w) {
  if (!w) return false;
  if (TRACKED_LOSER_VERDICTS.has(w.verdict)) return true;
  if (w.whitelist === 'WR50') return true;
  if (w.whitelist === 'CONFIRMED' || w.whitelist === 'FLAT') return false;
  // null / unknown tier on a sharp_* open row = tracked scan universe
  return true;
}

export function isConfirmedWinnerRow(w) {
  return !!w && w.whitelist === 'CONFIRMED' && !TRACKED_LOSER_VERDICTS.has(w.verdict);
}

/** Clarity map: pin at most this many tracked-loser dots (display-only). */
export const MAP_TRACKED_LOSER_CAP = 3;

/**
 * Merge / cap tracked losers for the clarity map.
 *
 * Why: `boardWallets` comes from peak.v8Scoring.walletDetails. Browser
 * peak_updated often rewrites that snapshot from qualified-only (CONFIRMED+
 * FLAT) positions, so loser dots vanish until cron restores a wider stamp.
 * Battle-bar Losing already reads the raw pool — the map should too.
 *
 * Display-only. Does not change AGS / staking / walletDetails stamps.
 *
 * @param {object[]} mapRows  already-enriched map wallets (`short`, `invested`, …)
 * @param {object[]} walletRows  from buildWideBoardMoneySplits (has whitelist/verdict)
 * @returns {{ keepShorts: Set<string>, addRaw: object[] }}
 *   keepShorts = shorts that should remain on the map after loser cap
 *   addRaw     = up to N loser position stubs to enrich + append (not already kept)
 */
export function planTrackedLosersForMap(mapRows, walletRows, { limit = MAP_TRACKED_LOSER_CAP, sourceMkt = null } = {}) {
  const cap = Math.max(0, Number(limit) || 0);
  const rows = Array.isArray(mapRows) ? mapRows : [];
  const market = sourceMkt ? String(sourceMkt).toUpperCase() : null;
  const pool = (Array.isArray(walletRows) ? walletRows : [])
    .filter((r) => !market || String(r.sourceMkt || '').toUpperCase() === market)
    .filter(isTrackedLoserRow)
    .slice()
    .sort((a, b) => (b.invested || 0) - (a.invested || 0));

  // Tier 4+ form-on wallets are often WR50, so they sit in this pool.
  // They stay on the chart and must not take one of the three loser slots,
  // or the next real loser falls out of the cap and comes back as a stub.
  const trustedShorts = new Set();
  for (const w of rows) {
    if (w?.trusted !== true) continue;
    const short = String(w?.short || w?.wallet || '').slice(-6).toLowerCase();
    if (short) trustedShorts.add(short);
  }

  const loserShortRank = new Map();
  let loserRank = 0;
  for (const r of pool) {
    const short = String(r.wallet || '').slice(-6).toLowerCase();
    if (!short || loserShortRank.has(short) || trustedShorts.has(short)) continue;
    loserShortRank.set(short, { row: r, rank: loserRank });
    loserRank += 1;
  }

  const keepShorts = new Set();
  for (const w of rows) {
    const short = String(w?.short || w?.wallet || '').slice(-6).toLowerCase();
    if (!short) continue;
    if (trustedShorts.has(short)) {
      keepShorts.add(short);
      continue;
    }
    if (!loserShortRank.has(short)) {
      keepShorts.add(short); // non-loser always kept
      continue;
    }
    // Loser: keep only if inside top-`cap` by $
    if (loserShortRank.get(short).rank < cap) keepShorts.add(short);
  }

  let loserKept = [...keepShorts].filter((s) => loserShortRank.has(s)).length;
  const addRaw = [];
  for (const r of pool) {
    if (loserKept >= cap) break;
    const short = String(r.wallet || '').slice(-6).toLowerCase();
    if (!short || keepShorts.has(short) || trustedShorts.has(short)) continue;
    addRaw.push({
      wallet: short,
      side: r.marketSide || null,
      invested: r.invested || 0,
      sizeRatio: Number.isFinite(r.sizeRatio) ? r.sizeRatio : null,
    });
    keepShorts.add(short);
    loserKept += 1;
  }

  return { keepShorts, addRaw, loserPool: pool };
}

/** Normalize position side → away|home|draw (totals: over→home, under→away). */
function normSide(side) {
  const s = String(side || '').toLowerCase();
  if (s === 'over') return 'home';
  if (s === 'under') return 'away';
  if (s === 'away' || s === 'home' || s === 'draw') return s;
  return null;
}

/**
 * Open-position rows for the pick's market only.
 * ML card → ML file. SPREAD card → SPREAD file. TOTAL card → TOTAL file.
 */

function collectWalletRows({
  sport,
  gameKey,
  marketType,
  playSideNorm,
  rawMl,
  rawSpread,
  rawTotal,
  intelExcludedSet,
  getWalletProfile,
}) {
  const mkt = marketKeyOf(marketType);
  const files = [
    { mk: 'ML', data: rawMl },
    { mk: 'SPREAD', data: rawSpread },
    { mk: 'TOTAL', data: rawTotal },
  ];
  const out = [];

  for (const { mk, data } of files) {
    if (!data || !sport || !gameKey) continue;

    // This card's market only. A Packers ML bar must not count Panthers +4.5.
    if (mk !== mkt) continue;

    const positions = data[sport]?.[gameKey]?.positions;
    if (!Array.isArray(positions)) continue;

    for (const p of positions) {
      if (!p?.wallet || !p?.side) continue;
      const inv = Number(p.invested) || 0;
      if (inv < BOARD_MONEY_MIN_INVESTED) continue;
      const wLower = String(p.wallet).toLowerCase();
      if (intelExcludedSet?.has(wLower)) continue;

      const marketSide = normSide(p.side);
      if (!marketSide) continue;

      const side = marketSide === playSideNorm ? 'ours' : 'against';

      const avg = Number(p.avgSportBet) || 0;
      const sizeRatio = Number.isFinite(p.sizeRatio) && p.sizeRatio > 0
        ? p.sizeRatio
        : (avg > 0 ? inv / avg : null);
      const { tier, verdict, tracked } = profileBits(wLower, sport, getWalletProfile);

      out.push({
        wallet: wLower,
        side,
        marketSide,
        invested: inv,
        sizeRatio,
        whitelist: tier,
        verdict,
        tracked,
        whitelisted: tier === 'CONFIRMED' || tier === 'FLAT',
        sourceMkt: mk,
        kind: 'wallet',
      });
    }
  }

  // Dedupe wallet|side|sourceMkt — keep max invested
  const seen = new Map();
  for (const r of out) {
    const k = `${r.wallet}|${r.side}|${r.sourceMkt}`;
    const cur = seen.get(k);
    if (!cur || r.invested > cur.invested) seen.set(k, r);
  }
  return [...seen.values()];
}

/**
 * Match a whale/trade outcome string to ours/against for this pick.
 * Returns 'ours' | 'against' | null.
 */
function outcomeToSide(outcome, {
  playSideNorm,
  marketType,
  away,
  home,
  awayShort,
  homeShort,
}) {
  const o = String(outcome || '').trim().toLowerCase();
  if (!o) return null;
  const mkt = marketKeyOf(marketType);

  if (mkt === 'TOTAL') {
    if (o === 'over' || o.startsWith('over')) {
      return playSideNorm === 'home' ? 'ours' : 'against';
    }
    if (o === 'under' || o.startsWith('under')) {
      return playSideNorm === 'away' ? 'ours' : 'against';
    }
    return null; // ML team outcomes don't map to totals
  }

  // ML / spread — prefer exact / prefix matches over fuzzy includes
  const awayNames = [away, awayShort].filter(Boolean).map((s) => String(s).toLowerCase());
  const homeNames = [home, homeShort].filter(Boolean).map((s) => String(s).toLowerCase());
  const hit = (names) => names.some((n) => {
    if (!n) return false;
    if (o === n) return true;
    if (o.startsWith(n) || n.startsWith(o)) return true;
    // Short abbrev only if token-boundary-ish (avoid "or" in "Panthers")
    if (n.length >= 3 && (o.includes(n) || n.includes(o))) return true;
    return false;
  });
  const isAway = hit(awayNames);
  const isHome = hit(homeNames);
  if (isAway && !isHome) return playSideNorm === 'away' ? 'ours' : 'against';
  if (isHome && !isAway) return playSideNorm === 'home' ? 'ours' : 'against';
  return null;
}

/** Trade-level market tag, when the feed actually has one. Missing tag is not ML. */
function explicitWhaleMarket(t) {
  const m = String(t?.marketType || t?.market || '').toLowerCase();
  if (m === 'total' || m === 'totals') return 'TOTAL';
  if (m === 'spread' || m === 'spreads') return 'SPREAD';
  if (m === 'ml' || m === 'moneyline') return 'ML';
  // Props, halves, quarters and team totals. Named, and on no card.
  if (m === 'other' || m === 'prop') return 'OTHER';
  return null;
}

function collectWhaleRows({
  sport,
  gameKey,
  marketType,
  playSideNorm,
  polyData,
  kalshiData,
  away,
  home,
  awayShort,
  homeShort,
  intelExcludedSet,
  getWalletProfile,
}) {
  const rows = [];
  const poly = polyData?.[sport]?.[gameKey];
  const kalshi = kalshiData?.[sport]?.[gameKey];
  const mkt = marketKeyOf(marketType);
  const ctx = { playSideNorm, marketType, away, home, awayShort, homeShort };

  const pushTrade = (t, source) => {
    // Whale prints are an ML/total mix unless the trade names its market.
    // A spread card must not inherit moneyline whale dollars.
    const tag = explicitWhaleMarket(t);
    if (tag && tag !== mkt) return;
    if (!tag && mkt === 'SPREAD') return;
    const amt = Number(t?.amount) || 0;
    if (amt < BOARD_MONEY_MIN_INVESTED) return;
    const side = outcomeToSide(t.outcome, ctx);
    if (!side) return;
    const wLower = t.wallet ? String(t.wallet).toLowerCase() : null;
    if (wLower && intelExcludedSet?.has(wLower)) return;
    const bits = wLower ? profileBits(wLower, sport, getWalletProfile) : { tier: null, verdict: null, tracked: false };
    const tier = bits.tier;
    rows.push({
      wallet: wLower || `whale:${source}:${t.outcome}:${amt}`,
      side,
      invested: amt,
      sizeRatio: null,
      whitelist: tier,
      verdict: bits.verdict,
      tracked: bits.tracked,
      whitelisted: tier === 'CONFIRMED' || tier === 'FLAT',
      sourceMkt: 'WHALE',
      kind: 'whale',
      exchangeSource: source,
      anonymous: !wLower,
    });
  };

  for (const t of (poly?.whales?.topTrades || [])) pushTrade(t, 'poly');
  for (const t of (kalshi?.whales?.topTrades || [])) pushTrade(t, 'kalshi');
  return rows;
}

/**
 * Drop whale rows whose wallet|side already appears in open-position wallets
 * (same dollar would otherwise hit Full twice).
 */
function whalesNotInWallets(whaleRows, walletRows) {
  const walletKeys = new Set(walletRows.map((w) => `${w.wallet}|${w.side}`));
  return whaleRows.filter((w) => {
    if (w.anonymous) return true;
    return !walletKeys.has(`${w.wallet}|${w.side}`);
  });
}

/** Moneyline trade-flow sample cash → ours/against. Not used for TOTAL or SPREAD. */
export function exchangeFlowSplit({
  sport,
  gameKey,
  playSideNorm,
  polyData,
  kalshiData,
}) {
  if (!sport || !gameKey || playSideNorm === 'draw') return splitOf(0, 0);
  const poly = polyData?.[sport]?.[gameKey] || null;
  const kalshi = kalshiData?.[sport]?.[gameKey] || null;
  const polyCash = Number(poly?.sampleCash) || 0;
  const kCash = Number(kalshi?.tradeFlow?.sampleCash) || 0;
  const totalCash = polyCash + kCash;
  if (totalCash <= 0) return splitOf(0, 0);

  const polyAway = Number(poly?.awayMoneyPct);
  const polyHome = Number(poly?.homeMoneyPct);
  const kAway = Number(kalshi?.tradeFlow?.awayMoneyPct);
  const kHome = Number(kalshi?.tradeFlow?.homeMoneyPct);

  const awayAmt = (Number.isFinite(polyAway) ? polyAway / 100 * polyCash : 0)
    + (Number.isFinite(kAway) ? kAway / 100 * kCash : 0);
  const homeAmt = (Number.isFinite(polyHome) ? polyHome / 100 * polyCash : 0)
    + (Number.isFinite(kHome) ? kHome / 100 * kCash : 0);
  const known = awayAmt + homeAmt;
  if (known <= 0) return splitOf(0, 0);

  if (playSideNorm === 'away') return splitOf(awayAmt, homeAmt);
  if (playSideNorm === 'home') return splitOf(homeAmt, awayAmt);
  return splitOf(0, 0);
}

/**
 * TOTAL-only exchange flow from Kalshi O/U trades (totalTradeFlow).
 * playSideNorm: home = Over, away = Under (same as normSide).
 * Never reads ML tradeFlow / awayMoneyPct — that was the totals bleed.
 */
export function totalExchangeFlowSplit({
  sport,
  gameKey,
  playSideNorm,
  kalshiData,
}) {
  if (!sport || !gameKey || playSideNorm === 'draw') return splitOf(0, 0);
  const kalshi = kalshiData?.[sport]?.[gameKey] || null;
  const tf = kalshi?.totalTradeFlow || null;
  if (!tf) return splitOf(0, 0);
  const cash = Number(tf.sampleCash) || 0;
  if (cash <= 0) return splitOf(0, 0);
  const overPct = Number(tf.overMoneyPct);
  const underPct = Number(tf.underMoneyPct);
  const overAmt = Number.isFinite(overPct) ? overPct / 100 * cash : 0;
  const underAmt = Number.isFinite(underPct) ? underPct / 100 * cash : 0;
  if (overAmt + underAmt <= 0) return splitOf(0, 0);
  // home ↔ over, away ↔ under
  if (playSideNorm === 'home') return splitOf(overAmt, underAmt);
  if (playSideNorm === 'away') return splitOf(underAmt, overAmt);
  return splitOf(0, 0);
}

/**
 * Residual exchange = sample flow minus whale $ already counted on that side.
 * Avoids Full = wallets + whales + full sampleCash (triple-count).
 */
function exchangeResidual(exchange, whaleAll) {
  return splitOf(
    Math.max(0, (exchange?.ours || 0) - (whaleAll?.ours || 0)),
    Math.max(0, (exchange?.theirs || 0) - (whaleAll?.theirs || 0)),
  );
}

export function buildWideBoardMoneySplits({
  sport,
  gameKey,
  marketType,
  playSideNorm,
  rawMl = null,
  rawSpread = null,
  rawTotal = null,
  getWalletProfile = null,
  intelExcludedSet = null,
  polyData = null,
  kalshiData = null,
  away = null,
  home = null,
  awayShort = null,
  homeShort = null,
  includeExchange = true,
  hcRatio = 1.5,
} = {}) {
  const empty = {
    full: splitOf(0, 0),
    losers: splitOf(0, 0),
    confirmed: splitOf(0, 0),
    hcOurs: 0,
    hcPct: null,
    nonHcOurs: 0,
    walletRows: [],
    exchange: splitOf(0, 0),
    whales: splitOf(0, 0),
    sources: { wallets: 0, whales: 0, exchange: 0 },
  };
  if (!sport || !gameKey || !playSideNorm) return empty;

  const walletRows = collectWalletRows({
    sport, gameKey, marketType, playSideNorm,
    rawMl, rawSpread, rawTotal, intelExcludedSet, getWalletProfile,
  });

  const whaleRowsRaw = collectWhaleRows({
    sport, gameKey, marketType, playSideNorm,
    polyData, kalshiData, away, home, awayShort, homeShort,
    intelExcludedSet, getWalletProfile,
  });
  const whaleRows = whalesNotInWallets(whaleRowsRaw, walletRows);

  const sumSide = (rows, side, pred = () => true) => rows
    .filter((w) => w.side === side && pred(w))
    .reduce((s, w) => s + w.invested, 0);

  const isLoser = (w) => isTrackedLoserRow(w);
  const isConfirmed = (w) => isConfirmedWinnerRow(w);
  const isHc = (w) => isConfirmed(w)
    && Number.isFinite(w.sizeRatio)
    && w.sizeRatio >= hcRatio;

  const walletFull = splitOf(sumSide(walletRows, 'ours'), sumSide(walletRows, 'against'));
  const whalesAll = splitOf(sumSide(whaleRowsRaw, 'ours'), sumSide(whaleRowsRaw, 'against'));
  const whales = splitOf(sumSide(whaleRows, 'ours'), sumSide(whaleRows, 'against'));

  // Losing = confirmed tracked losers' open $ only (no whales/flow).
  const losers = splitOf(
    sumSide(walletRows, 'ours', isLoser),
    sumSide(walletRows, 'against', isLoser),
  );

  const confirmed = splitOf(
    sumSide(walletRows, 'ours', isConfirmed),
    sumSide(walletRows, 'against', isConfirmed),
  );
  const hcOurs = walletRows
    .filter((w) => w.side === 'ours' && isHc(w))
    .reduce((s, w) => s + w.invested, 0);
  const hcPct = confirmed.ours > 0 ? Math.round((hcOurs / confirmed.ours) * 100) : null;

  // TOTAL: Kalshi O/U totalTradeFlow only — never ML away/home sampleCash.
  // ML: poly + kalshi moneyline tradeFlow.
  // SPREAD: no flow tape of its own, so do not borrow the moneyline's.
  let exchangeRaw = splitOf(0, 0);
  let exchange = splitOf(0, 0);
  if (includeExchange) {
    const mkt = marketKeyOf(marketType);
    if (mkt === 'TOTAL') {
      exchangeRaw = totalExchangeFlowSplit({
        sport, gameKey, playSideNorm, kalshiData,
      });
      exchange = exchangeResidual(exchangeRaw, whalesAll);
    } else if (mkt === 'ML') {
      exchangeRaw = exchangeFlowSplit({ sport, gameKey, playSideNorm, polyData, kalshiData });
      exchange = exchangeResidual(exchangeRaw, whalesAll);
    }
  }

  const full = splitOf(
    walletFull.ours + whales.ours + exchange.ours,
    walletFull.theirs + whales.theirs + exchange.theirs,
  );

  return {
    full,
    losers,
    confirmed,
    hcOurs: Math.round(hcOurs),
    hcPct,
    nonHcOurs: Math.max(0, Math.round(confirmed.ours - hcOurs)),
    walletRows,
    exchange,
    exchangeRaw,
    whales,
    sources: {
      wallets: walletFull.total,
      whales: whales.total,
      exchange: exchange.total,
    },
  };
}
