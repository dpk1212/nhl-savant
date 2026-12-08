/**
 * Strength shown on the locked card. It follows the stake and nothing else,
 * so the bars can never disagree with the units. Display only: nothing here
 * sizes a bet.
 */
export const STAKE_LEVELS = [
  { level: 1, name: 'Solid', max: 1 },
  { level: 2, name: 'Strong', max: 2.5 },
  { level: 3, name: 'Very strong', max: 3.5 },
  { level: 4, name: 'Max', max: Infinity },
];

export function stakeLevel(units) {
  const u = Number(units);
  if (!Number.isFinite(u) || u <= 0) return null;
  return STAKE_LEVELS.find((l) => u <= l.max);
}
