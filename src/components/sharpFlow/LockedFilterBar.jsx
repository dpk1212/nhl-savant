/**
 * Locked filter bar. One sticky surface: stats, status, chips, and the sheet.
 * Gold is only the active state. Numbers stay tabular so the line does not jitter.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal } from 'lucide-react';
import {
  defaultLockedFilter,
  describeLockedSlate,
  lockedSegmentStatus,
  normalizeLockedFilter,
} from '../../lib/lockedFilter.js';

const GOLD = '#D4AF37';
const INK = '#F4F7FB';
const SEC = '#9AA6BD';
const NUM = { fontVariantNumeric: 'tabular-nums', fontFeatureSettings: '"tnum" 1' };

const SPORT_INK = {
  NHL: '#D4AF37',
  MLB: '#E31837',
  NBA: '#FF8C00',
  WNBA: '#F472B6',
  CBB: '#FF6B35',
  CFB: '#BF5700',
  NFL: '#4CAF50',
  SOC: '#2ECC71',
  UFC: '#C0392B',
  ATP: '#C8F542',
  CS2: '#FF6B1A',
  LOL: '#C8AA6E',
};

const SHEET_STATUS = [
  { id: 'pending', label: 'Pending' },
  { id: 'live', label: 'Live' },
  { id: 'settled', label: 'Settled' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
  { id: 'all', label: 'All' },
];

const SHEET_MARKET = [
  { id: 'all', label: 'All' },
  { id: 'ml', label: 'ML' },
  { id: 'spread', label: 'Spread' },
  { id: 'total', label: 'Total' },
];

const SHEET_ORDER = [
  { id: 'units', label: 'Units' },
  { id: 'time', label: 'Game time' },
  { id: 'winpct', label: 'Win %' },
  { id: 'profit', label: 'Profit' },
];

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 980px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 980px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function useStuck(ref) {
  const [stuck, setStuck] = useState(false);
  const [navH, setNavH] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const nav = document.querySelector('nav');
      const h = nav?.offsetHeight || 0;
      setNavH(h);
      const top = el.getBoundingClientRect().top;
      setStuck(top <= h + 1);
    };
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [ref]);
  return { stuck, navH };
}

/** hideSort: the plays list owns the order chips, so the rail keeps the sports only. */
export default function LockedFilterBar({ picksByDay, filter, view, onChange, flush = false, hideSort = false }) {
  const wide = useWide();
  const barRef = useRef(null);
  const mobileBtnRef = useRef(null);
  const wideBtnRef = useRef(null);
  const btnRef = wide ? wideBtnRef : mobileBtnRef;
  const { stuck, navH } = useStuck(barRef);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const f = normalizeLockedFilter(filter);
  const segment = lockedSegmentStatus(f.status);

  const openSheet = () => {
    setDraft(normalizeLockedFilter(f));
    setOpen(true);
  };
  const closeSheet = () => setOpen(false);
  const commit = (partial) => {
    setOpen(false);
    onChange(normalizeLockedFilter({ ...f, ...partial }));
  };
  const [hosts, setHosts] = useState({ seg: null, chip: null });
  useLayoutEffect(() => {
    if (!flush) return undefined;
    setHosts({
      seg: document.getElementById('sf-lock-seg-slot'),
      chip: document.getElementById('sf-lock-chip-slot'),
    });
    return undefined;
  }, [flush]);

  const sheet = open && draft && (
    <FilterSheet
      wide={wide && !flush}
      anchorRef={btnRef}
      picksByDay={picksByDay}
      draft={draft}
      onDraft={setDraft}
      onClose={closeSheet}
      onShow={() => {
        onChange(normalizeLockedFilter(draft));
        setOpen(false);
      }}
    />
  );

  if (flush) {
    const seg = (
      <div className="sf-lock-segrow">
        <StatusSegment
          value={segment}
          counts={view.statusCounts}
          fadeCounts
          onChange={(status) => commit({ status })}
        />
        <SortButton btnRef={mobileBtnRef} count={view.badge} open={open} onClick={openSheet} />
      </div>
    );
    const chips = (
      <div className="sf-lock-chips">
        <ChipRail
          filter={f}
          view={view}
          hideSort={hideSort}
          gold="#e9c25a"
          onSort={(sort) => commit({ sort })}
          onSport={(id) => commit({ sport: f.sport === id ? 'all' : id })}
        />
      </div>
    );
    if (!hosts.seg || !hosts.chip) return sheet || null;
    return (
      <>
        {createPortal(seg, hosts.seg)}
        {createPortal(chips, hosts.chip)}
        {sheet}
      </>
    );
  }

  return (
    <div
      ref={barRef}
      className="sf-locked-sticky"
      data-stuck={stuck ? '1' : '0'}
      data-wide={wide ? '1' : '0'}
      data-testid="locked-filter-bar"
      style={{ top: navH }}
    >
      <div className="sf-locked-mobile" data-testid="locked-filter-mobile">
        <div className="sf-locked-stats">
          <div className="sf-locked-stats-inner">
            <DayLine text={view.dayLine.text} testid="locked-stats" />
          </div>
        </div>
        <div className="sf-locked-main">
          <div className="sf-locked-faces">
            <div className="sf-locked-face sf-locked-face-rest">
              <StatusSegment
                value={segment}
                counts={view.statusCounts}
                onChange={(status) => commit({ status })}
              />
            </div>
            <div className="sf-locked-face sf-locked-face-mini">
              <MiniTitle dayLine={view.dayLine} />
              <button type="button" className={view.badge > 0 ? 'sf-locked-pill is-on' : 'sf-locked-pill'} onClick={openSheet} style={NUM} data-testid="locked-pill">
                {view.pill}
              </button>
            </div>
          </div>
          <SortButton
            btnRef={mobileBtnRef}
            count={view.badge}
            open={open}
            onClick={openSheet}
          />
        </div>
        <ChipRail
          filter={f}
          view={view}
          hideSort={hideSort}
          onSort={(sort) => commit({ sort })}
          onSport={(id) => commit({ sport: f.sport === id ? 'all' : id })}
        />
      </div>

      <div className="sf-locked-wide" data-testid="locked-filter-wide">
        <div className="sf-locked-ident">
          <span className="sf-locked-name">Locked</span>
          <DayLine text={view.dayLine.mini} compact />
        </div>
        <StatusSegment
          value={segment}
          counts={view.statusCounts}
          onChange={(status) => commit({ status })}
        />
        <ChipRail
          filter={f}
          view={view}
          hideSort={hideSort}
          onSort={(sort) => commit({ sort })}
          onSport={(id) => commit({ sport: f.sport === id ? 'all' : id })}
        />
        <SortButton btnRef={wideBtnRef} count={view.badge} open={open} onClick={openSheet} />
      </div>
      {sheet}
    </div>
  );
}

function MiniTitle({ dayLine }) {
  return (
    <div className="sf-locked-mini">
      <span className="sf-locked-name">Locked</span>
      <DayLine text={dayLine.mini} compact />
    </div>
  );
}

function DayLine({ text, testid, compact }) {
  const bits = String(text || '').split(' · ');
  return (
    <div className={compact ? 'sf-locked-stats-line is-compact' : 'sf-locked-stats-line'} data-testid={testid} style={NUM}>
      {bits.map((bit, i) => (
        <span key={`${bit}-${i}`} className="sf-locked-bit">
          {i > 0 ? <span className="sf-locked-sep">·</span> : null}
          <StatBit bit={bit} />
        </span>
      ))}
    </div>
  );
}

function StatBit({ bit }) {
  const m = String(bit).match(/^([+\-−]?[\d–-]+(?:\.\d+)?u?)(?:\s+(.+))?$/);
  if (!m) return bit;
  const down = /^[−-]/.test(m[1]);
  const money = /u$/.test(m[1]) && !/risk/.test(m[2] || '');
  const tone = money ? (down ? 'is-down' : 'is-money') : '';
  return (
    <>
      <span className={tone ? `sf-locked-num ${tone}` : 'sf-locked-num'}>{m[1]}</span>
      {m[2] ? <span className="sf-locked-word">{m[2]}</span> : null}
    </>
  );
}

function StatusSegment({ value, counts, onChange, fadeCounts = false }) {
  const rootRef = useRef(null);
  const [ink, setInk] = useState(null);
  const opts = [
    { id: 'pending', label: 'Pending', n: counts.pending },
    { id: 'live', label: 'Live', n: counts.live },
    { id: 'settled', label: 'Settled', n: counts.settled },
  ];
  useLayoutEffect(() => {
    if (!fadeCounts) return undefined;
    const root = rootRef.current;
    const btn = root?.querySelector('.sf-locked-seg-btn.is-on');
    if (!root || !btn) return undefined;
    const rr = root.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    setInk({ x: br.left - rr.left, y: br.top - rr.top, w: br.width, h: br.height });
    return undefined;
  }, [value, fadeCounts, counts.pending, counts.live, counts.settled]);
  return (
    <div ref={rootRef} className="sf-locked-seg" role="tablist" aria-label="Status" data-testid="locked-status">
      {fadeCounts && ink ? (
        <span
          className="sf-lock-seg-ink"
          style={{ width: ink.w, height: ink.h, transform: `translate(${ink.x}px, ${ink.y}px)` }}
        />
      ) : null}
      {opts.map((opt) => {
        const on = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? 'sf-locked-seg-btn is-on' : 'sf-locked-seg-btn'}
            onClick={() => onChange(opt.id)}
            style={NUM}
          >
            <span>{opt.label}</span>
            <span key={fadeCounts ? opt.n : opt.id} className={fadeCounts ? 'sf-locked-seg-n sf-count-fade' : 'sf-locked-seg-n'}>{opt.n}</span>
          </button>
        );
      })}
    </div>
  );
}

function SortButton({ btnRef, count, open, onClick }) {
  return (
    <button
      ref={btnRef}
      type="button"
      className={open ? 'sf-locked-sort is-on' : 'sf-locked-sort'}
      aria-label={count > 0 ? `Filters, ${count} on` : 'Filters'}
      aria-expanded={open}
      data-testid="locked-filter-button"
      onClick={onClick}
    >
      <SlidersHorizontal size={16} strokeWidth={1.75} />
      {count > 0 && (
        <span className="sf-locked-badge" style={NUM}>{count}</span>
      )}
    </button>
  );
}

function ChipRail({ filter, view, onSort, onSport, gold = GOLD, hideSort = false }) {
  const scroller = useRef(null);
  const [fade, setFade] = useState(false);
  const sports = view.sports.filter((s) => s.count > 0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const check = () => {
      setFade(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      el.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [sports.length, filter.sport, filter.sort]);

  return (
    <div className="sf-locked-rail-wrap">
      <div ref={scroller} className="sf-locked-rail" data-testid="locked-chip-rail">
        {hideSort ? null : (
          <>
            <Chip on={filter.sort === 'units'} onClick={() => onSort('units')} testid="chip-units">
              <span>Units</span>
            </Chip>
            <Chip on={filter.sort === 'time'} onClick={() => onSort('time')} testid="chip-time">
              <span>Game time</span>
            </Chip>
            <span className="sf-locked-rail-rule" aria-hidden="true" />
          </>
        )}
        {sports.map((s) => (
          <Chip
            key={s.id}
            on={filter.sport === s.id}
            onClick={() => onSport(s.id)}
            testid={`chip-${s.id}`}
          >
            <span style={{ color: filter.sport === s.id ? gold : (SPORT_INK[s.id] || SEC) }}>{s.id}</span>
            <span className="sf-locked-chip-n" style={NUM}>{s.count}</span>
          </Chip>
        ))}
      </div>
      {fade && <div className="sf-locked-rail-fade" aria-hidden="true" />}
    </div>
  );
}

function Chip({ on, onClick, children, dim, testid }) {
  return (
    <button
      type="button"
      className={on ? 'sf-locked-chip is-on' : 'sf-locked-chip'}
      aria-pressed={on}
      data-testid={testid}
      onClick={onClick}
      style={{ opacity: dim && !on ? 0.4 : 1 }}
    >
      {children}
    </button>
  );
}

function FilterSheet({ wide, anchorRef, picksByDay, draft, onDraft, onClose, onShow }) {
  const draftView = useMemo(
    () => describeLockedSlate(picksByDay?.[draft.day] || [], draft),
    [picksByDay, draft],
  );
  const [box, setBox] = useState(null);

  useEffect(() => {
    if (!wide) return undefined;
    const place = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom;
      setBox({
        top: below < 280 && r.top > below ? null : r.bottom + 8,
        bottom: below < 280 && r.top > below ? window.innerHeight - r.top + 8 : null,
        right: Math.max(12, window.innerWidth - r.right),
      });
    };
    place();
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [wide, anchorRef]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (wide) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [wide]);

  const set = (partial) => onDraft(normalizeLockedFilter({ ...draft, ...partial }));
  const n = draftView.feed.length;
  const showLabel = `Show ${n} ${n === 1 ? 'play' : 'plays'}`;

  const body = (
    <div
      className="sf-locked-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Filter locked plays"
      data-testid="locked-sheet"
      style={wide && box ? {
        top: box.top ?? 'auto',
        bottom: box.bottom ?? 'auto',
        right: box.right,
      } : undefined}
    >
      <div className="sf-locked-sheet-scroll">
        {!wide && <div className="sf-locked-grab" aria-hidden="true" />}
        <div className="sf-locked-sheet-head">
          <span>Filter</span>
          <button type="button" className="sf-locked-x" onClick={onClose} aria-label="Close">Close</button>
        </div>

        <SheetLabel>Status</SheetLabel>
        <div className="sf-locked-choice">
          {SHEET_STATUS.map((opt) => (
            <Choice key={opt.id} on={draft.status === opt.id} onClick={() => set({ status: opt.id })}>
              {opt.label}
            </Choice>
          ))}
        </div>

        <SheetLabel>Sport</SheetLabel>
        <div className="sf-locked-sportgrid">
          <SportCell on={draft.sport === 'all'} label="All" count={draftView.allCount} onClick={() => set({ sport: 'all' })} />
          {draftView.sports.map((s) => (
            <SportCell
              key={s.id}
              on={draft.sport === s.id}
              label={s.id}
              count={s.count}
              ink={SPORT_INK[s.id]}
              dim={s.count === 0}
              onClick={() => set({ sport: s.id })}
            />
          ))}
        </div>

        <SheetLabel>Market</SheetLabel>
        <div className="sf-locked-choice">
          {SHEET_MARKET.map((opt) => (
            <Choice key={opt.id} on={draft.market === opt.id} onClick={() => set({ market: opt.id })}>
              {opt.label}
            </Choice>
          ))}
        </div>

        <SheetLabel>Order by</SheetLabel>
        <div className="sf-locked-choice">
          {SHEET_ORDER.map((opt) => (
            <Choice key={opt.id} on={draft.sort === opt.id} onClick={() => set({ sort: opt.id })}>
              {opt.label}
            </Choice>
          ))}
        </div>
        <p className="sf-locked-note">
          {draft.sort === 'winpct'
            ? 'A play has no win rate of its own, so this stays on units.'
            : draft.sort === 'profit'
              ? 'Profit ranks graded plays. Open plays stay on units.'
              : 'Units is the size on the card.'}
        </p>

        <SheetLabel>Day</SheetLabel>
        <div className="sf-locked-choice">
          <Choice on={draft.day === 'today'} onClick={() => set({ day: 'today' })}>Today</Choice>
          <Choice on={draft.day === 'yesterday'} onClick={() => set({ day: 'yesterday' })}>Yesterday</Choice>
        </div>

        <Toggle
          on={draft.weak}
          label="Weakening only"
          detail={draftView.weakCount}
          onClick={() => set({ weak: !draft.weak })}
        />
        <Toggle
          on={draft.cancelled}
          label="Cancelled"
          detail={draftView.cancelledCount}
          onClick={() => set({ cancelled: !draft.cancelled })}
        />
      </div>
      <div className="sf-locked-sheet-foot">
        <button
          type="button"
          className="sf-locked-reset"
          onClick={() => onDraft(defaultLockedFilter())}
        >
          Reset
        </button>
        <button
          type="button"
          className="sf-locked-show"
          data-testid="locked-show"
          style={NUM}
          onClick={onShow}
        >
          {showLabel}
        </button>
      </div>
    </div>
  );

  return createPortal(
    <div className={wide ? 'sf-locked-pop' : 'sf-locked-modal'} data-testid="locked-sheet-root">
      <button type="button" className="sf-locked-backdrop" aria-label="Dismiss filters" onClick={onClose} />
      {body}
    </div>,
    document.body,
  );
}

function SheetLabel({ children }) {
  return <div className="sf-locked-label">{children}</div>;
}

function Choice({ on, onClick, children }) {
  return (
    <button type="button" className={on ? 'sf-locked-choice-btn is-on' : 'sf-locked-choice-btn'} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function SportCell({ on, label, count, ink, dim, onClick }) {
  return (
    <button
      type="button"
      className={on ? 'sf-locked-sport is-on' : 'sf-locked-sport'}
      aria-pressed={on}
      onClick={onClick}
      style={{ opacity: dim && !on ? 0.4 : 1 }}
    >
      <span style={{ color: on ? GOLD : (ink || INK) }}>{label}</span>
      <span className="sf-locked-chip-n" style={NUM}>{count}</span>
    </button>
  );
}

function Toggle({ on, label, detail, onClick }) {
  return (
    <button type="button" className="sf-locked-toggle" aria-pressed={on} onClick={onClick}>
      <span>{label}</span>
      <span className="sf-locked-toggle-end">
        <span className="sf-locked-chip-n" style={NUM}>{detail}</span>
        <span className={on ? 'sf-locked-switch is-on' : 'sf-locked-switch'} aria-hidden="true">
          <span />
        </span>
      </span>
    </button>
  );
}

