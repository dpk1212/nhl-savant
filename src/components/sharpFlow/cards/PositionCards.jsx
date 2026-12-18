/**
 * Sharp Flow position cards — Live + Locked presentation views.
 * Ported from LivePositionCardLab (v12 battle / locked slip).
 * Pure UI: expects a normalized fixture `f`. Adapters map production data.
 */
import { useState, useEffect, useMemo } from 'react';
import { Check, Lock, LockOpen, Flag, ChevronDown, Clock, X, Star } from 'lucide-react';
import { AGS_V12_DISPLAY_TIERS, AGS_V12_PATH_TO_DISPLAY } from '../../../lib/ags.js';
import LockedClarityExpanded from './LockedClarityExpanded';
import OddsLimitSpark from './OddsLimitSpark';
import LockTapeSwitch from './LockTapeSwitch';
import LockedCollapsedRiver from './LockedCollapsedRiver';
import TeamCrest, { pickCrestName } from './TeamCrest.jsx';
import { collegeFace, splitCollegePick } from '../../../utils/collegeSchool.js';
import CollegePick from './CollegePick.jsx';
import { BookLogo, shopBookKey, EXCHANGE_BOOK_KEYS } from './bookLogo.jsx';
import HeroShopPrice from './HeroShopPrice.jsx';
import {
  pinPostedOdds,
  shopRailHidden,
  shopLineMatchesPlay,
  sharpConsensusFromBooks,
  bookBeatsConsensus,
  resolveHeroShop,
} from '../../../lib/shopTicketLine.js';
import { lockedCardToWin } from '../../../lib/cardPayout.js';
import { unitMarketHit } from '../../../lib/unitMarketHit.js';
import { portfolioWalletsOnCard } from '../../../lib/mySharps.js';
import { FAV_JUICE_MUTE_THR } from '../../../lib/walletClvSkill.js';
import { cardFaceV2 } from '../../../lib/cardFace.js';
import { stakeLevel } from '../../../lib/stakeLevel.js';
import { lockClock } from '../../../lib/lockClock.js';
import { FaceBody } from './LockedFaceParts.jsx';
import { FACE } from './faceTokens.js';

function fmtAmericanPrice(o) {
  if (o == null || !Number.isFinite(Number(o)) || Number(o) === 0) return '—';
  const n = Number(o);
  return n > 0 ? `+${n}` : `${n}`;
}

/** Ticket freezes 15 min before first pitch/kick — same gate as the cron. */
const LOCK_LEAD_MS = 15 * 60 * 1000;

function formatLockCountdown(ms) {
  if (ms <= 0) return null;
  const h = Math.floor(ms / 36e5);
  const m = Math.floor((ms % 36e5) / 6e4);
  const s = Math.floor((ms % 6e4) / 1e3);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (ms >= 10 * 60 * 1000) return `${m}m`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Press-ladder gate failure → subscriber copy. `v8_pressReason` is
 * `gate_fail:<a>,<b>` listing every gate that failed; the first failure in
 * veto order (informed money against → no press → money → no Door-2 for)
 * is the one worth saying.
 */
function pressGateCopy(pressReason, { long = false } = {}) {
  if (String(pressReason || '').startsWith('fade_f_veto_of_')) {
    return long ? 'A cold wallet on a losing streak is on our side — no ticket' : 'A cold wallet on a losing streak is on our side';
  }
  const failed = String(pressReason || '').startsWith('gate_fail:')
    ? String(pressReason).slice('gate_fail:'.length).split(',')
    : [];
  if (failed.includes('door2_against')) {
    return long ? 'A proven wallet is on the other side — no ticket' : 'A proven wallet is on the other side';
  }
  if (failed.includes('no_seasoned_press')) {
    return long ? 'No seasoned wallet sizing up — no ticket' : 'No seasoned wallet sizing up';
  }
  if (failed.includes('money')) {
    return long ? 'Sharp money is split — under 60% on our side' : 'Sharp money is split';
  }
  if (failed.includes('no_door2_for')) {
    return long ? 'No proven wallet on our side — no ticket' : 'No proven wallet on our side';
  }
  return long ? 'No seasoned press with the money — no ticket' : 'No seasoned press with the money';
}

/** Audit tooltip for a 0u / NO PLAY card — technical mute reason. */
function trackedMuteLabel({ mutedBy, tapeAction, unitsPreTape, unitsPreFlinchFailOpen, unitsPreMaxSrSub4, unitsPreNoConfirmed, unitsPreSteamTail, unitsPreFavJuice, unitsPreStFat, unitsPreMarketSkill, unitsPreHardAg, unitsPreHardStFor, unitsPrePressEdgeNet, steamTailReason, pressReason, pressEdgeNetReason, stakePath } = {}) {
  const preU = [
    unitsPrePressEdgeNet, unitsPreHardStFor, unitsPreHardAg, unitsPreMarketSkill, unitsPreStFat, unitsPreFavJuice, unitsPreSteamTail,
    unitsPreNoConfirmed, unitsPreMaxSrSub4, unitsPreFlinchFailOpen, unitsPreTape,
  ].find((n) => Number.isFinite(n) && n > 0) ?? null;
  const pre = preU != null
    ? `${preU % 1 === 0 ? preU.toFixed(0) : preU.toFixed(1)}u → 0u`
    : null;
  if (mutedBy === 'tape-weak' || tapeAction === 'mute' || tapeAction === 'MUTE') {
    return pre ? `Tape mute · ${pre}` : 'Tape mute — weak EDGE / CLV';
  }
  if (mutedBy === 'believed-cut') {
    return pre ? `Believed-cut leftover · ${pre}` : 'Believed-cut leftover — clamped under 4u';
  }
  if (mutedBy === 'fail-open-sub4') {
    return pre ? `Tape fail-open · ${pre}` : 'Tape fail-open — sub-4 cancelled';
  }
  if (mutedBy === 'maxsr-sub4') {
    return pre ? `maxSR sub-4 cut · ${pre}` : 'maxSR sub-4 cut — FOR sizeRatio < 1';
  }
  if (mutedBy === 'no-confirmed') {
    return pre ? `No CONFIRMED on FOR · ${pre}` : 'No CONFIRMED on FOR — muted';
  }
  if (mutedBy === 'steam-tail') {
    const lean = steamTailReason === 'lean_no_arriving';
    const label = lean ? 'Unconfirmed size — no arriving steam' : 'Unconfirmed size — no steam';
    return pre ? `${label} · ${pre}` : label;
  }
  if (mutedBy === 'fav-juice') {
    return pre ? `Favorite juicier than ${FAV_JUICE_MUTE_THR} · ${pre}` : `Favorite juicier than ${FAV_JUICE_MUTE_THR} — no ticket`;
  }
  if (mutedBy === 'ev-lt2-no-steam') {
    return pre ? `Bad price, no confirmation · ${pre}` : 'Bad price — no market confirmation';
  }
  if (mutedBy === 'st-fat') {
    return pre ? `Spread/total size · ${pre}` : 'Spread/total size — no ticket';
  }
  if (mutedBy === 'ml-mkt-skill') {
    return pre ? `ML skill slip · ${pre}` : 'ML skill slip — no n≥6 WR≥52 FOR';
  }
  if (mutedBy === 'st-qual-wipe') {
    return pre ? `S/T qual wipe · ${pre}` : 'S/T qual wipe — qualified $ not on our side';
  }
  if (mutedBy === 'st-hard-slip' || mutedBy === 'st-hard-for') {
    return pre ? `No tracked sharp on this market · ${pre}` : 'No tracked sharp on this market';
  }
  if (mutedBy === 'hard-ag') {
    return pre ? `Best wallet against us · ${pre}` : 'Best wallet against us';
  }
  if (mutedBy === 'press-edge-net') {
    const which = pressEdgeNetReason === 'press_edge_neg_bad_net'
      ? 'Favorite, wallets missing the close'
      : 'Book within 5 points of the price';
    return pre ? `${which} · ${pre}` : `${which} — no ticket`;
  }
  if (mutedBy === 'ags-quality-veto') return 'AGS quality veto — never sized';
  if (mutedBy === 'press-gate' || mutedBy === 'fade-f-veto') return pressGateCopy(pressReason, { long: true });
  if (stakePath === 'FADE') return 'FADE tier — no ticket';
  if (stakePath === 'MONITORING') return 'Monitoring — never sized';
  if (mutedBy) return String(mutedBy).replace(/-/g, ' ');
  return "Didn't meet the size bar — no ticket";
}

/** Subscriber line under NO PLAY — why this is not a lock. */
function noPlayReason({ mutedBy, tapeAction, stakePath, pressReason, pressEdgeNetReason } = {}) {
  if (mutedBy === 'tape-weak' || tapeAction === 'mute' || tapeAction === 'MUTE') {
    return 'Muted on tape';
  }
  if (mutedBy === 'no-confirmed') return 'No confirmed money on our side';
  if (mutedBy === 'steam-tail') return 'Unconfirmed size — no steam';
  if (mutedBy === 'fav-juice') return `Favorite juicier than ${FAV_JUICE_MUTE_THR}`;
  if (mutedBy === 'ev-lt2-no-steam') return 'Bad price with no market confirmation';
  if (mutedBy === 'st-fat') return 'Spread/total size';
  if (mutedBy === 'ml-mkt-skill') return 'No ML skill wallet on our side';
  if (mutedBy === 'st-qual-wipe') return 'Qualified spread/total money not on our side';
  if (mutedBy === 'st-hard-slip' || mutedBy === 'st-hard-for') return 'No tracked sharp on our side';
  if (mutedBy === 'hard-ag') return 'Best wallet on the other side';
  if (mutedBy === 'press-edge-net') {
    return pressEdgeNetReason === 'press_edge_neg_bad_net'
      ? 'Favorite, wallets missing the close'
      : 'Book within 5 points of the price';
  }
  if (mutedBy === 'press-gate' || mutedBy === 'fade-f-veto') return pressGateCopy(pressReason);
  if (stakePath === 'FADE') return "Didn't meet the size bar";
  return "Didn't meet the size bar";
}

const NO_PLAY_INK = '#D4C4A8';
const NO_PLAY_PILL = {
  fontSize: 9,
  fontWeight: 800,
  letterSpacing: '0.1em',
  padding: '5px 10px',
  borderRadius: 999,
  color: NO_PLAY_INK,
  background: 'rgba(180,150,100,0.12)',
  border: '1px solid rgba(180,150,100,0.38)',
};

/** Same 5-band PATH labels as cards / L30 / daily report (MAX / TOP / SHARP / STRONG / LEAN). */
function displayTierFromPath(stakePath) {
  const key = AGS_V12_PATH_TO_DISPLAY[stakePath];
  if (!key) return null;
  return AGS_V12_DISPLAY_TIERS.find((d) => d.key === key) || null;
}

// Anchored to the Sharp Flow page palette (see B tokens in SharpFlow.jsx):
// page #0B0F1F, panels #151923, borders rgba(37,43,59,*), gold #D4AF37.
const C = {
  page: '#0B0F1F',
  card: '#151923',
  text: '#F4F7FB',
  textSec: '#9aa6bd',
  textMuted: '#647089',
  textFaint: '#4a5568',
  hair: 'rgba(148,163,184,0.10)',
  hairSoft: 'rgba(148,163,184,0.06)',
  green: '#22c55e',
  red: '#ef4444',
  gold: '#d4af37',
  amber: '#facc15',
  border: 'rgba(255,255,255,0.08)',
};
const MONO = "'SF Mono','JetBrains Mono',ui-monospace,Menlo,monospace";

export const fmtOdds = (o) => (o == null || Number.isNaN(Number(o)) ? '—' : Number(o) > 0 ? `+${Number(o)}` : `${Number(o)}`);
export const fmtMoney = (v) => {
  if (v == null || Number.isNaN(Number(v))) return '—';
  const n = Math.abs(Number(v));
  const neg = Number(v) < 0;
  if (n >= 1e6) return `${neg ? '-' : ''}$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1000) return `${neg ? '-' : ''}$${(n / 1000).toFixed(1)}K`;
  return `${neg ? '-' : ''}$${Math.round(n)}`;
};

const EDGE_AURA_BORDER = 'rgba(232,210,138,0.78)';
const EDGE_AURA_SHADOW_IDLE =
  '0 0 0 1px rgba(232,210,138,0.42), 0 0 18px -2px rgba(212,175,55,0.55), 0 0 40px -8px rgba(212,175,55,0.32)';

const CARD_CSS = `
  @keyframes posReveal { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes posBar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  @keyframes posPin { from { opacity: 0; transform: translateX(-50%) translateY(4px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }
  @keyframes posPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
  @keyframes posGoldAura {
    0%, 100% {
      box-shadow: 0 0 0 1px rgba(232,210,138,0.40), 0 0 16px -2px rgba(212,175,55,0.48), 0 0 36px -8px rgba(212,175,55,0.26);
    }
    50% {
      box-shadow: 0 0 0 1px rgba(232,210,138,0.72), 0 0 24px -1px rgba(212,175,55,0.72), 0 0 52px -6px rgba(212,175,55,0.42);
    }
  }
  .pos-reveal { animation: posReveal .34s cubic-bezier(0.16,1,0.3,1) both; }
  .pos-bar { transform-origin: left center; animation: posBar .75s cubic-bezier(0.16,1,0.3,1) both; }
  .pos-pulse { animation: posPulse 1.6s ease-in-out infinite; }
  .sf-edge-aura { animation: posGoldAura 2.8s ease-in-out infinite; }
  @keyframes sfTapePulse { 0%, 100% { opacity: 0.08; } 50% { opacity: 0.30; } }
  .sf-tape-pulse { animation: sfTapePulse 2.4s ease-in-out infinite; }
  .live-ticket { transition: transform 130ms ease, border-color 160ms ease !important; }
  .live-ticket:active { transform: scale(0.992); }
  @media (hover: hover) {
    .live-ticket:hover { border-color: rgba(148,163,184,0.24) !important; }
    .sf-board-block { transition: filter 120ms ease; }
    .sf-board-block:hover { filter: brightness(1.35); }
  }
  .sf-narrow { display: none !important; }
  @container (max-width: 259px) {
    .sf-bestof { display: none !important; }
  }
  @container (max-width: 179px) {
    .sf-bookname { display: none; }
    .sf-bookchip { padding: 0 4px !important; }
  }
  @media (max-width: 520px) {
    .sf-wide { display: none !important; }
    .sf-narrow { display: inline !important; }
    .sf-narrow-block { display: flex !important; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pos-reveal, .pos-bar, .pos-pulse, .sf-edge-aura { animation: none !important; }
    .sf-edge-aura { box-shadow: ${EDGE_AURA_SHADOW_IDLE} !important; }
  }
`;
function CardStyles() {
  useEffect(() => {
    if (document.getElementById('sf-card-styles')) return;
    const el = document.createElement('style');
    el.id = 'sf-card-styles';
    el.textContent = CARD_CSS;
    document.head.appendChild(el);
  }, []);
  return null;
}

function useCountUp(target, run, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) { setV(0); return; }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setV(target); return;
    }
    let raf; let start;
    const tick = (t) => {
      if (start == null) start = t;
      const prog = Math.min(1, (t - start) / ms);
      setV(target * (1 - Math.pow(1 - prog, 3)));
      if (prog < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run, ms]);
  return v;
}

function MiniSpark({ points, color, against, compact }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const w = compact ? 72 : 120; const h = compact ? 22 : 28;
  const d = points.map((p, i) => {
    const x = (i / (points.length - 1)) * w;
    const y = h - ((p - min) / span) * (h - 4) - 2;
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return (
    <div>
      <svg width={w} height={h} style={{ display: 'block', marginLeft: compact ? 'auto' : 0 }}>
        <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </svg>
      {!compact && (
        <div style={{ fontSize: '0.58rem', fontWeight: 700, color, marginTop: 4 }}>
          {against ? '↓ Moving against play' : '↑ Moving with play'}
        </div>
      )}
    </div>
  );
}

function HeroChart({ points, color, h = 72, gid = 'posChart' }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const w = 280;
  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * w;
    const y = h - ((p - min) / span) * (h - 8) - 4;
    return [x, y];
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ display: 'block' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((t) => (
        <line key={t} x1="0" y1={h * t} x2={w} y2={h * t} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
      ))}
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={coords[coords.length - 1][0]} cy={coords[coords.length - 1][1]} r="3.5" fill={color} />
    </svg>
  );
}

/** Team monogram — Apple Sports crest stand-in */
function TeamMark({ code, active, accent }) {
  return (
    <div style={{
      width: 36, height: 36, borderRadius: 10, flexShrink: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: '0.62rem', fontWeight: 900, letterSpacing: '-0.02em',
      background: active ? `${accent}22` : 'rgba(255,255,255,0.05)',
      border: `1px solid ${active ? `${accent}66` : C.hair}`,
      color: active ? accent : C.textMuted,
      boxShadow: active ? `0 0 20px -6px ${accent}` : 'none',
    }}>
      {code.slice(0, 3).toUpperCase()}
    </div>
  );
}








/** Fidelity / Public label–value row */
function DetailRow({ label, value, color = C.text, last }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
      padding: '10px 0',
      borderBottom: last ? 'none' : `1px solid ${C.hairSoft}`,
    }}>
      <span style={{ fontSize: '0.7rem', color: C.textMuted }}>{label}</span>
      <span style={{ fontSize: '0.76rem', fontWeight: 700, color, fontFeatureSettings: "'tnum'", textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function WalletListRow({ w, side, sport, accent, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const vsUsual = uiSizeRatio(w);
  const sizedUp = Number.isFinite(vsUsual) && vsUsual >= 1.5;
  const sizeLabel = w.qualify === 'VAULT' ? 'Above their avg' : 'Light size';

  return (
    <div style={{ borderBottom: `1px solid ${C.hairSoft}` }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 10,
          padding: '11px 0', background: 'transparent', border: 'none', cursor: 'pointer',
          color: 'inherit', textAlign: 'left',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 800, letterSpacing: '-0.01em' }}>…{w.short}</span>
            <WalletTierBadge w={w} />
            {sizedUp && <span style={{ fontSize: '0.5rem', fontWeight: 800, color: accent }}>High conviction</span>}
          </div>
          <div style={{ fontSize: '0.58rem', color: C.textMuted, marginTop: 2, fontFeatureSettings: "'tnum'" }}>
            {w.record}{Number.isFinite(w.wr) ? ` · ${w.wr}% win` : ''}
            {Number.isFinite(w.roi ?? w.dollarRoi) && (
              <>
                {' · '}
                <span style={{ color: (w.roi ?? w.dollarRoi) >= 0 ? C.green : C.red }}>
                  {(w.roi ?? w.dollarRoi) >= 0 ? '+' : ''}{w.roi ?? w.dollarRoi}% ROI
                </span>
              </>
            )}
          </div>
        </div>
        {Number.isFinite(vsUsual) && (
          <div style={{ textAlign: 'right', flexShrink: 0, minWidth: 56 }}>
            <div style={{
              fontSize: '0.62rem', fontWeight: 800, color: sizedUp ? accent : C.textSec,
              fontFeatureSettings: "'tnum'",
            }}>
              {fmtRatio(vsUsual)}×
            </div>
            <div style={{ fontSize: '0.48rem', color: C.textFaint, marginTop: 1 }}>vs usual</div>
          </div>
        )}
        <div style={{
          flexShrink: 0, padding: '6px 10px', borderRadius: 8,
          background: sizedUp ? accent : 'rgba(255,255,255,0.08)',
          color: sizedUp ? '#0a0a0a' : C.text,
          fontSize: '0.78rem', fontWeight: 800, fontFeatureSettings: "'tnum'",
        }}>
          {fmtMoney(w.invested)}
        </div>
        <ChevronDown
          size={14}
          style={{
            flexShrink: 0, color: C.textMuted,
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform .15s ease',
          }}
        />
      </button>
      {open && (
        <div style={{ padding: '0 0 12px' }}>
          {Number.isFinite(vsUsual) && (
            <DetailRow label="Size vs usual" value={`${fmtRatio(vsUsual)}× · ${sizeLabel}`} color={sizedUp ? accent : C.text} />
          )}
          {w.avgSportBet != null && <DetailRow label={`Usual ${sport} bet`} value={fmtMoney(w.avgSportBet)} />}
          {w.cents != null && <DetailRow label="This ticket" value={`${side} @ ${w.cents}¢`} />}
          {Number.isFinite(w.priorClvPct) && <DetailRow label="Beats the close" value={`${w.priorClvPct}% of the time`} />}
          <DetailRow
            label="Ticket P&L"
            value={`${w.pnl >= 0 ? '+' : ''}${fmtMoney(w.pnl)}`}
            color={w.pnl >= 0 ? C.green : C.red}
            last
          />
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// CURRENT — dense mock of today's Live Position card
// ═══════════════════════════════════════════════════════════════════════════

function BattleStatRow({ label, awayVal, homeVal, awayShare, accent, homeWins }) {
  const awayW = Math.max(4, Math.min(96, awayShare));
  const homeW = 100 - awayW;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
        marginBottom: 5, fontFeatureSettings: "'tnum'",
      }}>
        <span style={{
          fontSize: '0.88rem', fontWeight: 800, minWidth: 72,
          color: !homeWins ? accent : C.text,
        }}>{awayVal}</span>
        <span style={{ fontSize: '0.58rem', fontWeight: 700, color: C.textMuted, letterSpacing: '0.04em' }}>
          {label}
        </span>
        <span style={{
          fontSize: '0.88rem', fontWeight: 800, minWidth: 72, textAlign: 'right',
          color: homeWins ? accent : C.text,
        }}>{homeVal}</span>
      </div>
      <div style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', gap: 2 }}>
        <div className="pos-bar" style={{
          width: `${awayW}%`,
          background: !homeWins
            ? `linear-gradient(90deg, ${accent}, ${accent}cc)`
            : 'rgba(148,163,184,0.35)',
          borderRadius: 3,
        }} />
        <div style={{
          width: `${homeW}%`,
          background: homeWins
            ? `linear-gradient(90deg, ${accent}cc, ${accent})`
            : 'rgba(148,163,184,0.35)',
          borderRadius: 3,
        }} />
      </div>
    </div>
  );
}



export const CARD_BRAND = {
  gold: '#D4AF37',
  goldHi: '#E8D28A',
  profit: '#2fd57e',
  loss: '#f0524f',
  track: '#7fa8f0',
};
const B = CARD_BRAND;
export const PROPOSED_META = {
  PLAY: { pill: 'PLAY', color: B.gold, bg: 'rgba(212,175,55,0.10)', border: 'rgba(212,175,55,0.30)' },
  TRACKING: { pill: 'TRACKING', color: B.track, bg: 'rgba(127,168,240,0.10)', border: 'rgba(127,168,240,0.28)' },
  MUTED: { pill: 'MUTED', color: B.loss, bg: 'rgba(240,82,79,0.08)', border: 'rgba(240,82,79,0.26)' },
  MONITORING: { pill: 'MONITORING', color: '#8b96ab', bg: 'rgba(139,150,171,0.10)', border: 'rgba(139,150,171,0.26)' },
};

// ═══════════════════════════════════════════════════════════════════════════
// PROPOSED v12 BATTLE — the side-v-side is the centerpiece:
//   · THE BATTLE — facing team columns + Athletic-style mirrored stat rows
//   · EDGE + %+CLV visualized as side-v-side skill rows with delta chips
//   · TapeMeter — continuous skill spectrum (Pass / Standard / Sized up)
//     with the live tape needle: the sizing brain, finally visible
// ═══════════════════════════════════════════════════════════════════════════

// Locked-ticket header stub — when we actually hold a position, the card
// leads with a real betslip instead of a lone number: dashed perforation +
// punched notches read "ticket" instantly, and RISK / TO WIN / PRICE are the
// three numbers a bettor checks first. NOTE: the clipped-gradient number uses
// backgroundImage (NOT the `background` shorthand) — updating the shorthand
// resets background-clip to border-box while React leaves the unchanged
// WebkitBackgroundClip prop alone, which painted the gradient as a solid
// block when the market rail swapped fixtures in place.
function TicketStub({ units, toWin, odds, stakePath, tapeAction, centsEdge, commenceMs, outcome, profit }) {
  const risk = useCountUp(units, true, 900);
  // Stake size + lock status carry the ticket story. Path-band labels
  // (LEAN / STRONG / SHARP PLAY / …) stay off the stub — same as the
  // collapsed locked-card header.
  const cellLabel = { fontSize: '0.52rem', fontWeight: 800, letterSpacing: '0.13em', color: C.textMuted, marginBottom: 4 };
  const graded = outcome === 'WIN' || outcome === 'LOSS' || outcome === 'PUSH';
  const isWin = outcome === 'WIN';
  const isPush = outcome === 'PUSH';
  const resultColor = isPush ? C.textSec : isWin ? B.profit : B.loss;
  const resultProfit = Number.isFinite(profit) ? profit : (isWin ? toWin : isPush ? 0 : -units);

  // Ticket is provisional until T-15; cron freezes units/path/side then.
  const lockEpoch = Number.isFinite(commenceMs) ? commenceMs - LOCK_LEAD_MS : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (graded || lockEpoch == null || Date.now() >= lockEpoch) return undefined;
    const fast = lockEpoch - Date.now() < 10 * 60 * 1000;
    const id = setInterval(() => setNow(Date.now()), fast ? 1000 : 30000);
    return () => clearInterval(id);
  }, [lockEpoch, graded]);
  const isFrozen = graded || (lockEpoch != null && now >= lockEpoch);
  const remLabel = !graded && !isFrozen && lockEpoch != null ? formatLockCountdown(lockEpoch - now) : null;
  const accentBorder = graded
    ? (isPush ? 'rgba(148,163,184,0.35)' : isWin ? 'rgba(47,213,126,0.45)' : 'rgba(239,68,68,0.45)')
    : 'rgba(212,175,55,0.32)';
  const accentWash = graded
    ? (isPush
      ? 'linear-gradient(160deg, rgba(148,163,184,0.10) 0%, rgba(148,163,184,0.03) 42%, rgba(255,255,255,0.015) 100%)'
      : isWin
        ? 'linear-gradient(160deg, rgba(47,213,126,0.12) 0%, rgba(47,213,126,0.04) 42%, rgba(255,255,255,0.015) 100%)'
        : 'linear-gradient(160deg, rgba(239,68,68,0.12) 0%, rgba(239,68,68,0.04) 42%, rgba(255,255,255,0.015) 100%)')
    : 'linear-gradient(160deg, rgba(212,175,55,0.11) 0%, rgba(212,175,55,0.04) 42%, rgba(255,255,255,0.015) 100%)';

  return (
    <div style={{
      marginTop: 8, borderRadius: 12, position: 'relative',
      background: accentWash,
      border: `1px solid ${accentBorder}`,
      boxShadow: graded
        ? `inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 40px -22px ${resultColor}66`
        : 'inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 40px -22px rgba(212,175,55,0.5)',
    }}>
      <div style={{
        position: 'absolute', top: 0, left: '10%', right: '10%', height: 1.5,
        background: `linear-gradient(90deg, transparent, ${graded ? resultColor : B.gold}88, transparent)`, pointerEvents: 'none',
      }} />
      <div style={{
        position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        padding: '7px 14px', borderBottom: `1px dashed ${graded ? `${resultColor}44` : 'rgba(212,175,55,0.28)'}`,
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.56rem', fontWeight: 900, letterSpacing: '0.14em', color: graded ? resultColor : isFrozen ? B.profit : B.goldHi, flexShrink: 0 }}>
          {graded
            ? (isWin ? <Check size={11} strokeWidth={3} /> : isPush ? <Lock size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />)
            : (isFrozen ? <Lock size={11} strokeWidth={3} /> : <Clock size={11} strokeWidth={2.8} />)}
          {graded ? (isWin ? 'WIN' : isPush ? 'PUSH' : 'LOSS') : isFrozen ? 'LOCKED' : 'OPEN TICKET'}
        </span>
        {/* countdown lives in the header row — one row, not two */}
        {graded ? (
          <span style={{ fontSize: '0.56rem', fontWeight: 700, color: resultColor, minWidth: 0 }}>
            graded
          </span>
        ) : lockEpoch != null && (
          isFrozen ? (
            <span style={{ fontSize: '0.56rem', fontWeight: 700, color: B.profit, minWidth: 0 }}>
              frozen at T-15
            </span>
          ) : (
            <span
              title="Stake, path, and side can still change until T-15"
              style={{ display: 'inline-flex', alignItems: 'baseline', gap: 5, minWidth: 0, fontFeatureSettings: "'tnum'" }}
            >
              <span style={{ fontSize: '0.5rem', fontWeight: 900, letterSpacing: '0.12em', color: B.goldHi }}>
                LOCKS
              </span>
              <span style={{ fontSize: '0.82rem', fontWeight: 900, letterSpacing: '-0.02em', color: C.text }}>
                {remLabel || '—'}
              </span>
            </span>
          )
        )}
        {/* punched notches on the perforation line */}
        <span style={{ position: 'absolute', left: -6, bottom: -6, width: 11, height: 11, borderRadius: '50%', background: '#12172a', border: `1px solid ${graded ? `${resultColor}55` : 'rgba(212,175,55,0.30)'}` }} />
        <span style={{ position: 'absolute', right: -6, bottom: -6, width: 11, height: 11, borderRadius: '50%', background: '#12172a', border: `1px solid ${graded ? `${resultColor}55` : 'rgba(212,175,55,0.30)'}` }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'stretch' }}>
        <div style={{ flex: 1.15, padding: '8px 14px 10px' }}>
          <div style={cellLabel}>RISK</div>
          <div style={{
            fontSize: '1.55rem', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 0.95,
            fontFeatureSettings: "'tnum'",
          }}>
            <span style={{
              backgroundImage: `linear-gradient(180deg, #ffffff 10%, ${B.goldHi} 95%)`,
              backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
            }}>
              {risk.toFixed(1)}
            </span>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: C.textMuted, marginLeft: 3 }}>u</span>
          </div>
        </div>
        <div style={{ width: 1, background: graded ? `${resultColor}33` : 'rgba(212,175,55,0.16)', margin: '8px 0' }} />
        <div style={{ flex: 1, padding: '8px 14px 10px' }}>
          <div style={cellLabel}>{graded ? 'RESULT' : 'TO WIN'}</div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: graded ? resultColor : B.profit, fontFeatureSettings: "'tnum'", letterSpacing: '-0.02em', lineHeight: 1.3 }}>
            {graded
              ? `${resultProfit >= 0 ? '+' : ''}${Number(resultProfit).toFixed(2)}u`
              : (Number.isFinite(toWin) ? `+${toWin.toFixed(2)}u` : '—')}
          </div>
        </div>
        <div style={{ width: 1, background: graded ? `${resultColor}33` : 'rgba(212,175,55,0.16)', margin: '8px 0' }} />
        <div style={{ flex: 1, padding: '8px 14px 10px' }}>
          <div style={cellLabel}>PRICE</div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: C.text, fontFeatureSettings: "'tnum'", letterSpacing: '-0.02em', lineHeight: 1.3 }}>
            {fmtOdds(odds)}
          </div>
          {centsEdge && (
            <div style={{ fontSize: '0.55rem', fontWeight: 700, color: B.profit, marginTop: 2 }}>{centsEdge}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Compact WIN / LOSS / PUSH pill for graded locked cards. */
function GradedResultPill({ outcome, profit, units, toWin, compact }) {
  const isWin = outcome === 'WIN';
  const isPush = outcome === 'PUSH';
  const color = isPush ? C.textSec : isWin ? B.profit : B.loss;
  const pnl = Number.isFinite(profit) ? profit : (isWin ? toWin : isPush ? 0 : -(units || 0));
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: compact ? '0.52rem' : '0.58rem', fontWeight: 900, letterSpacing: '0.06em',
      padding: compact ? '4px 9px' : '5px 11px', borderRadius: 7, color,
      background: `${color}18`, border: `1px solid ${color}50`,
      fontFeatureSettings: "'tnum'",
    }}>
      {isWin ? <Check size={compact ? 10 : 11} strokeWidth={3} /> : isPush ? null : <X size={compact ? 10 : 11} strokeWidth={3} />}
      {isWin ? 'WIN' : isPush ? 'PUSH' : 'LOSS'}
      <span style={{ fontWeight: 800, opacity: 0.95 }}>
        {`${pnl >= 0 ? '+' : ''}${Number(pnl).toFixed(2)}u`}
      </span>
    </span>
  );
}

function ZoneHead({ children, right, accent }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
        <span style={{ width: 3, height: 11, borderRadius: 2, background: accent, boxShadow: `0 0 8px ${accent}88` }} />
        <span style={{ fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.14em', color: C.textSec }}>
          {children}
        </span>
      </span>
      {right}
    </div>
  );
}

function ZoneRule() {
  return (
    <div style={{
      height: 1, margin: '0 18px',
      background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.09) 18%, rgba(255,255,255,0.09) 82%, transparent)',
    }} />
  );
}

/**
 * Athletic-style mirrored battle row: values at edges, label centered,
 * half-bars growing from center toward each side. Winner side lit.
 */
function BattleRowV12({ label, tag, awayVal, homeVal, awayNum, homeNum, accent, playIsHome, higherWins = true }) {
  const total = Math.max(Math.abs(awayNum) + Math.abs(homeNum), 0.0001);
  const awayPct = (Math.abs(awayNum) / total) * 100;
  const homePct = (Math.abs(homeNum) / total) * 100;
  const homeWins = higherWins ? homeNum >= awayNum : homeNum <= awayNum;
  // playIsHome null/undefined = draw (or no 2-way play side): light the
  // numeric winner neutrally — never claim away/home is "ours".
  const hasPlaySide = playIsHome === true || playIsHome === false;
  const oursWins = hasPlaySide && (homeWins === playIsHome);
  const winValColor = oursWins ? accent : C.text;
  const winColor = hasPlaySide ? accent : 'rgba(212,175,55,0.75)';
  const loseColor = 'rgba(148,163,184,0.35)';
  return (
    <div style={{ padding: '10px 0' }}>
      <div style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
        marginBottom: 7, fontFeatureSettings: "'tnum'",
      }}>
        <span style={{
          fontSize: '0.98rem', fontWeight: 800, letterSpacing: '-0.02em',
          color: !homeWins ? winValColor : C.textMuted,
        }}>{awayVal}</span>
        <span style={{ fontSize: '0.58rem', fontWeight: 800, letterSpacing: '0.12em', color: C.textMuted, textAlign: 'center' }}>
          {label}
          {tag && (
            <span style={{
              marginLeft: 7, padding: '2px 6px', borderRadius: 5, letterSpacing: '0.04em',
              background: `${tag.color}18`, color: tag.color, border: `1px solid ${tag.color}38`,
              fontSize: '0.52rem',
            }}>{tag.text}</span>
          )}
        </span>
        <span style={{
          fontSize: '0.98rem', fontWeight: 800, letterSpacing: '-0.02em',
          color: homeWins ? winValColor : C.textMuted,
        }}>{homeVal}</span>
      </div>
      <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
        <div style={{ flex: 1, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.05)', overflow: 'hidden', transform: 'scaleX(-1)' }}>
          <div className="pos-bar" style={{
            width: `${awayPct}%`, height: '100%', borderRadius: 2,
            background: !homeWins
              ? `linear-gradient(90deg, ${winColor}55, ${winColor})`
              : loseColor,
          }} />
        </div>
        <div style={{ width: 1, height: 8, background: 'rgba(255,255,255,0.18)' }} />
        <div style={{ flex: 1, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.05)', overflow: 'hidden' }}>
          <div className="pos-bar" style={{
            width: `${homePct}%`, height: '100%', borderRadius: 2,
            background: homeWins
              ? `linear-gradient(90deg, ${winColor}55, ${winColor})`
              : loseColor,
          }} />
        </div>
      </div>
    </div>
  );
}

/** Facing team columns above the battle rows — money is the scoreboard.
 *  SOC draw boards get a 3-column layout (away · DRAW · home). */
function BattleHeader({ f, accent }) {
  const empty = { invested: 0, sharps: 0, pnl: 0 };
  const hasDraw = !!(f.sides?.draw) || f.side === 'draw';
  const cols = hasDraw
    ? [
      { key: 'away', code: f.awayShort, s: f.sides.away || empty, align: 'left' },
      { key: 'draw', code: 'DRAW', s: f.sides.draw || empty, align: 'center' },
      { key: 'home', code: f.homeShort, s: f.sides.home || empty, align: 'right' },
    ]
    : [
      { key: 'away', code: f.awayShort, s: f.sides.away || empty, align: 'left' },
      { key: 'home', code: f.homeShort, s: f.sides.home || empty, align: 'right' },
    ];
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', gap: hasDraw ? 6 : 10, marginBottom: 6, position: 'relative' }}>
      {cols.map((c) => {
        const ours = f.side === c.key;
        const align = c.align;
        return (
          <div key={c.key} style={{
            flex: ours ? 1.2 : 1, textAlign: align,
            padding: ours ? '14px 12px 12px' : '12px 10px 10px',
            borderRadius: 16, position: 'relative', overflow: 'hidden',
            background: ours
              ? `linear-gradient(${align === 'left' ? '135deg' : align === 'right' ? '225deg' : '180deg'}, ${accent}28 0%, rgba(0,0,0,0.25) 70%)`
              : 'rgba(255,255,255,0.015)',
            border: `1px solid ${ours ? `${accent}60` : C.hairSoft}`,
            boxShadow: ours
              ? `0 18px 44px -22px ${accent}aa, 0 0 0 1px ${accent}22, inset 0 1px 0 rgba(255,255,255,0.1)`
              : 'inset 0 1px 0 rgba(255,255,255,0.03)',
            opacity: ours ? 1 : 0.82,
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8,
              justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
              flexDirection: align === 'right' ? 'row-reverse' : 'row',
            }}>
              <TeamMark code={c.code} active={ours} accent={accent} />
              {ours && (
                <span style={{
                  fontSize: '0.45rem', fontWeight: 900, letterSpacing: '0.1em',
                  padding: '3px 7px', borderRadius: 5, background: accent, color: '#06100a',
                }}>OUR SIDE</span>
              )}
            </div>
            <div style={{
              fontSize: ours ? (hasDraw ? '1.55rem' : '1.9rem') : (hasDraw ? '1.25rem' : '1.5rem'),
              fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1,
              fontFeatureSettings: "'tnum'", color: ours ? C.text : C.textMuted,
              textShadow: ours ? `0 0 34px ${accent}70` : 'none',
            }}>
              {fmtMoney(c.s.invested)}
            </div>
            <div style={{ fontSize: hasDraw ? '0.56rem' : '0.64rem', color: ours ? C.textSec : C.textFaint, marginTop: 5 }}>
              {c.s.sharps} proven · +{fmtMoney(c.s.pnl)} life
            </div>
          </div>
        );
      })}
      {!hasDraw && (
        <div style={{
          position: 'absolute', left: '50%', transform: 'translateX(-50%)',
          alignSelf: 'center', width: 28, height: 28, borderRadius: '50%',
          background: 'radial-gradient(circle at 50% 30%, #1a2030 0%, #05070c 75%)',
          border: '1px solid rgba(255,255,255,0.14)',
          boxShadow: '0 6px 18px -4px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,255,255,0.12)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '0.45rem', fontWeight: 900, color: C.textSec, letterSpacing: '0.05em',
        }}>VS</div>
      )}
    </div>
  );
}

/** Human label for the card's play side (team short, Over/Under, or Draw). */
function playSideLabel(f) {
  if (f.side === 'draw') return 'Draw';
  if (f.side === 'home') return f.homeShort;
  return f.awayShort;
}

/** true/false for home/away; null when play side is draw (no 2-way winner). */
function playIsHomeFlag(f) {
  if (f.side === 'home') return true;
  if (f.side === 'away') return false;
  return null;
}

/**
 * TapeMeter — the sizing brain visualized. Continuous spectrum from
 * Pass (<0) → Standard → Sized up (≥2.89) with the live tape needle.
 */
function TapeMeter({ tapeScore, action }) {
  const MIN = -2, MAX = 4.5, MUTE_AT = 0, BOOST_AT = 2.89;
  const clamp = Math.max(MIN, Math.min(MAX, tapeScore));
  const pctOf = (v) => ((v - MIN) / (MAX - MIN)) * 100;
  const needle = pctOf(clamp);
  const color = action === 'boost' ? B.profit : action === 'mute' ? B.loss : C.amber;
  const headline = action === 'boost' ? 'Sized up' : action === 'mute' ? 'Passing' : 'Standard';
  const blurb = action === 'boost'
    ? 'The skill gap favors our side, so the model raised the stake.'
    : action === 'mute'
      ? 'The skill gap runs against this ticket, so the model skipped it.'
      : 'The skill gap is fair, so the model kept the base stake.';
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
        <span style={{ fontSize: '0.56rem', fontWeight: 800, letterSpacing: '0.12em', color: C.textMuted }}>
          SKILL METER
        </span>
        <span style={{ fontSize: '0.85rem', fontWeight: 800, color, letterSpacing: '-0.02em' }}>{headline}</span>
      </div>
      <div style={{ position: 'relative', paddingTop: 26 }}>
        <div style={{
          position: 'absolute', left: `${needle}%`, top: 0, transform: 'translateX(-50%)',
          background: color, color: '#0a0a0a', fontSize: '0.62rem', fontWeight: 900,
          padding: '4px 10px', borderRadius: 8, fontFeatureSettings: "'tnum'",
          boxShadow: `0 4px 16px -2px ${color}88`, whiteSpace: 'nowrap',
          animation: 'posPin .5s cubic-bezier(0.16,1,0.3,1) both',
        }}>
          {tapeScore > 0 ? '+' : ''}{tapeScore.toFixed(1)}
          <div style={{
            position: 'absolute', left: '50%', bottom: -5, transform: 'translateX(-50%)',
            width: 0, height: 0,
            borderLeft: '5px solid transparent', borderRight: '5px solid transparent',
            borderTop: `5px solid ${color}`,
          }} />
        </div>
        <div style={{ position: 'relative', height: 8, borderRadius: 4, overflow: 'hidden', display: 'flex' }}>
          <div style={{ width: `${pctOf(MUTE_AT)}%`, background: `linear-gradient(90deg, ${B.loss}66, ${B.loss}22)` }} />
          <div style={{ width: `${pctOf(BOOST_AT) - pctOf(MUTE_AT)}%`, background: 'rgba(250,204,21,0.16)' }} />
          <div style={{ flex: 1, background: `linear-gradient(90deg, ${B.profit}22, ${B.profit}66)` }} />
          <div style={{
            position: 'absolute', left: `${needle}%`, top: 0, bottom: 0, width: 2.5,
            transform: 'translateX(-50%)', background: '#fff', borderRadius: 2,
            boxShadow: `0 0 10px ${color}`,
          }} />
        </div>
        <div style={{ position: 'relative', height: 16, marginTop: 6 }}>
          {[
            { at: pctOf(MUTE_AT), text: '0' },
            { at: pctOf(BOOST_AT), text: '+2.9' },
          ].map((m) => (
            <span key={m.text} style={{
              position: 'absolute', left: `${m.at}%`, transform: 'translateX(-50%)',
              fontSize: '0.48rem', color: C.textFaint, fontFeatureSettings: "'tnum'",
            }}>{m.text}</span>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          {['Pass', 'Standard', 'Sized up'].map((l, i) => {
            const active = (i === 0 && action === 'mute') || (i === 1 && action === 'keep') || (i === 2 && action === 'boost');
            return (
              <span key={l} style={{
                fontSize: '0.58rem', fontWeight: active ? 800 : 500,
                color: active ? color : C.textFaint,
              }}>{l}</span>
            );
          })}
        </div>
      </div>
      <p style={{ fontSize: '0.68rem', color: C.textSec, lineHeight: 1.45, margin: '12px 0 0' }}>{blurb}</p>
    </div>
  );
}

const fmtRatio = (r) => (r < 0.1 ? '<0.1' : r.toFixed(1));
/** Locked UI: sport-local × when enrich stamped it; else model sizeRatio. */
const uiSizeRatio = (w) => (
  Number.isFinite(w?.displaySizeRatio) && w.displaySizeRatio > 0
    ? w.displaySizeRatio
    : (Number.isFinite(w?.sizeRatio) ? w.sizeRatio : null)
);

/** Display tier for badges — never changes stake / proven census. */
function walletTier(w) {
  if (w?.proven) return 'PROVEN';
  if (w?.whitelisted) return 'LIGHT';
  if (w?.skillEligible) return 'SECONDARY';
  return 'TRACKING';
}

function WalletTierBadge({ w }) {
  const tier = walletTier(w);
  if (tier === 'PROVEN') {
    return (
      <span style={{
        fontSize: '0.54rem', fontWeight: 800, letterSpacing: '0.08em', color: B.profit,
        padding: '2px 6px', borderRadius: 4,
        background: 'rgba(47,213,126,0.12)', border: '1px solid rgba(47,213,126,0.28)',
      }}>PROVEN</span>
    );
  }
  if (tier === 'LIGHT') {
    return (
      <span
        title="Whitelisted winner, but this ticket is under 0.10× their usual — not counted as proven for staking"
        style={{
          fontSize: '0.54rem', fontWeight: 800, letterSpacing: '0.08em', color: C.amber || '#d4a574',
          padding: '2px 6px', borderRadius: 4,
          background: 'rgba(212,175,55,0.10)', border: '1px solid rgba(212,175,55,0.28)',
        }}
      >LIGHT</span>
    );
  }
  if (tier === 'SECONDARY') {
    return (
      <span
        title="On the board for the read — not a whitelist proven winner for staking"
        style={{
          fontSize: '0.54rem', fontWeight: 800, letterSpacing: '0.08em', color: '#8ba7d6',
          padding: '2px 6px', borderRadius: 4,
          background: 'rgba(139,167,214,0.12)', border: '1px solid rgba(139,167,214,0.30)',
        }}
      >SECONDARY</span>
    );
  }
  return (
    <span style={{
      fontSize: '0.54rem', fontWeight: 700, letterSpacing: '0.08em', color: C.textMuted,
      padding: '2px 6px', borderRadius: 4,
      background: 'rgba(148,163,184,0.08)', border: '1px solid rgba(148,163,184,0.18)',
    }}>TRACKING</span>
  );
}

function sortWalletsForDisplay(list) {
  return [...(list || [])].sort((a, b) =>
    (Number(!!b.proven) - Number(!!a.proven))
    || (Number(!!b.skillEligible) - Number(!!a.skillEligible))
    || (Number(!!b.whitelisted) - Number(!!a.whitelisted))
    || ((b.sizeRatio || 0) - (a.sizeRatio || 0))
    || ((b.invested || 0) - (a.invested || 0))
  );
}

function ConvictionRow({ w, accent, maxRatio, last, sport }) {
  const vsUsual = uiSizeRatio(w);
  const hasRatio = Number.isFinite(vsUsual);
  const hasClv = Number.isFinite(w.priorClvPct);
  const roiDisp = Number.isFinite(w.roi) ? w.roi : w.dollarRoi;
  const ratioColor = vsUsual >= 1.5 ? B.profit : vsUsual >= 1 ? accent : C.textMuted;
  const barPct = hasRatio ? Math.min(100, Math.max(3, (vsUsual / Math.max(maxRatio, 1.01)) * 100)) : 0;
  const hasRecord = !!w.record && w.record !== '—' && (w.decided == null || w.decided > 0);
  const tier = walletTier(w);
  return (
    <div style={{
      padding: '12px 0',
      borderBottom: last ? 'none' : `1px solid ${C.hairSoft}`,
      borderLeft: tier === 'PROVEN' ? `2px solid ${B.profit}`
        : tier === 'SECONDARY' ? `2px solid rgba(139,167,214,0.55)`
        : '2px solid transparent',
      paddingLeft: 10, marginLeft: -2,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{
          width: 9, height: 9, borderRadius: '50%', flexShrink: 0,
          background: `hsl(${(parseInt(w.short, 16) || 0) % 360} 46% 62%)`,
          boxShadow: `0 0 8px hsl(${(parseInt(w.short, 16) || 0) % 360} 46% 62% / 0.6)`,
        }} />
        <span style={{ fontFamily: MONO, fontSize: '0.72rem', fontWeight: 700, color: C.text }}>…{w.short}</span>
        <WalletTierBadge w={w} />
        <span style={{ flex: 1 }} />
        <span style={{
          fontSize: '0.92rem', fontWeight: 800, fontFeatureSettings: "'tnum'",
          color: w.proven ? accent : C.text,
        }}>
          {fmtMoney(w.invested)}
        </span>
      </div>
      {/* Record is the product: W-L first for proven sharps */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 10px',
        marginBottom: (hasRatio || hasClv) ? 8 : 0, fontFeatureSettings: "'tnum'",
      }}>
        {hasRecord ? (
          <>
            <span style={{ fontSize: '0.88rem', fontWeight: 900, color: C.text }}>{w.record}</span>
            {Number.isFinite(w.wr) && (
              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: C.textSec }}>{w.wr}% W</span>
            )}
            {Number.isFinite(roiDisp) && (
              <span style={{
                fontSize: '0.68rem', fontWeight: 800,
                color: roiDisp >= 0 ? B.profit : B.loss,
              }}>
                {roiDisp >= 0 ? '+' : ''}{roiDisp}% ROI
              </span>
            )}
            {sport && (
              <span style={{ fontSize: '0.52rem', fontWeight: 700, letterSpacing: '0.06em', color: C.textFaint }}>
                {String(sport).toUpperCase()} record
              </span>
            )}
          </>
        ) : (
          Number.isFinite(roiDisp) && (
            <span style={{
              fontSize: '0.72rem', fontWeight: 800,
              color: roiDisp >= 0 ? B.profit : B.loss,
            }}>
              {roiDisp >= 0 ? '+' : ''}{roiDisp}% ROI
            </span>
          )
        )}
      </div>
      {(hasRatio || hasClv) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {hasRatio && (
            <>
              <div style={{ flex: 1, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                <div className="pos-bar" style={{
                  width: `${barPct}%`, height: '100%', borderRadius: 2,
                  background: `linear-gradient(90deg, ${ratioColor}44, ${ratioColor})`,
                }} />
              </div>
              <span style={{
                fontSize: '0.7rem', fontWeight: 800, color: ratioColor,
                fontFeatureSettings: "'tnum'", minWidth: 64, textAlign: 'right',
              }} title={Number.isFinite(w.avgSportBet) ? `usual ${fmtMoney(w.avgSportBet)}` : undefined}>
                {fmtRatio(vsUsual)}× usual
              </span>
            </>
          )}
          {!hasRatio && <span style={{ flex: 1 }} />}
          {hasClv && (
            <span style={{
              fontSize: '0.62rem', color: w.priorClvPct >= 55 ? C.textSec : C.textMuted,
              fontFeatureSettings: "'tnum'", minWidth: 86, textAlign: 'right',
            }}>beats close {w.priorClvPct}%</span>
          )}
        </div>
      )}
    </div>
  );
}

// ── WALLET MAP — quadrant bubble map of every sharp on the game ──
// X = beats the close (causal %+CLV) · Y = ROI · r = × usual (conviction).
// Only wallets with BOTH a real clv and a real ROI are plotted — no defaults.
const MAP_QUAD = {
  elite: { title: 'ELITE', blurb: 'Beats the close and prints. The wallets we follow hard.' },
  lucky: { title: 'RESULTS ONLY', blurb: 'Winning without a price edge — results can be fragile.' },
  sharp: { title: 'PRICE EDGE', blurb: 'Beats the close but results are cold. Variance, or a filter.' },
  noise: { title: 'NOISE', blurb: 'Neither price skill nor results. We track, we don\u2019t follow.' },
};

function WalletMapPanel({ f, accent, pts }) {
  const oppColor = '#8ba7d6';
  const playSide = playSideLabel(f);
  const oppSide = f.side === 'draw' ? `${f.awayShort}/${f.homeShort}`
    : f.side === 'home' ? f.awayShort : f.homeShort;

  const keyOf = (p) => `${p.side}-${p.short}`;
  const defaultSel = (() => {
    const ours = pts.filter((p) => p.side === f.side);
    const pool = ours.length ? ours : pts;
    const top = [...pool].sort((a, b) => (b.sizeRatio || 0) - (a.sizeRatio || 0))[0];
    return top ? keyOf(top) : null;
  })();
  const [sel, setSel] = useState(defaultSel);
  const [mapFilter, setMapFilter] = useState('all'); // all | proven | secondary | against
  const filteredPts = (() => {
    if (mapFilter === 'proven') return pts.filter((p) => p.proven);
    if (mapFilter === 'secondary') return pts.filter((p) => p.skillEligible && !p.proven);
    if (mapFilter === 'against') return pts.filter((p) => p.side !== f.side);
    return pts;
  })();
  const selected = filteredPts.find((p) => keyOf(p) === sel)
    || pts.find((p) => keyOf(p) === sel)
    || filteredPts[0]
    || pts[0];

  // 440-wide viewBox keeps SVG text readable when the card scales down to
  // a ~340px phone column (0.77x) instead of the 0.6x a 560 box would get.
  const W = 440;
  const H = 350;
  const pad = { t: 24, r: 18, b: 36, l: 42 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;

  const roiOf = (p) => (Number.isFinite(p.roi) ? p.roi : p.dollarRoi);
  const clvs = pts.map((p) => p.priorClvPct);
  const rois = pts.map(roiOf);
  const xMin = Math.min(40, Math.floor(Math.min(...clvs) / 5) * 5 - 5);
  const xMax = Math.max(70, Math.ceil(Math.max(...clvs) / 5) * 5 + 5);
  const yMin = Math.min(-10, Math.floor(Math.min(...rois) / 10) * 10 - 5);
  const yMax = Math.max(15, Math.ceil(Math.max(...rois) / 10) * 10 + 5);
  const X_BREAK = 55;
  const Y_BREAK = 0;

  const clampV = (n, a, b) => Math.max(a, Math.min(b, n));
  const xS = (v) => pad.l + ((clampV(v, xMin, xMax) - xMin) / (xMax - xMin)) * iw;
  const yS = (v) => pad.t + (1 - (clampV(v, yMin, yMax) - yMin) / (yMax - yMin)) * ih;
  const xB = xS(X_BREAK);
  const yB = yS(Y_BREAK);

  const ratios = pts.map((p) => (Number.isFinite(p.sizeRatio) ? p.sizeRatio : 1));
  const rMin = Math.min(...ratios);
  const rMax = Math.max(...ratios);
  const rFor = (p) => {
    const raw = Number.isFinite(p.sizeRatio) ? p.sizeRatio : 1;
    const t = rMax === rMin ? 0.5 : (raw - rMin) / (rMax - rMin);
    return 8 + t * 14;
  };
  const jitter = (id, axis) => {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return ((((h >> (axis === 'x' ? 0 : 8)) & 255) / 255) - 0.5) * 9;
  };

  const quadOf = (p) => {
    const hiX = p.priorClvPct >= X_BREAK;
    const hiY = roiOf(p) >= Y_BREAK;
    if (hiX && hiY) return 'elite';
    if (!hiX && hiY) return 'lucky';
    if (hiX && !hiY) return 'sharp';
    return 'noise';
  };

  const gid = `wmap-${f.id}`.replace(/[^a-zA-Z0-9-]/g, '');
  const oursCount = pts.filter((p) => p.side === f.side).length;
  const oppCount = pts.length - oursCount;
  const secondaryCount = pts.filter((p) => p.skillEligible && !p.proven).length;
  const dashFor = (p) => {
    if (p.proven) return undefined;
    if (p.skillEligible) return '2 2';
    return '4 3';
  };
  const filterChips = [
    { id: 'all', label: 'All', n: pts.length },
    { id: 'proven', label: 'Proven', n: pts.filter((p) => p.proven).length },
    { id: 'secondary', label: 'Secondary', n: secondaryCount },
    { id: 'against', label: 'Against', n: oppCount },
  ];

  return (
    <div>
      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10,
      }}>
        {filterChips.map((chip) => {
          const on = mapFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setMapFilter(chip.id)}
              style={{
                fontSize: '0.52rem', fontWeight: 800, letterSpacing: '0.06em',
                padding: '4px 9px', borderRadius: 7, cursor: 'pointer',
                color: on ? '#06100a' : C.textMuted,
                background: on
                  ? `linear-gradient(180deg, ${B.goldHi} 0%, ${accent} 100%)`
                  : 'rgba(255,255,255,0.04)',
                border: on ? 'none' : `1px solid ${C.hairSoft}`,
                fontFeatureSettings: "'tnum'",
              }}
            >
              {chip.label}
              <span style={{ marginLeft: 5, opacity: on ? 0.75 : 0.55 }}>{chip.n}</span>
            </button>
          );
        })}
      </div>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block' }}>
        <defs>
          <radialGradient id={gid} cx="80%" cy="0%" r="90%">
            <stop offset="0%" stopColor={`${accent}1a`} />
            <stop offset="100%" stopColor={`${accent}05`} />
          </radialGradient>
        </defs>
        <rect x={xB} y={pad.t} width={Math.max(0, pad.l + iw - xB)} height={Math.max(0, yB - pad.t)} fill={`url(#${gid})`} />
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t}>
            <line x1={pad.l + iw * t} y1={pad.t} x2={pad.l + iw * t} y2={pad.t + ih} stroke={C.hairSoft} strokeWidth={1} />
            <line x1={pad.l} y1={pad.t + ih * t} x2={pad.l + iw} y2={pad.t + ih * t} stroke={C.hairSoft} strokeWidth={1} />
          </g>
        ))}
        <line x1={xB} y1={pad.t} x2={xB} y2={pad.t + ih} stroke="rgba(255,255,255,0.14)" strokeWidth={1} strokeDasharray="3 6" />
        <line x1={pad.l} y1={yB} x2={pad.l + iw} y2={yB} stroke="rgba(255,255,255,0.14)" strokeWidth={1} strokeDasharray="3 6" />
        <line x1={pad.l} y1={pad.t + ih} x2={pad.l + iw} y2={pad.t + ih} stroke={C.hair} strokeWidth={1} />
        <line x1={pad.l} y1={pad.t} x2={pad.l} y2={pad.t + ih} stroke={C.hair} strokeWidth={1} />

        <text x={pad.l + iw / 2} y={H - 7} textAnchor="middle" fill={C.textMuted} fontSize={9.5} fontWeight={800} letterSpacing="0.14em">
          BEATS THE CLOSE →
        </text>
        <text
          x={11} y={pad.t + ih / 2} textAnchor="middle" fill={C.textMuted} fontSize={9.5} fontWeight={800}
          letterSpacing="0.14em" transform={`rotate(-90 11 ${pad.t + ih / 2})`}
        >
          ROI →
        </text>
        <text x={pad.l} y={pad.t + ih + 14} textAnchor="start" fill={C.textFaint} fontSize={9} fontFamily={MONO}>{xMin}%</text>
        <text x={xB} y={pad.t + ih + 14} textAnchor="middle" fill={C.textSec} fontSize={9} fontFamily={MONO}>{X_BREAK}%</text>
        <text x={pad.l + iw} y={pad.t + ih + 14} textAnchor="end" fill={C.textFaint} fontSize={9} fontFamily={MONO}>{xMax}%</text>
        <text x={pad.l - 7} y={pad.t + 4} textAnchor="end" fill={C.textFaint} fontSize={9} fontFamily={MONO}>+{yMax}%</text>
        <text x={pad.l - 7} y={yB + 3} textAnchor="end" fill={C.textSec} fontSize={9} fontFamily={MONO}>0%</text>
        <text x={pad.l - 7} y={pad.t + ih} textAnchor="end" fill={C.textFaint} fontSize={9} fontFamily={MONO}>{yMin}%</text>

        {[
          { key: 'elite', x: xB + (pad.l + iw - xB) / 2, y: pad.t + 13, gold: true },
          { key: 'lucky', x: pad.l + (xB - pad.l) / 2, y: pad.t + 13 },
          { key: 'sharp', x: xB + (pad.l + iw - xB) / 2, y: pad.t + ih - 7 },
          { key: 'noise', x: pad.l + (xB - pad.l) / 2, y: pad.t + ih - 7 },
        ].map((q) => (
          <text
            key={q.key} x={q.x} y={q.y} textAnchor="middle"
            fill={q.gold ? `${accent}61` : 'rgba(255,255,255,0.12)'}
            fontSize={8.5} fontWeight={800} letterSpacing="0.16em"
          >
            {MAP_QUAD[q.key].title}
          </text>
        ))}

        {[...filteredPts].sort((a, b) => (a.side === f.side) - (b.side === f.side)).map((p) => {
          const cx = xS(p.priorClvPct) + jitter(p.short, 'x');
          const cy = yS(roiOf(p)) + jitter(p.short, 'y');
          const r = rFor(p);
          const ours = p.side === f.side;
          const k = keyOf(p);
          const isSel = k === sel;
          return (
            <g key={k} onClick={() => setSel(k)} style={{ cursor: 'pointer' }}>
              {/* invisible expanded hit area — finger-sized taps on mobile */}
              <circle cx={cx} cy={cy} r={Math.max(r + 8, 18)} fill="transparent" />
              {isSel && <circle cx={cx} cy={cy} r={r + 4} fill="none" stroke={B.goldHi} strokeWidth={1} opacity={0.85} />}
              <circle
                cx={cx} cy={cy} r={r}
                fill={ours ? `${accent}4d` : 'rgba(139,167,214,0.16)'}
                stroke={ours ? accent : 'rgba(139,167,214,0.75)'}
                strokeWidth={p.proven ? 1.4 : p.skillEligible ? 1.2 : 1}
                strokeDasharray={dashFor(p)}
                style={{ filter: ours ? `drop-shadow(0 0 8px ${accent}73)` : 'none' }}
              />
              <text
                x={cx} y={cy + 2.5} textAnchor="middle"
                fill={ours ? '#f7ecc9' : '#c6d4ea'}
                fontSize={r > 13 ? 8 : 6.5} fontWeight={800} fontFamily={MONO}
              >
                {p.short.slice(0, 4)}
              </text>
            </g>
          );
        })}
      </svg>

      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center',
        padding: '6px 0 10px', fontSize: '0.6rem', color: C.textMuted, lineHeight: 1.5,
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: accent, boxShadow: `0 0 6px ${accent}` }} />
          <span style={{ color: accent, fontWeight: 800 }}>{playSide}</span>
          <span style={{ fontFeatureSettings: "'tnum'" }}>{oursCount}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: oppColor }} />
          <span style={{ color: oppColor, fontWeight: 800 }}>{oppSide}</span>
          <span style={{ fontFeatureSettings: "'tnum'" }}>{oppCount}</span>
        </span>
        <span>solid = proven · short dash = secondary · long dash = tracking · size = conviction</span>
      </div>

      {selected && (
        <div style={{ borderTop: `1px solid ${C.hairSoft}`, paddingTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span style={{
              width: 7, height: 7, borderRadius: '50%',
              background: selected.side === f.side ? accent : oppColor,
            }} />
            <span style={{ fontFamily: MONO, fontSize: '0.8rem', fontWeight: 800 }}>…{selected.short}</span>
            <WalletTierBadge w={selected} />
            <span style={{ flex: 1 }} />
            <span style={{
              fontSize: '0.52rem', fontWeight: 900, letterSpacing: '0.08em',
              padding: '2px 8px', borderRadius: 6,
              color: quadOf(selected) === 'elite' ? '#06100a' : C.textSec,
              background: quadOf(selected) === 'elite'
                ? `linear-gradient(180deg, ${B.goldHi} 0%, ${accent} 100%)`
                : 'rgba(255,255,255,0.06)',
            }}>
              {MAP_QUAD[quadOf(selected)].title}
            </span>
          </div>
          {/* auto-fit grid: 4-up on desktop, wraps to 2×2 on narrow phones */}
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(76px, 1fr))',
            gap: '10px 8px', fontFeatureSettings: "'tnum'",
          }}>
            {[
              { label: 'BEATS CLOSE', val: `${selected.priorClvPct}%`, hot: selected.priorClvPct >= X_BREAK },
              { label: 'ROI', val: `${roiOf(selected) >= 0 ? '+' : ''}${roiOf(selected)}%`, hot: roiOf(selected) >= 0 },
              ...(Number.isFinite(uiSizeRatio(selected))
                ? [{
                  label: '× USUAL',
                  val: `${fmtRatio(uiSizeRatio(selected))}×`,
                  hot: uiSizeRatio(selected) >= 1.5,
                  sub: Number.isFinite(selected.avgSportBet) ? `of ${fmtMoney(selected.avgSportBet)}` : null,
                }]
                : []),
              { label: 'THIS TICKET', val: fmtMoney(selected.invested) },
            ].map((s) => (
              <div key={s.label}>
                <div style={{ fontSize: '0.44rem', color: C.textFaint, letterSpacing: '0.1em', marginBottom: 3, whiteSpace: 'nowrap' }}>{s.label}</div>
                <div style={{
                  fontSize: '0.85rem', fontWeight: 800, letterSpacing: '-0.02em',
                  color: s.hot ? accent : C.text,
                  textShadow: s.hot ? `0 0 16px ${accent}55` : 'none',
                }}>
                  {s.val}
                </div>
                {s.sub && (
                  <div style={{ fontSize: '0.48rem', color: C.textFaint, marginTop: 2, fontFeatureSettings: "'tnum'" }}>{s.sub}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Market rail — one game, three markets. State dot + units per market. */
function MarketRail({ markets, activeId, onSelect }) {
  const NAMES = { ML: 'Moneyline', SPREAD: 'Run line', TOTAL: 'Total' };
  return (
    <div style={{
      display: 'flex', gap: 3, padding: 2, borderRadius: 9, marginBottom: 8,
      background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.hairSoft}`,
    }}>
      {markets.map((m) => {
        const active = m.id === activeId;
        const mMeta = PROPOSED_META[m.displayState] || PROPOSED_META.MONITORING;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelect(m.id)}
            style={{
              flex: 1, padding: '4px 4px', borderRadius: 7, cursor: 'pointer',
              border: `1px solid ${active ? `${B.gold}55` : 'transparent'}`,
              background: active ? 'rgba(212,175,55,0.1)' : 'transparent',
              transition: 'background .18s ease, border-color .18s ease',
            }}
          >
            <div style={{
              fontSize: '0.56rem', fontWeight: 800, letterSpacing: '0.02em',
              color: active ? C.text : C.textMuted, marginBottom: 0,
            }}>
              {NAMES[m.marketType] || m.marketType}
            </div>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              fontSize: '0.52rem', fontWeight: 700, fontFeatureSettings: "'tnum'",
              color: active ? C.textSec : C.textFaint,
            }}>
              <span style={{
                width: 5, height: 5, borderRadius: '50%', background: mMeta.color,
                boxShadow: active ? `0 0 6px ${mMeta.color}` : 'none',
              }} />
              {m.units > 0 ? `${m.units.toFixed(1)}u` : 'watch'}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function LivePositionCardView({ f, markets, onMarket }) {
  const meta = PROPOSED_META[f.displayState] || PROPOSED_META.PLAY;
  const playSide = playSideLabel(f);
  const playIsHome = playIsHomeFlag(f);
  const isMuted = f.displayState === 'MUTED';
  const isWatch = f.units <= 0 && !isMuted;
  // The battle is the product. Watch cards keep the champagne accent so the
  // side-v-side money stays lit; only the state pill goes gray.
  const accent = isWatch ? B.gold : meta.color;
  const hasEdge = Number.isFinite(f.edge);
  const hasClv = Number.isFinite(f.netClv);
  const hasTape = Number.isFinite(f.tapeScore);
  // Quadrant map points: every sharp on the game (both sides when the
  // adapter provides them) that has a REAL beats-close % and ROI. No
  // invented coordinates — wallets missing either stat stay off the map.
  // gd.positions can carry multiple positions per wallet per side, so
  // dedupe by side+wallet keeping the largest ticket.
  const mapPts = (() => {
    const src = Array.isArray(f.mapWallets) && f.mapWallets.length
      ? f.mapWallets
      : f.wallets.map((w) => ({ ...w, side: w.side || f.side }));
    const best = new Map();
    for (const w of src) {
      if (!Number.isFinite(w.priorClvPct)) continue;
      if (!Number.isFinite(w.roi) && !Number.isFinite(w.dollarRoi)) continue;
      const k = `${w.side}-${w.short}`;
      const cur = best.get(k);
      if (!cur || (w.invested || 0) > (cur.invested || 0)) best.set(k, w);
    }
    return [...best.values()];
  })();
  // Show the map tab whenever we have plottable points (even one wallet).
  // Hide-only when there is truly nothing to plot — never disappear just
  // because the card flipped into a ticketed/LEAN state.
  const hasMapPts = mapPts.length >= 1;
  const [tab, setTab] = useState(hasMapPts ? 'map' : 'flow');
  // Market rail swaps `f` without remounting — if the new market has no
  // map data, fall back to Money flow instead of an empty panel.
  const activeTab = tab === 'map' && !hasMapPts ? 'flow' : tab;
  // Real Pinnacle odds series only — no fabricated chart shapes.
  const pinSeries = Array.isArray(f.pinSeries) && f.pinSeries.length >= 2 ? f.pinSeries : null;
  const moveColor = f.pinnacleOpposes ? B.loss : B.profit;
  const sortedWallets = sortWalletsForDisplay(f.wallets);
  const maxRatio = Math.max(...sortedWallets.map((w) => uiSizeRatio(w) || 0), 1);
  const sizeColor = f.tapeAction === 'boost' ? B.profit : f.tapeAction === 'mute' ? B.loss : C.textSec;
  const sizeWord = f.tapeAction === 'boost' ? 'sized up' : f.tapeAction === 'mute' ? 'passed' : 'standard size';
  const isLive = f.isLive || f.gameTime === 'LIVE';
  const liveHeroPx = Number.isFinite(f.heroOdds) ? f.heroOdds : f.odds;
  const hasPrice = Number.isFinite(f.odds) || Number.isFinite(f.fairOdds);
  // Higher American odds always pay the bettor more, so "better than fair"
  // is odds > fairOdds. Crossing +100/-100 skips the dead 200-cent band.
  const centsEdge = (() => {
    if (!Number.isFinite(f.odds) || !Number.isFinite(f.fairOdds)) return null;
    let diff = f.odds - f.fairOdds;
    if ((f.odds > 0) !== (f.fairOdds > 0)) diff -= Math.sign(diff) * 200;
    return diff > 0 ? `${Math.round(diff)}¢ better than fair` : null;
  })();

  // Per-side EDGE / netCLV means — same floors as staking (featured WR n≥8,
  // causal %+CLV n≥5). Includes proven + secondary. Unopposed sides use the
  // same priors as sync (WR 50 / CLV 62) so the bars match the math.
  const EDGE_PRIOR = 50;
  const NET_PRIOR = 62;
  const awayEdgeN = f.sides.away?.edgeN || 0;
  const homeEdgeN = f.sides.home?.edgeN || 0;
  const awayNetN = f.sides.away?.netN || 0;
  const homeNetN = f.sides.home?.netN || 0;
  const awayWr = awayEdgeN > 0 && Number.isFinite(f.sides.away?.wr)
    ? f.sides.away.wr
    : (homeEdgeN > 0 ? EDGE_PRIOR : null);
  const homeWr = homeEdgeN > 0 && Number.isFinite(f.sides.home?.wr)
    ? f.sides.home.wr
    : (awayEdgeN > 0 ? EDGE_PRIOR : null);
  const showWrRow = (awayEdgeN > 0 || homeEdgeN > 0)
    && Number.isFinite(awayWr) && Number.isFinite(homeWr);
  const awayClv = awayNetN > 0 && Number.isFinite(f.sides.away?.clv)
    ? f.sides.away.clv
    : (homeNetN > 0 ? NET_PRIOR : null);
  const homeClv = homeNetN > 0 && Number.isFinite(f.sides.home?.clv)
    ? f.sides.home.clv
    : (awayNetN > 0 ? NET_PRIOR : null);
  const showClvBattle = (awayNetN > 0 || homeNetN > 0)
    && Number.isFinite(awayClv) && Number.isFinite(homeClv);
  const showClvTag = showClvBattle && hasClv;

  // Split verdict into a bold lead (the receipts) and a quieter action line
  // so the eye lands on the proof first. Staked tickets name the product tier
  // (LEAN / STRONG / …) — same words as the scoreboard — not path jargon.
  const productTier = displayTierFromPath(f.stakePath);
  const productTierLabel = productTier?.label || null;
  const playSecondaryN = f.sides?.[f.side]?.skill || f.wallets?.filter((w) => w.skillEligible && !w.proven).length || 0;
  const verdict = (() => {
    const vault = f.vaultOnSide > 0 ? `${f.vaultOnSide} betting well above their usual` : null;
    const winners = `${f.confirmedOnSide} proven ${f.sport} winner${f.confirmedOnSide === 1 ? '' : 's'} on ${playSide}`;
    const secondaryBit = playSecondaryN > 0
      ? `${playSecondaryN} secondary wallet${playSecondaryN === 1 ? '' : 's'} on the board`
      : null;
    const lead = [winners, secondaryBit, vault].filter(Boolean).join(', ') + '.';
    if (f.tapeAction === 'mute' && isMuted) {
      return { lead, rest: 'The skill read is weak, so we passed.' };
    }
    if (isWatch) {
      return { lead, rest: 'Proven opens a path; secondary wallets stay in the read. Watching until a stake path clears.' };
    }
    if (f.displayState === 'TRACKING') return { lead, rest: 'Watching with a light stake.' };
    if (productTierLabel) {
      if (f.tapeAction === 'boost') return { lead, rest: `We took a ${productTierLabel} and sized up.` };
      if (f.tapeAction === 'mute') return { lead, rest: `We took a ${productTierLabel}, then the skill read passed.` };
      return { lead, rest: `We took a ${productTierLabel}.` };
    }
    if (f.tapeAction === 'boost') return { lead, rest: `The skill read is strong, so we ${sizeWord}.` };
    return { lead, rest: `We took ${sizeWord}.` };
  })();

  const zone = (i) => ({ className: 'pos-reveal', style: { animationDelay: `${i * 70}ms`, position: 'relative' } });

  return (
    <div className="sf-card" style={{
      borderRadius: 16, overflow: 'hidden',
      background: 'linear-gradient(180deg, rgba(255,255,255,0.028) 0%, rgba(255,255,255,0) 42%), linear-gradient(180deg, #161B29 0%, #10141F 55%, #0D111C 100%)',
      border: `1px solid ${isWatch ? 'rgba(212,175,55,0.22)' : meta.border}`, position: 'relative',
      boxShadow: `0 30px 70px -32px rgba(0,0,0,0.9), 0 0 50px -22px ${accent}38, inset 0 1px 0 rgba(255,255,255,0.06)`,
    }}>
      <CardStyles />
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `
          radial-gradient(130% 60% at 50% -15%, ${accent}28 0%, transparent 52%),
          radial-gradient(60% 30% at 85% 8%, rgba(255,255,255,0.04) 0%, transparent 55%)
        `,
      }} />
      <div style={{
        position: 'absolute', top: 0, left: '10%', right: '10%', height: 2, pointerEvents: 'none',
        background: `linear-gradient(90deg, transparent, ${accent}, transparent)`, opacity: 1,
      }} />

      {/* ── ZONE 1 · THE CALL ── */}
      <div {...zone(0)}>
        <div style={{ padding: '12px 18px 12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: '0.58rem', fontWeight: 800, letterSpacing: '0.12em', color: C.textMuted }}>
              {f.sport}
              <span style={{ color: isLive ? B.loss : C.textFaint, marginLeft: 9 }}>
                {isLive && (
                  <span className="pos-pulse" style={{
                    display: 'inline-block', width: 6, height: 6, borderRadius: '50%',
                    background: B.loss, boxShadow: `0 0 8px ${B.loss}`, marginRight: 5, verticalAlign: 'middle',
                  }} />
                )}
                {isLive ? 'LIVE' : f.gameTime}
              </span>
              <span style={{ color: C.textFaint, marginLeft: 9 }}>{f.away} @ {f.home}</span>
            </span>
            {isWatch ? (
              <span style={{
                fontSize: '0.54rem', fontWeight: 900, letterSpacing: '0.08em',
                padding: '3px 9px', borderRadius: 7, color: '#aeb8cb',
                background: 'rgba(139,150,171,0.10)', border: '1px solid rgba(139,150,171,0.26)',
              }}>
                {meta.pill}
              </span>
            ) : (
              <span style={{
                fontSize: '0.54rem', fontWeight: 900, letterSpacing: '0.08em',
                padding: '3px 9px', borderRadius: 7, color: '#06100a',
                background: `linear-gradient(180deg, ${accent === B.gold ? B.goldHi : accent} 0%, ${accent} 55%, ${accent}bb 100%)`,
                boxShadow: `0 10px 28px -10px ${accent}, inset 0 1px 0 rgba(255,255,255,0.4)`,
              }}>
                {meta.pill}
              </span>
            )}
          </div>

          {markets && markets.length > 1 && (
            <MarketRail markets={markets} activeId={f.id} onSelect={onMarket} />
          )}

          {/* Hero call: pick + price + units + book share one baseline row —
              two stacked rows here cost ~30px per card for no extra info. */}
          <div style={{
            marginTop: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline',
            gap: '4px 12px', fontFeatureSettings: "'tnum'",
          }}>
            <span style={{
              fontSize: isWatch ? '1.4rem' : '1.5rem',
              fontWeight: 800, letterSpacing: '-0.035em', lineHeight: 1.1,
              color: C.text,
            }}>
              {f.pickLabel}
            </span>
            {Number.isFinite(liveHeroPx) && (
              <span style={{
                fontSize: '1.05rem', fontWeight: 800, letterSpacing: '-0.02em', color: C.text,
              }}>
                {fmtOdds(liveHeroPx)}
              </span>
            )}
            {!isWatch && f.units > 0 && (
              <span style={{
                fontSize: '1.05rem', fontWeight: 900, letterSpacing: '-0.02em',
                color: B.goldHi,
              }}>
                {f.units.toFixed(1)}u
              </span>
            )}
            {f.book && (
              <span style={{
                fontSize: '0.68rem', fontWeight: 700, color: C.textSec,
                padding: '2px 8px', borderRadius: 6, alignSelf: 'center',
                background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.hair}`,
              }}>
                {f.book}
              </span>
            )}
            {centsEdge && !isWatch && (
              <span style={{ fontSize: '0.62rem', fontWeight: 700, color: B.profit }}>
                {centsEdge}
              </span>
            )}
          </div>
          {f.mainNowLabel ? (
            <div style={{
              marginTop: 4, fontSize: 10, fontWeight: 500,
              letterSpacing: '0.02em', color: C.textFaint,
            }}>
              {f.mainNowLabel}
            </div>
          ) : null}

          {(isWatch || f.units <= 0) && (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, marginTop: 8 }}>
              {isWatch ? (
                <>
                  <div>
                    <div style={{
                      fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-0.05em', lineHeight: 0.95,
                      fontFeatureSettings: "'tnum'",
                      filter: `drop-shadow(0 0 22px ${accent}40)`,
                    }}>
                      {/* backgroundImage (not the `background` shorthand): updating the
                          shorthand resets background-clip to border-box while React
                          skips the unchanged WebkitBackgroundClip prop — that painted
                          this number as a solid block when the market rail swapped
                          fixtures without remounting. */}
                      <span style={{
                        backgroundImage: `linear-gradient(180deg, #ffffff 8%, ${B.goldHi} 96%)`,
                        backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                      }}>
                        {fmtMoney(f.sideInvested)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.6rem', color: C.textMuted, marginTop: 3 }}>
                      sharp money on <span style={{ color: accent, fontWeight: 800 }}>{playSide}</span>
                    </div>
                  </div>
                  <div style={{ flex: 1 }} />
                  <div style={{ textAlign: 'right', paddingBottom: 2, fontFeatureSettings: "'tnum'" }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: C.text }}>
                      <span style={{ fontSize: '1.05rem', letterSpacing: '-0.03em' }}>{f.confirmedOnSide}</span>
                      <span style={{ fontSize: '0.6rem', fontWeight: 600, color: C.textMuted, marginLeft: 5 }}>
                        proven winner{f.confirmedOnSide === 1 ? '' : 's'}
                      </span>
                    </div>
                    {playSecondaryN > 0 ? (
                      <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#8ba7d6', marginTop: 2 }}>
                        +{playSecondaryN} secondary · no ticket yet
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.58rem', fontWeight: 700, color: C.textMuted, marginTop: 2 }}>
                        no ticket yet
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div>
                  <div style={{
                    fontSize: '1.7rem', fontWeight: 800, letterSpacing: '-0.05em', lineHeight: 0.95,
                    fontFeatureSettings: "'tnum'",
                  }}>
                    <span style={{
                      backgroundImage: `linear-gradient(180deg, ${B.loss} 12%, #7f1d1d 100%)`,
                      backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                    }}>
                      0.0
                    </span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: C.textMuted, marginLeft: 5 }}>u</span>
                  </div>
                  <div style={{ fontSize: '0.6rem', color: C.textMuted, marginTop: 3 }}>
                    we passed
                  </div>
                </div>
              )}
            </div>
          )}

          {!isWatch && f.units > 0 && (
            <TicketStub
              units={f.units}
              toWin={f.toWin}
              odds={f.odds}
              stakePath={f.stakePath}
              tapeAction={f.tapeAction}
              centsEdge={centsEdge}
              commenceMs={f.commenceMs}
            />
          )}

          {!isWatch && f.units > 0 && <TierPerfStrip tierPerf={f.tierPerf} compact />}

          <p style={{ margin: '8px 0 0', fontSize: '0.85rem', lineHeight: 1.45, maxWidth: 460 }}>
            <span style={{ color: C.text, fontWeight: 700 }}>{verdict.lead}</span>
            {' '}
            <span style={{ color: '#9fabc2' }}>{verdict.rest}</span>
          </p>
        </div>
      </div>

      <ZoneRule />

      {/* ── ZONE 2 · THE BATTLE ── */}
      <div {...zone(1)}>
        <div style={{ padding: '20px 20px 12px', position: 'relative' }}>
          <ZoneHead accent={accent} right={(
            <span style={{
              fontSize: '0.58rem', fontWeight: 900, fontFeatureSettings: "'tnum'",
              padding: '4px 10px', borderRadius: 7, color: '#06100a',
              background: `linear-gradient(180deg, ${accent === B.gold ? B.goldHi : accent} 0%, ${accent} 100%)`,
              boxShadow: `0 8px 20px -10px ${accent}`,
            }}>
              {Number.isFinite(f.flow.sharp?.[f.side]) ? f.flow.sharp[f.side] : f.sharpMoneyPct}% on {playSide}
            </span>
          )}>
            THE BATTLE
          </ZoneHead>

          <div style={{ position: 'relative' }}>
            <BattleHeader f={f} accent={accent} />
          </div>

          <div style={{ marginTop: 12, position: 'relative' }}>
            <BattleRowV12
              label="PROVEN WINNERS"
              awayVal={String(f.sides.away.sharps)}
              homeVal={String(f.sides.home.sharps)}
              awayNum={f.sides.away.sharps}
              homeNum={f.sides.home.sharps}
              accent={accent}
              playIsHome={playIsHome}
            />
            {((f.sides.away.skill || 0) > 0 || (f.sides.home.skill || 0) > 0) && (
              <BattleRowV12
                label="SECONDARY"
                awayVal={String(f.sides.away.skill || 0)}
                homeVal={String(f.sides.home.skill || 0)}
                awayNum={f.sides.away.skill || 0}
                homeNum={f.sides.home.skill || 0}
                accent={accent}
                playIsHome={playIsHome}
              />
            )}
            <BattleRowV12
              label="SHARP MONEY"
              awayVal={fmtMoney(f.sides.away.invested)}
              homeVal={fmtMoney(f.sides.home.invested)}
              awayNum={f.sides.away.invested}
              homeNum={f.sides.home.invested}
              accent={accent}
              playIsHome={playIsHome}
            />
            {(f.sides.away.avg > 0 || f.sides.home.avg > 0) && (
              <BattleRowV12
                label="AVG TICKET"
                awayVal={fmtMoney(f.sides.away.avg)}
                homeVal={fmtMoney(f.sides.home.avg)}
                awayNum={f.sides.away.avg || 0}
                homeNum={f.sides.home.avg || 0}
                accent={accent}
                playIsHome={playIsHome}
              />
            )}
            {showWrRow && (
              <BattleRowV12
                label="WIN RATE"
                tag={hasEdge ? { text: `EDGE ${f.edge > 0 ? '+' : ''}${f.edge.toFixed(1)}`, color: f.edge >= 0 ? B.profit : B.loss } : null}
                awayVal={`${awayWr}%`}
                homeVal={`${homeWr}%`}
                awayNum={awayWr}
                homeNum={homeWr}
                accent={accent}
                playIsHome={playIsHome}
              />
            )}
            {showClvBattle && (
              <BattleRowV12
                label="BEATS THE CLOSE"
                tag={showClvTag ? {
                  text: `${f.netClv > 0 ? '+' : ''}${Number(f.netClv).toFixed(1)}`,
                  color: f.netClv >= 0 ? B.profit : B.loss,
                } : null}
                awayVal={`${awayClv}%`}
                homeVal={`${homeClv}%`}
                awayNum={awayClv}
                homeNum={homeClv}
                accent={accent}
                playIsHome={playIsHome}
              />
            )}
            <BattleRowV12
              label="LIFETIME P&L"
              awayVal={`+${fmtMoney(f.sides.away.pnl)}`}
              homeVal={`+${fmtMoney(f.sides.home.pnl)}`}
              awayNum={f.sides.away.pnl}
              homeNum={f.sides.home.pnl}
              accent={accent}
              playIsHome={playIsHome}
            />
          </div>

          <div style={{ marginTop: 8, borderTop: `1px solid ${C.hairSoft}` }}>
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
              padding: '12px 0 2px',
            }}>
              <span style={{ fontSize: '0.5rem', fontWeight: 800, letterSpacing: '0.12em', color: C.textFaint }}>
                CARRYING {playSide.toUpperCase()}
                {f.confirmedOnSide > 0 ? ` · ${f.confirmedOnSide} PROVEN` : ''}
                {playSecondaryN > 0 ? ` · ${playSecondaryN} SECONDARY` : ''}
                {` · TOP ${Math.min(3, sortedWallets.length)}`}
              </span>
              {sortedWallets.length > 3 && (
                <button
                  type="button"
                  onClick={() => setTab('wallets')}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                    fontSize: '0.55rem', fontWeight: 700, color: C.textMuted,
                  }}
                >
                  +{sortedWallets.length - 3} more ↓
                </button>
              )}
            </div>
            {sortedWallets.slice(0, 3).map((w, i, arr) => (
              <ConvictionRow key={w.short} w={w} accent={accent} maxRatio={maxRatio} last={i === arr.length - 1} sport={f.sport} />
            ))}
          </div>
        </div>
      </div>

      <ZoneRule />

      {/* ── ZONE 3 · WHY THIS SIZE ── */}
      <div {...zone(2)}>
        <div style={{ padding: '14px 18px 14px' }}>
          <ZoneHead accent={accent} right={Number.isFinite(f.setupHitRate) ? (
            <span style={{ fontSize: '0.6rem', color: C.textMuted, fontFeatureSettings: "'tnum'" }}>
              setups like this hit <span style={{ color: f.setupHitRate >= 55 ? B.profit : C.textSec, fontWeight: 800 }}>{f.setupHitRate}%</span>
            </span>
          ) : null}>
            {f.units > 0 ? `WHY ${f.units.toFixed(1)}u` : isWatch ? 'WHY NO TICKET' : 'WHY WE PASSED'}
          </ZoneHead>

          {isWatch ? (
            <p style={{ fontSize: '0.78rem', color: C.textSec, lineHeight: 1.5, margin: 0 }}>
              The money on this game hasn't crossed a stake path yet. Proven winners open the
              path; secondary wallets stay in the read — we watch until a path clears.
            </p>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: hasTape ? 18 : 0, fontFeatureSettings: "'tnum'" }}>
                {[
                  { label: 'BASE', val: `${f.pathBaseUnits.toFixed(1)}u`, sub: f.stakePath },
                  {
                    label: 'SKILL DIAL',
                    val: f.tapeAction === 'boost' ? '×1.35' : f.tapeAction === 'mute' ? 'Pass' : 'Hold',
                    sub: f.tapeAction === 'boost' ? 'strong' : f.tapeAction === 'mute' ? 'weak' : 'fair',
                    color: sizeColor,
                  },
                  { label: 'TICKET', val: `${f.units.toFixed(1)}u`, sub: 'final', color: f.units > 0 ? '#fff' : B.loss, hot: true },
                ].map((s, i, arr) => (
                  <div key={s.label} style={{ display: 'flex', alignItems: 'center', flex: i === arr.length - 1 ? '0 0 auto' : 1 }}>
                    <div style={{ textAlign: i === 0 ? 'left' : 'center' }}>
                      <div style={{ fontSize: '0.46rem', color: C.textFaint, letterSpacing: '0.1em', marginBottom: 5 }}>{s.label}</div>
                      <div style={{
                        fontSize: s.hot ? '1.4rem' : '1rem', fontWeight: 800,
                        color: s.color || C.text, letterSpacing: '-0.03em',
                        textShadow: s.hot && f.units > 0 ? `0 0 24px ${accent}66` : 'none',
                      }}>{s.val}</div>
                      <div style={{ fontSize: '0.5rem', color: s.color || C.textMuted, fontWeight: 700, marginTop: 3 }}>{s.sub}</div>
                    </div>
                    {i < arr.length - 1 && (
                      <div style={{
                        flex: 1, height: 1, margin: '0 12px',
                        background: `linear-gradient(90deg, ${C.hair}, ${i === 1 ? accent : 'rgba(255,255,255,0.18)'})`,
                        position: 'relative',
                      }}>
                        <span style={{
                          position: 'absolute', right: -1, top: -2.5, width: 0, height: 0,
                          borderTop: '3px solid transparent', borderBottom: '3px solid transparent',
                          borderLeft: `5px solid ${i === 1 ? accent : 'rgba(255,255,255,0.3)'}`,
                        }} />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {hasTape && <TapeMeter tapeScore={f.tapeScore} action={f.tapeAction} />}
            </>
          )}
        </div>
      </div>

      {hasPrice && (
        <>
          <ZoneRule />

          {/* ── ZONE 4 · PRICE CHECK ── */}
          <div {...zone(3)}>
            <div style={{ padding: '20px 20px 18px' }}>
              <ZoneHead accent={accent} right={(
                <span style={{ fontSize: '0.58rem', fontWeight: 800, color: moveColor }}>
                  {f.pinnacleOpposes ? 'market moving against us' : 'market moving with us'}
                </span>
              )}>
                PRICE CHECK
              </ZoneHead>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontFeatureSettings: "'tnum'" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.48rem', color: C.textFaint, letterSpacing: '0.08em', marginBottom: 4 }}>WE GOT</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '-0.02em' }}>{fmtOdds(f.odds)}</div>
                  <div style={{ fontSize: '0.52rem', color: C.textMuted, marginTop: 3 }}>{f.book}</div>
                </div>
                {pinSeries ? (
                  <MiniSpark points={pinSeries.slice(-7)} color={moveColor} against={f.pinnacleOpposes} compact />
                ) : (
                  <div style={{ flex: '0 0 72px' }} />
                )}
                <div style={{ flex: 1, textAlign: 'right' }}>
                  <div style={{ fontSize: '0.48rem', color: C.textFaint, letterSpacing: '0.08em', marginBottom: 4 }}>FAIR LINE</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: moveColor, letterSpacing: '-0.02em' }}>{fmtOdds(f.fairOdds)}</div>
                  {f.fairProb != null && (
                    <div style={{ fontSize: '0.52rem', color: C.textMuted, marginTop: 3 }}>{f.fairProb}% implied</div>
                  )}
                </div>
              </div>
              {centsEdge && (
                <div style={{ marginTop: 12, fontSize: '0.64rem', color: B.profit, fontWeight: 700 }}>
                  ✓ {centsEdge}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <ZoneRule />

      {/* ── ZONE 5 · DEPTH ── */}
      <div {...zone(4)}>
        <div style={{ padding: '8px 18px 18px' }}>
          <div style={{ display: 'flex', marginBottom: 12 }}>
            {[
              { id: 'map', label: 'Wallet map' },
              { id: 'flow', label: 'Money flow' },
              { id: 'history', label: 'Line history' },
              { id: 'wallets', label: 'Wallets' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  flex: 1, padding: '10px 2px', cursor: 'pointer', border: 'none',
                  background: 'transparent', fontSize: '0.64rem', fontWeight: 800,
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  color: activeTab === t.id ? C.text : C.textMuted,
                  borderBottom: activeTab === t.id ? `2px solid ${accent}` : `1px solid ${C.hairSoft}`,
                  transition: 'color .18s ease, border-color .18s ease',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="pos-reveal" key={activeTab}>
            {activeTab === 'map' && (
              hasMapPts ? (
                <WalletMapPanel f={f} accent={accent} pts={mapPts} />
              ) : (
                <p style={{ fontSize: '0.64rem', color: C.textMuted, lineHeight: 1.55, margin: '4px 0 8px' }}>
                  Wallet map needs proven wallets with a beats-close % and ROI on this board. None are plottable yet — check back as money comes in.
                </p>
              )
            )}

            {activeTab === 'history' && (
              <div>
                {pinSeries ? (
                  <>
                    <HeroChart points={pinSeries} color={moveColor} h={68} gid={`v12-${f.id}`} />
                    <div style={{ marginTop: 10, marginBottom: 16, display: 'flex', justifyContent: 'space-between', fontSize: '0.56rem', color: C.textMuted, fontFeatureSettings: "'tnum'" }}>
                      <span>Open {fmtOdds(pinSeries[0])}</span>
                      <span>Now {fmtOdds(pinSeries[pinSeries.length - 1])}</span>
                    </div>
                  </>
                ) : (
                  <p style={{ fontSize: '0.64rem', color: C.textMuted, margin: '0 0 14px' }}>
                    Line movement will chart here once the sharp book posts more prices.
                  </p>
                )}
                <div style={{ display: 'flex', fontFeatureSettings: "'tnum'" }}>
                  {f.books.map((b, i) => (
                    <div key={b.name} style={{
                      flex: 1, padding: '10px 4px', textAlign: 'center',
                      borderLeft: i === 0 ? 'none' : `1px solid ${C.hairSoft}`,
                    }}>
                      <div style={{ fontSize: '0.46rem', color: b.sharp ? B.gold : C.textMuted, fontWeight: 700, letterSpacing: '0.04em' }}>
                        {b.name.toUpperCase()}
                      </div>
                      <div style={{
                        fontSize: '0.95rem', fontWeight: 800, marginTop: 4,
                        color: b.sharp ? B.gold : C.text,
                      }}>{fmtOdds(b.odds)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'flow' && (
              <div>
                <BattleStatRow
                  label="SHARP $"
                  awayVal={`${f.flow.sharp.away}%`}
                  homeVal={`${f.flow.sharp.home}%`}
                  awayShare={f.flow.sharp.away}
                  accent={accent}
                  homeWins={f.flow.sharp.home >= f.flow.sharp.away}
                />
                {f.flow.tickets && (
                  <BattleStatRow
                    label="PUBLIC TIX"
                    awayVal={`${f.flow.tickets.away}%`}
                    homeVal={`${f.flow.tickets.home}%`}
                    awayShare={f.flow.tickets.away}
                    accent={accent}
                    homeWins={f.flow.tickets.home >= f.flow.tickets.away}
                  />
                )}
                {f.flow.money && (
                  <BattleStatRow
                    label="PUBLIC $"
                    awayVal={`${f.flow.money.away}%`}
                    homeVal={`${f.flow.money.home}%`}
                    awayShare={f.flow.money.away}
                    accent={accent}
                    homeWins={f.flow.money.home >= f.flow.money.away}
                  />
                )}
                <p style={{ fontSize: '0.64rem', color: C.textMuted, lineHeight: 1.55, margin: '12px 0 0' }}>
                  {f.flow.tickets || f.flow.money
                    ? 'Sharp money vs public split. When the crowd is on one side and proven wallets are on the other, we follow the wallets.'
                    : 'Verified sharp money split for this game. Public ticket data will appear here when available.'}
                </p>
              </div>
            )}

            {activeTab === 'wallets' && (
              <div>
                {sortedWallets.map((w, i) => (
                  <WalletListRow
                    key={`t-${w.short}`}
                    w={w}
                    side={playSide}
                    sport={f.sport}
                    accent={accent}
                    defaultOpen={i === 0}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ZoneRule />

      {/* ── BRANDMARK ── */}
      <div style={{
        position: 'relative', display: 'flex', justifyContent: 'space-between',
        alignItems: 'center', padding: '14px 20px 16px',
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            width: 5, height: 5, borderRadius: '50%',
            background: B.gold, boxShadow: `0 0 8px ${B.gold}`,
          }} />
          <span style={{ fontSize: '0.5rem', fontWeight: 800, letterSpacing: '0.24em', color: C.textMuted }}>
            SHARP FLOW
          </span>
        </span>
        <span style={{ fontSize: '0.52rem', color: C.textFaint, fontFeatureSettings: "'tnum'" }}>
          {isLive ? 'live now' : f.gameTime}
        </span>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// LOCKED PICK CARD — post-lock story: the ticket is frozen, the market keeps
// moving. Hierarchy: locked ticket → price journey + CLV → receipts.
// Same "champagne & profit" brand system as the live card.
// ═══════════════════════════════════════════════════════════════════════════
/** Betting-slip tear line — notches + perforation. Screenshot candy. */
function TicketPerf() {
  return (
    <div style={{ position: 'relative', height: 22, margin: '2px 0' }}>
      <div style={{
        position: 'absolute', left: 26, right: 26, top: '50%',
        borderTop: '1.5px dashed rgba(255,255,255,0.16)',
      }} />
      {['left', 'right'].map((side) => (
        <div key={side} style={{
          position: 'absolute', [side]: -11, top: '50%', transform: 'translateY(-50%)',
          width: 22, height: 22, borderRadius: '50%', background: '#0B0F1F',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.07)',
        }} />
      ))}
    </div>
  );
}

/** Faux barcode — deterministic from serial. Pure slip aesthetic. */
function TicketBarcode({ serial }) {
  const bars = [];
  let seed = 0;
  const key = String(serial || 'SF');
  for (let i = 0; i < key.length; i += 1) seed = (seed * 31 + key.charCodeAt(i)) % 9973;
  for (let i = 0; i < 34; i += 1) {
    seed = (seed * 1103515245 + 12345) % 2147483647;
    bars.push(1 + (seed % 3));
  }
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', gap: 1.5, height: 22 }}>
      {bars.map((w, i) => (
        <span key={i} style={{ width: w, background: `rgba(255,255,255,${i % 4 === 0 ? 0.5 : 0.3})`, borderRadius: 0.5 }} />
      ))}
    </div>
  );
}

function JourneyStop({ label, time, odds, color, active }) {
  return (
    <div style={{ textAlign: 'center', minWidth: 64 }}>
      <div style={{
        fontSize: '0.9rem', fontWeight: 800, fontFeatureSettings: "'tnum'",
        color: active ? color : C.text, letterSpacing: '-0.02em',
      }}>{fmtOdds(odds)}</div>
      <div style={{
        width: 9, height: 9, borderRadius: '50%', margin: '7px auto 6px',
        background: color, boxShadow: active ? `0 0 10px ${color}` : 'none',
        border: '2px solid #05070c',
      }} />
      <div style={{ fontSize: '0.52rem', fontWeight: 800, color: active ? color : C.textSec }}>{label}</div>
      <div style={{ fontSize: '0.48rem', color: C.textFaint, marginTop: 2, fontFeatureSettings: "'tnum'" }}>{time}</div>
    </div>
  );
}

/**
 * T-15 freeze status — Mobbin Live-Activity silhouette (Tinder Boost / Flighty).
 * Compact: glass pill with tnum countdown → green Check seal when locked.
 * Expanded: larger digital time + progress bar to freeze (countdown) or seal copy.
 */
function LockFreezeStatus({ commenceMs, compact, strip, bare, banner, phrase, leadDot }) {
  const lockEpoch = Number.isFinite(commenceMs) ? commenceMs - LOCK_LEAD_MS : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lockEpoch == null || Date.now() >= lockEpoch) return undefined;
    const fast = lockEpoch - Date.now() < 10 * 60 * 1000;
    const id = setInterval(() => setNow(Date.now()), fast ? 1000 : 30000);
    return () => clearInterval(id);
  }, [lockEpoch]);
  if (lockEpoch == null) return null;
  const frozen = now >= lockEpoch;
  const remMs = Math.max(0, lockEpoch - now);
  const rem = formatLockCountdown(remMs);
  const urgent = !frozen && remMs <= 15 * 60 * 1000;
  const closing = !frozen && !urgent && remMs <= 60 * 60 * 1000;
  // Progress toward freeze over a 6h window (caps at 0–1).
  const WINDOW_MS = 6 * 60 * 60 * 1000;
  const progress = frozen ? 1 : Math.max(0, Math.min(1, 1 - remMs / WINDOW_MS));
  const lockEt = new Date(lockEpoch).toLocaleTimeString('en-US', {
    timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit',
  });

  // One phrase on the context line. The kickoff already names the hour,
  // so this does not repeat a second clock.
  if (phrase) {
    if (frozen || !rem) return null;
    const tone = urgent ? '#F87171' : closing ? B.goldHi : C.textSec;
    return (
      <span
        title={`Locks 15 min before start · ${lockEt} ET`}
        style={{
          display: 'inline-flex', alignItems: 'baseline', gap: 6,
          fontWeight: urgent || closing ? 650 : 500,
          color: tone, fontFeatureSettings: "'tnum'",
        }}
      >
        {leadDot ? <span style={{ color: C.textFaint, fontWeight: 500 }}>·</span> : null}
        <span>locks in {rem}</span>
      </span>
    );
  }

  // Full-width footer strip for the collapsed card — the countdown lives on
  // its own rail with a progress track filling toward T-15 (F1 "team lock
  // deadline" pattern) instead of being squeezed into the header pills.
  if (strip) {
    const accent = frozen ? B.profit : urgent ? '#F87171' : closing ? B.goldHi : C.textSec;
    return (
      <div
        title={frozen ? `Frozen at T-15 · ${lockEt} ET — set for grading` : `Locks 15 min before start · ${lockEt} ET`}
        style={{
          position: 'relative', display: 'flex', alignItems: 'center', gap: 7,
          padding: '7px 16px 9px 18px',
          borderTop: `1px solid ${C.hairSoft}`,
          background: frozen
            ? 'linear-gradient(90deg, rgba(47,213,126,0.10), rgba(47,213,126,0.02))'
            : urgent
              ? 'linear-gradient(90deg, rgba(248,113,113,0.12), rgba(248,113,113,0.02))'
              : closing
                ? 'linear-gradient(90deg, rgba(212,175,55,0.10), rgba(212,175,55,0.02))'
                : 'rgba(255,255,255,0.015)',
          fontFeatureSettings: "'tnum'",
        }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, background: 'rgba(255,255,255,0.05)' }}>
          <div
            className={urgent ? 'pos-pulse' : undefined}
            style={{
              width: `${(progress * 100).toFixed(1)}%`, height: '100%',
              // Gold is reserved for the closing window (<1h) so a scan down
              // the grid surfaces what needs attention; far-out locks stay
              // neutral instead of every card glowing.
              background: frozen ? B.profit : urgent ? '#F87171' : closing ? `linear-gradient(90deg, ${B.gold}66, ${B.gold})` : 'rgba(148,163,184,0.35)',
              transition: 'width 1s linear',
            }}
          />
        </div>
        {frozen
          ? <Check size={11} strokeWidth={3} style={{ color: B.profit, flexShrink: 0 }} />
          : <Clock size={11} strokeWidth={2.8} style={{ color: accent, flexShrink: 0 }} />}
        {frozen ? (
          <span style={{ fontSize: '0.56rem', fontWeight: 900, letterSpacing: '0.1em', color: B.profit }}>
            TICKET SET
          </span>
        ) : (
          <>
            <span style={{ fontSize: '0.5rem', fontWeight: 800, letterSpacing: '0.12em', color: urgent ? '#FECACA' : C.textMuted }}>
              LOCKS
            </span>
            <span style={{ fontSize: '0.7rem', fontWeight: 900, fontFamily: MONO, letterSpacing: '-0.01em', color: urgent ? '#F87171' : closing ? B.goldHi : C.textSec }}>
              {rem || '—'}
            </span>
          </>
        )}
      </div>
    );
  }

  // Full status line under the header: this ticket is FLAGGED, not final —
  // it locks at T-15. Says so in words, with the live countdown and the ET
  // time, so nobody mistakes a provisional flag for a sealed ticket.
  if (banner) {
    if (frozen) return null; // the green SET pill already says it
    const tone = urgent ? '#F87171' : closing ? B.goldHi : C.textSec;
    return (
      <div
        title={`Provisional until T-15 — stake and price can still adjust · locks ${lockEt} ET`}
        style={{
          display: 'flex', alignItems: 'center', gap: 7,
          margin: '-10px 0 16px',
          fontSize: 11.5, fontWeight: 500, color: C.textMuted,
          fontFeatureSettings: "'tnum'", letterSpacing: '0.01em',
        }}
      >
        <Clock size={11} strokeWidth={2.8} style={{ color: tone, flexShrink: 0 }} />
        <span>
          Locks in <span style={{ fontWeight: 700, color: tone }}>{rem}</span>
          {' · '}{lockEt} ET
        </span>
      </div>
    );
  }

  // Premium faces: no pill box. A quiet text chip — elite apps state the
  // deadline, they don't box it. Color only when the window is closing.
  if (bare) {
    const tone = frozen ? B.profit : urgent ? '#F87171' : closing ? B.goldHi : C.textMuted;
    return (
      <span
        title={frozen ? `Frozen at T-15 · ${lockEt} ET — set for grading` : `Locks 15 min before start · ${lockEt} ET`}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          fontSize: 11, fontWeight: 600, color: tone,
          fontFeatureSettings: "'tnum'", letterSpacing: '0.01em',
        }}
      >
        {frozen
          ? <Check size={11} strokeWidth={2.8} style={{ flexShrink: 0 }} />
          : <Clock size={11} strokeWidth={2.4} style={{ flexShrink: 0 }} />}
        {frozen ? 'Ticket set' : (
          // Icon + countdown only — the word "Locks" was costing the matchup
          // its last team name; tooltip and the comet meter carry the meaning.
          <span style={{ fontWeight: 700, color: urgent || closing ? tone : C.textSec }}>
            {rem || '—'}
          </span>
        )}
      </span>
    );
  }

  if (compact) {
    if (frozen) {
      return (
        <span
          title={`Frozen at T-15 · ${lockEt} ET — set for grading`}
          className="sf-lock-seal"
          style={{
            position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 5,
            fontSize: '0.58rem', fontWeight: 900, letterSpacing: '0.08em',
            padding: '5px 10px', borderRadius: 999,
            color: B.profit,
            background: 'linear-gradient(135deg, rgba(47,213,126,0.22) 0%, rgba(16,185,129,0.10) 100%)',
            border: '1px solid rgba(47,213,126,0.45)',
            boxShadow: '0 0 14px -4px rgba(47,213,126,0.55)',
          }}
        >
          <Check size={11} strokeWidth={3} />
          LOCKED
        </span>
      );
    }
    const accent = urgent ? '#F87171' : closing ? B.goldHi : C.textSec;
    return (
      <span
        title={`Locks 15 min before start · ${lockEt} ET`}
        className={urgent ? 'sf-lock-urgent' : undefined}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '4px 9px 4px 7px', borderRadius: 999,
          color: urgent || closing ? (urgent ? '#FECACA' : '#1a1408') : C.textSec,
          background: urgent
            ? 'linear-gradient(135deg, rgba(248,113,113,0.22), rgba(220,38,38,0.10))'
            : closing
              ? `linear-gradient(180deg, ${B.goldHi} 0%, ${B.gold} 100%)`
              : 'rgba(255,255,255,0.05)',
          border: `1px solid ${urgent ? 'rgba(248,113,113,0.45)' : closing ? 'rgba(212,175,55,0.65)' : 'rgba(255,255,255,0.12)'}`,
          boxShadow: closing ? `0 6px 16px -8px ${B.gold}` : 'none',
          fontFeatureSettings: "'tnum'",
        }}
      >
        <Clock size={11} strokeWidth={2.8} style={{ color: accent, flexShrink: 0 }} />
        <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05, gap: 1 }}>
          <span style={{
            fontSize: '0.42rem', fontWeight: 800, letterSpacing: '0.12em',
            opacity: urgent || closing ? 0.75 : 0.65,
          }}>
            LOCKS
          </span>
          <span style={{
            fontSize: '0.68rem', fontWeight: 900, letterSpacing: '-0.02em',
            fontFamily: MONO, color: urgent || closing ? 'inherit' : C.text,
          }}>
            {rem || '—'}
          </span>
        </span>
      </span>
    );
  }

  return (
    <div
      className={frozen ? 'sf-lock-seal' : urgent ? 'sf-lock-urgent' : undefined}
      style={{
        position: 'relative', overflow: 'hidden',
        display: 'flex', alignItems: 'center', gap: 12, marginTop: 12,
        padding: '11px 13px', borderRadius: 12,
        background: frozen
          ? 'linear-gradient(135deg, rgba(47,213,126,0.14) 0%, rgba(16,185,129,0.06) 100%)'
          : urgent
            ? 'linear-gradient(135deg, rgba(248,113,113,0.16) 0%, rgba(220,38,38,0.06) 100%)'
            : 'linear-gradient(135deg, rgba(212,175,55,0.18) 0%, rgba(212,175,55,0.06) 100%)',
        border: `1px solid ${frozen ? 'rgba(47,213,126,0.40)' : urgent ? 'rgba(248,113,113,0.40)' : 'rgba(212,175,55,0.48)'}`,
        fontFeatureSettings: "'tnum'",
      }}
    >
      {frozen ? (
        <Check size={18} strokeWidth={2.8} style={{ flexShrink: 0, color: B.profit }} />
      ) : (
        <Clock size={18} strokeWidth={2.4} style={{ flexShrink: 0, color: urgent ? '#F87171' : B.goldHi }} />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        {frozen ? (
          <>
            <div style={{ fontSize: '0.72rem', fontWeight: 900, color: B.profit, letterSpacing: '0.04em' }}>
              LOCKED · FINAL TICKET
            </div>
            <div style={{ fontSize: '0.56rem', fontWeight: 600, color: C.textSec, marginTop: 2 }}>
              Frozen at T-15 ({lockEt} ET) — set for grading
            </div>
          </>
        ) : (
          <>
            <div style={{
              fontSize: '0.48rem', fontWeight: 900, letterSpacing: '0.14em',
              color: urgent ? '#FCA5A5' : B.goldHi,
            }}>
              LOCKS IN
            </div>
            <div style={{
              fontSize: '1.35rem', fontWeight: 900, color: C.text,
              letterSpacing: '-0.03em', lineHeight: 1.05, fontFamily: MONO,
            }}>
              {rem || '—'}
            </div>
            <div style={{ fontSize: '0.54rem', fontWeight: 600, color: C.textSec, marginTop: 2 }}>
              Stake, path, and side can still change · freezes {lockEt} ET
            </div>
            {/* Tinder-style progress toward freeze */}
            <div style={{
              marginTop: 8, height: 3, borderRadius: 999, overflow: 'hidden',
              background: 'rgba(148,163,184,0.14)',
            }}>
              <div style={{
                width: `${progress * 100}%`, height: '100%', borderRadius: 999,
                background: urgent
                  ? 'linear-gradient(90deg, #F87171, #EF4444)'
                  : `linear-gradient(90deg, ${B.gold}, ${B.goldHi})`,
                transition: 'width 0.6s ease',
              }} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function KeyReadCell({ label, value, color = C.text, sub }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: '0.48rem', fontWeight: 800, letterSpacing: '0.12em', color: C.textMuted, marginBottom: 4 }}>
        {label}
      </div>
      <div style={{
        fontSize: '0.92rem', fontWeight: 800, color, letterSpacing: '-0.02em',
        fontFeatureSettings: "'tnum'", lineHeight: 1.15,
      }}>
        {value}
      </div>
      {sub && (
        <div style={{ fontSize: '0.52rem', color: C.textFaint, marginTop: 3, fontFeatureSettings: "'tnum'" }}>
          {sub}
        </div>
      )}
    </div>
  );
}

/** Display-tier L7/L30 strip — same buckets as the Tier Performance scoreboard. */
function TierPerfStrip({ tierPerf, compact }) {
  if (!tierPerf || !(tierPerf.n > 0) || tierPerf.wr == null) return null;
  const roi = tierPerf.roi;
  const roiColor = Number.isFinite(roi) ? (roi >= 0 ? B.profit : B.loss) : C.textMuted;
  const accent = tierPerf.color || B.gold;
  return (
    <div style={{
      marginTop: compact ? 8 : 12,
      padding: compact ? '8px 10px' : '10px 12px',
      borderRadius: 10,
      background: `linear-gradient(135deg, ${accent}14 0%, rgba(255,255,255,0.02) 100%)`,
      border: `1px solid ${accent}44`,
      fontFeatureSettings: "'tnum'",
    }}>
      {/* single row: label · record · WR · ROI · units, graded count at right */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 10px',
      }}>
        <span style={{
          fontSize: '0.5rem', fontWeight: 900, letterSpacing: '0.12em', color: accent,
          alignSelf: 'center',
        }}>
          {tierPerf.label} · {tierPerf.window}
        </span>
        <span style={{ fontSize: compact ? '0.9rem' : '1rem', fontWeight: 900, color: C.text }}>
          {tierPerf.record}
        </span>
        <span style={{ fontSize: '0.7rem', fontWeight: 800, color: C.textSec }}>
          {tierPerf.wr}% W
        </span>
        {Number.isFinite(roi) && (
          <span style={{ fontSize: '0.74rem', fontWeight: 900, color: roiColor }}>
            {roi >= 0 ? '+' : ''}{roi}% ROI
          </span>
        )}
        {Number.isFinite(tierPerf.profitU) && (
          <span style={{ fontSize: '0.62rem', fontWeight: 700, color: C.textMuted }}>
            {tierPerf.profitU >= 0 ? '+' : ''}{tierPerf.profitU.toFixed(1)}u
          </span>
        )}
        <span style={{ fontSize: '0.5rem', fontWeight: 700, color: C.textFaint, marginLeft: 'auto', alignSelf: 'center' }}>
          {tierPerf.n} graded
        </span>
      </div>
    </div>
  );
}

function CollapsedSpark({ f, gid, bleed = false, onTab }) {
  const hasTape = Array.isArray(f.pinPath) && f.pinPath.length >= 2;
  return (
    <LockTapeSwitch f={f} onTab={onTab}>
    {hasTape ? (
    <OddsLimitSpark
      bleed={bleed}
      pinPath={f.pinPath}
      flagged={f.gotOdds ?? f.lockOdds}
      entry={f.sharpEntryOdds}
      now={f.currentFairOdds ?? f.nowOdds}
      fair={f.fairLine}
      evPct={f.evFlagged}
      consensus={f.consensusOdds}
      sma={f.marketAgreement}
      maxNow={f.pinnMax ?? f.marketAgreement?.maxNow}
      movePp={f.pinnMovePp}
      polyEntry={f.polyEntryOdds}
      clvPct={f.clvPct}
      bestNow={f.bestOdds}
      hit={unitMarketHit(f.units, f.marketType, f.pickLabel, f.bestOdds)}
      compact
      showStory={false}
      showMetrics
      curatedMetrics
      premiumCompact
      gid={gid}
      chartLineLabel={f.chartLineLabel}
      ticketOffMain={f.instrumentVariant === 'ALT' || !!f.lineMoved}
    />
    ) : (f.liveShop?.label ? (
      <div style={{
        padding: '6px 22px 2px',
        fontSize: 12, fontWeight: 650, letterSpacing: '-0.01em', color: C.textSec,
      }}>
        {f.liveShop.label}
      </div>
    ) : null)}
    </LockTapeSwitch>
  );
}


/** One clock for the pill and the tear line, so they never disagree. */
function useLockClock(commenceMs) {
  const [now, setNow] = useState(() => Date.now());
  const lockEpoch = Number.isFinite(commenceMs) ? commenceMs - LOCK_LEAD_MS : null;
  useEffect(() => {
    if (lockEpoch == null || Date.now() >= lockEpoch) return undefined;
    const fast = lockEpoch - Date.now() < 10 * 60 * 1000;
    const id = setInterval(() => setNow(Date.now()), fast ? 1000 : 30000);
    return () => clearInterval(id);
  }, [lockEpoch]);
  const clock = lockClock(commenceMs, now);
  if (!clock) return null;
  return {
    ...clock,
    rem: formatLockCountdown(clock.remMs),
    lockEt: new Date(clock.lockEpoch).toLocaleTimeString('en-US', {
      timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit',
    }),
  };
}

/** Strength bars under the stake. They follow the units and nothing else. */
function StakeStrength({ units }) {
  const lv = stakeLevel(units);
  if (!lv) return null;
  return (
    <span
      data-stake-level={lv.level}
      title={`${lv.name}: strength follows the stake`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 7,
        fontSize: 11, fontWeight: 800, letterSpacing: '0.1em',
        textTransform: 'uppercase', color: FACE.text, lineHeight: 1, whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden style={{ display: 'inline-flex', gap: 3 }}>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            style={{
              width: 14, height: 5, borderRadius: 3,
              background: i <= lv.level ? FACE.gold : 'rgba(255,255,255,0.16)',
            }}
          />
        ))}
      </span>
      {lv.name}
    </span>
  );
}

/**
 * The lock is the ticket's tear line. Gold fills toward the padlock over the
 * last six hours; at the lock the whole line turns green. The words say what
 * can still change, and when it stops.
 */
function LockTear({ clock }) {
  const locked = clock.state === 'locked';
  const soon = clock.state === 'soon';
  const notch = {
    position: 'absolute', top: 6, width: 14, height: 14, zIndex: 2,
    borderRadius: '50%', background: '#070912',
    border: `1px solid ${FACE.line}`, pointerEvents: 'none',
  };
  const strong = { color: FACE.text, fontWeight: 700 };
  return (
    <div
      data-lock-tear={clock.state}
      title={locked
        ? `Locked ${clock.lockEt} ET, 15 minutes before the start`
        : `Locks ${clock.lockEt} ET, 15 minutes before the start`}
      style={{ position: 'relative', margin: '14px -22px 16px' }}
    >
      <div style={{ position: 'relative', height: 26 }}>
        {!locked && (
          <div style={{
            position: 'absolute', left: 0, right: 0, top: 13,
            borderTop: '1px dashed rgba(180,186,212,0.34)',
          }} />
        )}
        <div style={{
          position: 'absolute', left: 0, top: 11.5, height: 3,
          width: locked ? '100%' : `calc(22px + (100% - 74px) * ${clock.progress.toFixed(3)})`,
          background: locked ? FACE.green : `linear-gradient(90deg, rgba(245,184,46,0.2), ${FACE.gold})`,
          borderRadius: locked ? 0 : '0 2px 2px 0',
          transition: 'width 1s linear',
        }}>
          {!locked && (
            <span aria-hidden style={{
              position: 'absolute', right: -5, top: -3.5, width: 10, height: 10,
              borderRadius: '50%', background: FACE.gold,
              boxShadow: '0 0 0 4px rgba(245,184,46,0.2)',
            }} />
          )}
        </div>
        <span aria-hidden style={{
          position: 'absolute', right: 22, top: 0, width: 26, height: 26,
          borderRadius: '50%', display: 'grid', placeItems: 'center',
          background: locked ? FACE.green : '#141936',
          border: `1px solid ${locked ? 'transparent' : 'rgba(255,255,255,0.2)'}`,
          color: locked ? '#04130C' : FACE.sec,
          boxShadow: locked ? '0 0 0 4px rgba(47,213,126,0.18)' : 'none',
        }}>
          {locked ? <Lock size={12} strokeWidth={2.6} /> : <LockOpen size={12} strokeWidth={2.6} />}
        </span>
        <div aria-hidden style={{ ...notch, left: -7 }} />
        <div aria-hidden style={{ ...notch, right: -7 }} />
      </div>
      <div style={{
        display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '2px 12px',
        padding: '5px 22px 0', fontSize: 13, color: FACE.sec, fontFeatureSettings: "'tnum'",
      }}>
        {locked ? (
          <span>
            <span className="sf-wide">Final stake, price and side. Nothing changes now.</span>
            <span className="sf-narrow">Final. Nothing changes now.</span>
          </span>
        ) : (
          <span>
            <span className="sf-wide">Stake, price and side can still change.</span>
            <span className="sf-narrow">Can still change.</span>
          </span>
        )}
        <span style={{ whiteSpace: 'nowrap' }}>
          {locked ? (
            <>Locked <b style={{ color: FACE.green, fontWeight: 700 }}>{clock.lockEt} ET</b></>
          ) : (
            <>
              Locks <b style={strong}>{clock.lockEt} ET</b>
              {clock.rem ? <> · in <b style={{ ...strong, color: soon ? FACE.gold : FACE.text }}>{clock.rem}</b></> : null}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/** Open, locks soon, locked. A gold-stack ticket keeps its star. */
function LockPill({ clock, edgeAura, goldTip }) {
  const state = clock?.state || 'open';
  const filled = state !== 'open';
  const bg = state === 'locked' ? FACE.green : FACE.gold;
  const Icon = edgeAura ? Star : state === 'locked' ? Lock : LockOpen;
  return (
    <span
      data-lock-pill={state}
      title={edgeAura ? (goldTip || '14-day tier-5 lead · nobody tier 5 against') : undefined}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 26,
        padding: '0 12px', borderRadius: 13, whiteSpace: 'nowrap',
        fontSize: 11, fontWeight: 800, letterSpacing: '0.08em',
        color: filled ? (state === 'locked' ? '#04130C' : FACE.navy) : FACE.gold,
        background: filled ? bg : 'rgba(245,184,46,0.12)',
        border: `1px solid ${filled ? 'transparent' : 'rgba(245,184,46,0.6)'}`,
      }}
    >
      <Icon size={11} strokeWidth={2.8} fill={edgeAura ? 'currentColor' : 'none'} />
      {state === 'locked' ? 'LOCKED' : state === 'soon' ? 'LOCKS SOON' : 'OPEN'}
    </span>
  );
}

/**
 * Premium frame. One flat surface, one hairline, one soft shadow with a real
 * offset. Gold 14-day empty-other-side T5 leads get a slightly warmer
 * hairline — not an animated glow stack. Restraint is the brand
 * (DESIGN.md: flat at rest, gold ≤10%).
 */
function CollapsedCardFrame({ live, children, extraClass }) {
  const { f, edgeAura, setExpanded, tracked, graded } = live;

  // The card's signature: its top edge is the clock. A 2px comet of gold
  // holds the fraction of the final 24h left before lock; once the ticket
  // freezes it sets solid green. Real data as ornament — nothing invented.
  const lockAt = Number.isFinite(f.commenceMs) ? f.commenceMs - 15 * 60000 : null;
  const remainMs = lockAt != null ? lockAt - Date.now() : null;
  const frozen = remainMs != null && remainMs <= 0;
  const frac = remainMs != null ? Math.max(0.04, Math.min(1, remainMs / 86400000)) : null;
  const v2 = !!live.v2;
  const showMeter = lockAt != null && !tracked && !graded && !v2;

  return (
    <div
      className={`sf-card${extraClass ? ` ${extraClass}` : ''}`}
      onClick={() => setExpanded(true)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setExpanded(true); }}
      title={edgeAura ? (f.goldTip || '14-day tier-5 lead · nobody tier 5 against') : undefined}
      style={{
        borderRadius: v2 ? 22 : 16, overflow: 'hidden', cursor: 'pointer',
        // One barely-there vertical light, not a flat slab — depth without glow.
        background: v2 ? FACE.navy : 'linear-gradient(180deg, #131826 0%, #10141E 100%)',
        border: `1px solid ${v2
          ? (edgeAura ? 'rgba(245,184,46,0.5)' : FACE.line)
          : (edgeAura ? 'rgba(212,175,55,0.34)' : 'rgba(148,163,184,0.13)')}`,
        boxShadow: v2 ? '0 18px 44px rgba(2,3,12,0.6)' : '0 16px 40px -24px rgba(0,0,0,0.8)',
        position: 'relative', padding: v2 ? '20px 22px 22px' : '20px 22px 18px',
        transition: 'border-color 160ms ease',
      }}
    >
      <CardStyles />
      {v2 && (
        <div aria-hidden style={{
          position: 'absolute', top: 0, left: 22, width: 108, height: 2, borderRadius: 2,
          background: `linear-gradient(90deg, ${FACE.gold}, rgba(245,184,46,0))`, pointerEvents: 'none',
        }} />
      )}
      {showMeter && (
        <>
          <div
            aria-hidden
            title={frozen ? 'Ticket set' : 'Time left before this ticket locks'}
            style={{
              position: 'absolute', top: 0, left: 0, height: 3,
              width: frozen ? '100%' : `${(frac * 100).toFixed(1)}%`,
              background: frozen
                ? 'linear-gradient(90deg, rgba(52,211,153,0), rgba(52,211,153,0.7))'
                : 'linear-gradient(90deg, rgba(212,175,55,0), rgba(212,175,55,0.95))',
              borderRadius: '0 2px 2px 0',
              pointerEvents: 'none',
            }}
          />
          {!frozen && (
            // The comet head — a lit tip so the meter reads as a living clock.
            <div
              aria-hidden
              style={{
                position: 'absolute', top: 0, height: 3, width: 7,
                left: `calc(${(frac * 100).toFixed(1)}% - 7px)`,
                background: '#F3E3AC',
                borderRadius: 2,
                boxShadow: '0 0 10px 1px rgba(212,175,55,0.85)',
                pointerEvents: 'none',
              }}
            />
          )}
        </>
      )}
      {children}
    </div>
  );
}

/**
 * Context, then the bet. Two quiet lines: who is playing, and when.
 * The seal sits on the who-line. Kickoff and the lock countdown share
 * the when-line so the card has one clock sentence.
 */
function CollapsedHeader({ live, inClassName }) {
  const { f, tracked, graded, muteTip, ticketFrozen, accent, edgeAura, v2, clock } = live;
  const isLive = !!(f.isLive || f.gameTime === 'LIVE');
  const matchup = (() => {
    const ok = (s) => s && !/^(over|under)$/i.test(s);
    const nick = (s) => String(s || '').trim().split(/\s+/).pop();
    // College games are named by school, on totals too.
    if (f.collegeNamed && f.awaySchool && f.homeSchool) return `${f.awaySchool} @ ${f.homeSchool}`;
    const a = ok(f.awayShort) ? f.awayShort : nick(f.away);
    const h = ok(f.homeShort) ? f.homeShort : nick(f.home);
    return (a && h) ? `${a} @ ${h}` : `${f.away} @ ${f.home}`;
  })();
  // Two schools can outrun one line on a phone. Then the home school drops
  // to a line of its own ("@ Texas Tech") rather than either being cut.
  // Every other sport keeps its single line.
  const schools = f.collegeNamed && f.awaySchool && f.homeSchool ? [f.awaySchool, `@ ${f.homeSchool}`] : null;
  const oneLine = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' };
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
      marginBottom: 14, gap: 12, position: 'relative', zIndex: 2,
    }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{
          display: 'flex', alignItems: 'baseline', gap: 7,
          fontSize: v2 ? 14 : 12.5, fontWeight: 500, color: C.textMuted,
          overflow: 'hidden', whiteSpace: 'nowrap',
        }}>
          <span style={{
            fontSize: v2 ? 11 : 10, fontWeight: v2 ? 800 : 700, letterSpacing: v2 ? '0.12em' : '0.08em',
            color: v2 ? FACE.gold : B.goldHi, textTransform: 'uppercase', flexShrink: 0,
          }}>
            {f.sport}
          </span>
          <span
            data-hero-game=""
            title={schools ? matchup : undefined}
            style={{
              overflow: 'hidden', textOverflow: 'ellipsis', color: v2 ? FACE.text : C.textSec, fontWeight: v2 ? 600 : 550,
              letterSpacing: '0.005em',
              ...(schools ? { display: 'flex', flexWrap: 'wrap', columnGap: '0.28em', minWidth: 0, lineHeight: 1.25 } : null),
            }}
          >
            {schools ? schools.map((t) => <span key={t} style={oneLine}>{t}</span>) : matchup}
          </span>
          {v2 && !isLive && f.gameTime ? (
            <span className="sf-wide" style={{ color: FACE.sec, flexShrink: 0 }}>· {f.gameTime}</span>
          ) : null}
        </div>
        <div
          data-hero-when=""
          className={v2 && !isLive ? 'sf-narrow sf-narrow-block' : undefined}
          style={{
            marginTop: v2 ? 2 : 5, minHeight: v2 ? 0 : 16,
            display: 'flex', alignItems: 'baseline', gap: 6,
            fontSize: 12, fontWeight: 500, color: C.textSec,
            fontFeatureSettings: "'tnum'", letterSpacing: '0.01em',
          }}
        >
          {isLive ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: B.profit, fontWeight: 700, letterSpacing: '0.06em' }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: B.profit, boxShadow: '0 0 8px rgba(47,213,126,0.75)' }} />
              LIVE
            </span>
          ) : (
            <>
              {f.gameTime ? <span>{v2 ? `Starts ${f.gameTime}` : f.gameTime}</span> : null}
              {!v2 && !tracked && !graded && (
                <LockFreezeStatus commenceMs={f.commenceMs} phrase leadDot={!!f.gameTime} />
              )}
            </>
          )}
        </div>
      </div>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0, paddingTop: 1 }}>
        {tracked ? (
          <span title={muteTip} style={NO_PLAY_PILL}>NO PLAY</span>
        ) : graded ? (
          <GradedResultPill outcome={f.outcome} profit={f.profit} units={f.units} toWin={f.toWin} compact />
        ) : v2 ? (
          <LockPill clock={clock} edgeAura={edgeAura} goldTip={f.goldTip} />
        ) : (
          <>
            {ticketFrozen ? (
              <span
                title="Ticket sealed at T-15 — set for grading"
                className={inClassName}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 9, fontWeight: 800, letterSpacing: '0.08em',
                  padding: '5px 11px', borderRadius: 999, color: '#06140c',
                  background: 'linear-gradient(180deg, #6EE7B7 0%, #34D399 55%, #10B981 100%)',
                }}
              >
                <Check size={9} strokeWidth={3.2} />
                SET
              </span>
            ) : (
              // Gold says its name. The aura border alone was invisible
              // to most eyes — a 14-day empty-other-side T5 lead trades
              // the IN label for GOLD in the same metal pill.
              <span
                className={inClassName}
                title={edgeAura
                  ? `${f.goldTip || '14-day tier-5 lead · nobody tier 5 against'} · locks at T-15`
                  : 'Flagged — locks at T-15'}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 9, fontWeight: 800, letterSpacing: '0.08em',
                  padding: '5px 11px', borderRadius: 999, color: '#0a0904',
                  background: `linear-gradient(180deg, ${B.goldHi} 0%, ${accent} 58%, #B8941F 100%)`,
                  boxShadow: edgeAura
                    ? '0 2px 12px -2px rgba(212,175,55,0.65)'
                    : '0 2px 8px -2px rgba(212,175,55,0.4)',
                }}
              >
                {edgeAura ? <Star size={8} strokeWidth={3} fill="#0a0904" /> : <Flag size={8} strokeWidth={3} />}
                {edgeAura ? 'GOLD' : 'IN'}
              </span>
            )}
          </>
        )}
        <ChevronDown size={15} strokeWidth={2} style={{ color: C.textFaint, opacity: 0.5, flexShrink: 0 }} />
      </span>
    </div>
  );
}

/**
 * The bet. The play and its price sit on the left. The stake, and what
 * it pays, sit on the right.
 */
function CollapsedHero({ live, pickClass }) {
  const { f, tracked, graded, heroPx, stakeLabel, payoutLabel, payoutColor, muteTip, v2 } = live;
  const shop = resolveHeroShop({
    bestOdds: f.bestOdds,
    bestBook: f.bestBook,
    books: f.books,
    fallbackOdds: heroPx,
  });
  const shopCount = (f.books || []).filter((b) => b && Number.isFinite(b.odds) && !shopRailHidden(b.name)).length;
  const pickStyle = {
    fontSize: v2 ? 'clamp(1.5rem, 19cqi, 2rem)' : 'clamp(1.4rem, 18cqi, 1.7rem)',
    fontWeight: v2 ? 800 : 750, letterSpacing: v2 ? '-0.03em' : '-0.04em',
    color: v2 ? FACE.text : C.text, lineHeight: 1.05, whiteSpace: 'nowrap',
  };
  // A college pick is a school and a bet, fitted to the room beside the
  // stake. Null for every other sport and for totals.
  const collegePick = splitCollegePick(f);
  const facePayout = tracked || graded
    ? payoutLabel
    : `+${lockedCardToWin({
      sport: f.sport,
      units: f.units,
      toWin: f.toWin,
      paintedOdds: shop.odds,
    }).toFixed(2)}u`;
  return (
    <div
      data-hero="bet"
      style={{
        display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
        gap: 16, position: 'relative', zIndex: 2,
        paddingRight: 23,
      }}
    >
      <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        {pickCrestName(f) ? (
          <span style={{ marginTop: 1 }}>
            <TeamCrest name={pickCrestName(f)} sport={f.sport} size={34} />
          </span>
        ) : null}
        <div style={{ minWidth: 0, flex: 1, containerType: 'inline-size' }}>
          {collegePick ? (
            <CollegePick
              school={collegePick[0]}
              bet={collegePick[1]}
              className={pickClass}
              title={f.pickLabel}
              style={pickStyle}
            />
          ) : (
            <div className={pickClass} style={pickStyle}>
              {f.pickLabel}
            </div>
          )}
          {!tracked && v2 && Number.isFinite(shop.odds) && (
            <div
              title={shop.book ? `Best available · ${shop.book}` : 'Best available'}
              style={{
                marginTop: 7, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0,
                fontSize: 13, color: FACE.sec, whiteSpace: 'nowrap', fontFeatureSettings: "'tnum'",
              }}
            >
              <span style={{ fontSize: 17, fontWeight: 800, color: FACE.text, letterSpacing: '-0.01em' }}>
                {String(fmtAmericanPrice(shop.odds)).replace('-', '\u2212')}
              </span>
              {shop.book ? (
                <span className="sf-bookchip" style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6, height: 26, flexShrink: 0,
                  padding: '0 10px 0 4px', borderRadius: 13, fontWeight: 700, color: FACE.gold,
                  border: '1px solid rgba(245,184,46,0.5)', background: 'rgba(245,184,46,0.1)',
                }}>
                  <span style={{ width: 18, height: 18, borderRadius: 5, overflow: 'hidden', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <BookLogo name={shop.book} size={18} />
                  </span>
                  <span className="sf-bookname" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{shop.book}</span>
                </span>
              ) : null}
              {shopCount > 1 ? <span className="sf-wide sf-bestof">best of {shopCount} books</span> : null}
            </div>
          )}
          {!tracked && !v2 && (
            <div style={{ marginTop: 6 }}>
              <HeroShopPrice
                bestOdds={f.bestOdds}
                bestBook={f.bestBook}
                books={f.books}
                fallbackOdds={heroPx}
                hideEv
                hideLogo
                color={C.textSec}
                fontSize="0.92rem"
              />
            </div>
          )}
        </div>
      </div>
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
        flexShrink: 0, textAlign: 'right', gap: 5, paddingTop: 3,
      }}>
        <span
          className="live-stake"
          title={tracked ? muteTip : undefined}
          style={{
            fontSize: tracked ? 12 : v2 ? '1.9rem' : '1.4rem', fontWeight: tracked ? 650 : v2 ? 800 : 680,
            fontFeatureSettings: "'tnum'", letterSpacing: tracked ? '0.01em' : v2 ? '-0.03em' : '-0.04em',
            color: tracked ? C.textMuted : graded ? (v2 ? FACE.text : C.text) : v2 ? FACE.gold : B.goldHi, lineHeight: 1,
            textAlign: 'right', maxWidth: tracked ? 160 : undefined,
          }}
        >
          {stakeLabel}
        </span>
        {v2 && !tracked ? <StakeStrength units={f.fullUnits ?? f.units} /> : null}
        {!tracked && facePayout && (
          <span style={{
            fontSize: '0.84rem', fontWeight: 650, fontFeatureSettings: "'tnum'",
            color: payoutColor, letterSpacing: '-0.01em', lineHeight: 1,
          }}
          >
            {graded ? facePayout : `to win ${facePayout}`}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Dual-audience collapsed ticket. Same facts as Original, plus the layer the
 * old card never had: computed conclusions (verdict sentences, price
 * takeaway, evidence-ordered splits). Nothing deleted, everything ranked.
 *
 * Variants differ on real axes:
 *   V1 verdict   — synthesis layer, familiar zone order.
 *   V2 evidence  — money proof (splits) promoted above the price desk.
 *   V3 brokerage — tape directly under the pick (Lightyear/Robinhood order),
 *                  price cells under the chart, verdict and splits after.
 */
/**
 * Full-bleed section rule — the hairline runs card-edge to card-edge (the
 * iOS/Things architecture) instead of boxing content in wells. Sections
 * become floors of one building, not crates on a shelf.
 */
function SectionRule() {
  return (
    <div style={{
      margin: '16px -22px 14px',
      borderTop: '1px solid rgba(148,163,184,0.08)',
    }} />
  );
}

/**
 * The perforation. A real ticket tears between the stub you hold and the
 * audit copy — this card does the same: above the tear line lives the bet
 * (pick, stake, verdict); below it, the receipts (tape, prices, money).
 * Edge notches are punched through to the page so the card reads as a
 * physical ticket without a single skeuomorphic texture.
 */
function TicketPerforation({ edgeAura }) {
  const notch = {
    position: 'absolute', top: -7, width: 14, height: 14,
    borderRadius: '50%', background: '#070912',
    border: `1px solid ${edgeAura ? 'rgba(212,175,55,0.34)' : 'rgba(148,163,184,0.13)'}`,
    pointerEvents: 'none',
  };
  return (
    <div style={{ position: 'relative', margin: '18px -22px 15px' }}>
      <div style={{ borderTop: '1px dashed rgba(148,163,184,0.20)' }} />
      <div aria-hidden style={{ ...notch, left: -7 }} />
      <div aria-hidden style={{ ...notch, right: -7 }} />
    </div>
  );
}


const SHOP_PREFER = [
  'fanduel', 'draftkings', 'betmgm', 'caesars', 'fanatics',
  'circa', 'circasports', 'betonlineag', 'betonline', 'bookmaker',
];
const SHOP_EXCHANGE = new Set(EXCHANGE_BOOK_KEYS);

function shopLineMatch(bookLine, ticketLine, f) {
  if (ticketLine == null || !Number.isFinite(ticketLine)) return true;
  return shopLineMatchesPlay(bookLine, ticketLine, {
    marketType: f?.marketType,
    sideNorm: f?.side,
  });
}

function shopBoardLabel(f, books, ticketLine) {
  const line = books.find((b) => Number.isFinite(Number(b?.line)))?.line;
  const base = f?.ourMarketLabel || f?.pickLabel || null;
  if (!Number.isFinite(Number(line)) || !Number.isFinite(ticketLine)) return base;
  if (Math.abs(Number(line) - ticketLine) <= 0.051) return base;
  const mt = String(f?.marketType || '');
  if (mt === 'total') {
    const over = f?.side !== 'away' && f?.side !== 'under';
    return `${over ? 'Over' : 'Under'} ${line}`;
  }
  const n = Number(line);
  const signed = n > 0 ? `+${n}` : `${n}`;
  return base ? `${base.split(' ').slice(0, -1).join(' ')} ${signed}`.trim() : signed;
}

/** The ticket number is off the board. Chips are the live number, not the bet. */
function LiveNumberStrip({ shop }) {
  const books = (Array.isArray(shop?.books) ? shop.books : []).filter((b) => (
    Number.isFinite(b?.odds) && !shopRailHidden(b.name)
  ));
  if (!shop?.label || books.length < 2) return null;
  const goldOdds = Math.max(...books.map((b) => b.odds));
  const ranked = books.slice().sort((a, b) => {
    const ia = SHOP_PREFER.indexOf(shopBookKey(a.name));
    const ib = SHOP_PREFER.indexOf(shopBookKey(b.name));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  return (
    <div
      className="sf-shop-desk"
      onClick={stop}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={`${shop.label}. Live board.`}
      style={{
        marginTop: 12,
        paddingTop: 11,
        borderTop: '1px solid rgba(148,163,184,0.08)',
      }}
    >
      <div style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
        gap: 10, marginBottom: 7,
      }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '-0.01em', color: C.text }}>
          {shop.label}
        </span>
        <span style={{ fontSize: 10.5, fontWeight: 500, color: C.textMuted }}>
          {ranked.length} books
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {ranked.map((b) => {
          const best = b.odds === goldOdds;
          return (
            <span
              key={String(b.name)}
              title={`${b.name} ${shop.label} ${fmtOdds(b.odds)}${best ? ' · best' : ''}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '4px 8px 4px 4px', borderRadius: 999,
                border: best ? `1px solid ${B.gold}` : '1px solid rgba(148,163,184,0.14)',
                background: best ? 'rgba(212,175,55,0.14)' : 'transparent',
                fontSize: 12, fontWeight: 650, letterSpacing: '-0.02em',
                fontVariantNumeric: 'tabular-nums',
                color: best ? B.goldHi : C.text,
              }}
            >
              <span style={{
                width: 20, height: 20, borderRadius: 4, overflow: 'hidden',
                display: 'grid', placeItems: 'center', flexShrink: 0,
                boxShadow: best ? `0 0 0 1.5px ${B.goldHi}` : 'none',
              }}>
                <BookLogo name={b.name} size={20} />
              </span>
              {fmtOdds(b.odds)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The books on the ticket's line, ranked, with the sharp-line benchmark. */
function buildShopRail(f) {
  const fair = Number.isFinite(f?.fairLine) ? f.fairLine
    : (Number.isFinite(f?.liveFair) ? f.liveFair : null);
  const ticketLine = Number.isFinite(f?.ticketLine) ? f.ticketLine : null;
  const raw = Array.isArray(f?.books) ? f.books : [];
  const usable = raw.filter((b) => (
    Number.isFinite(b?.odds)
    && shopLineMatch(b.line, ticketLine, f)
    && !shopRailHidden(b.name)
  ));
  const lineName = shopBoardLabel(f, usable, ticketLine);
  const isPinn = (b) => shopBookKey(b.name) === 'pinnacle';
  const isBetfair = (b) => shopBookKey(b.name).includes('betfair');
  const isMatchbook = (b) => shopBookKey(b.name).includes('matchbook');
  const sharp = [
    ...usable.filter(isPinn).slice(0, 1),
    ...usable.filter(isBetfair).slice(0, 1),
    ...usable.filter(isMatchbook).slice(0, 1),
  ];
  const retail = [...usable]
    .filter((b) => (
      !SHOP_EXCHANGE.has(shopBookKey(b.name))
      && !isPinn(b)
      && !isBetfair(b)
      && !isMatchbook(b)
    ))
    .sort((a, b) => {
      const ia = SHOP_PREFER.indexOf(shopBookKey(a.name));
      const ib = SHOP_PREFER.indexOf(shopBookKey(b.name));
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })
    .slice(0, 5);
  const seen = new Set([...sharp, ...retail].map((b) => shopBookKey(b.name)));
  const exchanges = EXCHANGE_BOOK_KEYS
    .map((k) => usable.find((b) => shopBookKey(b.name) === k && !seen.has(k)))
    .filter(Boolean);
  const ranked = [...sharp, ...retail, ...exchanges];
  const goldOdds = ranked.length ? Math.max(...ranked.map((b) => b.odds)) : null;
  const isBest = (b) => Number.isFinite(goldOdds) && b.odds === goldOdds;
  const pinOdds = pinPostedOdds(ranked);
  const consensus = sharpConsensusFromBooks(usable);
  const evBench = Number.isFinite(consensus.odds) ? consensus.odds
    : (Number.isFinite(pinOdds) ? pinOdds : fair);
  const plusEv = (b) => (
    Number.isFinite(evBench)
    && bookBeatsConsensus(b, evBench)
  );
  const toneOf = (b) => (isBest(b) ? 'gold' : plusEv(b) ? 'green' : 'flat');
  const beatN = ranked.filter(plusEv).length;
  const count = Number.isFinite(consensus.odds)
    ? `${beatN} beat sharp`
    : Number.isFinite(pinOdds)
      ? `${beatN} beat Pin`
      : Number.isFinite(fair) ? `${beatN} beat fair` : `${ranked.length} books`;
  return {
    ranked, lineName, fair, isBest, plusEv, toneOf, evBench, beatN, count,
    consensusOdds: Number.isFinite(consensus.odds) ? consensus.odds : null,
    benchLabel: Number.isFinite(consensus.odds) ? 'the sharp line'
      : Number.isFinite(pinOdds) ? 'Pinnacle'
        : Number.isFinite(fair) ? 'fair' : null,
  };
}

/** Chip rail under the tape. Gold = best on that line. Green = beats sharp consensus. */
function CollapsedShopStrip({ f }) {
  const rail = buildShopRail(f);
  if (rail.ranked.length < 2) return <LiveNumberStrip shop={f?.liveShop} />;
  const { ranked, lineName, isBest, plusEv, toneOf, evBench, count } = rail;
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };

  const TONE = {
    gold: {
      border: `1px solid ${B.gold}`,
      color: B.goldHi,
      background: 'rgba(212,175,55,0.14)',
      ring: `0 0 0 1.5px ${B.goldHi}`,
      opacity: 1,
    },
    green: {
      border: '1px solid rgba(47,213,126,0.62)',
      color: B.profit,
      background: 'rgba(47,213,126,0.10)',
      ring: '0 0 0 1.5px rgba(47,213,126,0.85)',
      opacity: 1,
    },
    flat: {
      border: '1px solid rgba(148,163,184,0.14)',
      color: C.text,
      background: 'transparent',
      ring: 'none',
      opacity: Number.isFinite(evBench) ? 0.55 : 1,
    },
  };

  return (
    <div
      className="sf-shop-desk"
      onClick={stop}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={`${lineName ? `${lineName}. ` : ''}Line shop. ${count}.`}
      style={{
        marginTop: 12,
        paddingTop: 11,
        borderTop: '1px solid rgba(148,163,184,0.08)',
      }}
    >
      {lineName && (
        <div style={{
          display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
          gap: 10, marginBottom: 7,
        }}>
          <span style={{
            fontSize: 11, fontWeight: 800, letterSpacing: '-0.01em', color: C.text,
          }}>
            {lineName}
          </span>
          <span style={{ fontSize: 10.5, fontWeight: 500, color: C.textMuted }}>{count}</span>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {ranked.map((b) => {
          const tone = TONE[toneOf(b)];
          return (
            <span
              key={String(b.name)}
              title={`${b.name}${lineName ? ` ${lineName}` : ''} ${fmtOdds(b.odds)}${isBest(b) ? ' · best' : plusEv(b) ? (Number.isFinite(evBench) ? ' · beats sharp' : ' · plus EV') : ''}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '4px 8px 4px 4px', borderRadius: 999,
                border: tone.border, background: tone.background,
                fontSize: 12, fontWeight: 650, letterSpacing: '-0.02em',
                fontVariantNumeric: 'tabular-nums',
                color: tone.color, opacity: tone.opacity,
              }}
            >
              <span style={{
                width: 20, height: 20, borderRadius: 4, overflow: 'hidden',
                display: 'grid', placeItems: 'center', flexShrink: 0,
                boxShadow: tone.ring,
              }}>
                <BookLogo name={b.name} size={20} />
              </span>
              {fmtOdds(b.odds)}
            </span>
          );
        })}
        {!lineName && (
          <span style={{ marginLeft: 'auto', fontSize: 10.5, fontWeight: 500, color: C.textMuted }}>{count}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Three concepts, one skin:
 *   verdict   — Editorial. The sentences lead; evidence follows.
 *   evidence  — Terminal. The tape opens the card (Robinhood position order);
 *               the bet reads on top of the landscape.
 *   brokerage — Dossier. The money ledger (the moat) opens; tape closes.
 */
function CollapsedTicketFace({ live, order = 'verdict', gid, mySharps = null }) {
  const { f } = live;
  const [bookOn, setBookOn] = useState(false);
  const mine = portfolioWalletsOnCard(f, mySharps?.shorts);
  const hero = <CollapsedHero live={live} pickClass="live-pick" />;
  const river = <LockedCollapsedRiver f={f} mine={mine} />;
  const tape = (
    // The tape bleeds through the card — part of the surface, not an
    // exhibit in a box. The ledger row carries the takeaway; no caption.
    <div style={{ margin: '2px -22px 0' }}>
      <CollapsedSpark f={f} gid={gid} bleed onTab={setBookOn} />
    </div>
  );
  const shop = <CollapsedShopStrip f={f} />;

  const perf = <TicketPerforation edgeAura={live.edgeAura} />;
  const clock = useLockClock(live.v2 ? f.commenceMs : null);

  // New face: the bet, then the lock on the tear line, then the evidence.
  if (live.v2) {
    const face = { ...live, clock };
    const showLock = !!clock && !live.tracked && !live.graded;
    return (
      <CollapsedCardFrame live={face} extraClass="live-ticket live-face-v2">
        <CollapsedHeader live={face} />
        <CollapsedHero live={face} pickClass="live-pick" />
        {showLock ? <LockTear clock={clock} /> : perf}
        <FaceBody
          f={f}
          mine={mine}
          tracked={live.tracked}
          bestOdds={resolveHeroShop({ bestOdds: f.bestOdds, bestBook: f.bestBook, books: f.books, fallbackOdds: live.heroPx }).odds}
          shop={buildShopRail(f)}
          shopFallback={<LiveNumberStrip shop={f?.liveShop} />}
          chart={tape}
        />
      </CollapsedCardFrame>
    );
  }

  return (
    <CollapsedCardFrame live={live} extraClass={`live-ticket live-order-${order}`}>
      <CollapsedHeader live={live} />
      {order === 'verdict' && (
        <>{hero}{river}{perf}{tape}</>
      )}
      {order === 'evidence' && (
        <>
          <div style={{ margin: '-6px -22px 0' }}>
            <CollapsedSpark f={f} gid={gid} bleed />
          </div>
          <div style={{ marginTop: 18 }}>{hero}</div>
          {river}
          {perf}
        </>
      )}
      {order === 'brokerage' && (
        <>
          {hero}
          {/* Keep the tape mounted. Hiding the river on Book leaves the
              ladder the room, without remounting the switch. */}
          <div style={bookOn ? { display: 'none' } : undefined}>
            {river}
          </div>
          {perf}{tape}{shop}
        </>
      )}
    </CollapsedCardFrame>
  );
}

export function LockedPositionCardView({ f: raw, defaultExpanded = false, mySharps = null }) {
  // College teams are named by school. Showing only; the data is not changed.
  // Every other sport gets the very same object back.
  const f = useMemo(() => collegeFace(raw), [raw]);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const tracked = !(f.units > 0);
  const graded = !!(f.graded || f.outcome === 'WIN' || f.outcome === 'LOSS' || f.outcome === 'PUSH');
  const isWin = f.outcome === 'WIN';
  const isPush = f.outcome === 'PUSH';
  const resultColor = !graded ? null : isPush ? C.textSec : isWin ? B.profit : B.loss;
  const resultPnl = graded
    ? (Number.isFinite(f.profit) ? f.profit : (isWin ? f.toWin : isPush ? 0 : -(f.units || 0)))
    : null;
  // Tracked (0u) cards keep the gold frame; the pill reads NO PLAY so they
  // are not mistaken for locks. Graded tickets tint the accent to the result.
  const accent = graded && resultColor ? resultColor : B.gold;
  // Gold aura: staked live tickets with a 14-day T5 lead and nobody
  // T5 on the other side. EDGE and the HARD+ stack do not drive this tag.
  const edgeAura = !tracked && !graded && !!f.gold;
  const cardBorder = tracked
    ? 'rgba(139,150,171,0.22)'
    : graded
      ? `${resultColor}55`
      : edgeAura
        ? EDGE_AURA_BORDER
        : 'rgba(212,175,55,0.28)';
  const muteArgs = {
    mutedBy: f.mutedBy,
    tapeAction: f.tapeAction,
    unitsPreTape: f.unitsPreTape,
    unitsPreFlinchFailOpen: f.unitsPreFlinchFailOpen,
    unitsPreMaxSrSub4: f.unitsPreMaxSrSub4,
    unitsPreNoConfirmed: f.unitsPreNoConfirmed,
    unitsPreSteamTail: f.unitsPreSteamTail,
    unitsPreFavJuice: f.unitsPreFavJuice,
    unitsPreStFat: f.unitsPreStFat,
    unitsPreMarketSkill: f.unitsPreMarketSkill,
    unitsPreHardAg: f.unitsPreHardAg,
    unitsPreHardStFor: f.unitsPreHardStFor,
    steamTailReason: f.steamTailReason || f.v8_steamTailReason || null,
    pressReason: f.pressReason || f.v8_pressReason || null,
    pressEdgeNetReason: f.pressEdgeNetReason || f.v8_pressEdgeNetReason || null,
    unitsPrePressEdgeNet: f.unitsPrePressEdgeNet,
    stakePath: f.stakePath,
  };
  const muteTip = trackedMuteLabel(muteArgs);
  const playReason = noPlayReason(muteArgs);
  const ticketFrozen = Number.isFinite(f.commenceMs)
    && Date.now() >= (f.commenceMs - LOCK_LEAD_MS);
  const heroPx = Number.isFinite(f.heroOdds)
    ? f.heroOdds
    : (f.ticketOffMain ? null : (f.lockOdds ?? f.odds));
  const shopPx = resolveHeroShop({
    bestOdds: f.bestOdds,
    bestBook: f.bestBook,
    books: f.books,
    fallbackOdds: heroPx,
  }).odds;
  const cardToWin = lockedCardToWin({
    sport: f.sport,
    units: f.units,
    toWin: f.toWin,
    paintedOdds: shopPx,
  });

  if (!expanded) {
    const stakeLabel = tracked
      ? playReason
      : `${Number(f.units).toFixed(1)}u`;
    const payoutLabel = tracked
      ? null
      : graded
        ? `${resultPnl >= 0 ? '+' : ''}${Number(resultPnl).toFixed(2)}u`
        : `+${Number(cardToWin).toFixed(2)}u`;
    const payoutColor = graded ? resultColor : B.profit;
    const liveFace = {
      f, tracked, graded, heroPx, stakeLabel, payoutLabel, payoutColor,
      accent, edgeAura, cardBorder, muteTip, ticketFrozen, setExpanded,
      v2: cardFaceV2(),
    };

    // Shipped collapsed face. Limit keeps qualified money above the tape.
    // Book hides those bars so the ladder can use the room.
    return (
      <CollapsedTicketFace
        live={liveFace}
        order="brokerage"
        gid={`ols-c-${f.id || 'x'}`}
        mySharps={mySharps}
      />
    );
  }

  // Expanded = V27 clarity story (map → lead wallet → other side → price).
  // Collapsed chrome above is unchanged.
  const statusSlot = tracked ? (
    <span title={muteTip} style={NO_PLAY_PILL}>
      NO PLAY
    </span>
  ) : graded ? (
    <GradedResultPill
      outcome={f.outcome}
      profit={f.profit}
      units={f.units}
      toWin={f.toWin}
      compact
    />
  ) : (
    <LockFreezeStatus commenceMs={f.commenceMs} compact />
  );

  return (
    <LockedClarityExpanded
      f={f}
      mySharps={mySharps}
      onCollapse={() => setExpanded(false)}
      tracked={tracked}
      noPlayReason={playReason}
      statusSlot={statusSlot}
      ticketFrozen={ticketFrozen}
      accent={accent}
      edgeAura={edgeAura}
    />
  );
}
