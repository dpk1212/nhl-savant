/**
 * What the scan stores as the fill.
 *
 * A real buy keeps Polymarket's avgPrice, and the dollars are shares times
 * that fill. A split mints both sides at exactly 50¢, and the API keeps
 * reporting that 50¢ after the market has moved. Those rows are stored at
 * the live price, and the dollars are the shares times that live price.
 */

export const MINT_AVG = 0.5;
export const MINT_GAP = 0.15;

export function isMintFill(avgPrice, curPrice) {
  const avg = Number(avgPrice);
  const cur = Number(curPrice);
  return Number.isFinite(avg) && Math.abs(avg - MINT_AVG) < 0.0005
    && Number.isFinite(cur) && cur > 0.01 && cur < 0.99
    && Math.abs(cur - avg) >= MINT_GAP;
}

export function recordedFill(size, avgPrice, curPrice) {
  const shares = Number(size);
  const avg = Number(avgPrice);
  const cur = Number(curPrice);
  const mint = isMintFill(avg, cur);
  const px = mint ? cur : (Number.isFinite(avg) ? avg : 0);
  const safeShares = Number.isFinite(shares) ? shares : 0;
  return {
    mint,
    avgPrice: +px.toFixed(3),
    invested: Math.round(safeShares * px),
  };
}
