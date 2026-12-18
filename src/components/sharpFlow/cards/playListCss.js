import { useEffect } from 'react';
import { FACE } from './faceTokens.js';

/** Styles for the plays list. One sheet, injected once, brand colours only. */
const PLAY_LIST_CSS = `
.sfp { color: ${FACE.text}; font-feature-settings: 'tnum'; -webkit-font-smoothing: antialiased; }
.sfp *, .sfp *::before, .sfp *::after { box-sizing: border-box; }
.sfp-head { padding: 4px 6px 0; }
.sfp-title { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.1; color: ${FACE.text}; }
.sfp-sum { margin: 5px 0 0; font-size: 13px; line-height: 1.35; color: ${FACE.sec}; }
.sfp-sum b { font-weight: 700; color: ${FACE.text}; }
.sfp-chips { display: flex; align-items: center; gap: 6px; padding: 14px 0 2px; }
.sfp .sfp-chip { display: grid; place-items: center; height: 32px; min-height: 32px; padding: 0 13px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.12); background: transparent; font: inherit; font-size: 13px; font-weight: 600; color: ${FACE.sec}; cursor: pointer; white-space: nowrap; transition: border-color 140ms ease, color 140ms ease; }
.sfp .sfp-chip:hover { border-color: rgba(255,255,255,0.28); color: ${FACE.text}; }
.sfp .sfp-chip.on { background: ${FACE.text}; color: ${FACE.navy}; border-color: ${FACE.text}; font-weight: 700; }
.sfp-chip:focus-visible, .sfp-row:focus-visible, .sfp-more:focus-visible { outline: 2px solid ${FACE.gold}; outline-offset: 2px; }
.sfp-hint { margin: 3px 0 0; font-size: 12px; line-height: 1.35; color: ${FACE.mut}; }

.sfp-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; }
.sfp-cols.wide { grid-template-columns: minmax(0, 1fr) minmax(0, 580px); }
.sfp-pane { position: sticky; top: var(--sfp-top, 12px); max-height: calc(100vh - var(--sfp-top, 12px) - 12px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; padding-bottom: 4px; }
.sfp-pane::-webkit-scrollbar { display: none; }

.sfp-grp { display: flex; align-items: center; gap: 8px; padding: 16px 6px 8px; }
.sfp-grp .lab { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.text}; white-space: nowrap; }
.sfp-grp .n { margin-left: auto; font-size: 12px; color: ${FACE.mut}; white-space: nowrap; }
.sfp-pips { display: inline-flex; gap: 3px; flex: none; }
.sfp-pips i { width: 14px; height: 5px; border-radius: 3px; background: rgba(255,255,255,0.16); }
.sfp-pips i.on { background: ${FACE.gold}; }

.sfp-row { position: relative; display: block; width: 100%; padding: 12px 13px; margin: 0 0 8px; border-radius: 16px; background: linear-gradient(180deg, #151B30, #0F1425); border: 1px solid rgba(255,255,255,0.09); color: inherit; text-align: left; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
.sfp-row:hover { border-color: rgba(255,255,255,0.22); }
.sfp-row.on { border-color: rgba(245,184,46,0.62); background: linear-gradient(180deg, #1A2038, #121830); box-shadow: inset 3px 0 0 ${FACE.gold}; }
.sfp-row .a { display: flex; align-items: center; gap: 11px; }
.sfp-row .tl { width: 38px; height: 38px; flex: none; border-radius: 10px; display: grid; place-items: center; background: #1C233B; border: 1px solid rgba(255,255,255,0.1); font-size: 11px; font-weight: 800; letter-spacing: 0.06em; color: ${FACE.gold}; }
.sfp-row .m { flex: 1; min-width: 0; }
.sfp-row .m b { display: block; font-size: 16px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfp-row .m span { display: block; margin-top: 1px; font-size: 12px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfp-row .m b.pk { display: flex; }
.sfp-row .m b.pk > em { font-style: normal; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sfp-row .m b.pk > i { font-style: normal; flex: none; white-space: pre; }
.sfp-row .m span.gm { display: flex; }
.sfp-row .m span.gm > i, .sfp-row .m span.gm > em { font-style: normal; white-space: nowrap; }
.sfp-row .m span.gm > i { flex: none; }
.sfp-row .m span.gm > em { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
/* The picked school gives way first; the other keeps every letter until the picked one is down to its stub. */
.sfp-row .m span.gm > em.pk { flex-shrink: 100000; min-width: 3.4em; }
.sfp-row .u { flex: none; text-align: right; }
.sfp-row .u b { display: block; font-size: 18px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; color: ${FACE.gold}; }
.sfp-row .u b.done { color: ${FACE.text}; }
.sfp-row .u .sfp-pips { margin-top: 6px; }
.sfp-row .u .sfp-pips i { width: 10px; height: 4px; }
.sfp-row .u em { font-style: normal; font-size: 12px; font-weight: 600; color: ${FACE.mut}; white-space: nowrap; }
.sfp-row .b { display: flex; align-items: center; gap: 10px; margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(180,186,212,0.14); font-size: 12px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; }
.sfp-row .px { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 800; color: ${FACE.text}; }
.sfp-row .px .lg { width: 16px; height: 16px; border-radius: 4px; overflow: hidden; display: grid; place-items: center; flex: none; }
.sfp-row .fm { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sfp-row .fm b { font-weight: 700; color: ${FACE.green}; }
.sfp-row .fm b.neg { color: ${FACE.coral}; }
.sfp-row .lk { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; flex: none; }
.sfp-row .lk.soon { color: ${FACE.gold}; font-weight: 700; }
.sfp-row .lk.locked, .sfp-row .lk.won { color: ${FACE.green}; font-weight: 700; }
.sfp-row .lk.lost { color: ${FACE.coral}; font-weight: 700; }
.sfp-row .lk .dot { width: 6px; height: 6px; border-radius: 50%; background: ${FACE.green}; box-shadow: 0 0 8px rgba(47,213,126,0.75); }
.sfp-row.quiet { padding: 10px 13px; background: rgba(21,27,48,0.55); }
.sfp-row.quiet .tl { width: 32px; height: 32px; border-radius: 9px; }
.sfp-row.quiet .m b { font-size: 14px; font-weight: 700; color: ${FACE.other}; }

.sfp-more { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 44px; padding: 0 14px; margin: 0 0 8px; border-radius: 14px; border: 1px dashed rgba(255,255,255,0.16); background: transparent; font: inherit; font-size: 13px; font-weight: 600; color: ${FACE.sec}; cursor: pointer; text-align: left; transition: border-color 140ms ease, color 140ms ease; }
.sfp-more:hover { border-color: rgba(255,255,255,0.32); color: ${FACE.text}; }
.sfp-more.gap { margin-top: 12px; }
.sfp-open { margin: 0 0 12px; }
.sfp-open .sfp-more { height: 36px; border-style: solid; border-color: rgba(245,184,46,0.4); color: ${FACE.gold}; margin-bottom: 8px; }
.sfp-empty { padding: 22px 6px; font-size: 13px; color: ${FACE.mut}; }
@media (prefers-reduced-motion: reduce) { .sfp-chip, .sfp-row, .sfp-more { transition: none; } }
`;

export function usePlayListStyles() {
  useEffect(() => {
    if (document.getElementById('sf-page-styles')) return;
    const el = document.createElement('style');
    el.id = 'sf-page-styles';
    el.textContent = PLAY_LIST_CSS;
    document.head.appendChild(el);
  }, []);
}
