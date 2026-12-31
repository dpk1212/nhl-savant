import { useEffect } from 'react';
import { FACE } from '../cards/faceTokens.js';

/** Styles for the Signals page. One sheet, injected once, brand colours only. */
const CSS = `
.sfs { color: ${FACE.text}; font-feature-settings: 'tnum'; -webkit-font-smoothing: antialiased; }
.sfs *, .sfs *::before, .sfs *::after { box-sizing: border-box; }
.sfs button { font: inherit; }
.sfs button:focus-visible, .sfs-row:focus-visible { outline: 2px solid ${FACE.gold}; outline-offset: 2px; }

.sfs-head { display: flex; align-items: flex-start; gap: 12px; padding: 4px 6px 0; }
.sfs-head .t { flex: 1; min-width: 0; }
.sfs-title { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.1; color: ${FACE.text}; }
.sfs-sum { margin: 5px 0 0; font-size: 13px; line-height: 1.35; color: ${FACE.sec}; }
.sfs-sum b { font-weight: 700; color: ${FACE.text}; }
.sfs-hint { margin: 3px 0 0; font-size: 12px; line-height: 1.35; color: ${FACE.mut}; }

.sfs-live { flex: none; display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 11px; border-radius: 15px; border: 1px solid rgba(255,255,255,0.1); background: rgba(21,27,48,0.7); font-size: 12px; font-weight: 600; color: ${FACE.sec}; white-space: nowrap; }
.sfs-live.on { border-color: rgba(47,213,126,0.4); color: ${FACE.text}; }
.sfs-live em { font-style: normal; color: ${FACE.mut}; font-weight: 500; }
.sfs-dot { width: 7px; height: 7px; border-radius: 50%; background: ${FACE.mut}; flex: none; }
.sfs-dot.on { background: ${FACE.green}; box-shadow: 0 0 0 0 rgba(47,213,126,0.6); animation: sfs-pulse 2s ease-out infinite; }
@keyframes sfs-pulse { 0% { box-shadow: 0 0 0 0 rgba(47,213,126,0.55); } 70% { box-shadow: 0 0 0 7px rgba(47,213,126,0); } 100% { box-shadow: 0 0 0 0 rgba(47,213,126,0); } }

.sfs-bar { margin: 12px 0 0; padding: 0 0 4px; }
.sfs-bar.stick { position: sticky; top: var(--sfs-top, 0px); z-index: 5; margin: 6px -10px 0; padding: 8px 10px 8px; background: rgba(11,15,31,0.88); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); border-bottom: 1px solid rgba(255,255,255,0.07); }
.sfs-seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 14px; background: rgba(21,27,48,0.85); border: 1px solid rgba(255,255,255,0.08); max-width: 420px; }
.sfs-seg button { height: 36px; border-radius: 10px; border: 0; background: transparent; color: ${FACE.sec}; font-size: 14px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 7px; transition: background 140ms ease, color 140ms ease; }
.sfs-seg button:hover { color: ${FACE.text}; }
.sfs-seg button.on { background: ${FACE.gold}; color: ${FACE.navy}; }
.sfs-seg button i { font-style: normal; font-size: 11px; font-weight: 700; opacity: 0.7; }

.sfs-scroll { display: flex; align-items: center; gap: 6px; margin-top: 10px; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
.sfs-scroll::-webkit-scrollbar { display: none; }
.sfs .sfs-chip { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 32px; min-height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.12); background: transparent; font-size: 13px; font-weight: 600; color: ${FACE.sec}; cursor: pointer; white-space: nowrap; transition: border-color 140ms ease, color 140ms ease, background 140ms ease; }
.sfs .sfs-chip:hover { border-color: rgba(255,255,255,0.28); color: ${FACE.text}; }
.sfs .sfs-chip.on { background: ${FACE.text}; color: ${FACE.navy}; border-color: ${FACE.text}; font-weight: 700; }
.sfs .sfs-chip i { font-style: normal; font-size: 11px; font-weight: 700; color: ${FACE.mut}; }
.sfs .sfs-chip.on i { color: rgba(10,14,39,0.62); }
.sfs .sfs-chip .tick { width: 14px; height: 14px; margin-left: -3px; }
.sfs-rule { flex: none; width: 1px; height: 18px; margin: 0 4px; background: rgba(255,255,255,0.12); }
.sfs-lab { flex: none; font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.mut}; margin-right: 2px; }
.sfs .sfs-tab { flex: none; height: 32px; min-height: 32px; padding: 0 10px; border: 0; border-bottom: 2px solid transparent; background: transparent; font-size: 13px; font-weight: 600; color: ${FACE.mut}; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
.sfs .sfs-tab:hover { color: ${FACE.text}; }
.sfs .sfs-tab.on { color: ${FACE.text}; border-bottom-color: ${FACE.gold}; font-weight: 700; }
.sfs .sfs-tab i { font-style: normal; font-size: 11px; font-weight: 700; color: ${FACE.mut}; }
.sfs .sfs-tab.live.on { border-bottom-color: ${FACE.green}; }
.sfs-push { flex: 1; min-width: 8px; }

.sfs-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; }
.sfs-cols.wide { grid-template-columns: minmax(0, 1fr) minmax(0, 580px); }
.sfs-pane { position: sticky; top: var(--sfs-pane-top, 12px); max-height: calc(100vh - var(--sfs-pane-top, 12px) - 12px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; padding-bottom: 4px; }
.sfs-pane::-webkit-scrollbar { display: none; }

.sfs-grp { display: flex; align-items: center; gap: 8px; padding: 14px 6px 8px; }
.sfs-grp .lab { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.text}; white-space: nowrap; }
.sfs-grp .n { margin-left: auto; font-size: 12px; color: ${FACE.mut}; white-space: nowrap; }
.sfs-pips { display: inline-flex; gap: 3px; flex: none; }
.sfs-pips i { width: 14px; height: 5px; border-radius: 3px; background: rgba(255,255,255,0.16); }
.sfs-pips i.on { background: ${FACE.gold}; }
.sfs-pips.sm i { width: 10px; height: 4px; }

.sfs-row { position: relative; display: block; width: 100%; padding: 12px 13px; margin: 0 0 8px; border-radius: 16px; background: linear-gradient(180deg, #151B30, #0F1425); border: 1px solid rgba(255,255,255,0.09); color: inherit; text-align: left; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
.sfs-row:hover { border-color: rgba(255,255,255,0.22); }
.sfs-row.on { border-color: rgba(245,184,46,0.62); background: linear-gradient(180deg, #1A2038, #121830); box-shadow: inset 3px 0 0 ${FACE.gold}; }
.sfs-row .a { display: flex; align-items: center; gap: 11px; }
.sfs-tile { width: 38px; height: 38px; flex: none; border-radius: 10px; display: grid; place-items: center; background: #1C233B; border: 1px solid rgba(255,255,255,0.1); font-size: 11px; font-weight: 800; letter-spacing: 0.04em; color: ${FACE.gold}; }
.sfs-row .m { flex: 1; min-width: 0; }
.sfs-row .m b { display: block; font-size: 16px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfs-row .m span { display: block; margin-top: 1px; font-size: 12px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfs-row .u { flex: none; text-align: right; }
.sfs-row .u b { display: block; font-size: 18px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; color: ${FACE.gold}; }
.sfs-row .u em { display: block; margin-top: 2px; font-style: normal; font-size: 11px; font-weight: 600; color: ${FACE.mut}; white-space: nowrap; }
.sfs-row .u .sfs-pips { margin-top: 6px; }
.sfs-row .b { display: flex; align-items: center; gap: 12px; margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(180,186,212,0.14); font-size: 12px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; }
.sfs-row .b > span { min-width: 0; }
.sfs-px { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 800; color: ${FACE.text}; }
.sfs-px .lg { width: 16px; height: 16px; border-radius: 4px; overflow: hidden; display: grid; place-items: center; flex: none; }
.sfs-row .b b { font-weight: 700; color: ${FACE.text}; }
.sfs-ex { display: inline-flex; align-items: center; gap: 5px; }
.sfs-ex .sfs-dot { width: 6px; height: 6px; }
.sfs-row .st { margin-left: auto; flex: none; }
.sfs-row .st.live { color: ${FACE.green}; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; }
.sfs-row.quiet { padding: 10px 13px; background: rgba(21,27,48,0.55); }
.sfs-row.quiet .sfs-tile { width: 32px; height: 32px; border-radius: 9px; color: ${FACE.mut}; }
.sfs-row.quiet .m b { font-size: 14px; font-weight: 700; color: ${FACE.other}; }
.sfs-row.quiet .u b { font-size: 15px; color: ${FACE.other}; }
.sfs-flash { animation: sfs-flash 900ms ease-out; }
@keyframes sfs-flash { 0% { color: ${FACE.gold}; } 100% { color: inherit; } }

.sfs-more { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 44px; padding: 0 14px; margin: 0 0 8px; border-radius: 14px; border: 1px dashed rgba(255,255,255,0.16); background: transparent; font-size: 13px; font-weight: 600; color: ${FACE.sec}; cursor: pointer; text-align: left; transition: border-color 140ms ease, color 140ms ease; }
.sfs-more:hover { border-color: rgba(255,255,255,0.32); color: ${FACE.text}; }
.sfs-more.gap { margin-top: 12px; }
.sfs-open { margin: 0 0 12px; }
.sfs-open .sfs-more { height: 36px; border-style: solid; border-color: rgba(245,184,46,0.4); color: ${FACE.gold}; margin-bottom: 8px; }
.sfs-empty { margin: 18px 0; padding: 26px 18px; border-radius: 16px; border: 1px dashed rgba(255,255,255,0.14); text-align: center; font-size: 13px; line-height: 1.5; color: ${FACE.sec}; }
.sfs-empty b { display: block; font-size: 15px; color: ${FACE.text}; margin-bottom: 3px; }

.sfs-card { border-radius: 20px; background: linear-gradient(180deg, #141A30 0%, #0D1224 100%); border: 1px solid rgba(255,255,255,0.1); box-shadow: 0 18px 40px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.04); overflow: hidden; }
.sfs-card .pad { padding: 16px 16px 0; }
.sfs-card .top { display: flex; align-items: center; gap: 8px; font-size: 12px; color: ${FACE.sec}; }
.sfs-card .top .sp { font-size: 11px; font-weight: 800; letter-spacing: 0.1em; color: ${FACE.gold}; }
.sfs-card .top .sfs-live { margin-left: auto; height: 26px; font-size: 11px; }
.sfs-card h3 { margin: 6px 0 0; font-size: 15px; font-weight: 700; line-height: 1.3; color: ${FACE.text}; }

.sfs-mk { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-top: 14px; }
.sfs-mk button { display: block; min-width: 0; padding: 9px 10px 10px; border-radius: 13px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.025); color: inherit; text-align: left; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
.sfs-mk button:hover { border-color: rgba(255,255,255,0.24); }
.sfs-mk button.on { border-color: rgba(245,184,46,0.7); background: rgba(245,184,46,0.08); }
.sfs-mk button:disabled { opacity: 0.45; cursor: default; }
.sfs-mk .k { display: block; font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.mut}; }
.sfs-mk button.on .k { color: ${FACE.gold}; }
.sfs-mk .v { display: block; margin-top: 4px; font-size: 14px; font-weight: 800; letter-spacing: -0.01em; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfs-mk .v.none { font-weight: 600; color: ${FACE.mut}; }
.sfs-mk .sfs-pips { margin-top: 7px; }

.sfs-hero { display: flex; align-items: center; gap: 12px; margin-top: 16px; }
.sfs-hero .m { flex: 1; min-width: 0; }
.sfs-hero .k { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.mut}; }
.sfs-hero .pick { margin-top: 2px; font-size: 24px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.12; overflow-wrap: anywhere; }
.sfs-hero .pick.none { font-size: 18px; color: ${FACE.other}; }
.sfs-hero .u { flex: none; text-align: right; }
.sfs-hero .u b { display: block; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; line-height: 1; color: ${FACE.gold}; }
.sfs-hero .u b small { font-size: 13px; font-weight: 700; color: ${FACE.mut}; }
.sfs-hero .u em { display: block; margin-top: 4px; font-style: normal; font-size: 11px; font-weight: 600; color: ${FACE.mut}; }
.sfs-hero .u .sfs-pips { margin-top: 7px; }

.sfs-say { display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; padding: 11px 12px; border-radius: 14px; border: 1px solid rgba(245,184,46,0.38); background: rgba(245,184,46,0.07); font-size: 13px; line-height: 1.45; color: ${FACE.text}; }
.sfs-say svg { flex: none; margin-top: 2px; }
.sfs-say b { color: ${FACE.gold}; }
.sfs-say.calm { border-color: rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); color: ${FACE.sec}; }

.sfs-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-top: 10px; }
.sfs-tiles > div { min-width: 0; padding: 10px 11px; border-radius: 13px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.025); }
.sfs-tiles .k { display: flex; align-items: center; gap: 5px; font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.mut}; }
.sfs-tiles .v { display: flex; align-items: center; gap: 6px; margin-top: 5px; font-size: 19px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; white-space: nowrap; }
.sfs-tiles .v .lg { width: 18px; height: 18px; border-radius: 5px; overflow: hidden; flex: none; }
.sfs-tiles .s { margin-top: 3px; font-size: 11px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.sfs-sec { margin-top: 18px; padding-top: 14px; border-top: 1px solid rgba(180,186,212,0.13); }
.sfs-sec > .k { display: flex; align-items: baseline; gap: 8px; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: ${FACE.mut}; margin-bottom: 10px; }
.sfs-sec > .k em { margin-left: auto; font-style: normal; font-size: 11px; font-weight: 600; letter-spacing: 0; text-transform: none; color: ${FACE.mut}; }

.sfs-split { display: grid; gap: 12px; }
.sfs-split .side .h { display: flex; align-items: baseline; gap: 8px; font-size: 13px; font-weight: 700; }
.sfs-split .side .h i { font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: 0.1em; color: ${FACE.gold}; }
.sfs-split .side .h em { margin-left: auto; font-style: normal; font-size: 12px; font-weight: 600; color: ${FACE.sec}; }
.sfs-bars { display: grid; grid-template-columns: 54px minmax(0, 1fr) 40px; align-items: center; gap: 5px 8px; margin-top: 6px; font-size: 11px; color: ${FACE.mut}; }
.sfs-bars .tr { height: 8px; border-radius: 4px; background: rgba(255,255,255,0.07); overflow: hidden; }
.sfs-bars .tr i { display: block; height: 100%; border-radius: 4px; background: ${FACE.other}; opacity: 0.55; transition: width 400ms ease; }
.sfs-bars .tr i.money { background: ${FACE.gold}; opacity: 1; }
.sfs-bars .tr i.dim { opacity: 0.4; }
.sfs-bars b { text-align: right; font-size: 12px; font-weight: 700; color: ${FACE.text}; }

.sfs-checks { display: grid; gap: 9px; }
.sfs-check { display: flex; align-items: flex-start; gap: 10px; }
.sfs-check .ic { flex: none; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; margin-top: 1px; border: 1px solid rgba(255,255,255,0.16); color: ${FACE.mut}; }
.sfs-check.met .ic { background: ${FACE.gold}; border-color: ${FACE.gold}; color: ${FACE.navy}; }
.sfs-check b { display: block; font-size: 13px; font-weight: 700; line-height: 1.3; color: ${FACE.other}; }
.sfs-check.met b { color: ${FACE.text}; }
.sfs-check span { display: block; margin-top: 1px; font-size: 12px; line-height: 1.4; color: ${FACE.sec}; }
.sfs-check.off b, .sfs-check.off span { color: ${FACE.mut}; }

.sfs-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sfs-chart { min-width: 0; padding: 10px 11px 9px; border-radius: 13px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.025); }
.sfs-chart .k { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfs-chart svg { display: block; width: 100%; height: 46px; margin-top: 6px; overflow: visible; }
.sfs-chart .ends { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; color: ${FACE.mut}; }
.sfs-chart .ends b { font-size: 12px; font-weight: 800; color: ${FACE.text}; }

.sfs-liq .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.sfs-liq .pair > div { min-width: 0; padding: 10px 11px; border-radius: 13px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.025); }
.sfs-liq .pair .k { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${FACE.mut}; }
.sfs-liq .pair .v { margin-top: 5px; font-size: 21px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; white-space: nowrap; }
.sfs-liq .pair .s { margin-top: 3px; font-size: 11px; line-height: 1.3; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfs-liq .sub { margin: 14px 0 8px; display: flex; align-items: baseline; gap: 8px; font-size: 12px; font-weight: 700; color: ${FACE.other}; }
.sfs-liq .sub em { margin-left: auto; font-style: normal; font-size: 11px; font-weight: 600; color: ${FACE.mut}; }
.sfs-liq .rows { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr) auto; align-items: center; gap: 8px 10px; font-size: 13px; }
.sfs-liq .rows .n { font-weight: 700; color: ${FACE.other}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.sfs-liq .rows .n.lean { color: ${FACE.gold}; }
.sfs-liq .rows .tr { height: 8px; border-radius: 4px; background: rgba(255,255,255,0.07); overflow: hidden; }
.sfs-liq .rows .tr i { display: block; height: 100%; border-radius: 4px; background: ${FACE.other}; opacity: 0.55; transition: width 400ms ease; }
.sfs-liq .rows .tr i.lean { background: ${FACE.gold}; opacity: 1; }
.sfs-liq .rows b { text-align: right; font-weight: 800; color: ${FACE.text}; white-space: nowrap; }
.sfs-liq .graph { padding: 10px 11px 9px; border-radius: 13px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.025); }
.sfs-liq .graph svg { display: block; width: 100%; height: 96px; overflow: visible; }
.sfs-liq .graph .ax { display: flex; justify-content: space-between; margin-top: 5px; font-size: 10px; color: ${FACE.mut}; }
.sfs-liq .key { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; margin-top: 9px; font-size: 12px; color: ${FACE.sec}; }
.sfs-liq .key > div { display: flex; align-items: center; gap: 7px; min-width: 0; white-space: nowrap; }
.sfs-liq .key i { flex: none; width: 10px; height: 3px; border-radius: 2px; background: ${FACE.other}; }
.sfs-liq .key i.gold { background: ${FACE.gold}; }
.sfs-liq .key span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sfs-liq .key b { margin-left: auto; font-weight: 800; color: ${FACE.text}; }
.sfs-liq .key b small { margin-left: 6px; font-size: 11px; font-weight: 600; color: ${FACE.mut}; }
.sfs-liq .note { margin-top: 9px; font-size: 11px; line-height: 1.45; color: ${FACE.mut}; }

.sfs-books { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; column-gap: 14px; font-size: 13px; }
.sfs-books .hd { font-size: 10px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.mut}; padding-bottom: 6px; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 120px; }
.sfs-books .hd.on { color: ${FACE.gold}; }
.sfs-books .bk { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 7px 0; border-top: 1px solid rgba(180,186,212,0.1); font-weight: 600; color: ${FACE.other}; }
.sfs-books .bk .lg { width: 20px; height: 20px; border-radius: 5px; overflow: hidden; flex: none; }
.sfs-books .bk span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sfs-books .tag { flex: none; font-size: 9px; font-weight: 800; letter-spacing: 0.1em; padding: 2px 5px; border-radius: 5px; color: ${FACE.gold}; background: rgba(245,184,46,0.12); }
.sfs-books .tag.live { color: ${FACE.green}; background: rgba(47,213,126,0.12); }
.sfs-books .od { padding: 7px 0; border-top: 1px solid rgba(180,186,212,0.1); text-align: right; font-weight: 700; color: ${FACE.text}; white-space: nowrap; }
.sfs-books .od small { font-size: 11px; font-weight: 600; color: ${FACE.mut}; margin-right: 5px; }
.sfs-books .od.best { color: ${FACE.green}; }
.sfs-books .od.nil { color: ${FACE.mut}; font-weight: 500; }
.sfs-link { display: inline-flex; align-items: center; gap: 5px; margin-top: 8px; padding: 0; height: 30px; min-height: 30px; border: 0; background: transparent; font-size: 12px; font-weight: 700; color: ${FACE.gold}; cursor: pointer; }

.sfs-bets { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; column-gap: 12px; font-size: 13px; }
.sfs-bets > * { padding: 7px 0; border-top: 1px solid rgba(180,186,212,0.1); white-space: nowrap; }
.sfs-bets > *:nth-child(-n+4) { border-top: 0; padding-top: 0; }
.sfs-bets .amt { font-weight: 800; color: ${FACE.text}; }
.sfs-bets .on { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: ${FACE.other}; font-weight: 600; }
.sfs-bets .on.lean { color: ${FACE.gold}; }
.sfs-bets .pr, .sfs-bets .ago { color: ${FACE.mut}; text-align: right; font-size: 12px; }

.sfs-foot { margin-top: 16px; padding: 11px 16px 13px; border-top: 1px solid rgba(180,186,212,0.13); background: rgba(10,14,39,0.45); font-size: 11px; line-height: 1.5; color: ${FACE.mut}; }

@media (max-width: 520px) {
  .sfs-head { flex-direction: column; gap: 10px; }
  .sfs-seg { max-width: none; }
  .sfs-charts { grid-template-columns: minmax(0, 1fr); }
  .sfs-liq .pair .v { font-size: 19px; }
  .sfs-liq .pair .s { white-space: normal; }
  .sfs-liq .key { grid-template-columns: minmax(0, 1fr); }
  .sfs-liq .rows .n { max-width: 110px; }
  .sfs-tiles .v { font-size: 17px; }
  .sfs-tiles > div { padding: 9px 9px; }
  .sfs-tiles .k { letter-spacing: 0.08em; }
  .sfs-hero .pick { font-size: 22px; }
  .sfs-mk button { padding: 8px 8px 9px; }
  .sfs-mk .k { letter-spacing: 0.08em; }
  .sfs-mk .v { font-size: 13px; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; min-height: 2.4em; }
  .sfs-sec > .k { flex-wrap: wrap; row-gap: 3px; }
  .sfs-sec > .k em { margin-left: 0; flex-basis: 100%; }
  .sfs-card .pad { padding: 14px 13px 0; }
  .sfs-foot { padding: 11px 13px 13px; }
  .sfs-row .b { gap: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .sfs-dot.on, .sfs-flash { animation: none; }
  .sfs-chip, .sfs-row, .sfs-more, .sfs-seg button, .sfs-bars .tr i { transition: none; }
}
`;

export function useSignalsStyles() {
  useEffect(() => {
    let el = document.getElementById('sf-signals-styles');
    if (!el) {
      el = document.createElement('style');
      el.id = 'sf-signals-styles';
      document.head.appendChild(el);
    }
    if (el.textContent !== CSS) el.textContent = CSS;
  }, []);
}
