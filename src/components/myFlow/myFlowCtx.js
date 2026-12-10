import { createContext, useContext } from 'react';

/** Null unless the My Flow preview is on and the member is signed in. */
export const MyFlowCtx = createContext(null);
export const useMyFlow = () => useContext(MyFlowCtx);

const minus = (s) => String(s ?? '').replace(/-/g, '\u2212');
export const fmtOdds = (o) => (Number(o) > 0 ? `+${o}` : minus(o));
export const fmtU = (u) => `${Number(u) % 1 ? Number(u).toFixed(1) : Number(u)}u`;
