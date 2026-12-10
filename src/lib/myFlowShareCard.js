/**
 * Share images for My Flow, drawn on a canvas in the browser: tonight's
 * slip, a win, and the week. 1080×1350, brand colours, the outlined
 * wordmark from brandPaths (never retyped), the member's handle and
 * referral link. Nothing leaves the device until the member shares it.
 */
import { BRAND, FIN_MARK_PATH, WORDMARK } from '../components/brand/brandPaths';

const W = 1080;
const H = 1350;
const C = {
  navy: BRAND?.navy || '#0A0E27',
  cream: '#F4F1E8',
  mist: '#B4BAD4',
  mut: '#8A90AE',
  gold: BRAND?.gold || '#F5B82E',
  fade: '#8EA7FF',
  green: '#2FD57E',
  coral: '#F07167',
  panel: '#131938',
  line: 'rgba(180,186,212,0.18)',
};
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

export const refLink = (handle) => `sharpflowhq.com/?ref=${encodeURIComponent(handle || 'flow')}`;

function wordmark(ctx, x, y, width) {
  const s = width / WORDMARK.width;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = C.cream;
  ctx.fill(new Path2D(WORDMARK.sh));
  ctx.fill(new Path2D(WORDMARK.rpFlow));
  const f = WORDMARK.fin;
  ctx.translate(f.x, f.y);
  ctx.scale(f.width / 100, f.height / 100);
  ctx.fillStyle = C.gold;
  ctx.fill(new Path2D(FIN_MARK_PATH));
  ctx.restore();
}

function text(ctx, str, x, y, { size = 40, weight = 700, color = C.cream, align = 'left', max = null } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  let s = String(str ?? '');
  if (max) while (s.length > 1 && ctx.measureText(s).width > max) s = `${s.slice(0, -2)}\u2026`;
  ctx.fillText(s, x, y);
}

function rounded(ctx, x, y, w, h, r, fill, stroke = null) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

function frame(ctx, kicker, handle) {
  ctx.fillStyle = C.navy;
  ctx.fillRect(0, 0, W, H);
  wordmark(ctx, 80, 92, 420);
  text(ctx, kicker, 80, 270, { size: 30, weight: 800, color: C.gold });
  ctx.fillStyle = C.line;
  ctx.fillRect(80, H - 190, W - 160, 2);
  text(ctx, handle || '', 80, H - 120, { size: 34, weight: 700 });
  text(ctx, refLink(handle), 80, H - 72, { size: 28, weight: 500, color: C.mist });
  text(ctx, 'Graded after every final', W - 80, H - 72, { size: 26, weight: 500, color: C.mut, align: 'right' });
}

function stanceChip(ctx, stance, x, y) {
  const t = stance === 'tail';
  rounded(ctx, x, y - 34, 112, 46, 10, t ? 'rgba(245,184,46,0.16)' : 'rgba(142,167,255,0.16)');
  text(ctx, t ? 'TAIL' : 'FADE', x + 56, y - 2, { size: 24, weight: 800, color: t ? C.gold : C.fade, align: 'center' });
}

const odds = (o) => (Number(o) > 0 ? `+${o}` : String(o).replace('-', '\u2212'));

/** Tonight's open positions, up to seven. */
export function drawSlip(canvas, { handle, dateLabel, positions, amount }) {
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  frame(ctx, `TONIGHT \u00b7 ${dateLabel}`.toUpperCase(), handle);
  const list = positions.slice(0, 7);
  text(ctx, `${positions.length} ${positions.length === 1 ? 'position' : 'positions'}`, 80, 350, { size: 64, weight: 800 });
  let y = 470;
  for (const p of list) {
    rounded(ctx, 80, y - 70, W - 160, 104, 20, C.panel);
    stanceChip(ctx, p.stance, 110, y);
    text(ctx, p.selection, 248, y - 2, { size: 38, weight: 800, max: 520 });
    text(ctx, `${amount(p.units, true)} \u00b7 ${odds(p.odds)}`, W - 110, y - 2, { size: 34, weight: 700, color: C.gold, align: 'right' });
    y += 122;
  }
  if (positions.length > list.length) text(ctx, `and ${positions.length - list.length} more`, 80, y, { size: 30, weight: 600, color: C.mist });
}

/** One win. */
export function drawWin(canvas, { handle, position, amount }) {
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  frame(ctx, 'CASHED', handle);
  const p = position;
  stanceChip(ctx, p.stance, 80, 420);
  text(ctx, p.selection, 80, 540, { size: 86, weight: 800, max: W - 160 });
  text(ctx, amount(p.profit), 80, 720, { size: 170, weight: 800, color: C.green });
  text(ctx, `${amount(p.units, true)} at ${odds(p.odds)}`, 80, 800, { size: 40, weight: 600, color: C.mist });
  text(ctx, [p.sport, [p.away, p.home].filter(Boolean).join(' @ ')].filter(Boolean).join(' \u00b7 '), 80, 860, { size: 34, weight: 500, color: C.mut, max: W - 160 });
  text(ctx, p.vsBoard === 'with' ? `Tailed Sharp Flow${p.level ? ` (${p.level})` : ''}` : 'Faded Sharp Flow', 80, 960, { size: 36, weight: 700, color: p.vsBoard === 'with' ? C.gold : C.fade });
}

/** The week against the board. */
export function drawWeek(canvas, { handle, label, me, board, amount }) {
  // label: 'week' | 'month' | 'season'
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  frame(ctx, label === 'season' ? 'MY SEASON \u00b7 SINCE JUNE 1' : `MY ${label}`.toUpperCase(), handle);
  text(ctx, amount(me.units), 80, 520, { size: 190, weight: 800, color: me.units >= 0 ? C.green : C.coral });
  text(ctx, `${me.record}${me.roi != null ? ` \u00b7 ROI ${me.roi}%` : ''}`, 80, 600, { size: 44, weight: 600, color: C.mist });
  const max = Math.max(Math.abs(me.units), Math.abs(board.units), 1);
  const bar = (y, labelTxt, u, color) => {
    text(ctx, labelTxt, 80, y + 28, { size: 34, weight: 700, color: color === C.gold ? C.gold : C.cream });
    rounded(ctx, 330, y, 500, 26, 13, 'rgba(255,255,255,0.07)');
    rounded(ctx, 330, y, Math.max(12, (Math.abs(u) / max) * 500), 26, 13, color);
    text(ctx, amount(u), W - 80, y + 28, { size: 34, weight: 800, color: color === C.gold ? C.gold : C.cream, align: 'right' });
  };
  bar(720, 'Me', me.units, me.units >= 0 ? C.green : C.coral);
  bar(800, 'Sharp Flow', board.units, C.gold);
  const diff = me.units - board.units;
  text(ctx, diff >= 0 ? `Beat the board by ${amount(diff).replace('+', '')}` : `The board was ahead by ${amount(-diff).replace('+', '')}`, 80, 950, { size: 46, weight: 800 });
}

/** Share the canvas as an image, or download it where sharing files is not supported. */
export async function shareCanvas(canvas, { filename, text: msg }) {
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: msg });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}

const TIER_COLOR = { bronze: '#C9935A', silver: '#C9CDE0', gold: C.gold };

/** An achievement, earned. */
export function drawAchievement(canvas, { handle, achievement: a }) {
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  frame(ctx, 'ACHIEVEMENT', handle);
  const ring = TIER_COLOR[a.tierName] || C.gold;
  ctx.beginPath();
  ctx.arc(W / 2, 560, 170, 0, Math.PI * 2);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = ring;
  ctx.stroke();
  ctx.save();
  ctx.translate(W / 2 - 95, 480);
  ctx.scale(1.9, 1.6);
  ctx.fillStyle = C.gold;
  ctx.fill(new Path2D(FIN_MARK_PATH));
  ctx.restore();
  text(ctx, a.name, W / 2, 860, { size: 76, weight: 800, align: 'center', max: W - 160 });
  text(ctx, (a.single ? 'EARNED' : a.tierName || '').toUpperCase(), W / 2, 930, { size: 34, weight: 800, color: ring, align: 'center' });
  text(ctx, `${a.value} ${a.unit}`, W / 2, 1000, { size: 34, weight: 500, color: C.mist, align: 'center', max: W - 160 });
}
