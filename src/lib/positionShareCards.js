/**
 * Share cards for one position, drawn on a canvas in the browser from
 * lib/positionShare.js's model. Every design is a 1080×1350 card: Square
 * posts it as is, Post 16:9 and Story 9:16 set it on a navy stage beside or
 * under the headline. The wordmark and fin are the brand outlines, never
 * retyped. Numbers are in mono; green and red only ever mean a result.
 */
import { BRAND, FIN_MARK_PATH, WORDMARK } from '../components/brand/brandPaths.js';
import { countdown, FORMATS } from './positionShare.js';

const CW = 1080;
const CH = 1350;
const PAD = 72;
const C = {
  navy: BRAND?.navy || '#0A0E27',
  panel: '#131938',
  panelLine: 'rgba(180,186,212,0.16)',
  cream: BRAND?.cream || '#F4F1E8',
  paper: '#F6F2E7',
  ink: '#151A33',
  inkSoft: '#4A4F6A',
  mist: BRAND?.mist || '#B4BAD4',
  mut: '#8A90AE',
  gold: BRAND?.gold || '#F5B82E',
  goldInk: '#A86E00',
  fade: '#8EA7FF',
  fadeInk: '#3F5BC4',
  green: '#2FD57E',
  greenInk: '#11834A',
  coral: '#F07167',
  coralInk: '#C2453B',
  line: 'rgba(180,186,212,0.18)',
  track: '#1D2450',
};
const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace';

const TONE = { tail: C.gold, fade: C.fade, win: C.green, loss: C.coral, push: C.mist };
const TONE_INK = { tail: C.goldInk, fade: C.fadeInk, win: C.greenInk, loss: C.coralInk, push: C.inkSoft };
const stanceColor = (m) => (m.tail ? C.gold : C.fade);

// ── primitives ──────────────────────────────────────────────────────────

function setFont(ctx, size, weight, mono, spacing = 0) {
  ctx.font = `${weight} ${size}px ${mono ? MONO : SANS}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
}

function text(ctx, str, x, y, { size = 40, weight = 700, color = C.cream, align = 'left', mono = false, spacing = 0, max = null } = {}) {
  setFont(ctx, size, weight, mono, spacing);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  let s = String(str ?? '');
  if (max) while (s.length > 1 && ctx.measureText(s).width > max) s = `${s.slice(0, -2).trimEnd()}\u2026`;
  ctx.fillText(s, x, y);
  const w = ctx.measureText(s).width;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return w;
}

/** Largest size from `size` down to `min` at which `str` fits in `max`. */
function fitSize(ctx, str, max, size, min, weight = 800, mono = false) {
  let s = size;
  for (; s > min; s -= 2) {
    setFont(ctx, s, weight, mono);
    if (ctx.measureText(String(str)).width <= max) break;
  }
  return s;
}

/** Words wrapped to `max`; each word may carry its own colour. */
function wrapWords(ctx, words, max) {
  const lines = [];
  let cur = [];
  let w = 0;
  const space = ctx.measureText(' ').width;
  for (const word of words) {
    const ww = ctx.measureText(word.t).width;
    if (cur.length && w + space + ww > max) { lines.push(cur); cur = []; w = 0; }
    w += (cur.length ? space : 0) + ww;
    cur.push(word);
  }
  if (cur.length) lines.push(cur);
  return lines;
}

/**
 * Draws a paragraph; `parts` is [{ t, color }]. Shrinks from `size` until it
 * fits in `maxLines`. Returns the y below the last line.
 */
function para(ctx, parts, x, y, { size, min = size, weight = 800, lh = 1.12, max, maxLines = 4, align = 'left' }) {
  const words = parts.flatMap((p) => String(p.t).split(/\s+/).filter(Boolean).map((t) => ({ t, color: p.color })));
  let s = size;
  let lines;
  for (;;) {
    setFont(ctx, s, weight, false);
    lines = wrapWords(ctx, words, max);
    const widest = Math.max(...words.map((wd) => ctx.measureText(wd.t).width));
    if ((lines.length <= maxLines && widest <= max) || s <= min) break;
    s -= 4;
  }
  setFont(ctx, s, weight, false);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const space = ctx.measureText(' ').width;
  let yy = y;
  for (const line of lines.slice(0, maxLines)) {
    const lw = line.reduce((a, wd, i) => a + ctx.measureText(wd.t).width + (i ? space : 0), 0);
    let xx = align === 'center' ? x - lw / 2 : x;
    for (const wd of line) {
      ctx.fillStyle = wd.color;
      ctx.fillText(wd.t, xx, yy);
      xx += ctx.measureText(wd.t).width + space;
    }
    yy += s * lh;
  }
  return yy - s * lh;
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function fill(ctx, x, y, w, h, r, color) {
  rrect(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function stroke(ctx, x, y, w, h, r, color, lw = 2) {
  rrect(ctx, x, y, w, h, r);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function hline(ctx, x, y, w, color, h = 2) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function dashed(ctx, x, y, w, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 9]);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.restore();
}

function fin(ctx, x, y, w, color) {
  const h = w / (0.9 / 0.76);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 100, h / 100);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(FIN_MARK_PATH));
  ctx.restore();
}

/** The outlined wordmark; `ink` colours the letters, the fin stays gold. */
function wordmark(ctx, x, y, width, ink = C.cream) {
  const s = width / WORDMARK.width;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = ink;
  ctx.fill(new Path2D(WORDMARK.sh));
  ctx.fill(new Path2D(WORDMARK.rpFlow));
  const f = WORDMARK.fin;
  ctx.translate(f.x, f.y);
  ctx.scale(f.width / 100, f.height / 100);
  ctx.fillStyle = C.gold;
  ctx.fill(new Path2D(FIN_MARK_PATH));
  ctx.restore();
}

/** Five pips for Sharp Flow's stake, as on the card. */
function pips(ctx, x, y, units, color, w = 64, gap = 10) {
  for (let i = 0; i < 5; i++) {
    fill(ctx, x + i * (w + gap), y, w, 12, 6, i < Math.round(units) ? color : 'rgba(180,186,212,0.18)');
  }
  return x + 5 * (w + gap) - gap;
}

// ── shared chrome ───────────────────────────────────────────────────────

function darkFrame(ctx, m, kicker, kickerColor) {
  ctx.fillStyle = C.navy;
  ctx.fillRect(0, 0, CW, CH);
  const g = ctx.createRadialGradient(CW, 0, 40, CW, 0, 900);
  g.addColorStop(0, m.graded ? `${TONE[m.tone]}22` : `${stanceColor(m)}1F`);
  g.addColorStop(1, 'rgba(10,14,39,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CW, CH);
  wordmark(ctx, PAD, 78, 300);
  text(ctx, kicker, CW - PAD, 108, { size: 28, weight: 800, mono: true, spacing: 4, color: kickerColor, align: 'right' });
  text(ctx, m.meta.toUpperCase(), PAD, 196, { size: 26, weight: 600, mono: true, spacing: 2, color: C.mist, max: CW - PAD * 2 });
  darkFooter(ctx, m);
}

function darkFooter(ctx, m, note = 'Graded on the record') {
  hline(ctx, PAD, CH - 178, CW - PAD * 2, C.line);
  text(ctx, m.handle ? `@${m.handle}` : 'My Flow', PAD, CH - 114, { size: 34, weight: 800, max: 600 });
  text(ctx, m.link, PAD, CH - 66, { size: 26, weight: 600, mono: true, color: C.mist, max: 640 });
  text(ctx, note, CW - PAD, CH - 114, { size: 24, weight: 600, mono: true, color: C.mut, align: 'right' });
  text(ctx, '21+ \u00b7 1-800-GAMBLER', CW - PAD, CH - 66, { size: 22, weight: 600, mono: true, color: C.mut, align: 'right' });
}

/** Big selection with the price on the right, on one baseline. */
function pickLine(ctx, m, y, { size = 124, oddsSize = 92, right = CW - PAD, color = C.cream, oddsColor = C.cream } = {}) {
  setFont(ctx, oddsSize, 800, true);
  const ow = m.oddsText ? ctx.measureText(m.oddsText).width + 40 : 0;
  const max = right - PAD - ow;
  const s = fitSize(ctx, m.selection, max, size, 56);
  text(ctx, m.selection, PAD, y, { size: s, weight: 800, color, max });
  if (m.oddsText) text(ctx, m.oddsText, right, y, { size: Math.min(oddsSize, s), weight: 800, mono: true, color: oddsColor, align: 'right' });
}

function stat(ctx, x, y, value, label, color, w = 300) {
  const s = fitSize(ctx, value, w - 12, 66, 36, 800, true);
  text(ctx, value, x, y, { size: s, weight: 800, mono: true, color });
  setFont(ctx, 26, 500, false);
  const lines = wrapWords(ctx, String(label).split(' ').map((t) => ({ t, color: C.mist })), w - 16);
  lines.slice(0, 2).forEach((ln, i) => text(ctx, ln.map((wd) => wd.t).join(' '), x, y + 46 + i * 34, { size: 26, weight: 500, color: C.mist }));
}

function threeStats(ctx, y, items) {
  const colW = (CW - PAD * 2) / 3;
  items.forEach((it, i) => stat(ctx, PAD + i * colW, y, it.v, it.l, it.c, colW));
}

function sharpsStat(m) {
  if (m.tail) {
    if (m.sharpsWith) return { v: String(m.sharpsWith), l: `proven sharp${m.sharpsWith === 1 ? '' : 's'} on my side`, c: C.cream };
    if (!m.sharpsAgainst) return { v: 'Clear', l: 'no proven sharp on the other side', c: C.cream };
    return { v: String(m.sharpsAgainst), l: `proven sharp${m.sharpsAgainst === 1 ? '' : 's'} against`, c: C.cream };
  }
  if (m.sharpsWith) return { v: String(m.sharpsWith), l: `proven sharp${m.sharpsWith === 1 ? '' : 's'} with my fade`, c: C.cream };
  return { v: 'Solo', l: 'against Sharp Flow and its sharps', c: C.fade };
}

/** "Sharp Flow staked 4u · MAX" with the pips, or the play that was faded. */
function boardStrip(ctx, m, y) {
  fill(ctx, PAD, y, CW - PAD * 2, 128, 22, C.panel);
  stroke(ctx, PAD, y, CW - PAD * 2, 128, 22, C.panelLine);
  const lab = m.tail ? 'SHARP FLOW STAKED' : 'THE PLAY I FADED';
  text(ctx, lab, PAD + 32, y + 50, { size: 22, weight: 700, mono: true, spacing: 3, color: C.mut });
  const right = m.ourUnits ? `${m.ourUnits}u${m.level ? ` \u00b7 ${m.level.toUpperCase()}` : ''}` : 'PLAY';
  text(ctx, right, CW - PAD - 32, y + 50, { size: 26, weight: 800, mono: true, color: C.gold, align: 'right' });
  if (m.ourUnits) pips(ctx, PAD + 32, y + 80, m.ourUnits, C.gold, 92, 12);
  else text(ctx, 'Sharp Flow play', PAD + 32, y + 98, { size: 28, weight: 700, color: C.mist });
}

// ── the designs ─────────────────────────────────────────────────────────

const prob = (o) => (o < 0 ? -o / (-o + 100) : 100 / (o + 100));
const amText = (o) => (o > 0 ? `+${o}` : `\u2212${Math.abs(o)}`);

/**
 * Pinnacle's odds since the open as a line (higher = more likely), the
 * limit as bars under it, and the member's entry marked.
 */
function tapeChart(ctx, x, y, w, h, tape, { color = C.gold, entryMs = null, entryLabel = null, labels = true, ink = C.cream } = {}) {
  const pts = tape?.pts || [];
  if (pts.length < 2) return;
  const ts = pts.map((p) => p.t);
  const timed = ts.every((t) => Number.isFinite(t)) && ts[ts.length - 1] > ts[0];
  const xAt = (i) => (timed ? x + ((ts[i] - ts[0]) / (ts[ts.length - 1] - ts[0])) * w : x + (i / (pts.length - 1)) * w);
  const ps = pts.map((p) => prob(p.o));
  let lo = Math.min(...ps);
  let hi = Math.max(...ps);
  if (hi - lo < 0.02) { lo -= 0.01; hi += 0.01; }
  const lineTop = y + 8;
  const lineH = h * 0.66;
  const yAt = (pv) => lineTop + lineH - ((pv - lo) / (hi - lo)) * lineH;
  const maxes = pts.map((p) => p.m || 0);
  const mMax = Math.max(...maxes);
  if (mMax > 0) {
    const bandTop = y + h * 0.74;
    const bandH = h * 0.24;
    const yM = (v) => bandTop + bandH - (v / mMax) * bandH;
    ctx.fillStyle = 'rgba(180,186,212,0.07)';
    ctx.fillRect(x, bandTop, w, bandH);
    ctx.beginPath();
    let prevY = null;
    pts.forEach((p, i) => {
      if (!p.m) return;
      const px = xAt(i);
      if (prevY == null) ctx.moveTo(px, yM(p.m));
      else { ctx.lineTo(px, prevY); ctx.lineTo(px, yM(p.m)); }
      prevY = yM(p.m);
    });
    if (prevY != null) ctx.lineTo(x + w, prevY);
    ctx.strokeStyle = 'rgba(180,186,212,0.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (labels) text(ctx, 'LIMIT', x + 6, bandTop + 22, { size: 18, weight: 800, mono: true, spacing: 2, color: 'rgba(180,186,212,0.7)' });
  }
  const g = ctx.createLinearGradient(0, lineTop, 0, lineTop + lineH);
  g.addColorStop(0, `${color}55`);
  g.addColorStop(1, `${color}00`);
  ctx.beginPath();
  pts.forEach((p, i) => { const px = xAt(i); const py = yAt(ps[i]); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
  ctx.lineTo(xAt(pts.length - 1), lineTop + lineH);
  ctx.lineTo(xAt(0), lineTop + lineH);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  pts.forEach((p, i) => { const px = xAt(i); const py = yAt(ps[i]); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  const end = pts.length - 1;
  ctx.beginPath();
  ctx.arc(xAt(end), yAt(ps[end]), 9, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (labels) {
    text(ctx, amText(pts[0].o), xAt(0), yAt(ps[0]) - 16, { size: 24, weight: 700, mono: true, color: C.mist });
    text(ctx, amText(tape.now ?? pts[end].o), xAt(end), yAt(ps[end]) - 20, { size: 28, weight: 800, mono: true, color: ink, align: 'right' });
  }
  if (timed && Number.isFinite(entryMs)) {
    const et = entryMs / 1000;
    if (et >= ts[0] && et <= ts[ts.length - 1]) {
      const ex = x + ((et - ts[0]) / (ts[ts.length - 1] - ts[0])) * w;
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(244,241,232,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex, lineTop);
      ctx.lineTo(ex, y + h);
      ctx.stroke();
      ctx.restore();
      if (entryLabel) text(ctx, entryLabel, ex + (ex > x + w * 0.7 ? -10 : 10), lineTop + 22, { size: 20, weight: 800, mono: true, spacing: 2, color: ink, align: ex > x + w * 0.7 ? 'right' : 'left' });
    }
  }
}

function dotsRow(ctx, x, y, seq, { r = 11, gap = 30, max = 20 } = {}) {
  const list = String(seq || '').slice(-max).split('');
  list.forEach((d, i) => {
    const cx = x + r + i * gap;
    ctx.beginPath();
    ctx.arc(cx, y, r, 0, Math.PI * 2);
    if (d === 'W') { ctx.fillStyle = C.green; ctx.fill(); }
    else if (d === 'P') { ctx.fillStyle = C.mut; ctx.fill(); }
    else { ctx.strokeStyle = C.coral; ctx.lineWidth = 3.5; ctx.stroke(); }
  });
  return x + list.length * gap;
}

/** Numbers and money in gold, words in cream. */
function goldNumbers(str, base = C.cream) {
  return String(str).split(' ').map((t) => ({ t, color: /[\d$\u00d7]/.test(t) ? C.gold : base }));
}

/** "MY TAIL · 4u at −186 · to win +2.15u" under the proof. */
function myStrip(ctx, m, y) {
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  fill(ctx, PAD, y, CW - PAD * 2, 74, 18, `${tone}14`);
  stroke(ctx, PAD, y, CW - PAD * 2, 74, 18, `${tone}AA`, 2);
  const lead = m.graded ? (m.outcome === 'WIN' ? 'CASHED' : m.outcome === 'LOSS' ? 'LOST' : 'PUSH') : (m.tail ? 'MY TAIL' : 'MY FADE');
  const w = text(ctx, lead, PAD + 28, y + 48, { size: 24, weight: 800, mono: true, spacing: 3, color: tone });
  const rest = m.graded
    ? `${m.selection} ${m.oddsText} \u00b7 ${m.unitsText} \u00b7 ${m.profitText}`
    : `${m.selection} ${m.oddsText} \u00b7 ${m.unitsText}${m.toWinText ? ` to win ${m.toWinText}` : ''}`;
  text(ctx, rest, PAD + 28 + w + 24, y + 48, { size: 28, weight: 700, color: C.cream, max: CW - PAD * 2 - w - 80 });
}

function proofStats(m) {
  const p = m.proof || {};
  const items = [];
  const who = m.tail ? 'sharps\u2019' : 'faded sharps\u2019';
  if (p.win) items.push({ v: p.win, l: `${who} win rate${p.record ? ` \u00b7 ${p.record}` : ''}`, c: C.cream });
  else if (p.record) items.push({ v: p.record, l: 'sharps\u2019 record', c: C.cream });
  if (p.l30) items.push({ v: p.l30, l: 'sharp ROI, last 30 days', c: p.l30.startsWith('-') ? C.coral : C.green });
  else if (p.lifetime) items.push({ v: p.lifetime, l: 'sharp profit, lifetime', c: p.lifetime.startsWith('\u2212') ? C.coral : C.green });
  if (p.money) items.push({ v: p.money, l: p.unopposed ? 'sharp money, unopposed' : `${p.moneyPct || ''} of all sharp money`, c: C.gold });
  else if (p.level) items.push({ v: p.level.rec, l: `our ${p.level.name.toLowerCase()} plays, ${p.recDays} days`, c: C.cream });
  return items;
}

function tapePanel(ctx, m, y, h, { entry = true } = {}) {
  const p = m.proof;
  fill(ctx, PAD, y, CW - PAD * 2, h, 22, C.panel);
  stroke(ctx, PAD, y, CW - PAD * 2, h, 22, C.panelLine);
  const w0 = text(ctx, m.tail ? 'PINNACLE' : 'PINNACLE \u00b7 FADED SIDE', PAD + 28, y + 44, { size: 22, weight: 800, mono: true, spacing: 3, color: C.mut });
  text(ctx, `${p.tapeFrom} \u2192 ${p.tapeTo}`, PAD + 52 + w0, y + 44, { size: 26, weight: 800, mono: true, color: C.gold });
  if (p.limitTo) text(ctx, `LIMIT ${p.limitFrom && p.limitFrom !== p.limitTo ? `${p.limitFrom} \u2192 ` : ''}${p.limitTo}`, CW - PAD - 28, y + 44, { size: 22, weight: 800, mono: true, color: C.mist, align: 'right' });
  tapeChart(ctx, PAD + 40, y + 64, CW - PAD * 2 - 80, h - 84, m.tape, { color: m.tail ? C.gold : C.fade, entryMs: entry ? m.tappedAt : null, entryLabel: entry ? (m.tail ? 'I TAILED' : 'I FADED') : null, labels: false });
}

function drawTicket(ctx, m) {
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  const p = m.proof;
  const stats = proofStats(m);
  if (!p || (!stats.length && !m.tape)) { drawPlainTicket(ctx, m); return; }
  darkFrame(ctx, m, m.graded ? 'RECEIPT' : (m.tail ? 'SHARP ALERT' : 'MY FADE'), tone);
  let y;
  if (m.graded) {
    const cx = CW - PAD - 92;
    ctx.beginPath();
    ctx.arc(cx, 318, 86, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = tone;
    ctx.stroke();
    text(ctx, m.outcome === 'WIN' ? 'W' : m.outcome === 'LOSS' ? 'L' : 'P', cx, 350, { size: 96, weight: 800, color: tone, align: 'center' });
    pickLine(ctx, { ...m, oddsText: '' }, 330, { right: cx - 120, size: 108 });
    text(ctx, [m.oddsText, m.scoreLine || m.opponent].filter(Boolean).join('   '), PAD, 400, { size: 34, weight: 700, mono: true, color: C.mist, max: cx - 120 - PAD });
    y = para(ctx, [{ t: m.sentence, color: C.cream }], PAD, 500, { size: 54, min: 42, max: CW - PAD * 2, maxLines: 2 });
    const third = p.beatClose ? { v: p.beatClose, l: 'where it closed', c: C.green } : stats[0] || { v: m.tail ? 'With' : 'Against', l: 'Sharp Flow', c: stanceColor(m) };
    threeStats(ctx, y + 120, [
      { v: m.profitText, l: m.outcome === 'PUSH' ? 'stake back' : 'result', c: tone },
      stats[0] && third !== stats[0] ? stats[0] : { v: m.unitsText, l: 'my stake', c: C.cream },
      third,
    ]);
  } else {
    pickLine(ctx, m, 320, { size: 112, oddsSize: 88 });
    if (m.opponent) text(ctx, m.opponent, PAD, 380, { size: 34, weight: 500, color: C.mist, max: CW - PAD * 2 });
    y = para(ctx, goldNumbers(m.sentence), PAD, 488, { size: 56, min: 42, max: CW - PAD * 2, maxLines: 2 });
    const fill3 = [...stats];
    if (fill3.length < 3) fill3.push({ v: m.unitsText, l: 'my stake', c: C.gold });
    if (fill3.length < 3) fill3.push({ v: m.toWinText || '\u2014', l: 'to win', c: C.green });
    threeStats(ctx, y + 120, fill3.slice(0, 3));
  }
  const panelY = y + 250;
  if (m.tape && p.tapeFrom) tapePanel(ctx, m, panelY, Math.min(230, 1030 - panelY));
  else boardStrip(ctx, m, panelY);
  myStrip(ctx, m, 1050);
}

function drawPlainTicket(ctx, m) {
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  darkFrame(ctx, m, m.graded ? 'RECEIPT' : m.kicker, tone);
  if (m.graded) {
    const cx = CW - PAD - 100;
    const cy = 340;
    ctx.beginPath();
    ctx.arc(cx, cy, 96, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = tone;
    ctx.stroke();
    text(ctx, m.outcome === 'WIN' ? 'W' : m.outcome === 'LOSS' ? 'L' : 'P', cx, cy + 34, { size: 104, weight: 800, color: tone, align: 'center' });
    text(ctx, 'GRADED', cx, cy + 70, { size: 18, weight: 700, mono: true, spacing: 3, color: tone, align: 'center' });
    pickLine(ctx, { ...m, oddsText: '' }, 350, { right: cx - 130, size: 116 });
    text(ctx, [m.oddsText, m.scoreLine || m.opponent].filter(Boolean).join('   '), PAD, 430, { size: 38, weight: 700, mono: true, color: C.mist, max: cx - 130 - PAD });
    para(ctx, [{ t: m.sentence, color: C.cream }], PAD, 580, { size: 58, min: 44, max: CW - PAD * 2, maxLines: 2 });
    threeStats(ctx, 790, [
      { v: m.profitText, l: m.outcome === 'PUSH' ? 'stake back' : 'result', c: tone },
      { v: m.unitsText, l: 'my stake', c: C.cream },
      { v: m.tail ? 'With' : 'Against', l: 'Sharp Flow', c: stanceColor(m) },
    ]);
    boardStrip(ctx, m, 950);
    text(ctx, `${m.tail ? 'Tailed' : 'Faded'} ${m.tappedShort || ''} \u00b7 graded at the final`, PAD, 1132, { size: 24, weight: 600, mono: true, color: C.mut });
    return;
  }
  pickLine(ctx, m, 340);
  if (m.opponent) text(ctx, m.opponent, PAD, 404, { size: 38, weight: 500, color: C.mist, max: CW - PAD * 2 });
  const [lead, ...rest] = m.sentence.split(' ');
  para(ctx, [{ t: lead, color: tone }, { t: rest.join(' '), color: C.cream }], PAD, 548, { size: 62, min: 46, max: CW - PAD * 2, maxLines: 2 });
  threeStats(ctx, 760, [
    { v: m.unitsText, l: m.ownPrice ? 'my stake, my price' : 'my stake', c: C.gold },
    { v: m.toWinText || '\u2014', l: 'to win', c: C.green },
    sharpsStat(m),
  ]);
  boardStrip(ctx, m, 950);
  text(ctx, `${m.tail ? 'Tailed' : 'Faded'} ${m.tappedShort || ''} \u00b7 graded at the final`, PAD, 1132, { size: 24, weight: 600, mono: true, color: C.mut });
}

function barcode(ctx, x, y, w, h, seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  let xx = x;
  ctx.fillStyle = C.ink;
  while (xx < x + w) {
    s = (s * 1103515245 + 12345) >>> 0;
    const bw = 2 + (s % 5);
    if ((s >> 8) % 3) ctx.fillRect(xx, y, bw, h);
    xx += bw + 2 + ((s >> 4) % 3);
  }
}

function drawSlip(ctx, m) {
  ctx.fillStyle = C.navy;
  ctx.fillRect(0, 0, CW, CH);
  darkFooter(ctx, m);
  const px = 150;
  const pw = CW - px * 2;
  const top = 70;
  const bottom = 1110;
  ctx.save();
  ctx.translate(CW / 2, (top + bottom) / 2);
  ctx.rotate(-0.018);
  ctx.translate(-CW / 2, -(top + bottom) / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ctx.beginPath();
  ctx.moveTo(px, top);
  ctx.lineTo(px + pw, top);
  ctx.lineTo(px + pw, bottom);
  const teeth = 26;
  const tw = pw / teeth;
  for (let i = 0; i < teeth; i++) {
    ctx.lineTo(px + pw - tw * (i + 0.5), bottom - 16);
    ctx.lineTo(px + pw - tw * (i + 1), bottom);
  }
  ctx.closePath();
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  const L = px + 48;
  const R = px + pw - 48;
  const inner = R - L;
  wordmark(ctx, CW / 2 - 150, top + 54, 300, C.ink);
  text(ctx, `SLIP #${m.id}`, CW / 2, top + 132, { size: 24, weight: 700, mono: true, spacing: 4, color: C.inkSoft, align: 'center' });
  dashed(ctx, L, top + 166, inner, 'rgba(21,26,51,0.35)');
  const row = (y, a, b, color = C.ink, bold = false) => {
    text(ctx, a, L, y, { size: 24, weight: 600, mono: true, color: C.inkSoft });
    text(ctx, b, R, y, { size: 24, weight: bold ? 800 : 700, mono: true, color, align: 'right', max: inner - 230 });
  };
  row(top + 216, m.tail ? 'TAILED' : 'FADED', (m.tappedClock || '').toUpperCase());
  row(top + 258, 'DATE', m.dayLabel.toUpperCase());
  dashed(ctx, L, top + 292, inner, 'rgba(21,26,51,0.35)');
  text(ctx, `${m.sport} \u00b7 ${m.market}`, L, top + 344, { size: 24, weight: 700, mono: true, spacing: 2, color: C.inkSoft });
  setFont(ctx, 54, 800, true);
  const ow = m.oddsText ? ctx.measureText(m.oddsText).width + 30 : 0;
  const s = fitSize(ctx, m.selection.toUpperCase(), inner - ow, 70, 40);
  text(ctx, m.selection.toUpperCase(), L, top + 420, { size: s, weight: 800, color: C.ink, max: inner - ow });
  if (m.oddsText) text(ctx, m.oddsText, R, top + 420, { size: Math.min(54, s), weight: 800, mono: true, color: C.ink, align: 'right' });
  if (m.opponent) text(ctx, m.opponent.toUpperCase(), L, top + 464, { size: 24, weight: 600, mono: true, color: C.inkSoft, max: inner });
  dashed(ctx, L, top + 500, inner, 'rgba(21,26,51,0.35)');
  const p = m.proof || {};
  const rows = [
    ['STAKE', m.unitsText],
    [m.graded ? 'PRICE' : 'TO WIN', m.graded ? m.oddsText : (m.toWinText || '\u2014')],
    ['SHARP FLOW', m.tail ? `WITH${m.level ? ` \u00b7 ${m.level.toUpperCase()}` : ''}` : 'AGAINST', m.tail ? C.goldInk : C.fadeInk, true],
    p.money ? ['SHARP MONEY', `${p.money}${p.unopposed ? ' \u00b7 UNOPPOSED' : p.moneyPct ? ` \u00b7 ${p.moneyPct}` : ''}`] : null,
    p.record ? ['SHARPS', `${p.record.replace('\u2013', '-')}${p.win ? ` \u00b7 ${p.win}` : ''}`] : ['PROVEN SHARPS', `${m.sharpsWith} WITH \u00b7 ${m.sharpsAgainst} AGAINST`],
    p.tapeFrom ? ['PINNACLE', `${p.tapeFrom} \u2192 ${p.tapeTo}`] : null,
    p.limitTo ? ['LIMIT', `${p.limitFrom && p.limitFrom !== p.limitTo ? `${p.limitFrom} \u2192 ` : ''}${p.limitTo}`] : null,
    m.graded ? [m.scoreLine ? 'FINAL' : 'STARTED', (m.scoreLine || m.startClock || '\u2014').toUpperCase()] : ['LOCKS', (m.lockClock || '\u2014').toUpperCase()],
  ].filter(Boolean);
  const step = rows.length > 6 ? 34 : 44;
  let y = top + 548;
  for (const [a, b, color, bold] of rows) { row(y, a, b, color, bold); y += step; }
  y = y - step + 36;
  dashed(ctx, L, y, inner, 'rgba(21,26,51,0.35)');
  const resColor = m.graded ? TONE_INK[m.tone] : C.coralInk;
  text(ctx, 'RESULT', L, y + 54, { size: 32, weight: 800, mono: true, color: C.ink });
  text(ctx, m.graded ? m.outcome : 'PENDING', R, y + 54, { size: 32, weight: 800, mono: true, color: resColor, align: 'right' });
  if (m.graded) {
    text(ctx, m.outcome === 'LOSS' ? 'LOST' : m.outcome === 'PUSH' ? 'RETURNED' : 'PAID', L, y + 98, { size: 28, weight: 700, mono: true, color: C.inkSoft });
    text(ctx, m.outcome === 'PUSH' ? m.unitsText : m.profitText, R, y + 98, { size: 28, weight: 800, mono: true, color: resColor, align: 'right' });
  } else {
    text(ctx, 'Graded at the final', L, y + 98, { size: 24, weight: 600, mono: true, color: C.inkSoft });
  }
  const barY = Math.min(y + 128, bottom - 90);
  barcode(ctx, L + 80, barY, inner - 160, 50, m.id);

  if (m.graded) {
    const word = m.outcome === 'WIN' ? 'CASHED' : m.outcome === 'LOSS' ? 'LOSS' : 'PUSH';
    const col = TONE_INK[m.tone];
    ctx.save();
    ctx.translate(CW / 2, barY + 40);
    ctx.rotate(-0.09);
    ctx.globalAlpha = 0.9;
    setFont(ctx, 96, 800, false, 6);
    const ww = ctx.measureText(word).width + 70;
    fill(ctx, -ww / 2, -80, ww, 124, 16, C.paper);
    stroke(ctx, -ww / 2, -80, ww, 124, 16, col, 9);
    text(ctx, word, 0, 18, { size: 96, weight: 800, color: col, align: 'center', spacing: 6 });
    ctx.restore();
  }
  ctx.restore();
}

function drawFront(ctx, m) {
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, CW, CH);
  wordmark(ctx, PAD, 80, 300, C.ink);
  const stamp = [m.dayLabel, m.graded ? 'FINAL' : m.tappedShort].filter(Boolean).join(' \u00b7 ').toUpperCase();
  text(ctx, stamp, CW - PAD, 110, { size: 24, weight: 700, mono: true, spacing: 2, color: C.ink, align: 'right' });
  hline(ctx, PAD, 156, CW - PAD * 2, C.ink, 6);
  hline(ctx, PAD, 168, CW - PAD * 2, C.ink, 2);
  const kick = `${m.graded ? (m.outcome === 'WIN' ? 'RESULT' : m.outcome === 'LOSS' ? 'RESULT' : 'PUSH') : m.tail ? 'TAILING SHARP FLOW' : 'FADING SHARP FLOW'} \u00b7 ${m.sport}`;
  text(ctx, kick, PAD, 246, { size: 26, weight: 800, mono: true, spacing: 3, color: m.graded ? TONE_INK[m.tone] : C.coralInk });
  const end = para(ctx, [{ t: m.headline, color: C.ink }], PAD, 350, { size: 100, min: 70, lh: 1.06, max: CW - PAD * 2, maxLines: 5 });
  let body;
  if (m.graded) {
    body = `${m.scoreLine ? `Final: ${m.scoreLine}. ` : ''}${m.tail ? 'Tailed' : 'Faded'} at ${m.oddsText} for ${m.unitsText}${m.tappedShort ? ` at ${m.tappedShort}` : ''}, graded at the final.`;
  } else {
    const mk = m.market === 'MONEYLINE' ? 'The moneyline' : m.market === 'SPREAD' ? 'The spread' : 'The total';
    const lockWord = Number.isFinite(m.lockMs) && m.now >= m.lockMs ? 'locked at' : 'locks at';
    const pr = m.proof;
    const why = pr?.record ? `The sharps on it are ${pr.record}${pr.money ? `, with ${pr.money} in` : ''}.`
      : pr?.tapeMoved ? `Pinnacle has moved it from ${pr.tapeFrom} to ${pr.tapeTo}.` : `${m.proofText}.`;
    body = `${mk} at ${m.oddsText} ${m.lockClock ? `${lockWord} ${m.lockClock}` : 'is open'}. ${why}`;
  }
  para(ctx, [{ t: body, color: C.inkSoft }], PAD, end + 90, { size: 38, min: 30, weight: 500, lh: 1.3, max: CW - PAD * 2, maxLines: 3 });
  const y = 960;
  hline(ctx, PAD, y, CW - PAD * 2, 'rgba(21,26,51,0.25)');
  const colW = (CW - PAD * 2) / 3;
  const items = m.graded
    ? [
      { v: m.profitText, l: 'result', c: TONE_INK[m.tone] },
      { v: m.oddsText, l: m.ownPrice ? 'my price' : 'price', c: C.ink },
      { v: m.unitsText, l: 'my stake', c: C.ink },
    ]
    : [
      { v: m.unitsText, l: 'my stake', c: C.goldInk },
      { v: m.toWinText || '\u2014', l: 'to win', c: C.greenInk },
      { v: m.tail ? String(m.sharpsWith) : (m.ourUnits ? `${m.ourUnits}u` : '\u2014'), l: m.tail ? 'proven sharps with me' : 'Sharp Flow staked', c: C.ink },
    ];
  items.forEach((it, i) => {
    const x = PAD + i * colW;
    if (i) hline(ctx, x - 24, y + 30, 2, 'rgba(21,26,51,0.2)', 110);
    text(ctx, it.v, x, y + 92, { size: fitSize(ctx, it.v, colW - 40, 60, 34, 800, true), weight: 800, mono: true, color: it.c });
    text(ctx, it.l, x, y + 136, { size: 24, weight: 600, color: C.inkSoft, max: colW - 40 });
  });
  hline(ctx, PAD, CH - 178, CW - PAD * 2, 'rgba(21,26,51,0.25)');
  text(ctx, m.handle ? `@${m.handle}` : 'My Flow', PAD, CH - 114, { size: 34, weight: 800, color: C.ink, max: 600 });
  text(ctx, m.link, PAD, CH - 66, { size: 26, weight: 600, mono: true, color: C.inkSoft, max: 640 });
  text(ctx, 'Graded on the record', CW - PAD, CH - 114, { size: 24, weight: 600, mono: true, color: C.inkSoft, align: 'right' });
  text(ctx, '21+ \u00b7 1-800-GAMBLER', CW - PAD, CH - 66, { size: 22, weight: 600, mono: true, color: C.inkSoft, align: 'right' });
}

function drawPoll(ctx, m) {
  darkFrame(ctx, m, 'YOUR CALL', C.gold);
  text(ctx, 'Tail or fade?', PAD, 350, { size: 128, weight: 800 });
  const y = 420;
  fill(ctx, PAD, y, CW - PAD * 2, 300, 28, C.panel);
  stroke(ctx, PAD, y, CW - PAD * 2, 300, 28, C.panelLine);
  const inner = { ...m };
  ctx.save();
  ctx.translate(36, 0);
  pickLine(ctx, inner, y + 100, { size: 72, oddsSize: 60, right: CW - PAD - 72 });
  ctx.restore();
  const lev = m.level ? `${m.level.toLowerCase()} play` : 'play';
  const lines = [
    m.tail ? `Sharp Flow's ${lev}${m.ourUnits ? `, ${m.ourUnits}u` : ''}.` : `The other side of Sharp Flow's ${lev}.`,
    m.tail && m.sharpsWith ? `${m.sharpsWith} proven sharp${m.sharpsWith === 1 ? '' : 's'} on it.` : null,
    m.proof?.record ? `Sharps ${m.proof.record}${m.proof.money ? `, ${m.proof.money} in` : ''}.` : null,
    m.proof?.tapeMoved ? `Pinnacle ${m.proof.tapeFrom} \u2192 ${m.proof.tapeTo}.` : null,
    m.lockClock ? `Locks ${m.lockClock}.` : null,
  ].filter(Boolean).join(' ');
  para(ctx, [{ t: lines, color: C.mist }], PAD + 36, y + 172, { size: 36, min: 28, weight: 500, lh: 1.32, max: CW - PAD * 2 - 72, maxLines: 3 });
  const by = 790;
  const bw = (CW - PAD * 2 - 28) / 2;
  fill(ctx, PAD, by, bw, 156, 26, C.gold);
  setFont(ctx, 64, 800, false);
  const tw = ctx.measureText('TAIL').width;
  fin(ctx, PAD + bw / 2 - tw / 2 - 70, by + 50, 54, C.navy);
  text(ctx, 'TAIL', PAD + bw / 2 + 30, by + 100, { size: 64, weight: 800, color: C.navy, align: 'center' });
  stroke(ctx, PAD + bw + 28, by, bw, 156, 26, C.fade, 5);
  text(ctx, 'FADE', PAD + bw + 28 + bw / 2, by + 100, { size: 64, weight: 800, color: C.fade, align: 'center' });
  text(ctx, 'I took my side. Reply with yours.', PAD, 1052, { size: 40, weight: 700 });
  text(ctx, 'Graded at the final. Both sides.', PAD, 1108, { size: 26, weight: 600, mono: true, color: C.mut });
}

function drawCountdown(ctx, m) {
  darkFrame(ctx, m, m.kicker, stanceColor(m));
  const cd = countdown(m);
  const cx = CW / 2;
  const cy = 540;
  const r = 230;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = C.track;
  ctx.lineWidth = 36;
  ctx.stroke();
  if (cd.frac > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.03, cd.frac));
    ctx.strokeStyle = stanceColor(m);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  text(ctx, cd.text, cx, cy + 40, { size: fitSize(ctx, cd.text, 360, 140, 80, 800, true), weight: 800, mono: true, align: 'center' });
  text(ctx, cd.label, cx, cy + 100, { size: 26, weight: 700, mono: true, spacing: 4, color: C.mist, align: 'center' });
  pickLine(ctx, m, 920, { size: 92, oddsSize: 76 });
  para(ctx, [{ t: m.sentence, color: stanceColor(m) }, { t: m.toWinText ? `${m.unitsText} to win ${m.toWinText}.` : `${m.unitsText}.`, color: C.cream }], PAD, 1000, { size: 40, min: 30, weight: 700, max: CW - PAD * 2, maxLines: 2 });
  text(ctx, [m.lockClock ? `Locks ${m.lockClock}` : null, m.startClock ? `starts ${m.startClock}` : null].filter(Boolean).join(' \u00b7 '), PAD, 1120, { size: 24, weight: 600, mono: true, color: C.mut });
}

function drawScoreboard(ctx, m) {
  const tone = TONE[m.tone];
  darkFrame(ctx, { ...m, meta: m.tail ? 'WHEN I TAIL SHARP FLOW' : 'WHEN I FADE SHARP FLOW' }, 'MY RECORD', stanceColor(m));
  const rec = m.record;
  text(ctx, rec.record, PAD, 470, { size: fitSize(ctx, rec.record, CW - PAD * 2, 230, 120, 800, false), weight: 800 });
  text(ctx, `${rec.units > 0 ? '+' : rec.units < 0 ? '\u2212' : ''}${Math.abs(rec.units)}u`, PAD, 570, { size: 76, weight: 800, mono: true, color: rec.units >= 0 ? C.green : C.coral });
  const dots = rec.last;
  const mine = (rec.lastIds || []).lastIndexOf(m.posId);
  const ringAt = mine >= 0 ? mine : -1;
  const gap = 46;
  dots.forEach((o, i) => {
    const x = PAD + 18 + i * gap;
    ctx.beginPath();
    ctx.arc(x, 670, 17, 0, Math.PI * 2);
    ctx.fillStyle = o === 'WIN' ? C.green : o === 'LOSS' ? C.coral : C.mut;
    ctx.fill();
    if (i === ringAt) {
      ctx.beginPath();
      ctx.arc(x, 670, 25, 0, Math.PI * 2);
      ctx.strokeStyle = C.cream;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  });
  text(ctx, dots.length > 1 ? `LAST ${dots.length}${ringAt >= 0 ? ', THIS ONE RINGED' : ''}` : 'FIRST ONE ON THE RECORD', PAD, 740, { size: 22, weight: 700, mono: true, spacing: 3, color: C.mut });
  const y = 800;
  fill(ctx, PAD, y, CW - PAD * 2, 300, 28, C.panel);
  stroke(ctx, PAD, y, CW - PAD * 2, 300, 28, C.panelLine);
  text(ctx, m.outcome === 'WIN' ? 'THIS ONE \u00b7 CASHED' : m.outcome === 'LOSS' ? 'THIS ONE \u00b7 LOST' : 'THIS ONE \u00b7 PUSH', PAD + 36, y + 62, { size: 24, weight: 700, mono: true, spacing: 3, color: tone });
  setFont(ctx, 72, 800, true);
  const pw = ctx.measureText(m.profitText).width;
  const s = fitSize(ctx, m.selection, CW - PAD * 2 - 72 - pw - 40, 64, 36);
  text(ctx, m.selection, PAD + 36, y + 150, { size: s, weight: 800, max: CW - PAD * 2 - 72 - pw - 40 });
  text(ctx, m.profitText, CW - PAD - 36, y + 150, { size: 72, weight: 800, mono: true, color: tone, align: 'right' });
  text(ctx, [m.oddsText, m.unitsText, m.scoreLine].filter(Boolean).join(' \u00b7 '), PAD + 36, y + 206, { size: 28, weight: 600, mono: true, color: C.mist, max: CW - PAD * 2 - 72 });
  text(ctx, m.sentence, PAD + 36, y + 256, { size: 30, weight: 700, color: C.cream, max: CW - PAD * 2 - 72 });
}

function drawTape(ctx, m) {
  const p = m.proof;
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  darkFrame(ctx, m, 'LINE MOVE', tone);
  let head;
  if (m.graded && p.beatClose) head = `Got ${m.oddsText}. It closed ${p.beatClose}.`;
  else if (m.graded) head = `${m.tail ? 'Tailed' : 'Faded'} at ${m.oddsText}. Pinnacle closed ${p.tapeTo}.`;
  else if (!p.tapeMoved) head = m.tail ? 'Pinnacle is holding the number.' : 'Fading a number Pinnacle won\u2019t move.';
  else head = m.tail ? 'The sharp book moved our way.' : 'Fading the move.';
  para(ctx, [{ t: head, color: C.cream }], PAD, 300, { size: 58, min: 44, max: CW - PAD * 2, maxLines: 2 });
  const big = `${p.tapeFrom} \u2192 ${p.tapeTo}`;
  text(ctx, `${m.selection} \u00b7 Pinnacle`, PAD, 440, { size: 30, weight: 700, color: C.mist, max: CW - PAD * 2 });
  text(ctx, big, PAD, 548, { size: fitSize(ctx, big, CW - PAD * 2, 116, 70, 800, true), weight: 800, mono: true, color: tone });
  tapeChart(ctx, PAD, 590, CW - PAD * 2, 300, m.tape, { color: m.tail ? C.gold : C.fade, entryMs: m.tappedAt, entryLabel: m.tail ? 'I TAILED' : 'I FADED' });
  threeStats(ctx, 960, [
    { v: p.tapeFrom, l: 'Pinnacle open', c: C.mist },
    { v: p.tapeTo, l: m.graded ? 'Pinnacle close' : 'Pinnacle now', c: tone },
    p.limitTo ? { v: p.limitTo, l: p.limitUp ? `limit, up from ${p.limitFrom}` : 'Pinnacle limit', c: C.cream } : { v: m.oddsText, l: 'my price', c: C.cream },
  ]);
  myStrip(ctx, m, 1080);
}

function drawSharps(ctx, m) {
  const p = m.proof;
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  darkFrame(ctx, m, m.tail ? 'THE SHARPS' : 'WHO I FADED', tone);
  pickLine(ctx, m, 300, { size: 64, oddsSize: 56 });
  if (p.money) {
    text(ctx, p.money, PAD, 460, { size: 150, weight: 800, mono: true, color: C.gold });
    text(ctx, `sharp money on ${m.tail ? 'my side' : 'the side I faded'}${p.sharpsN ? ` \u00b7 ${p.sharpsN} ${p.sharpsN === 1 ? 'sharp' : 'sharps'}` : ''}`, PAD, 512, { size: 30, weight: 600, color: C.mist });
    const pct = parseInt(p.moneyPct, 10);
    const bw = CW - PAD * 2;
    fill(ctx, PAD, 548, bw, 22, 11, p.oppMoney ? 'rgba(240,113,103,0.75)' : 'rgba(180,186,212,0.12)');
    fill(ctx, PAD, 548, Math.max(22, bw * ((Number.isFinite(pct) ? pct : 100) / 100)), 22, 11, C.gold);
    text(ctx, p.unopposed ? 'UNOPPOSED \u00b7 NO SHARP ON THE OTHER SIDE' : `${p.moneyPct || ''} OF SHARP MONEY${p.oppMoney ? ` \u00b7 ${p.oppMoney} AGAINST` : ''}`, PAD, 610, { size: 22, weight: 800, mono: true, spacing: 2, color: p.unopposed ? C.green : C.mist });
  } else {
    text(ctx, 'Proven sharps on it', PAD, 460, { size: 64, weight: 800 });
  }
  const cells = [
    p.win ? { v: p.win, l: 'win rate', c: C.cream } : null,
    p.record ? { v: p.record, l: 'record', c: C.cream } : null,
    p.l30 ? { v: p.l30, l: 'ROI, last 30 days', c: p.l30.startsWith('-') ? C.coral : C.green } : null,
    p.lifetime ? { v: p.lifetime, l: 'profit, lifetime', c: p.lifetime.startsWith('\u2212') ? C.coral : C.green } : null,
  ].filter(Boolean);
  const colW = (CW - PAD * 2) / 2;
  cells.slice(0, 4).forEach((c, i) => stat(ctx, PAD + (i % 2) * colW, 720 + Math.floor(i / 2) * 130, c.v, c.l, c.c, colW));
  let y = 720 + Math.ceil(Math.min(4, cells.length) / 2) * 130 + 10;
  if (p.dots && p.dots.length >= 2) {
    text(ctx, `LAST ${p.dots.length} BETS`, PAD, y, { size: 22, weight: 800, mono: true, spacing: 3, color: C.mut });
    dotsRow(ctx, PAD + 220, y - 8, p.dots, { r: 11, gap: 31 });
    y += 60;
  }
  if (p.size && y < 1030) {
    text(ctx, 'BIGGEST BET', PAD, y, { size: 22, weight: 800, mono: true, spacing: 3, color: C.mut });
    text(ctx, `${p.size} their usual size`, PAD + 220, y, { size: 30, weight: 800, color: C.gold });
  }
  myStrip(ctx, m, 1080);
}

function drawRecord(ctx, m) {
  const p = m.proof;
  darkFrame(ctx, { ...m, meta: `SHARP FLOW \u00b7 LAST ${p.recDays || 14} DAYS` }, 'OUR RECORD', C.gold);
  const lv = p.level;
  if (lv) {
    text(ctx, `${lv.name} plays \u00b7 ${lv.range}`, PAD, 300, { size: 40, weight: 800, color: C.gold });
    text(ctx, lv.rec, PAD, 470, { size: fitSize(ctx, lv.rec, CW - PAD * 2, 190, 110, 800, false), weight: 800 });
    text(ctx, lv.units, PAD, 560, { size: 72, weight: 800, mono: true, color: lv.u >= 0 ? C.green : C.coral });
    if (lv.seq) dotsRow(ctx, PAD, 630, lv.seq, { r: 13, gap: 40 });
  }
  let y = lv ? 700 : 300;
  const c = p.cell;
  if (c) {
    fill(ctx, PAD, y, CW - PAD * 2, 150, 22, C.panel);
    stroke(ctx, PAD, y, CW - PAD * 2, 150, 22, C.panelLine);
    text(ctx, (p.cellLabel || '').toUpperCase(), PAD + 30, y + 50, { size: 22, weight: 800, mono: true, spacing: 3, color: C.mut });
    text(ctx, `${c.rec}`, PAD + 30, y + 112, { size: 54, weight: 800 });
    text(ctx, c.units, CW - PAD - 30, y + 112, { size: 54, weight: 800, mono: true, color: c.u >= 0 ? C.green : C.coral, align: 'right' });
    y += 180;
  }
  if (p.all) {
    text(ctx, `Every play, every sport: ${p.all.rec}, ${p.all.units}.`, PAD, y + 30, { size: 32, weight: 700, color: C.mist, max: CW - PAD * 2 });
  }
  text(ctx, 'Every play graded after the final. Losses stay on the record.', PAD, 1020, { size: 24, weight: 600, mono: true, color: C.mut, max: CW - PAD * 2 });
  myStrip(ctx, m, 1050);
}

const DRAW = { ticket: drawTicket, tape: drawTape, sharps: drawSharps, record: drawRecord, slip: drawSlip, front: drawFront, poll: drawPoll, countdown: drawCountdown, scoreboard: drawScoreboard };

function cardCanvas(style, m) {
  const c = document.createElement('canvas');
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext('2d');
  (DRAW[style] || drawTicket)(ctx, m);
  return c;
}

/** The card as an object on the navy stage, with rounded corners. */
function placeCard(ctx, card, x, y, w) {
  const h = w * (CH / CW);
  const r = w * 0.04;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = w * 0.06;
  ctx.shadowOffsetY = w * 0.02;
  fill(ctx, x, y, w, h, r, C.navy);
  ctx.restore();
  ctx.save();
  rrect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(card, x, y, w, h);
  ctx.restore();
  stroke(ctx, x, y, w, h, r, 'rgba(180,186,212,0.22)', 2);
}

function stage(ctx, w, h, m) {
  ctx.fillStyle = C.navy;
  ctx.fillRect(0, 0, w, h);
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  const g = ctx.createRadialGradient(w * 0.8, h * 0.15, 20, w * 0.8, h * 0.15, Math.max(w, h) * 0.8);
  g.addColorStop(0, `${tone}26`);
  g.addColorStop(1, 'rgba(10,14,39,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Draws `style` for model `m` in format `format` onto `canvas`. */
export function drawShareCard(canvas, { style, format = 'square', model: m }) {
  const f = FORMATS.find((x) => x.id === format) || FORMATS[1];
  canvas.width = f.w;
  canvas.height = f.h;
  const ctx = canvas.getContext('2d');
  const card = cardCanvas(style, m);
  if (f.id === 'square') {
    ctx.drawImage(card, 0, 0);
    return canvas;
  }
  const tone = m.graded ? TONE[m.tone] : stanceColor(m);
  stage(ctx, f.w, f.h, m);
  if (f.id === 'post') {
    const cw = 472;
    placeCard(ctx, card, f.w - cw - 52, (f.h - cw * (CH / CW)) / 2, cw);
    const L = 64;
    const maxW = f.w - cw - 52 - L - 56;
    wordmark(ctx, L, 64, 250);
    text(ctx, m.graded ? m.kicker : m.kicker, L, 186, { size: 24, weight: 800, mono: true, spacing: 4, color: tone });
    const end = para(ctx, [{ t: m.graded ? m.sentence : (style === 'poll' ? 'Tail or fade?' : m.sentence), color: C.cream }], L, 262, { size: 64, min: 44, lh: 1.08, max: maxW, maxLines: 3 });
    const sub = m.graded ? [m.selection, m.oddsText, m.profitText].filter(Boolean).join('  ') : [m.selection, m.oddsText, m.unitsText].filter(Boolean).join('  ');
    text(ctx, sub, L, end + 64, { size: fitSize(ctx, sub, maxW, 32, 22, 700, true), weight: 700, mono: true, color: m.graded ? tone : C.mist, max: maxW });
    hline(ctx, L, f.h - 132, maxW, C.line);
    text(ctx, m.handle ? `@${m.handle}` : 'My Flow', L, f.h - 82, { size: 30, weight: 800, max: maxW });
    text(ctx, m.link, L, f.h - 44, { size: fitSize(ctx, m.link, maxW - 80, 22, 16, 600, true), weight: 600, mono: true, color: C.mist, max: maxW - 80 });
    text(ctx, '21+', L + maxW, f.h - 44, { size: 20, weight: 600, mono: true, color: C.mut, align: 'right' });
    return canvas;
  }
  // story
  const cw = 900;
  const ch = cw * (CH / CW);
  const top = 370;
  fin(ctx, f.w / 2 - 30, 96, 60, C.gold);
  para(ctx, [{ t: style === 'poll' && !m.graded ? 'Tail or fade?' : m.sentence, color: C.cream }], f.w / 2, 236, { size: 64, min: 44, lh: 1.1, max: f.w - 140, maxLines: 2, align: 'center' });
  placeCard(ctx, card, (f.w - cw) / 2, top, cw);
  const by = top + ch + 120;
  text(ctx, m.graded ? 'Track yours on Sharp Flow' : 'Tail with me on Sharp Flow', f.w / 2, by, { size: 46, weight: 800, align: 'center' });
  text(ctx, m.link, f.w / 2, by + 64, { size: 32, weight: 700, mono: true, color: C.gold, align: 'center', max: f.w - 140 });
  text(ctx, '21+ \u00b7 1-800-GAMBLER', f.w / 2, f.h - 70, { size: 22, weight: 600, mono: true, color: C.mut, align: 'center' });
  return canvas;
}

/** Waits for the brand fonts so the first card is not drawn in a fallback. */
export async function shareFontsReady() {
  try {
    if (!document.fonts) return;
    await Promise.race([
      Promise.all(['800 64px Inter', '700 32px Inter', '500 32px Inter'].map((f) => document.fonts.load(f))),
      new Promise((r) => setTimeout(r, 1200)),
    ]);
  } catch { /* draw with what is loaded */ }
}
