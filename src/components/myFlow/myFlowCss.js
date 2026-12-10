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
