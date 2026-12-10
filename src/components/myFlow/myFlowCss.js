import { useEffect } from 'react';
import { FACE } from '../sharpFlow/cards/faceTokens.js';

/** Fade's colour. Never red: red already means a loss on the site. */
export const FADE = '#8EA7FF';

const CSS = `
.sfm { color: ${FACE.text}; font-feature-settings: 'tnum'; -webkit-font-smoothing: antialiased; }
.sfm *, .sfm *::before, .sfm *::after { box-sizing: border-box; }
.sfm-btn { font: inherit; cursor: pointer; }
.sfm .sfm-btn.sfm-qb, .sfm .sfm-btn.sfm-chip, .sfm .sfm-btn.sfm-mini, .sfm .sfm-btn.sfm-pill, .sfm .sfm-btn.sfm-link, .sfm-toggle .sfm-btn { min-height: 0; }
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
.sfm-qwrap { position: relative; }
.sfp-row.sfm-hasq .b { padding-right: 104px; }
.sfm-quick { position: absolute; right: 13px; bottom: 13px; display: flex; align-items: center; gap: 6px; }
.sfm-qb { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; min-width: 30px; padding: 0 10px; border-radius: 14px; border: 1px solid rgba(245,184,46,0.45); background: rgba(10,14,39,0.6); color: ${FACE.gold}; font-size: 12px; font-weight: 800; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.sfm-qb.f { border-color: rgba(142,167,255,0.45); color: ${FADE}; padding: 0 8px; }
.sfm-qb:disabled { opacity: 0.35; cursor: default; }
.sfm-qb:active { transform: scale(0.96); }
.sfm-quick .sfm-chip { animation: sfm-pop 220ms ease-out; }
@keyframes sfm-pop { from { transform: scale(0.85); opacity: 0.4; } to { transform: scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sfm-quick .sfm-chip { animation: none; } .sfm-qb:active { transform: none; } }
.sfm-hint { display: flex; align-items: flex-start; gap: 10px; margin: 12px 0 2px; padding: 11px 12px; border-radius: 14px; border: 1px solid rgba(245,184,46,0.4); background: rgba(245,184,46,0.07); font-size: 13px; line-height: 1.45; color: ${FACE.text}; }
.sfm-hint b { color: ${FACE.gold}; }
.sfm-hint button { margin-left: auto; flex: none; height: 30px; padding: 0 12px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.18); background: transparent; color: ${FACE.text}; font-size: 12px; font-weight: 700; }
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
.sfm-welcome { margin: 0 0 12px; padding: 16px; border-radius: 18px; border: 1px solid rgba(245,184,46,0.4); background: radial-gradient(100% 80% at 0% 0%, rgba(245,184,46,0.12), transparent 60%), linear-gradient(180deg, #151B3E, #0E1330); animation: sfm-rise 360ms ease-out; }
.sfm-welcome ol { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 12px; }
.sfm-welcome li { display: grid; grid-template-columns: 30px 1fr; gap: 12px; align-items: start; opacity: 0.6; }
.sfm-welcome li.now, .sfm-welcome li.done { opacity: 1; }
.sfm-welcome .n { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,0.2); font-size: 13px; font-weight: 800; color: ${FACE.sec}; }
.sfm-welcome li.now .n { border-color: ${FACE.gold}; color: ${FACE.gold}; box-shadow: 0 0 0 4px rgba(245,184,46,0.12); }
.sfm-welcome li.done .n { border-color: ${FACE.green}; background: ${FACE.green}; color: ${FACE.navy}; }
.sfm-welcome .tx { display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: ${FACE.sec}; line-height: 1.4; }
.sfm-welcome .tx b { font-size: 15px; color: ${FACE.text}; }
.sfm-remove { display: block; width: 100%; margin-top: 10px; height: 44px; border-radius: 14px; border: 1px solid rgba(240,113,103,0.45); background: rgba(240,113,103,0.06); color: ${FACE.coral}; font-size: 14px; font-weight: 700; }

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
.sfm-tabs { overflow-x: auto; scrollbar-width: none; }
.sfm-tabs::-webkit-scrollbar { display: none; }
.sfm-tabs button { flex: 1 0 auto; padding: 0 12px; white-space: nowrap; height: 36px; border: 0; border-radius: 9px; background: transparent; color: ${FACE.sec}; font-size: 13px; font-weight: 600; }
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
.sfm-div { display: grid; grid-template-columns: 110px 1fr 1fr; gap: 6px; align-items: center; padding: 9px 0 2px; font-size: 12px; }
.sfm-half { height: 10px; border-radius: 3px; background: rgba(255,255,255,0.05); position: relative; }
.sfm-half i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
.sfm-divn { display: flex; justify-content: space-between; padding: 2px 0 8px 116px; font-size: 11px; color: ${FACE.mut}; border-bottom: 1px solid rgba(180,186,212,0.12); }
.sfm-empty { padding: 22px 6px; text-align: center; font-size: 14px; color: ${FACE.sec}; }
.sfm-empty button { margin-top: 12px; height: 40px; padding: 0 18px; border-radius: 20px; border: 0; background: ${FACE.gold}; color: ${FACE.navy}; font-weight: 800; }
.sfm-page.wide { max-width: 1180px; }
.sfm-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; align-items: start; }
.sfm-mini { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.14); background: transparent; color: ${FACE.sec}; font-size: 12px; font-weight: 700; white-space: nowrap; flex: none; }
.sfm-mini:hover { color: ${FACE.text}; border-color: rgba(255,255,255,0.3); }
.sfm-link { border: 0; background: none; padding: 0; color: ${FACE.gold}; font-size: 13px; text-decoration: underline; text-underline-offset: 2px; }
.sfm-toggle { display: flex; padding: 2px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.12); }
.sfm-toggle button { height: 28px; min-width: 36px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: ${FACE.sec}; font-size: 12px; font-weight: 700; }
.sfm-toggle button.on { background: ${FACE.text}; color: ${FACE.navy}; }
.sfm-unitpick { margin-top: 12px; padding: 12px 14px; border-radius: 14px; border: 1px solid rgba(245,184,46,0.35); background: rgba(245,184,46,0.05); }
.sfm-input { width: 84px; height: 30px; padding: 0 10px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.18); background: transparent; color: ${FACE.text}; font: inherit; font-size: 13px; }
.sfm-switchrow { margin-top: 10px; font-size: 13px; color: ${FACE.text}; cursor: pointer; }
.sfm-switchrow input { width: 18px; height: 18px; accent-color: ${FACE.gold}; }
.sfm-cal { display: grid; grid-template-columns: repeat(14, 1fr); gap: 4px; margin-top: 10px; }
.sfm-cal i { height: 18px; border-radius: 4px; }
.sfm-wf { margin-top: 10px; font-size: 13px; }
.sfm-wf .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,0.06); overflow: hidden; margin-top: 5px; }
.sfm-wf .bar i { display: block; height: 100%; border-radius: 3px; transition: width 400ms ease; }
.sfm-skel { display: grid; gap: 10px; }
.sfm-skel i { display: block; height: 76px; border-radius: 14px; background: linear-gradient(90deg, rgba(255,255,255,0.04), rgba(255,255,255,0.08), rgba(255,255,255,0.04)); background-size: 200% 100%; animation: sfm-sh 1.2s linear infinite; }
@keyframes sfm-sh { from { background-position: 200% 0; } to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .sfm-skel i { animation: none; } .sfm-wf .bar i { transition: none; } }
.sfm-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 12px; }
.sfm-sel { display: flex; flex-direction: column; gap: 3px; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.mut}; }
.sfm-sel select { height: 32px; padding: 0 28px 0 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: #11163A; color: ${FACE.text}; font: inherit; font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; appearance: none; background-image: linear-gradient(45deg, transparent 50%, ${FACE.mut} 50%), linear-gradient(135deg, ${FACE.mut} 50%, transparent 50%); background-position: calc(100% - 14px) 14px, calc(100% - 9px) 14px; background-size: 5px 5px; background-repeat: no-repeat; }
.sfm-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.sfm-tile { display: flex; flex-direction: column; gap: 3px; padding: 11px 12px; border-radius: 12px; background: rgba(21,27,48,0.7); border: 1px solid rgba(255,255,255,0.09); min-width: 0; }
.sfm-tile b { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
.sfm-tile .sfm-meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-key { display: inline-block; width: 14px; height: 3px; border-radius: 2px; vertical-align: middle; margin: 0 4px 0 8px; }
.sfm-key.me { background: ${FACE.green}; } .sfm-key.bd { background: ${FACE.gold}; }
.sfm-tip { padding: 8px 10px; border-radius: 10px; background: #1A2150; border: 1px solid #39417A; font-size: 12px; color: ${FACE.text}; }
.sfm-scrollx { overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.sfm-scrollx::-webkit-scrollbar { display: none; }
.sfm-scrollx .sfm-pill { flex: none; }
.sfm-brk { margin-top: 10px; font-size: 13px; }
.sfm-brk-h, .sfm-brk-r { display: grid; grid-template-columns: minmax(0, 1.6fr) 0.6fr 0.9fr 0.8fr 0.8fr 1fr; gap: 6px; align-items: center; padding: 8px 2px; }
.sfm-brk-h { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.mut}; border-bottom: 1px solid rgba(180,186,212,0.14); }
.sfm-brk-h span:not(:first-child), .sfm-brk-r span:not(.lab) { text-align: right; }
.sfm-brk-r { position: relative; border-bottom: 1px solid rgba(180,186,212,0.08); padding-bottom: 12px; }
.sfm-brk-r .lab { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-brk-r .bar { position: absolute; left: 2px; right: 2px; bottom: 4px; height: 3px; border-radius: 2px; background: rgba(255,255,255,0.05); overflow: hidden; }
.sfm-brk-r .bar i { display: block; height: 100%; }
@media (max-width: 560px) { .sfm-brk-h span:nth-child(4), .sfm-brk-r span:nth-child(4) { display: none; } .sfm-brk-h, .sfm-brk-r { grid-template-columns: minmax(0, 1.5fr) 0.5fr 0.9fr 0.8fr 1fr; } }
.sfm-input.wide { flex: 1; width: auto; min-width: 0; height: 34px; border-radius: 10px; }
.sfm-ledger { margin-top: 10px; }
.sfm-led { display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 9px 2px; border-bottom: 1px solid rgba(180,186,212,0.08); font-size: 13px; }
.sfm-led .d { color: ${FACE.mut}; font-size: 12px; }
.sfm-led .sel { display: flex; flex-direction: column; min-width: 0; }
.sfm-led .sel b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-led .r { font-weight: 800; }
.sfm-more2 { display: block; width: 100%; margin-top: 10px; height: 38px; border-radius: 12px; border: 1px dashed rgba(255,255,255,0.18); background: transparent; color: ${FACE.sec}; font-size: 13px; font-weight: 600; }
.sfm-weeks { display: flex; gap: 4px; margin-top: 12px; }
.sfm-weeks i { flex: 1; height: 10px; border-radius: 3px; background: rgba(255,255,255,0.08); }
.sfm-weeks i.on { background: ${FACE.gold}; }
.sfm-rivals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
.sfm-rival { display: flex; flex-direction: column; gap: 3px; padding: 11px; border-radius: 12px; background: rgba(21,27,48,0.7); border: 1px solid rgba(255,255,255,0.09); min-width: 0; }
.sfm-rival b { font-size: 16px; }
.sfm-h2h { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 4px 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid rgba(180,186,212,0.08); font-size: 13px; }
.sfm-h2h .score { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 12px; }
.sfm-h2h .bar { flex: 1; height: 8px; border-radius: 4px; background: rgba(240,113,103,0.55); overflow: hidden; }
.sfm-h2h .bar i { display: block; height: 100%; background: ${FACE.green}; }
.sfm-h2h > .sfm-meta { grid-column: 2; }
.sfm-ach { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px; }
.sfm-achv { display: flex; gap: 11px; align-items: flex-start; padding: 11px 12px; border-radius: 14px; background: rgba(21,27,48,0.55); border: 1px solid rgba(255,255,255,0.07); }
.sfm-achv.on { background: rgba(21,27,48,0.9); border-color: rgba(245,184,46,0.28); }
.sfm-achv .t { flex: 1; min-width: 0; }
.sfm-achv .tier { font-size: 10px; font-weight: 800; letter-spacing: 0.1em; }
.sfm-medal { flex: none; width: 40px; height: 40px; border-radius: 50%; border: 2px solid; display: grid; place-items: center; background: ${FACE.navy}; }
.sfm-gear { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: transparent; color: ${FACE.sec}; }
.sfm .sfm-btn.sfm-gear { min-height: 0; }
.sfm-tag.warn { color: ${FACE.gold}; border-color: rgba(245,184,46,0.4); }
.sfm-dropnote { margin-top: 12px; padding: 9px 11px; border-radius: 10px; border: 1px solid rgba(245,184,46,0.4); background: rgba(245,184,46,0.07); font-size: 13px; color: ${FACE.text}; }
.sfm-priceedit { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(180,186,212,0.12); }
.sfm-name { display: flex; flex-direction: column; min-width: 0; }
.sfm-name b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-mini.bad { color: ${FACE.coral}; border-color: rgba(240,113,103,0.45); }
.sfm-danger { margin-top: 8px; padding: 11px 12px; border-radius: 12px; border: 1px solid rgba(240,113,103,0.45); background: rgba(240,113,103,0.06); font-size: 13px; }
.sfm-sheet { max-height: 92vh; overflow-y: auto; }
.sfm-newdot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: ${FACE.gold}; margin-left: 5px; vertical-align: middle; }
.w { color: ${FACE.green}; } .l { color: ${FACE.coral}; } .g { color: ${FACE.gold}; }

.sfm-bar .go.sh { display: inline-flex; align-items: center; gap: 6px; border: 1px solid rgba(255,255,255,0.16); background: transparent; color: ${FACE.text}; font-weight: 700; }
.sfm-bar .go.sh:hover { border-color: rgba(245,184,46,0.6); color: ${FACE.gold}; }
.sfm-tf .go.sh { color: ${FACE.text}; }
@media (min-width: 720px) { .sfm-sheet.sfm-share { max-width: 540px; } }
.sfm-share-h { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.sfm-share-h h2 { margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
.sfm-share-h .sfm-link { border: 0; background: none; text-decoration: none; color: ${FACE.sec}; font-size: 15px; font-weight: 600; padding: 4px 0; }
.sfm-share-stage { display: flex; align-items: center; justify-content: center; height: min(44vh, 440px); border-radius: 16px; background: radial-gradient(120% 90% at 50% 0%, rgba(245,184,46,0.08), rgba(5,8,26,0.6)); }
.sfm-share-stage img { display: block; max-width: 100%; max-height: 100%; border-radius: 12px; box-shadow: 0 14px 40px rgba(0,0,0,0.45); }
.sfm-share-wait { font-size: 13px; color: ${FACE.mut}; }
.sfm-share-styles { display: flex; gap: 10px; overflow-x: auto; padding: 8px 2px 4px; scrollbar-width: none; scroll-snap-type: x proximity; }
.sfm-share-styles::-webkit-scrollbar { display: none; }
.sfm-share-style { flex: none; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 0; border: 0; background: none; color: ${FACE.sec}; scroll-snap-align: start; }
.sfm .sfm-btn.sfm-share-style { min-height: 0; }
.sfm-share-style .th { display: block; width: 74px; height: 92px; border-radius: 10px; overflow: hidden; background: #161C47; border: 2px solid transparent; transition: border-color 120ms, transform 120ms; }
.sfm-share-style .th img { width: 100%; height: 100%; display: block; }
.sfm-share-style.on .th { border-color: ${FACE.gold}; transform: translateY(-2px); }
.sfm-share-style .nm { font-size: 11px; font-weight: 700; white-space: nowrap; }
.sfm-share-style.on .nm { color: ${FACE.text}; }
.sfm-share-blurb { font-size: 12px; color: ${FACE.mut}; margin-top: 4px; min-height: 16px; }
.sfm-share-fmt { display: flex; gap: 4px; margin-top: 12px; padding: 4px; border-radius: 14px; background: #0A0E27; border: 1px solid rgba(255,255,255,0.08); }
.sfm-share-fmt button { flex: 1; height: 38px; border: 0; border-radius: 10px; background: transparent; color: ${FACE.sec}; font-size: 13px; font-weight: 700; }
.sfm .sfm-share-fmt .sfm-btn { min-height: 0; }
.sfm-share-fmt button.on { background: ${FACE.text}; color: ${FACE.navy}; }
.sfm-share-text { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); font-size: 12.5px; line-height: 1.45; color: ${FACE.sec}; }
.sfm-share-text span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sfm-share-acts { display: flex; gap: 8px; margin-top: 12px; }
.sfm-share-acts .sfm-cta { flex: 1.3; margin-top: 0; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.sfm-share-x, .sfm-share-dl { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 52px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.16); background: #0A0E27; color: ${FACE.text}; font-size: 15px; font-weight: 800; }
.sfm-share-x { flex: 1; }
.sfm-share-dl { width: 52px; flex: none; }
.sfm-share-acts button:disabled { opacity: 0.45; cursor: default; }

.sfm .sfm-btn.sfm-banner, .sfm .sfm-btn.sfm-chipx, .sfm .sfm-btn.sfm-medal-i, .sfm .sfm-btn.sfm-next-i, .sfm .sfm-btn.sfm-mo-done, .sfm .sfm-btn.sfm-bell { min-height: 0; }
@keyframes sfm-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes sfm-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes sfm-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes sfm-shimmer { from { background-position: 0% 50%; } to { background-position: 200% 50%; } }
@keyframes sfm-spin { to { transform: rotate(360deg); } }
@keyframes sfm-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(245,184,46,0.45); } 50% { box-shadow: 0 0 0 6px rgba(245,184,46,0); } }

.sfm-hero { position: relative; overflow: hidden; margin-top: 14px; padding: 16px 16px 14px; border-radius: 20px; isolation: isolate;
  background: radial-gradient(120% 90% at 100% 0%, rgba(245,184,46,0.13), transparent 55%), radial-gradient(90% 80% at 0% 100%, var(--sfm-tint), transparent 60%), linear-gradient(180deg, #141A3A, #0B1029);
  border: 1px solid rgba(245,184,46,0.22); box-shadow: 0 24px 60px -28px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.06); animation: sfm-rise 420ms ease-out; }
.sfm-hero.up { --sfm-tint: rgba(47,213,126,0.12); }
.sfm-hero.down { --sfm-tint: rgba(240,113,103,0.10); }
.sfm-hero-grid { position: absolute; inset: 0; z-index: -1; opacity: 0.5; background-image: linear-gradient(rgba(180,186,212,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(180,186,212,0.06) 1px, transparent 1px); background-size: 28px 28px; -webkit-mask-image: radial-gradient(80% 70% at 70% 20%, #000, transparent); mask-image: radial-gradient(80% 70% at 70% 20%, #000, transparent); }
.sfm-hero-main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 14px; align-items: end; margin-top: 6px; }
.sfm-hero-n { font-size: 56px; font-weight: 800; letter-spacing: -0.045em; line-height: 1; font-variant-numeric: tabular-nums; text-shadow: 0 0 32px currentColor; }
.sfm-hero-n.w { color: ${FACE.green}; } .sfm-hero-n.l { color: ${FACE.coral}; }
.sfm-hero-chart { min-width: 0; }
.sfm-hero-spark { display: block; width: 100%; height: 72px; }
.sfm-hero-spark.empty { border-bottom: 1px dashed rgba(180,186,212,0.2); }
.sfm-hero-spark .draw { stroke-dasharray: 1; animation: sfm-draw 1100ms ease-out both; }
.sfm-hero-key { display: flex; justify-content: flex-end; gap: 12px; margin-top: 4px; font-size: 11px; color: ${FACE.mut}; }
.sfm-hero-key i { display: inline-block; width: 12px; height: 2px; margin-right: 5px; vertical-align: middle; border-radius: 1px; }
.sfm-hero-key i.me { background: ${FACE.green}; } .sfm-hero-key i.bd { background: ${FACE.gold}; }
.sfm-hero-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 4px; }
.sfm-chipx { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.12); background: rgba(10,14,39,0.55); color: ${FACE.text}; font-size: 13px; font-weight: 800; backdrop-filter: blur(6px); }
.sfm-chipx span { color: ${FACE.mut}; font-weight: 600; }
.sfm-chipx svg { color: ${FACE.sec}; }
.sfm-chipx.gold { border-color: rgba(245,184,46,0.6); color: ${FACE.gold}; } .sfm-chipx.gold svg { color: ${FACE.gold}; }
.sfm-chipx.hot svg { color: #FF8A3D; }
button.sfm-chipx:hover { border-color: rgba(245,184,46,0.5); }
.sfm-vs .fl.grow { transform-origin: left; animation: sfm-grow 900ms cubic-bezier(.2,.8,.2,1) both; }
@media (max-width: 560px) { .sfm-hero-main { grid-template-columns: 1fr; } .sfm-hero-n { font-size: 48px; } }
.sfm-gap { margin: 18px 0 6px; padding: 30px 0 30px; }
.sfm-gap-track { position: relative; height: 10px; border-radius: 5px; background: rgba(255,255,255,0.06); box-shadow: inset 0 1px 2px rgba(0,0,0,0.4); }
.sfm-gap-track .zero { position: absolute; top: -6px; bottom: -6px; width: 2px; margin-left: -1px; background: rgba(180,186,212,0.35); }
.sfm-gap-track .zero span { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); margin-top: 3px; font-size: 10px; font-weight: 700; color: ${FACE.mut}; }
.sfm-gap-track .seg { position: absolute; top: 0; bottom: 0; border-radius: 5px; transform-origin: left; animation: sfm-grow 900ms cubic-bezier(.2,.8,.2,1) both 200ms; }
.sfm-gap-track .seg.behind { background: repeating-linear-gradient(135deg, rgba(240,113,103,0.55) 0 6px, rgba(240,113,103,0.25) 6px 12px); }
.sfm-gap-track .seg.ahead { background: linear-gradient(90deg, rgba(47,213,126,0.35), rgba(47,213,126,0.75)); }
.sfm-gap-track .mk { position: absolute; top: 50%; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); white-space: nowrap; z-index: 1; }
.sfm-gap-track .mk > i { display: block; flex: none; }
.sfm-gap-track .mk.me > i { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #0B1029; background: ${FACE.green}; box-shadow: 0 0 0 2px ${FACE.green}, 0 0 16px rgba(47,213,126,0.6); }
.sfm-gap-track .mk.me.down > i { background: ${FACE.coral}; box-shadow: 0 0 0 2px ${FACE.coral}, 0 0 16px rgba(240,113,103,0.6); }
.sfm-gap-track .mk.bd > i { width: 14px; height: 14px; transform: rotate(45deg); background: ${FACE.gold}; border: 2px solid #0B1029; box-shadow: 0 0 0 2px ${FACE.gold}; }
.sfm-gap-track .mk em { position: absolute; font-style: normal; font-size: 12px; color: ${FACE.sec}; }
.sfm-gap-track .mk.me em { bottom: calc(100% + 6px); }
.sfm-gap-track .mk.bd em { top: calc(100% + 6px); color: ${FACE.gold}; }
.sfm-gap-track .mk em b { font-weight: 800; color: ${FACE.text}; margin-left: 3px; }
.sfm-gap-track .mk.bd em b { color: ${FACE.gold}; }
.sfm-gap-track .mk.l em { left: -9px; } .sfm-gap-track .mk.r em { right: -9px; }
@media (prefers-reduced-motion: reduce) { .sfm-gap-track .seg { animation: none; } }

.sfm-bell { position: relative; }
.sfm-bell .n { position: absolute; top: -5px; right: -6px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: ${FACE.gold}; color: ${FACE.navy}; font-size: 10px; font-weight: 800; line-height: 17px; text-align: center; animation: sfm-pulse 2.4s ease-in-out infinite; }

.sfm-banner { position: relative; display: flex; align-items: center; gap: 12px; width: 100%; margin-top: 12px; padding: 11px 14px; border-radius: 16px; text-align: left; color: ${FACE.text}; border: 1px solid transparent;
  background: linear-gradient(#0E1433, #0E1433) padding-box, linear-gradient(90deg, rgba(245,184,46,0.85), rgba(245,184,46,0.15), rgba(142,167,255,0.5), rgba(245,184,46,0.85)) border-box; background-size: 100% 100%, 200% 100%; animation: sfm-shimmer 6s linear infinite; }
.sfm-banner:hover { filter: brightness(1.08); }
.sfm-banner-ic { flex: none; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; color: ${FACE.navy}; background: linear-gradient(135deg, #FFE08A, ${FACE.gold} 55%, #B8860B); box-shadow: 0 6px 18px -6px rgba(245,184,46,0.7); }
.sfm-banner-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sfm-banner-t .k, .sfm-banner-r .k { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.gold}; }
.sfm-banner-t .l { font-size: 14px; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-banner-t .l b { color: ${FACE.text}; }
.sfm-banner-r { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
.sfm-banner-r .k { color: ${FACE.mut}; }
.sfm-banner-r .k b { text-transform: none; color: ${FACE.gold}; letter-spacing: 0; }
.sfm-banner-r .c { font-size: 15px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
.sfm-banner .chev { flex: none; color: ${FACE.mut}; }
@media (max-width: 560px) { .sfm-banner-t .l { white-space: normal; line-height: 1.3; } .sfm-banner { align-items: center; } }

.sfm-contest { animation: sfm-rise 380ms ease-out; }
.sfm-ct-head { position: relative; overflow: hidden; padding: 20px 18px 16px; border-radius: 22px; isolation: isolate; border: 1px solid rgba(245,184,46,0.3);
  background: radial-gradient(70% 120% at 50% -20%, rgba(245,184,46,0.22), transparent 60%), linear-gradient(180deg, #161D45, #0A0E27); box-shadow: 0 30px 70px -34px rgba(245,184,46,0.35); }
.sfm-ct-glow { position: absolute; z-index: -1; left: 50%; top: -160px; width: 520px; height: 520px; margin-left: -260px; border-radius: 50%; background: conic-gradient(from 0deg, transparent, rgba(245,184,46,0.10), transparent 30%, rgba(142,167,255,0.08), transparent 60%); animation: sfm-spin 28s linear infinite; }
.sfm-ct-k { font-size: 11px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: ${FACE.gold}; }
.sfm-ct-head h2 { margin: 8px 0 4px; font-size: 30px; line-height: 1.08; font-weight: 800; letter-spacing: -0.03em; }
.sfm-ct-head .g { color: ${FACE.gold}; }
.sfm-clock { display: flex; gap: 8px; margin-top: 14px; }
.sfm-clock span { display: flex; flex-direction: column; align-items: center; min-width: 58px; padding: 8px 6px 6px; border-radius: 12px; background: rgba(10,14,39,0.7); border: 1px solid rgba(255,255,255,0.1); box-shadow: inset 0 1px 0 rgba(255,255,255,0.05); }
.sfm-clock b { font-size: 24px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.sfm-clock small { font-size: 9px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: ${FACE.mut}; }
.sfm-ct-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 14px; }
.sfm-ct-stats > div { display: flex; flex-direction: column; gap: 2px; padding: 10px 11px; border-radius: 12px; background: rgba(10,14,39,0.55); border: 1px solid rgba(255,255,255,0.08); min-width: 0; }
.sfm-ct-stats b { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
@media (max-width: 560px) { .sfm-ct-stats { grid-template-columns: 1fr 1fr; } .sfm-ct-head h2 { font-size: 25px; } .sfm-clock span { min-width: 0; flex: 1; } }
.sfm-ct-tabs { margin: 14px 0 0; }
.sfm-ct-note { margin-top: 12px; padding: 10px 12px; border-radius: 12px; font-size: 13px; color: ${FACE.sec}; border: 1px dashed rgba(255,255,255,0.16); }
.sfm-ct-rules { margin: 14px 4px 0; font-size: 11.5px; line-height: 1.5; color: ${FACE.mut}; }

.sfm-av { flex: none; display: inline-grid; place-items: center; border-radius: 50%; color: #fff; font-weight: 800; letter-spacing: 0.02em; text-shadow: 0 1px 2px rgba(0,0,0,0.4); }

.sfm-podium { display: grid; grid-template-columns: 1fr 1.15fr 1fr; gap: 8px; align-items: end; margin-top: 18px; }
.sfm-podium .col { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; min-width: 0; animation: sfm-rise 500ms ease-out both; }
.sfm-podium .col.p1 { animation-delay: 120ms; } .sfm-podium .col.p3 { animation-delay: 60ms; }
.sfm-podium .crown { color: ${FACE.gold}; filter: drop-shadow(0 0 8px rgba(245,184,46,0.7)); margin-bottom: -2px; }
.sfm-podium .h { max-width: 100%; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 4px; }
.sfm-podium .col.me .h { color: ${FACE.gold}; }
.sfm-podium .u { font-size: 18px; font-weight: 800; font-variant-numeric: tabular-nums; }
.sfm-podium .plinth { width: 100%; margin-top: 8px; display: grid; place-items: center; border-radius: 12px 12px 4px 4px; border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); background: linear-gradient(180deg, color-mix(in srgb, var(--c) 30%, #0E1433), #0A0E27); }
.sfm-podium .plinth span { font-size: 22px; font-weight: 800; color: var(--c); }
.sfm-podium .p1 .plinth { height: 74px; box-shadow: 0 -10px 30px -12px rgba(245,184,46,0.6); }
.sfm-podium .p2 .plinth { height: 54px; } .sfm-podium .p3 .plinth { height: 40px; }

.sfm-lc { margin-top: 10px; padding-top: 24px; }
.sfm-lc-in { position: relative; margin-right: 66px; }
.sfm-lc-line { position: absolute; top: -24px; bottom: 0; width: 0; border-left: 2px dashed ${FACE.gold}; z-index: 1; pointer-events: none; }
.sfm-lc-line span { position: absolute; top: 0; left: 0; transform: translateX(-50%); white-space: nowrap; font-size: 10px; font-weight: 800; letter-spacing: 0.06em; color: ${FACE.navy}; background: ${FACE.gold}; border-radius: 6px; padding: 2px 6px; }
.sfm-lc-row { position: relative; display: flex; align-items: center; height: 30px; font-size: 12px; }
.sfm-lc-row .lab { position: absolute; left: 6px; z-index: 2; max-width: 70%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 700; color: ${FACE.text}; text-shadow: 0 1px 3px rgba(0,0,0,0.9); pointer-events: none; }
.sfm-lc-row .lab .rk { display: inline-block; width: 18px; color: ${FACE.mut}; }
.sfm-lc-row .track { flex: 1; position: relative; height: 22px; border-radius: 6px; background: rgba(255,255,255,0.03); overflow: hidden; }
.sfm-lc-row .zero { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(180,186,212,0.25); }
.sfm-lc-row .bar { position: absolute; top: 3px; bottom: 3px; border-radius: 4px; background: rgba(180,186,212,0.35); transform-origin: left; animation: sfm-grow 800ms cubic-bezier(.2,.8,.2,1) both; }
.sfm-lc-row .bar.above { background: linear-gradient(90deg, rgba(47,213,126,0.55), ${FACE.green}); }
.sfm-lc-row .bar.neg { background: linear-gradient(90deg, ${FACE.coral}, rgba(240,113,103,0.5)); transform-origin: right; }
.sfm-lc-row > b { position: absolute; right: -66px; width: 58px; text-align: right; font-variant-numeric: tabular-nums; }
.sfm-lc-row.me .track { box-shadow: inset 0 0 0 1px rgba(245,184,46,0.7); }
.sfm-lc-row.me .lab { color: ${FACE.gold}; }

.sfm-st-h, .sfm-st-row { display: grid; grid-template-columns: 26px 26px 28px minmax(0, 1fr) 56px 64px; gap: 8px; align-items: center; }
.sfm-st-h { padding: 0 6px 6px; font-size: 10px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.mut}; border-bottom: 1px solid rgba(180,186,212,0.12); }
.sfm-st-h span:nth-child(5), .sfm-st-h span:nth-child(6) { text-align: right; }
.sfm-st-row { padding: 8px 6px; border-bottom: 1px solid rgba(180,186,212,0.07); font-size: 13px; border-radius: 10px; }
.sfm-st-row .rk { font-weight: 800; color: ${FACE.sec}; text-align: center; font-variant-numeric: tabular-nums; }
.sfm-st-row .mv { font-size: 11px; font-weight: 800; } .sfm-st-row .mv span { display: inline-flex; align-items: center; }
.sfm-st-row .who { display: flex; align-items: center; gap: 6px; min-width: 0; }
.sfm-st-row .who b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-st-row .you { flex: none; font-size: 9px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.navy}; background: ${FACE.gold}; border-radius: 4px; padding: 1px 5px; }
.sfm-st-row .hot { flex: none; display: inline-flex; align-items: center; gap: 1px; font-size: 11px; font-weight: 800; color: #FF8A3D; }
.sfm-st-row .rec { text-align: right; color: ${FACE.mut}; font-variant-numeric: tabular-nums; }
.sfm-st-row .u { text-align: right; font-variant-numeric: tabular-nums; }
.sfm-st-row.top1 .rk { color: ${FACE.gold}; } .sfm-st-row.top2 .rk { color: #D5D9E8; } .sfm-st-row.top3 .rk { color: #D9A06A; }
.sfm-st-row.me { background: linear-gradient(90deg, rgba(245,184,46,0.16), rgba(245,184,46,0.03)); box-shadow: inset 2px 0 0 ${FACE.gold}; }
.sfm-st-row.prov { opacity: 0.7; }
.sfm-st-line { position: relative; margin: 6px 0; height: 24px; display: grid; place-items: center; }
.sfm-st-line::before { content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 2px dashed ${FACE.gold}; opacity: 0.8; }
.sfm-st-line span { position: relative; padding: 2px 10px; border-radius: 10px; background: #10163A; border: 1px solid rgba(245,184,46,0.6); font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.gold}; }
.sfm-st-gap { text-align: center; color: ${FACE.mut}; padding: 2px 0; }
.sfm-st-sort { margin-bottom: 10px; overflow-x: auto; scrollbar-width: none; }
@media (max-width: 420px) { .sfm-st-h, .sfm-st-row { grid-template-columns: 22px 22px 26px minmax(0, 1fr) 0 60px; } .sfm-st-row .rec, .sfm-st-h span:nth-child(5) { display: none; } }

.sfm-medallion { position: relative; display: inline-block; flex: none; }
.sfm-medallion svg { display: block; }
.sfm-medallion.on svg { filter: drop-shadow(0 6px 14px rgba(0,0,0,0.55)); }
.sfm-medallion .ic { position: absolute; inset: 0; display: grid; place-items: center; padding-bottom: 9%; }
.sfm-medallion.on .ic svg { filter: drop-shadow(0 1px 0 rgba(0,0,0,0.6)); }
.sfm-medallion.shine::after { content: ''; position: absolute; inset: 3%; border-radius: 50%; background: linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.55) 48%, transparent 60%); background-size: 260% 100%; mix-blend-mode: overlay; animation: sfm-shimmer 2.6s ease-in-out infinite; pointer-events: none; }

.sfm-case { padding: 16px; border-radius: 20px; background: radial-gradient(100% 60% at 50% 0%, rgba(245,184,46,0.08), transparent 70%), linear-gradient(180deg, #121839, #0B1029); border: 1px solid rgba(255,255,255,0.09); }
.sfm-next { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin-bottom: 14px; }
.sfm-next-i { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 14px; text-align: left; color: ${FACE.text}; background: rgba(245,184,46,0.06); border: 1px solid rgba(245,184,46,0.3); }
.sfm-next-i .t { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.sfm-medals { display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 10px; }
.sfm-medal-i { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 14px 8px 12px; border-radius: 16px; text-align: center; color: ${FACE.sec}; background: rgba(10,14,39,0.5); border: 1px solid rgba(255,255,255,0.06); transition: transform 160ms ease, border-color 160ms ease; }
.sfm-medal-i:hover { transform: translateY(-2px); border-color: rgba(245,184,46,0.4); }
.sfm-medal-i b { margin-top: 6px; font-size: 12.5px; color: ${FACE.text}; line-height: 1.2; }
.sfm-medal-i:not(.on) b { color: ${FACE.sec}; }
.sfm-medal-i .tier { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.mut}; }
.sfm-medal-i .rr { font-size: 10.5px; color: ${FACE.mut}; }
.sfm-trophy-top { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; padding: 6px 0 12px; }
.sfm-trophy-top h2 { margin: 6px 0 0; font-size: 24px; font-weight: 800; }
.sfm-ladder { display: grid; gap: 6px; }
.sfm-ladder .step { display: grid; grid-template-columns: 14px 70px 1fr auto; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); }
.sfm-ladder .step i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--c); }
.sfm-ladder .step.got { border-color: color-mix(in srgb, var(--c) 50%, transparent); background: color-mix(in srgb, var(--c) 8%, transparent); }
.sfm-ladder .step.got i { background: var(--c); box-shadow: 0 0 10px var(--c); }
.sfm-ladder .nm { font-weight: 800; color: var(--c); }

.sfm-moment { position: fixed; inset: 0; z-index: 10001; display: grid; place-items: center; padding: 20px; }
.sfm-mo-scrim { position: absolute; inset: 0; background: radial-gradient(60% 50% at 50% 40%, rgba(245,184,46,0.16), rgba(3,5,18,0.88) 70%); backdrop-filter: blur(6px); animation: sfm-rise 240ms ease-out; }
.sfm-mo-card { position: relative; width: min(380px, 100%); padding: 0 22px 18px; border-radius: 26px; text-align: center; background: linear-gradient(180deg, #161D45, #0B1029); border: 1px solid rgba(245,184,46,0.35); box-shadow: 0 40px 90px -30px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.03); animation: sfm-mo-in 520ms cubic-bezier(.2,1.2,.3,1) both; }
@keyframes sfm-mo-in { from { opacity: 0; transform: translateY(24px) scale(0.92); } to { opacity: 1; transform: none; } }
.sfm-mo-stage { position: relative; height: 200px; margin-top: -70px; display: grid; place-items: center; }
.sfm-mo-rays { position: absolute; width: 300px; height: 300px; border-radius: 50%; background: repeating-conic-gradient(from 0deg, color-mix(in srgb, var(--c) 30%, transparent) 0deg 6deg, transparent 6deg 18deg); -webkit-mask-image: radial-gradient(circle, #000 20%, transparent 68%); mask-image: radial-gradient(circle, #000 20%, transparent 68%); animation: sfm-spin 18s linear infinite; }
.sfm-mo-medal { position: relative; animation: sfm-medal-in 900ms cubic-bezier(.2,1.3,.3,1) both 120ms; }
@keyframes sfm-medal-in { 0% { opacity: 0; transform: scale(0.3) rotateY(180deg); } 60% { opacity: 1; transform: scale(1.08) rotateY(0); } 100% { transform: scale(1); } }
.sfm-mo-trophy { position: relative; display: grid; place-items: center; width: 132px; height: 132px; border-radius: 50%; border: 3px solid; background: radial-gradient(circle at 35% 30%, #1C2459, #080B22); box-shadow: 0 0 40px -6px currentColor; animation: sfm-medal-in 900ms cubic-bezier(.2,1.3,.3,1) both 120ms; }
.sfm-sparks { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
.sfm-sparks i { position: absolute; left: -6px; top: -6px; opacity: 0; animation: sfm-spark 1100ms cubic-bezier(.1,.8,.3,1) forwards 300ms; }
@keyframes sfm-spark { 0% { opacity: 0; transform: rotate(var(--a)) translateY(0) scale(0.4); } 20% { opacity: 1; } 100% { opacity: 0; transform: rotate(var(--a)) translateY(calc(-1 * var(--d))) scale(1); } }
.sfm-mo-k { font-size: 11px; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; }
.sfm-mo-t { margin: 6px 0 8px; font-size: 28px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.1; }
.sfm-mo-tier { display: inline-block; padding: 3px 10px; border-radius: 8px; border: 1px solid; font-size: 11px; font-weight: 800; letter-spacing: 0.14em; }
.sfm-mo-b { margin: 12px 0 0; font-size: 14px; color: ${FACE.sec}; }
.sfm-mo-r { margin: 4px 0 0; font-size: 12.5px; color: ${FACE.gold}; font-weight: 700; }
.sfm-mo-next { margin-top: 14px; padding: 10px 12px; border-radius: 12px; background: rgba(10,14,39,0.6); border: 1px solid rgba(255,255,255,0.08); font-size: 12px; color: ${FACE.sec}; text-align: left; }
.sfm-mo-vs { margin-top: 16px; text-align: left; font-size: 13px; }
.sfm-mo-vs .bar { height: 8px; margin: 5px 0 10px; border-radius: 4px; background: rgba(255,255,255,0.06); overflow: hidden; }
.sfm-mo-vs .bar i { display: block; height: 100%; border-radius: 4px; transform-origin: left; animation: sfm-grow 900ms cubic-bezier(.2,.8,.2,1) both 400ms; }
.sfm-mo-acts { display: flex; gap: 8px; margin-top: 14px; }
.sfm-mo-acts .sfm-cta { margin-top: 0; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.sfm-mo-done { display: block; width: 100%; margin-top: 8px; height: 44px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.14); background: transparent; color: ${FACE.text}; font-size: 14px; font-weight: 700; }

.sfm-inbox { max-width: 520px; }
.sfm-note { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 10px 6px; border-bottom: 1px solid rgba(180,186,212,0.08); border-radius: 10px; }
.sfm-note.fresh { background: rgba(245,184,46,0.06); }
.sfm-note .ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; background: rgba(255,255,255,0.06); color: ${FACE.sec}; }
.sfm-note.win .ic { color: ${FACE.green}; background: rgba(47,213,126,0.12); }
.sfm-note.loss .ic { color: ${FACE.coral}; background: rgba(240,113,103,0.12); }
.sfm-note.ach .ic, .sfm-note.week .ic { color: ${FACE.navy}; background: linear-gradient(135deg, #FFE08A, ${FACE.gold}); }
.sfm-note .tx { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sfm-note .tx b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfm-note .rt { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }

@media (prefers-reduced-motion: reduce) {
  .sfm-hero, .sfm-contest, .sfm-podium .col, .sfm-mo-card, .sfm-mo-medal, .sfm-mo-trophy, .sfm-mo-scrim { animation: none; }
  .sfm-hero-spark .draw, .sfm-vs .fl.grow, .sfm-lc-row .bar, .sfm-mo-vs .bar i { animation: none; }
  .sfm-banner, .sfm-ct-glow, .sfm-mo-rays, .sfm-medallion.shine::after, .sfm-bell .n { animation: none; }
  .sfm-sparks { display: none; }
}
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
