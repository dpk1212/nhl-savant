import { useEffect } from 'react';
import { FACE } from '../sharpFlow/cards/faceTokens.js';

/** Fade's colour. Never red: red already means a loss on the site. */
export const FADE = '#8EA7FF';

const CSS = `
.sfm { color: ${FACE.text}; font-feature-settings: 'tnum'; -webkit-font-smoothing: antialiased; }
.sfm *, .sfm *::before, .sfm *::after { box-sizing: border-box; }
.sfm-btn { font: inherit; cursor: pointer; }
.sfm-btn:focus-visible { outline: 2px solid ${FACE.gold}; outline-offset: 2px; }

.sfm-tf { display: flex; align-items: center; gap: 6px; margin-top: 9px; padding-top: 9px; border-top: 1px solid rgba(180,186,212,0.14); }
.sfm-tf .lab { font-size: 12px; color: ${FACE.mut}; margin-right: auto; }
.sfm-tf .go { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 12px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.14); background: transparent; color: ${FACE.sec}; font-size: 13px; font-weight: 700; }
.sfm-tf .go:hover { color: ${FACE.text}; border-color: rgba(255,255,255,0.3); }
.sfm-tf .go.t { color: ${FACE.gold}; border-color: rgba(245,184,46,0.45); }
.sfm-tf .go.f { color: ${FADE}; border-color: rgba(142,167,255,0.45); }
.sfm-tf .go:disabled { opacity: 0.35; cursor: default; }
.sfm-chip { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 7px; font-size: 11px; font-weight: 800; letter-spacing: 0.06em; border: 0; }
.sfm-chip.t { color: ${FACE.gold}; background: rgba(245,184,46,0.14); }
.sfm-chip.f { color: ${FADE}; background: rgba(142,167,255,0.14); }
.sfm-bar { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; padding: 10px 12px; border-radius: 14px; background: rgba(21,27,48,0.7); border: 1px solid rgba(255,255,255,0.09); }
.sfm-bar .lab { font-size: 13px; color: ${FACE.sec}; margin-right: auto; }
.sfm-bar .go { height: 36px; padding: 0 16px; border-radius: 18px; font-size: 14px; }

.sfm-scrim { position: fixed; inset: 0; z-index: 9998; background: rgba(3,5,18,0.62); }
.sfm-sheet { position: fixed; z-index: 9999; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 480px; background: #0F1438; border: 1px solid #2C346B; border-bottom: 0; border-radius: 22px 22px 0 0; padding: 10px 18px calc(22px + env(safe-area-inset-bottom)); color: ${FACE.text}; }
@media (min-width: 720px) { .sfm-sheet { bottom: 50%; transform: translateY(50%); border-radius: 22px; border-bottom: 1px solid #2C346B; } }
.sfm-grab { width: 40px; height: 4px; border-radius: 2px; background: #39417A; margin: 0 auto 12px; }
.sfm-seg { display: flex; gap: 8px; }
.sfm-seg button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 7px; height: 46px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.12); background: transparent; color: ${FACE.sec}; font-size: 15px; font-weight: 800; }
.sfm-seg button.on.t { background: ${FACE.gold}; border-color: ${FACE.gold}; color: ${FACE.navy}; }
.sfm-seg button.on.f { background: ${FADE}; border-color: ${FADE}; color: ${FACE.navy}; }
.sfm-seg button:disabled { opacity: 0.35; cursor: default; }
.sfm-meta { font-size: 12px; color: ${FACE.mut}; }
.sfm-pick { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; margin-top: 2px; line-height: 1.15; }
.sfm-px { display: flex; align-items: baseline; justify-content: space-between; margin-top: 6px; font-size: 13px; color: ${FACE.sec}; }
.sfm-px b { font-size: 17px; color: ${FACE.text}; }
.sfm-win { color: ${FACE.green}; font-weight: 700; }
.sfm-step { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding: 8px 10px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1); }
.sfm-step button { width: 40px; height: 40px; border-radius: 10px; border: 0; background: #161C47; color: ${FACE.sec}; font-size: 20px; }
.sfm-step .v { text-align: center; }
.sfm-step .v b { display: block; font-size: 24px; font-weight: 800; color: ${FACE.gold}; }
.sfm-k { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.mut}; }
.sfm-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.sfm-tag { font-size: 11px; color: ${FACE.sec}; background: rgba(255,255,255,0.04); border: 1px solid rgba(180,186,212,0.18); border-radius: 6px; padding: 2px 7px; }
.sfm-cta { display: block; width: 100%; margin-top: 14px; height: 52px; border: 0; border-radius: 14px; font-size: 16px; font-weight: 800; color: ${FACE.navy}; background: ${FACE.gold}; }
.sfm-cta.f { background: ${FADE}; }
.sfm-foot { display: flex; justify-content: space-between; margin-top: 9px; font-size: 12px; color: ${FACE.mut}; }
.sfm-foot button { border: 0; background: none; color: ${FACE.coral}; font-size: 12px; font-weight: 700; padding: 0; }
.sfm-err { margin-top: 10px; font-size: 13px; color: ${FACE.coral}; }

.sfm-toast { position: fixed; z-index: 10000; left: 50%; bottom: calc(92px + env(safe-area-inset-bottom)); transform: translateX(-50%); display: flex; align-items: center; gap: 14px; max-width: calc(100vw - 32px); padding: 11px 14px; border-radius: 12px; background: #1A2150; border: 1px solid #39417A; font-size: 13px; color: ${FACE.text}; white-space: nowrap; }
.sfm-toast button { border: 0; background: none; color: ${FACE.gold}; font-weight: 800; font-size: 13px; padding: 0; }

.sfm-page { max-width: 760px; margin: 0 auto; padding: 4px 2px 110px; }
.sfm-h { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.sfm-h h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
.sfm-h .who { margin-top: 3px; font-size: 13px; color: ${FACE.sec}; }
.sfm-h .pv { font-size: 10px; font-weight: 800; letter-spacing: 0.1em; color: ${FACE.gold}; border: 1px solid rgba(245,184,46,0.45); border-radius: 6px; padding: 3px 6px; }
.sfm-card { margin-top: 14px; padding: 14px; border-radius: 16px; background: linear-gradient(180deg, #151B30, #0F1425); border: 1px solid rgba(255,255,255,0.09); }
.sfm-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sfm-pills { display: flex; gap: 6px; }
.sfm-pill { height: 30px; padding: 0 12px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.12); background: transparent; color: ${FACE.sec}; font-size: 12px; font-weight: 600; }
.sfm-pill.on { background: ${FACE.text}; color: ${FACE.navy}; border-color: ${FACE.text}; font-weight: 700; }
.sfm-big { font-size: 40px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; margin-top: 8px; }
.sfm-sub { font-size: 13px; color: ${FACE.sec}; margin-top: 3px; }
.sfm-vs { display: grid; grid-template-columns: 84px 1fr 64px; align-items: center; gap: 8px; font-size: 12px; margin-top: 8px; }
.sfm-vs .tr { height: 8px; border-radius: 4px; background: rgba(255,255,255,0.06); overflow: hidden; }
.sfm-vs .fl { height: 100%; border-radius: 4px; }
.sfm-vs b { text-align: right; }
.sfm-tabs { display: flex; padding: 3px; margin: 16px 0 12px; border-radius: 12px; background: rgba(21,27,48,0.8); border: 1px solid rgba(255,255,255,0.09); }
.sfm-tabs button { flex: 1; height: 36px; border: 0; border-radius: 9px; background: transparent; color: ${FACE.sec}; font-size: 13px; font-weight: 600; }
.sfm-tabs button.on { background: #1A2150; color: ${FACE.text}; font-weight: 700; }
.sfm-tabs button:disabled { opacity: 0.45; cursor: default; }
.sfm-tabs small { font-size: 9px; font-weight: 800; letter-spacing: 0.08em; color: ${FACE.mut}; margin-left: 4px; }
.sfm-pos { padding: 11px 12px; margin-bottom: 8px; border-radius: 14px; background: linear-gradient(180deg, #151B30, #0F1425); border: 1px solid rgba(255,255,255,0.09); }
.sfm-pos .p { font-size: 15px; font-weight: 800; }
.sfm-pos .u { font-size: 15px; font-weight: 800; color: ${FACE.gold}; }
.sfm-pos .m { font-size: 12px; color: ${FACE.mut}; margin-top: 3px; }
.sfm-quad { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sfm-q { padding: 11px; border-radius: 12px; background: rgba(21,27,48,0.7); border: 1px solid rgba(255,255,255,0.09); }
.sfm-q.gold { border-color: rgba(245,184,46,0.4); }
.sfm-q .n { font-size: 21px; font-weight: 800; margin-top: 4px; }
.sfm-ins { margin-top: 10px; padding: 11px 12px; border-radius: 12px; font-size: 13px; line-height: 1.45; border: 1px solid rgba(245,184,46,0.35); background: rgba(245,184,46,0.07); }
.sfm-ins.bad { border-color: rgba(240,113,103,0.4); background: rgba(240,113,103,0.06); }
.sfm-prog { height: 6px; border-radius: 3px; background: rgba(255,255,255,0.08); overflow: hidden; margin-top: 8px; }
.sfm-prog i { display: block; height: 100%; background: ${FACE.gold}; }
.sfm-div { display: grid; grid-template-columns: 86px 1fr 1fr; gap: 6px; align-items: center; padding: 9px 0 2px; font-size: 12px; }
.sfm-half { height: 10px; border-radius: 3px; background: rgba(255,255,255,0.05); position: relative; }
.sfm-half i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
.sfm-divn { display: flex; justify-content: space-between; padding: 2px 0 8px 92px; font-size: 11px; color: ${FACE.mut}; border-bottom: 1px solid rgba(180,186,212,0.12); }
.sfm-empty { padding: 22px 6px; text-align: center; font-size: 14px; color: ${FACE.sec}; }
.sfm-empty button { margin-top: 12px; height: 40px; padding: 0 18px; border-radius: 20px; border: 0; background: ${FACE.gold}; color: ${FACE.navy}; font-weight: 800; }
.w { color: ${FACE.green}; } .l { color: ${FACE.coral}; } .g { color: ${FACE.gold}; }
`;

export function useMyFlowStyles() {
  useEffect(() => {
    if (document.getElementById('sf-my-flow-styles')) return;
    const el = document.createElement('style');
    el.id = 'sf-my-flow-styles';
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
}
