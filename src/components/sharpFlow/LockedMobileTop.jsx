import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Activity, BarChart3, Lock, TrendingUp, Zap } from 'lucide-react';
import { clearLockChrome, setLockChrome } from '../../lib/lockTopChrome.js';
import { useLockIdleChrome } from '../../lib/lockIdleChrome.js';
import { myFlowOn } from '../../lib/myFlowPreview.js';
import { useMyFlow } from '../myFlow/myFlowCtx.js';

const NUM = { fontVariantNumeric: 'tabular-nums', fontFeatureSettings: '"tnum" 1' };

const VIEWS = [
  { id: 'signals', label: 'Signals', icon: BarChart3 },
  { id: 'flow', label: 'Action', icon: Activity },
  { id: 'whaleSignals', label: 'Intel', icon: Zap },
  { id: 'sharpVault', label: 'Vault', icon: Lock },
];
/** Fifth tab while the My Flow preview is on (lib/myFlowPreview.js). */
const MY_FLOW_VIEW = { id: 'myFlow', label: 'My Flow', icon: TrendingUp };

function moneyTone(text) {
  const raw = String(text || '');
  const down = /^[−-]/.test(raw);
  return down ? 'is-down' : 'is-up';
}

function Sparkline({ points }) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const w = 96;
  const h = 30;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * w;
    const y = h - 1 - ((v - min) / span) * (h - 4);
    return [x, y];
  });
  const line = coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const fill = `${line} L${w} ${h} L0 ${h} Z`;
  return (
    <svg className="sf-lock-spark" width="96" height="30" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <linearGradient id="sfLockSparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4fc27a" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#4fc27a" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={fill} fill="url(#sfLockSparkFill)" />
      <path d={line} fill="none" stroke="#4fc27a" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function HeroStats({ text }) {
  const bits = String(text || '').split(' · ').filter(Boolean);
  return (
    <div className="sf-lock-stats" data-testid="lock-hero-stats" style={NUM}>
      {bits.map((bit, i) => {
        const last = i === bits.length - 1;
        const money = /u/.test(bit) && !/risk/i.test(bit);
        return (
          <span key={`${bit}-${i}`} className="sf-lock-stat">
            {i > 0 ? <span className="sf-lock-dot">·</span> : null}
            <span className={last && money ? `sf-lock-stat-last ${moneyTone(bit)}` : undefined}>{bit}</span>
          </span>
        );
      })}
    </div>
  );
}

function ModelLine({ model, onOpen }) {
  const profit = Number.isFinite(model?.profit) ? model.profit : null;
  const pnl = profit == null ? '' : `${profit > 0 ? '+' : profit < 0 ? '−' : ''}${Math.abs(profit).toFixed(2)}u`;
  const record = model?.record && Number.isFinite(model?.winPct)
    ? `${model.record} · ${model.winPct.toFixed(1)}%`
    : '';
  const liveN = model?.liveN || 0;
  const climate = `${liveN} live · ${model?.sharps || '0'} sharps · ${model?.sharpMoney || '$0'} sharp $ today`;
  const dots = Array.isArray(model?.dots) ? model.dots.slice(0, 8) : [];
  return (
    <button type="button" className="sf-lock-model" onClick={onOpen} data-testid="lock-model">
      <div className="sf-lock-model-top">
        <span className="sf-lock-model-brand">
          <span className={profit == null ? 'sf-lock-pulse is-quiet' : 'sf-lock-pulse'} aria-hidden="true" />
          AGS-U V12
        </span>
        {record ? <span className="sf-lock-model-rec" style={NUM}>{record}</span> : null}
      </div>
      <div className="sf-lock-model-mid">
        {pnl ? <span className={`sf-lock-pnl ${moneyTone(pnl)}`} style={NUM}>{pnl}</span> : <span />}
        <Sparkline points={model?.series} />
      </div>
      <div className="sf-lock-climate">
        {dots.length > 0 && (
          <span className="sf-lock-dots" aria-hidden="true">
            {dots.map((d) => (
              <span key={d.sport} style={{ background: d.hue }} />
            ))}
          </span>
        )}
        <span className="sf-lock-climate-text">
          <span className={liveN > 0 ? 'is-live' : undefined}>{liveN} live</span>
          {` · ${model?.sharps || '0'} sharps · ${model?.sharpMoney || '$0'} sharp $ today`}
        </span>
      </div>
      <span className="sf-sr">{climate}</span>
    </button>
  );
}

export function SectionTabs({ tabs, value, onChange, page = false }) {
  const row = useRef(null);
  const [ink, setInk] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const root = row.current;
    const btn = root?.querySelector('[aria-selected="true"] .sf-lock-tab-label');
    if (!root || !btn) return undefined;
    const rr = root.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    setInk({ x: br.left - rr.left + root.scrollLeft, w: br.width });
    return undefined;
  }, [value, tabs]);
  return (
    <div className={page ? 'sf-lock-sections is-page' : 'sf-lock-sections'} ref={row} role="tablist" aria-label="Intel" data-testid="lock-section-tabs">
      {tabs.map((tab) => {
        const on = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? 'sf-lock-section is-on' : 'sf-lock-section'}
            onClick={() => onChange(tab.id)}
          >
            <span className="sf-lock-tab-label">
              {tab.label}
              {tab.count > 0 ? <span className="sf-lock-tab-n" style={NUM} key={tab.count}>{tab.count}</span> : null}
            </span>
          </button>
        );
      })}
      <span className="sf-lock-ink" style={{ width: ink.w, transform: `translateX(${ink.x}px)` }} />
    </div>
  );
}

const unitsBadge = (u) => {
  const n = Math.round((Number(u) || 0) * 10) / 10;
  return `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${Math.abs(n)}u`;
};

/**
 * The phone menu: a floating dock. Intel is the raised gold orb; My Flow
 * carries the member's week and rank. A highlight slides to the open tab.
 */
export function BottomTabs({ value, onChange }) {
  const flow = useMyFlow();
  const dock = useRef(null);
  const [ink, setInk] = useState(null);
  // My Flow is members only: the context is null for everyone else.
  const tabs = myFlowOn() && flow ? [...VIEWS, MY_FLOW_VIEW] : VIEWS;
  const me = flow?.standing?.me || null;
  const week = me && me.n ? unitsBadge(me.u) : null;
  const rank = flow?.standing?.rank || null;
  const fresh = (flow?.newCount || 0) > 0 || (flow?.inboxUnread || 0) > 0;

  useLayoutEffect(() => {
    const root = dock.current;
    const btn = root?.querySelector('[aria-current="page"]');
    if (!root || !btn || btn.dataset.hero === 'intel') { setInk(null); return; }
    const rr = root.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    setInk({ x: br.left - rr.left, w: br.width });
  }, [value, tabs.length]);

  const go = (id) => {
    if (id !== value) { try { navigator.vibrate?.(8); } catch { /* not supported */ } }
    onChange(id);
  };

  return (
    <nav className="sf-lock-tabbar" aria-label="Sharp Flow" data-testid="lock-bottom-tabs">
      <div className="sf-dock" ref={dock}>
        {ink ? <span className="sf-dock-ink" style={{ width: ink.w, transform: `translateX(${ink.x}px)` }} aria-hidden="true" /> : null}
        {tabs.map((tab) => {
          const on = tab.id === value;
          const Icon = tab.icon;
          if (tab.id === 'whaleSignals') {
            return (
              <button key={tab.id} type="button" data-hero="intel" className={`sf-dock-tab sf-dock-intel${on ? ' is-on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => go(tab.id)}>
                <span className="orb" aria-hidden="true">
                  <span className="ring" />
                  <Icon size={22} strokeWidth={2.2} />
                </span>
                <span className="lab">{tab.label}</span>
              </button>
            );
          }
          if (tab.id === 'myFlow') {
            return (
              <button
                key={tab.id} type="button" className={`sf-dock-tab sf-dock-flow${on ? ' is-on' : ''}`}
                aria-current={on ? 'page' : undefined} onClick={() => go(tab.id)}
                aria-label={`My Flow${week ? `, ${week} this week` : ''}${rank ? `, rank ${rank}` : ''}${fresh ? ', new' : ''}`}
              >
                <span className="ico" aria-hidden="true">
                  <Icon size={19} strokeWidth={2} />
                  {week ? <span className={`wk ${me.u >= 0 ? 'up' : 'down'}`}>{week}</span> : null}
                  {fresh ? <i className="sf-dock-dot" /> : null}
                </span>
                <span className="lab">{rank ? <><b>#{rank}</b> My Flow</> : 'My Flow'}</span>
              </button>
            );
          }
          return (
            <button key={tab.id} type="button" className={`sf-dock-tab${on ? ' is-on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => go(tab.id)}>
              <span className="ico" aria-hidden="true"><Icon size={19} strokeWidth={1.9} /></span>
              <span className="lab">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function holdShellChrome(enabled) {
  if (!enabled) return undefined;
  document.documentElement.style.setProperty('--sf-lock-p', '0');
  setLockChrome({ mode: 'shell', pnl: '', rec: '' });
  return () => clearLockChrome();
}

/** Header + bottom tabs for every phone Sharp Flow page except Locked, which owns its own chrome. */
export function SharpFlowMobileNav({ viewMode, onViewMode, enabled }) {
  // Layout wins the first paint. The effect wins after Locked unmounts and clears chrome.
  useLayoutEffect(() => holdShellChrome(enabled), [enabled]);
  useEffect(() => holdShellChrome(enabled), [enabled]);
  // The header and the menu step aside a few seconds after scrolling stops.
  useLockIdleChrome(enabled);
  if (!enabled) return null;
  return <BottomTabs value={viewMode} onChange={onViewMode} />;
}

export default function LockedMobileTop({
  guest = false,
  dateLabel = '',
  statsText = '',
  dayMini = '',
  model = null,
  sections = [],
  section = 'locked',
  onSection,
  viewMode = 'whaleSignals',
  onViewMode,
  onOpenModel,
  filters = null,
  children,
}) {
  const profit = Number.isFinite(model?.profit) ? model.profit : null;
  const pnl = profit == null ? '' : `${profit > 0 ? '+' : profit < 0 ? '−' : ''}${Math.abs(profit).toFixed(2)}u`;

  useLayoutEffect(() => {
    const y = window.scrollY || 0;
    setLockChrome({
      pnl,
      rec: dayMini,
      mode: guest ? 'guest' : (y > 64 ? 'collapsed' : 'rest'),
    });
  }, [guest, pnl, dayMini]);

  useEffect(() => {
    if (guest) {
      document.documentElement.style.setProperty('--sf-lock-p', '0');
      setLockChrome({ mode: 'guest' });
      // The paywall is a long page: the top bar goes solid once it scrolls,
      // so the page does not show through it.
      const root = document.documentElement;
      const mark = () => {
        if ((window.scrollY || 0) > 8) root.dataset.lockscrolled = '1';
        else delete root.dataset.lockscrolled;
      };
      mark();
      window.addEventListener('scroll', mark, { passive: true });
      return () => {
        window.removeEventListener('scroll', mark);
        delete root.dataset.lockscrolled;
        clearLockChrome();
      };
    }
    // Fade the nav title with scroll. Do not shrink layout height from
    // scrollY — that feedback loop jumps the page on the first drag.
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const apply = () => {
      if (document.documentElement.dataset.locksheet) return;
      const y = window.scrollY || 0;
      const p = reduce ? (y > 64 ? 1 : 0) : Math.max(0, Math.min(1, y / 64));
      document.documentElement.style.setProperty('--sf-lock-p', p.toFixed(3));
      setLockChrome({ mode: p >= 1 ? 'collapsed' : 'rest' });
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      clearLockChrome();
    };
  }, [guest]);

  // The top bar, the strip under it, and the menu step aside a few seconds
  // after scrolling stops. A free visitor's page keeps its bars.
  useLockIdleChrome(!guest);

  return (
    <div className={guest ? 'sf-locktop is-guest' : 'sf-locktop'} data-testid="locked-mobile-top">
      <div className="sf-lock-atmos" aria-hidden="true">
        <div className="sf-lock-glow" />
        <div className="sf-lock-noise" />
      </div>
      <div className="sf-lock-collapse">
        {!guest && (
          <header className="sf-lock-hero">
            <div className="sf-lock-date">{dateLabel}</div>
            <h1 className="sf-lock-title" data-testid="lock-hero-title">Locked Picks</h1>
            <HeroStats text={statsText} />
          </header>
        )}
        {!guest && <ModelLine model={model} onOpen={onOpenModel} />}
        {!guest && (
          <SectionTabs tabs={sections} value={section} onChange={onSection} />
        )}
      </div>
      {!guest && (
        <div className="sf-lock-sticky">
          <div id="sf-lock-seg-slot" />
        </div>
      )}
      {!guest && <div id="sf-lock-chip-slot" />}
      {filters}
      <div className={guest ? 'sf-lock-body is-guest' : 'sf-lock-body'}>{children}</div>
      {!guest && <BottomTabs value={viewMode} onChange={onViewMode} />}
    </div>
  );
}

