import { createContext, useContext } from 'react';

/** Null unless the My Flow preview is on and the member is signed in. */
export const MyFlowCtx = createContext(null);
export const useMyFlow = () => useContext(MyFlowCtx);

const minus = (s) => String(s ?? '').replace(/-/g, '\u2212');
export const fmtOdds = (o) => (Number(o) > 0 ? `+${o}` : minus(o));
export const fmtU = (u) => `${Number(u) % 1 ? Number(u).toFixed(1) : Number(u)}u`;

/** Whether a locked-page row shows the compact Tail / Fade. */
export function quickVisible(flow, f) {
  if (!flow || !f?.id || !(f.units > 0)) return false;
  if (flow.positionFor(f.id)) return true;
  const started = Number.isFinite(f.commenceMs) && Date.now() >= f.commenceMs;
  const px = Number(f.bestOdds ?? f.odds);
  return !started && !f.graded && !f.outcome && Number.isFinite(px) && px !== 0;
}
