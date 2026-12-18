/**
 * The new locked-card face, below the tear line: one plain sentence of
 * confidence, three tiles that open, and one panel. Shown to everyone
 * unless a browser asked for the old card (lib/cardFace.js). Display only: nothing here sizes,
 * grades or writes.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { buildMoneyRiver, fmtRiverUsd, fmtRoi } from './moneyRiver.js';
import { BookLogo } from './bookLogo.jsx';
import { normalizeWalletShort } from '../../../lib/mySharps.js';
import { stakeLevel } from '../../../lib/stakeLevel.js';
import { recordLabel, unitsLabel, cellKey, marketLabel } from '../../../lib/cardRecords.js';
import { useCardRecords } from './useCardRecords.js';
import { showBetDollars, isPress } from '../../../lib/betDollars.js';
import { FIN_MARK_PATH } from '../../brand/brandPaths.js';
import { FACE } from './faceTokens.js';
import { collegeSideCodes } from '../../../utils/collegeSchool.js';

const FACE_CSS = `
  .sfv { color: ${FACE.text}; font-variant-numeric: tabular-nums; line-height: 1.3; container-type: inline-size; container-name: sfv; }
  .sfv .t-m, .sfv .t-s, .sfv .t-ms { display: none; }
  .sfv-lab { font-size: 11px; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: ${FACE.mut}; }
  .sfv-proof { text-wrap: balance; display: flex; align-items: flex-start; gap: 9px; margin-top: 0; padding: 10px 13px; border-radius: 12px; background: rgba(245,184,46,0.07); border: 1px solid rgba(245,184,46,0.3); font-size: 13px; line-height: 1.4; color: ${FACE.sec}; }
  .sfv-proof svg { flex: none; margin-top: 3px; }
  .sfv-proof b { color: ${FACE.text}; font-weight: 800; white-space: nowrap; }
  .sfv-proof b.g { color: ${FACE.gold}; }
  .sfv-proof i { font-style: normal; font-weight: 700; white-space: nowrap; color: ${FACE.green}; }
  .sfv-proof i.neg { color: ${FACE.coral}; }
  .sfv-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
  .sfv-et { position: relative; display: block; width: 100%; min-width: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; padding: 11px 13px 12px; border-radius: 14px; background: rgba(180,186,212,0.05); border: 1px solid rgba(180,186,212,0.13); -webkit-tap-highlight-color: transparent; }
  .sfv-et .k { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.mut}; white-space: nowrap; }
  .sfv-et .k > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .sfv-et .k svg { flex: none; }
  .sfv-et .v { display: flex; align-items: baseline; overflow: hidden; margin-top: 7px; font-size: 23px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; white-space: nowrap; }
  .sfv-et .v small { font-size: 0.55em; font-weight: 700; color: ${FACE.sec}; margin-left: 1px; }
  .sfv-et .v em { font-style: normal; font-size: 0.5em; font-weight: 800; letter-spacing: 0; color: ${FACE.green}; margin-left: 0.6em; }
  .sfv-et .v em.neg { color: ${FACE.coral}; }
  .sfv-et .v u { text-decoration: none; font-size: 0.52em; font-weight: 700; letter-spacing: 0; color: ${FACE.sec}; margin-left: 0.6em; }
  .sfv-et .s { margin-top: 5px; font-size: 12px; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sfv-et.on { background: rgba(245,184,46,0.1); border-color: rgba(245,184,46,0.75); box-shadow: 0 0 0 3px rgba(245,184,46,0.08); }
  .sfv-et.on .k { color: ${FACE.gold}; }
  .sfv-et.on::after { content: ''; position: absolute; left: 50%; bottom: -7px; width: 12px; height: 12px; margin-left: -6px; transform: rotate(45deg); background: linear-gradient(rgba(245,184,46,0.1), rgba(245,184,46,0.1)), ${FACE.navy}; border-right: 1px solid rgba(245,184,46,0.75); border-bottom: 1px solid rgba(245,184,46,0.75); }
  .sfv-panel { margin-top: 20px; }
  .sfv-sec + .sfv-sec { margin-top: 16px; }
  .sfv-sechead { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; margin-bottom: 10px; }
  .sfv-legend { display: flex; gap: 14px; font-size: 12px; color: ${FACE.sec}; }
  .sfv-legend span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sfv-legend i { width: 8px; height: 8px; border-radius: 50%; }
  .sfv-river { position: relative; }
  .sfv-w { position: absolute; left: 0; display: flex; flex-direction: column; justify-content: center; }
  .sfv-w b { font-size: 13px; line-height: 1.25; font-weight: 700; display: flex; align-items: center; gap: 7px; white-space: nowrap; }
  .sfv-w b i { width: 7px; height: 7px; border-radius: 50%; flex: none; }
  .sfv-w b em { font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: 0.06em; color: ${FACE.navy}; background: ${FACE.gold}; border-radius: 5px; padding: 1px 5px; }
  .sfv-w span { margin-top: 2px; padding-left: 14px; font-size: 12px; line-height: 1.25; color: ${FACE.sec}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sfv-box { position: absolute; right: 0; box-sizing: border-box; line-height: 1.2; border-radius: 14px; padding: 0 13px; background: linear-gradient(180deg, rgba(255,255,255,0.075), rgba(255,255,255,0.025)); border: 1px solid rgba(255,255,255,0.16); box-shadow: 0 10px 24px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.08); display: flex; flex-direction: column; justify-content: center; }
  .sfv-box.ours { border-color: rgba(245,184,46,0.6); box-shadow: 0 10px 24px rgba(0,0,0,0.3), 0 0 0 3px rgba(245,184,46,0.09), inset 0 1px 0 rgba(255,255,255,0.08); }
  .sfv-box .nm { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: ${FACE.sec}; white-space: nowrap; }
  .sfv-box .nm > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .sfv-box .nm em { flex: none; font-style: normal; letter-spacing: 0.06em; color: ${FACE.navy}; background: ${FACE.gold}; border-radius: 5px; padding: 1px 6px; }
  .sfv-box .tr { display: flex; align-items: baseline; gap: 5px; margin-top: 4px; font-size: 12px; font-weight: 600; color: ${FACE.sec}; white-space: nowrap; }
  .sfv-box .tr b { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.05; color: ${FACE.text}; }
  .sfv-box.ours .tr b { color: ${FACE.gold}; }
  .sfv-box .mn { margin-top: 5px; padding-top: 6px; border-top: 1px solid rgba(180,186,212,0.14); font-size: 12px; color: ${FACE.mut}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sfv-box .mn b { color: ${FACE.sec}; font-weight: 700; }
  .sfv-box.narrow .tr { flex-direction: column; align-items: flex-start; gap: 1px; font-size: 11.5px; }
  .sfv-box.narrow .tr b { font-size: 22px; }
  .sfv-box.narrow { padding: 0 11px; }
  .sfv-l20 { display: flex; align-items: center; gap: 12px; margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(180,186,212,0.14); }
  .sfv-l20 .fd { display: flex; gap: 5px; }
  .sfv-dot { width: 8px; height: 8px; border-radius: 50%; background: ${FACE.green}; flex: none; }
  .sfv-dot.l { background: none; border: 1.5px solid ${FACE.coral}; }
  .sfv-dot.p { background: ${FACE.mut}; }
  .sfv-l20 .x { margin-left: auto; font-size: 12px; color: ${FACE.sec}; white-space: nowrap; }
  .sfv-l20 .x b { color: ${FACE.text}; font-weight: 700; }
  .sfv-books { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .sfv-bk { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px 0 5px; border-radius: 17px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.03); font-size: 14px; font-weight: 800; color: ${FACE.sec}; white-space: nowrap; }
  .sfv-bk .lg { width: 24px; height: 24px; border-radius: 7px; overflow: hidden; display: grid; place-items: center; flex: none; }
  .sfv-bk.beat { border-color: rgba(47,213,126,0.5); background: rgba(47,213,126,0.07); color: #9FF0CC; }
  .sfv-bk.best { border-color: ${FACE.gold}; background: rgba(245,184,46,0.13); color: ${FACE.gold}; box-shadow: 0 0 0 3px rgba(245,184,46,0.1); }
  .sfv-bk.best u { text-decoration: none; font-size: 13px; font-weight: 700; color: ${FACE.text}; }
  .sfv-bk.best em { font-style: normal; font-size: 11px; letter-spacing: 0.08em; color: ${FACE.navy}; background: ${FACE.gold}; border-radius: 5px; padding: 1px 6px; }
  .sfv-mk { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border-radius: 8px; border: 1px dashed rgba(244,241,232,0.4); font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.sec}; white-space: nowrap; }
  .sfv-mk b { font-size: 13px; letter-spacing: 0; color: ${FACE.text}; }
  .sfv-conf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .sfv-cp { padding: 14px 16px 15px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); min-width: 0; }
  .sfv-cp .k { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 2px 6px; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${FACE.mut}; white-space: nowrap; }
  .sfv-cp .k em { font-style: normal; letter-spacing: 0.02em; text-transform: none; color: ${FACE.coral}; border: 1px solid rgba(240,113,103,0.45); border-radius: 5px; padding: 0 5px; }
  .sfv-cp .v { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; white-space: nowrap; }
  .sfv-cp .v b { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
  .sfv-cp .v span { font-size: 13px; font-weight: 700; color: ${FACE.green}; }
  .sfv-cp .v span.neg { color: ${FACE.coral}; }
  .sfv-cp .s { margin-top: 3px; font-size: 12px; color: ${FACE.sec}; }
  .sfv-cp .fd { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 12px; min-height: 9px; }
  .sfv-cp .fd .sfv-dot { width: 9px; height: 9px; }
  .sfv-sys { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; margin-top: 8px; padding: 11px 14px; border-radius: 12px; border: 1px solid rgba(245,184,46,0.32); background: rgba(245,184,46,0.06); }
  .sfv-sys .a { display: flex; align-items: center; gap: 8px; font-size: 12px; color: ${FACE.sec}; }
  .sfv-sys .b { display: flex; align-items: baseline; gap: 8px; font-size: 13px; font-weight: 700; white-space: nowrap; }
  .sfv-sys .b b { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; }
  .sfv-sys .b span { color: ${FACE.green}; }
  .sfv-sys .b span.neg { color: ${FACE.coral}; }
  .sfv-quiet { font-size: 13px; color: ${FACE.sec}; padding: 6px 0; }
  .sfv-chart [stroke="#E8D28A" i], .sfv-chart [stroke="#D4AF37" i] { stroke: ${FACE.gold}; }
  .sfv-chart [fill="#E8D28A" i], .sfv-chart [fill="#D4AF37" i] { fill: ${FACE.gold}; }
  .sfv-chart stop[stop-color="#E8D28A" i] { stop-color: ${FACE.gold}; }
  @container sfv (max-width: 519px) {
    .sfv .t-l { display: none; }
    .sfv .t-m, .sfv .t-ms { display: inline; }
    .sfv-et { padding: 11px 11px 12px; }
    .sfv-et .v { font-size: 21px; }
    .sfv-l20 { flex-wrap: wrap; gap: 9px 12px; }
    .sfv-l20 .fd { order: 3; flex-basis: 100%; display: grid; gap: 0; grid-template-columns: repeat(var(--n, 20), minmax(0, 20px)); }
    .sfv-cp { padding: 12px 13px 13px; }
  }
  @container sfv (max-width: 379px) {
    .sfv .t-m, .sfv .t-lm { display: none; }
    .sfv .t-s { display: inline; }
    .sfv-tiles { gap: 6px; }
    .sfv-et { padding: 10px 9px 10px; }
    .sfv-et .k { letter-spacing: 0.04em; }
    .sfv-et .v { font-size: 19px; }
    .sfv-et .s { font-size: 11px; white-space: normal; line-height: 1.3; }
    .sfv-et .s .t-s { display: block; }
    .sfv-et .s .t-s.g { color: ${FACE.green}; font-weight: 700; }
    .sfv-et .s .t-s.g.neg { color: ${FACE.coral}; }
    .sfv-w span { font-size: 11px; }
    .sfv-conf { gap: 6px; }
    .sfv-cp { padding: 10px 10px 11px; }
    .sfv-cp .k { letter-spacing: 0.04em; white-space: normal; }
    .sfv-cp .v b { font-size: 19px; }
    .sfv-cp .fd .sfv-dot { width: 7px; height: 7px; }
    .sfv-legend { gap: 10px; font-size: 11px; }
  }
`;

function FaceStyles() {
  useEffect(() => {
    if (document.getElementById('sf-face-styles')) return;
    const el = document.createElement('style');
    el.id = 'sf-face-styles';
    el.textContent = FACE_CSS;
    document.head.appendChild(el);
  }, []);
  return null;
}

/** The brand fin, never redrawn: the path and its proportions come from the brand file. */
function Fin({ w = 13 }) {
  return (
    <svg width={w} height={Math.round((w * 0.76) / 0.9 * 10) / 10} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path d={FIN_MARK_PATH} fill={FACE.gold} />
    </svg>
  );
}

const LEVEL_PLAYS = { 1: 'plays up to 1u', 2: '1.5\u20132.5u plays', 3: '3\u20133.5u plays', 4: '4\u20135u plays' };
const LEVEL_RANGE = { 1: 'up to 1u', 2: '1.5\u20132.5u', 3: '3\u20133.5u', 4: '4\u20135u' };
const dash = (s) => String(s || '').replace('-', '\u2013');
const minus = (s) => String(s ?? '').replace(/-/g, '\u2212');
const fmtAm = (o) => (Number.isFinite(Number(o)) ? (Number(o) > 0 ? `+${Number(o)}` : `${Number(o)}`.replace('-', '\u2212')) : '\u2014');
const isNeg = (cell) => !!cell && cell.units < -0.05;

function Dots({ seq }) {
  return [...seq].map((m, i) => (
    <i key={i} className={`sfv-dot${m === 'L' ? ' l' : m === 'P' ? ' p' : ''}`} />
  ));
}

/** One plain sentence: how plays at this stake level have done. */
function FaceProof({ units, records }) {
  const lv = stakeLevel(units);
  if (!lv) return null;
  const cell = records?.byLevel?.[lv.level];
  const rec = recordLabel(cell);
  return (
    <div className="sfv-proof" data-face-proof={lv.level}>
      <Fin w={13} />
      <span>
        <b className="g">{lv.name} play.</b>{' '}
        {rec ? (
          <>Our {LEVEL_PLAYS[lv.level]} are <b>{rec}</b>, <i className={isNeg(cell) ? 'neg' : undefined}>{unitsLabel(cell)}</i> in the last {records.days} days.</>
        ) : (
          <>Strength follows the stake.</>
        )}
      </span>
    </div>
  );
}

function FaceRiver({ model, mine, codes = null }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => { const w = Math.round(el.clientWidth); if (w > 0) setWidth(w); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = width > 0 && width < 380;
  const roomy = width >= 500;
  const left = narrow ? 140 : roomy ? 216 : 164;
  const right = narrow ? 132 : roomy ? 186 : 184;
  const midW = Math.max(36, (width || 532) - left - right);
  const rowH = 38;
  const gap = 12;
  const boxH = narrow ? 112 : 94;
  const mineIds = new Set((mine || []).map((w) => w.id));
  const typeOf = (row) => (row.kind === 'opp' ? 'opp' : (row.kind === 'hc' || row.kind === 'sharp') ? 'sharp' : 'other');
  const colorOf = { sharp: FACE.gold, opp: FACE.coral, other: FACE.other };

  const groups = ['ours', 'against']
    .map((side) => ({
      side,
      info: model.sides?.[side],
      rows: model.rows.filter((r) => (r.side === 'against') === (side === 'against')),
    }))
    .filter((g) => g.rows.length && g.info);

  let y = 0;
  const labels = [];
  const paths = [];
  const defs = [];
  const boxes = [];
  groups.forEach((g, gi) => {
    const n = g.rows.length;
    const h = Math.max(n * rowH, boxH);
    const rowsTop = y + (h - n * rowH) / 2;
    const boxTop = y + (h - boxH) / 2;
    g.rows.forEach((row, i) => {
      const type = typeOf(row);
      const c = colorOf[type];
      const rated = type !== 'other' && !row.more;
      const press = rated && isPress(row);
      const dollars = rated && showBetDollars(row);
      const cy = rowsTop + i * rowH + rowH / 2;
      const ty = boxTop + (boxH * (i + 1)) / (n + 1);
      const sw = type === 'other' ? 2.5 : press ? 9 : dollars ? 8 : 6;
      const named = row.short && mineIds.has(normalizeWalletShort(row.short));
      const meta = row.more
        ? (row.more > 1 ? 'smaller wallets' : 'smaller wallet')
        : [
          dollars ? `bet ${fmtRiverUsd(row.invested)}` : null,
          row.record ? dash(row.record) : null,
          Number.isFinite(row.l30Roi) && (roomy || !dollars) ? `30d ${minus(fmtRoi(narrow ? Math.round(row.l30Roi) : row.l30Roi))}` : null,
        ].filter(Boolean).join(' \u00b7 ');
      labels.push(
        <div key={row.key} className="sfv-w" style={{ top: rowsTop + i * rowH, height: rowH, width: left - 8 }}>
          <b style={named ? { color: FACE.gold } : undefined}>
            <i style={{ background: c }} />
            {row.more ? `+${row.more} more` : `\u2026${row.short || 'wallet'}`}
            {press ? <em title={`Bet ${row.sizeRatio.toFixed(1)} times its usual size`}>PRESS{narrow ? '' : ` ${row.sizeRatio.toFixed(1)}\u00d7`}</em> : null}
          </b>
          <span>{meta}</span>
        </div>,
      );
      const id = `sfvg-${gi}-${i}-${row.key}`.replace(/[^a-zA-Z0-9_-]/g, '');
      const d = `M6 ${cy} C ${midW * 0.5} ${cy} ${midW * 0.5} ${ty} ${midW} ${ty}`;
      defs.push(
        <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1="0" x2={midW} y1="0" y2="0">
          <stop offset="0" stopColor={c} stopOpacity={type === 'other' ? 0.3 : 0.7} />
          <stop offset="1" stopColor={c} stopOpacity={type === 'other' ? 0.85 : 1} />
        </linearGradient>,
      );
      paths.push(
        <g key={`p-${id}`}>
          <path d={d} fill="none" stroke={c} strokeOpacity={type === 'other' ? 0.1 : 0.2} strokeWidth={sw + 8} strokeLinecap="round" />
          <path d={d} fill="none" stroke={`url(#${id})`} strokeWidth={sw} strokeLinecap="round" />
          <circle cx="6" cy={cy} r="4.5" fill={FACE.navy} stroke={c} strokeWidth="2" />
        </g>,
      );
    });

    const info = g.info;
    // A school's name is often too long for the box's title. When it is,
    // the box takes the school's scoreboard letters; the name is in full
    // at the top of the card. Letters the title has room for:
    const room = g.side === 'ours' ? (narrow ? 6 : 10) : (narrow ? 12 : 18);
    const boxTitle = (name, side) => {
      const c = codes?.[side];
      return c && c.code && c.name === name && String(name).length > room ? c.code : name;
    };
    const sharpN = info.sharps.length;
    const anyDollars = info.sharps.some(showBetDollars);
    const anyPress = info.sharps.some(isPress);
    const sharpsLabel = sharpN === 0 ? 'No sharps' : sharpN === 1 ? '1 sharp' : `${sharpN} sharps`;
    const othersLabel = info.others > 0 ? (info.others === 1 ? '1 other' : `${info.others} others`) : null;
    const tail = anyPress ? 'pressing' : othersLabel;
    boxes.push(
      <div
        key={g.side}
        className={`sfv-box${g.side === 'ours' ? ' ours' : ''}${narrow ? ' narrow' : ''}`}
        data-face-box={g.side}
        style={{ top: boxTop, height: boxH, width: right }}
      >
        <div className="nm">
          <span title={info.name}>{boxTitle(info.name, g.side)}</span>
          {g.side === 'ours' ? <em>{narrow ? 'Ours' : 'Our pick'}</em> : null}
        </div>
        {anyDollars ? (
          <>
            <div className="tr"><b>{fmtRiverUsd(info.sharpUsd)}</b>sharp money</div>
            <div className="mn"><b>{info.sharpPct}%{narrow ? '' : ' share'}</b> · {sharpsLabel}</div>
          </>
        ) : info.sharpPct != null ? (
          <>
            <div className="tr"><b>{info.sharpPct}%</b>of sharp money</div>
            <div className="mn">{narrow && sharpN === 0 && tail ? tail : <><b>{sharpsLabel}</b>{tail ? ` · ${tail}` : ''}</>}</div>
          </>
        ) : (
          <>
            <div className="tr"><b>{'\u2014'}</b>no sharp money</div>
            <div className="mn"><b>{sharpsLabel}</b>{tail ? ` · ${tail}` : ''}</div>
          </>
        )}
      </div>,
    );
    y += h + gap;
  });
  const H = Math.max(0, y - gap);
  const kinds = new Set(model.rows.map(typeOf));

  return (
    <>
      <div className="sfv-sechead">
        <span className="sfv-lab">Who is on each side</span>
        <div className="sfv-legend">
          {kinds.has('sharp') ? <span><i style={{ background: FACE.gold }} />Sharp</span> : null}
          {kinds.has('opp') ? <span><i style={{ background: FACE.coral }} />Sharp against</span> : null}
          {kinds.has('other') ? <span><i style={{ background: FACE.other }} />Others</span> : null}
        </div>
      </div>
      <div ref={ref} className="sfv-river" data-face-river="" style={{ height: H }}>
        {width > 0 ? (
          <>
            {labels}
            <svg style={{ position: 'absolute', left, top: 0, overflow: 'visible' }} width={midW} height={H} aria-hidden>
              <defs>{defs}</defs>
              {paths}
            </svg>
            {boxes}
          </>
        ) : null}
      </div>
    </>
  );
}

function SharpsPanel({ model, mine, codes = null }) {
  if (!model || !model.rows.length) {
    return <div className="sfv-quiet">No wallets are on this market yet.</div>;
  }
  const dots = Array.isArray(model.panel?.dots) ? model.panel.dots : [];
  const life = model.panel?.stats?.find((s) => s.label === 'Lifetime');
  const many = (model.sides?.ours?.sharps?.length || 0) > 1;
  return (
    <section className="sfv-sec">
      <FaceRiver model={model} mine={mine} codes={codes} />
      {dots.length >= 2 || life ? (
        <div className="sfv-l20">
          {dots.length >= 2 ? (
            <>
              <span className="sfv-lab">{many ? 'Sharps\u2019' : 'Sharp\u2019s'} last {dots.length}</span>
              <div className="fd" style={{ '--n': dots.length }}>
                {dots.map((t, i) => (
                                <i key={i} className={`sfv-dot${t === 'win' ? '' : ' l'}`} />
                ))}
              </div>
            </>
          ) : null}
          {life ? <span className="x"><b>{minus(life.value)}</b> lifetime</span> : null}
        </div>
      ) : null}
    </section>
  );
}

function PricePanel({ shop, fallback, chart }) {
  const ranked = shop?.ranked || [];
  const bench = shop?.benchLabel;
  const items = ranked.map((b) => ({ type: 'book', odds: b.odds, b }));
  if (Number.isFinite(shop?.fair)) items.push({ type: 'mark', odds: shop.fair, label: 'Fair' });
  if (Number.isFinite(shop?.consensusOdds)) items.push({ type: 'mark', odds: shop.consensusOdds, label: 'Sharp line' });
  items.sort((a, b) => (b.odds - a.odds) || (a.type === 'book' ? -1 : 1));
  let bestDone = false;
  return (
    <>
      <section className="sfv-sec">
        {ranked.length >= 2 ? (
          <>
            <div className="sfv-sechead">
              <span className="sfv-lab">Shop the price{shop.lineName ? ` \u00b7 ${shop.lineName}` : ''}</span>
              {bench ? (
                <span className="sfv-legend"><span>{shop.beatN} of {ranked.length} beat {bench}</span></span>
              ) : null}
            </div>
            <div className="sfv-books">
              {items.map((it) => {
                if (it.type === 'mark') {
                  return <span key={it.label} className="sfv-mk">{it.label} <b>{fmtAm(it.odds)}</b></span>;
                }
                const best = shop.isBest(it.b);
                const lead = best && !bestDone;
                if (best) bestDone = true;
                return (
                  <span
                    key={String(it.b.name)}
                    className={`sfv-bk${best ? ' best' : shop.plusEv(it.b) ? ' beat' : ''}`}
                    title={`${it.b.name} ${fmtAm(it.odds)}`}
                  >
                    <span className="lg"><BookLogo name={it.b.name} size={24} /></span>
                    {lead ? <u>{it.b.name}</u> : null}
                    {fmtAm(it.odds)}
                    {lead ? <em>BEST</em> : null}
                  </span>
                );
              })}
            </div>
          </>
        ) : fallback}
      </section>
      {chart ? <section className="sfv-sec sfv-chart">{chart}</section> : null}
    </>
  );
}

function RecordPanel({ f, records }) {
  if (!records) return <div className="sfv-quiet">Loading our record.</div>;
  const lv = stakeLevel(f.fullUnits ?? f.units);
  const key = cellKey(f.sport, f.marketType);
  const cell = records.byCell[key];
  const sized = lv ? records.byCellLevel[`${key}|${lv.level}`] : null;
  const cut = marketLabel(f.sport, f.marketType);
  return (
    <section className="sfv-sec">
      <div className="sfv-sechead">
        <span className="sfv-lab">Our results on plays like this</span>
        <span className="sfv-legend"><span>last {records.days} days</span></span>
      </div>
      <div className="sfv-conf">
        <div className="sfv-cp">
          <div className="k">{cut}</div>
          {cell ? (
            <>
              <div className="v"><b>{recordLabel(cell)}</b><span className={isNeg(cell) ? 'neg' : undefined}>{unitsLabel(cell)}</span></div>
              <div className="s">Every size</div>
              <div className="fd"><Dots seq={cell.seq.slice(-40)} /></div>
            </>
          ) : (
            <div className="s" style={{ marginTop: 8 }}>No graded plays in this window.</div>
          )}
        </div>
        {lv ? (
          <div className="sfv-cp">
            <div className="k">
              <span>At this size · {LEVEL_RANGE[lv.level]}</span>
              {sized && sized.n < 10 ? <em>only {sized.n} {sized.n === 1 ? 'play' : 'plays'}</em> : null}
            </div>
            {sized ? (
              <>
                <div className="v"><b>{recordLabel(sized)}</b><span className={isNeg(sized) ? 'neg' : undefined}>{unitsLabel(sized)}</span></div>
                <div className="s">{cut} at this stake</div>
                <div className="fd"><Dots seq={sized.seq.slice(-40)} /></div>
              </>
            ) : (
              <div className="s" style={{ marginTop: 8 }}>No graded plays at this size yet.</div>
            )}
          </div>
        ) : null}
      </div>
      {records.all.n ? (
        <div className="sfv-sys">
          <span className="a"><Fin w={13} />Every play, every sport</span>
          <span className="b"><b>{recordLabel(records.all)}</b><span className={isNeg(records.all) ? 'neg' : undefined}>{unitsLabel(records.all)}</span></span>
        </div>
      ) : null}
    </section>
  );
}

const decimal = (am) => (am > 0 ? 1 + am / 100 : 1 + 100 / Math.abs(am));

/**
 * Everything under the tear line. `shop` is the same book ranking the old
 * chip rail uses; `chart` is the same odds and limit tape.
 */
export function FaceBody({ f, mine, tracked, bestOdds, shop, shopFallback, chart }) {
  const [tab, setTab] = useState('sharps');
  const records = useCardRecords();
  const model = buildMoneyRiver(f);
  const stop = (e) => e.stopPropagation();

  const win = model?.panel?.stats?.find((s) => s.label === 'Win');
  const rec = model?.panel?.stats?.find((s) => s.label === 'Record');
  const ours = model?.sides?.ours;
  const sideName = ours?.name && ours.name !== 'our side' ? ours.name : null;

  const sharpLine = Number.isFinite(shop?.consensusOdds) ? shop.consensusOdds
    : Number.isFinite(f.consensusOdds) ? f.consensusOdds : null;
  const hasBest = Number.isFinite(bestOdds) && bestOdds !== 0;
  const beats = hasBest && sharpLine != null && decimal(bestOdds) > decimal(sharpLine);

  const cell = records?.byCell?.[cellKey(f.sport, f.marketType)];
  const pick = (id) => (e) => { e.stopPropagation(); setTab(id); };
  const chev = (id) => (tab === id
    ? <ChevronDown size={13} strokeWidth={2.6} color={FACE.gold} />
    : <ChevronRight size={13} strokeWidth={2.6} color={FACE.mut} />);

  return (
    <div className="sfv" data-face-body="" onClick={stop} onKeyDown={stop} role="presentation" style={{ cursor: 'default' }}>
      <FaceStyles />
      {!tracked ? <FaceProof units={f.fullUnits ?? f.units} records={records} /> : null}
      <div className="sfv-tiles" data-face-tiles="">
        <button type="button" className={`sfv-et${tab === 'sharps' ? ' on' : ''}`} onClick={pick('sharps')} aria-pressed={tab === 'sharps'}>
          <div className="k">
            <span><span className="t-l">{sideName && sideName.length <= 5 ? `Sharps on ${sideName}` : 'Sharps'}</span><span className="t-ms">Sharps</span></span>
            {chev('sharps')}
          </div>
          {win ? (
            <>
              <div className="v">{win.value.replace('%', '')}<small>%</small></div>
              <div className="s">win rate{rec ? <><span className="t-lm"> · {dash(rec.value)}</span><span className="t-s">{dash(rec.value)}</span></> : null}</div>
            </>
          ) : ours?.sharpPct != null ? (
            <>
              <div className="v">{ours.sharpPct}<small>%</small></div>
              <div className="s">of sharp money</div>
            </>
          ) : (
            <>
              <div className="v">{'\u2014'}</div>
              <div className="s">no rated sharps</div>
            </>
          )}
        </button>
        <button type="button" className={`sfv-et${tab === 'price' ? ' on' : ''}`} onClick={pick('price')} aria-pressed={tab === 'price'}>
          <div className="k"><span>Price</span>{chev('price')}</div>
          <div className="v">
            {hasBest ? fmtAm(bestOdds) : '\u2014'}
            {hasBest && sharpLine != null ? <u className="t-lm">vs {fmtAm(sharpLine)}</u> : null}
          </div>
          <div className="s">
            {sharpLine == null ? 'best price now' : (
              <>
                <span className="t-l">{beats ? 'better than the sharp line' : 'at the sharp line or worse'}</span>
                <span className="t-m">{beats ? 'beats sharp line' : 'no better than sharp'}</span>
                <span className="t-s">sharp line</span>
                <span className="t-s">{fmtAm(sharpLine)}</span>
              </>
            )}
          </div>
        </button>
        <button type="button" className={`sfv-et${tab === 'record' ? ' on' : ''}`} onClick={pick('record')} aria-pressed={tab === 'record'}>
          <div className="k">
            <span><span className="t-lm">Our record</span><span className="t-s">Record</span></span>
            {chev('record')}
          </div>
          {cell ? (
            <>
              <div className="v">{recordLabel(cell)}<em className={`t-lm${isNeg(cell) ? ' neg' : ''}`}>{unitsLabel(cell)}</em></div>
              <div className="s">
                <span className="t-l">{marketLabel(f.sport, f.marketType, true)} · last {records.days} days</span>
                <span className="t-m">{marketLabel(f.sport, f.marketType, true)} · {records.days} days</span>
                <span className="t-s">{marketLabel(f.sport, f.marketType, true)}</span>
                <span className={`t-s g${isNeg(cell) ? ' neg' : ''}`}>{unitsLabel(cell)}</span>
              </div>
            </>
          ) : (
            <>
              <div className="v">{'\u2014'}</div>
              <div className="s">{records ? 'no graded plays yet' : 'loading'}</div>
            </>
          )}
        </button>
      </div>
      <div className="sfv-panel" data-face-panel={tab}>
        {tab === 'sharps' ? <SharpsPanel model={model} mine={mine} codes={collegeSideCodes(f)} /> : null}
        {tab === 'price' ? <PricePanel shop={shop} fallback={shopFallback} chart={chart} /> : null}
        {tab === 'record' ? <RecordPanel f={f} records={records} /> : null}
      </div>
    </div>
  );
}
