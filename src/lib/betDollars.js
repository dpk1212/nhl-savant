/**
 * When the locked card shows a sharp's bet in dollars. A small bet says
 * nothing, so the card shows the share of sharp money instead. Dollars
 * appear at $500, or when the sharp bets 1.5 times its usual size or more
 * (a press). The same rule runs on both sides. Display only.
 */
export const BET_USD_LINE = 500;
export const PRESS_RATIO = 1.5;

export function isPress(w) {
  const r = Number(w?.sizeRatio);
  return Number.isFinite(r) && r >= PRESS_RATIO;
}

export function showBetDollars(w) {
  return (Number(w?.invested) || 0) >= BET_USD_LINE || isPress(w);
}
