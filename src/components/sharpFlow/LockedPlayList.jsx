/**
 * The locked page as a list: strongest plays first, one compact row per play,
 * the full card one tap away. On a wide screen the card sits beside the list.
 * Shown to everyone unless a browser asked for the old card (lib/cardFace.js). Display only:
 * it orders and folds the feed it is given and never sizes or grades.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { planPlayList, resolveMode, fmtUnits } from '../../lib/playList.js';
import { Pips } from './cards/LockedPlayRow.jsx';
import { usePlayListStyles } from './cards/playListCss.js';
import MyFlowHint from '../myFlow/MyFlowHint.jsx';

const BY_SPORT_KEY = 'sf_plays_by_sport';
/** Narrowest list that still leaves the full card its 580. */
const WIDE_FROM = 940;

const MODES = [
  { id: 'strength', label: 'Strength' },
  { id: 'time', label: 'Lock time' },
  { id: 'sport', label: 'Sport' },
];

function readBySport() {
  try {
    return window.localStorage.getItem(BY_SPORT_KEY) === '1';
  } catch {
    return false;
  }
}

function useWidth(ref) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Where the card pane can stick: under the site nav and the filter bar. */
function useStickyTop(on) {
  const [top, setTop] = useState(12);
  useEffect(() => {
    if (!on) return undefined;
    const measure = () => {
      const nav = document.querySelector('nav');
      const bar = document.querySelector('[data-testid="locked-filter-bar"]');
      setTop((nav?.offsetHeight || 0) + (bar?.offsetHeight || 0) + 12);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [on]);
  return top;
}

/** The lock-time groups move with the clock. */
function useMinute(on) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export default function LockedPlayList({
  picks,
  day = 'today',
  sort = 'units',
  onSort = null,
  scale = null,
  showTitle = true,
  renderRow,
  renderCard,
}) {
  usePlayListStyles();
  const rootRef = useRef(null);
  const width = useWidth(rootRef);
  const wide = width >= WIDE_FROM;
  const top = useStickyTop(wide);
  const [bySport, setBySport] = useState(readBySport);
  const [openKey, setOpenKey] = useState(null);
  const [unfolded, setUnfolded] = useState(() => new Set());
  const mode = resolveMode(bySport, sort);
  const now = useMinute(mode === 'time');
  const plan = useMemo(
    () => planPlayList(picks, { mode, sort, now, scale }),
    [picks, mode, sort, now, scale],
  );

  const setMode = (id) => {
    const sportOn = id === 'sport';
    setBySport(sportOn);
    try {
      window.localStorage.setItem(BY_SPORT_KEY, sportOn ? '1' : '0');
    } catch { /* private mode */ }
    if (!onSort) return;
    if (id === 'time' && sort !== 'time') onSort('time');
    if (id === 'strength' && sort === 'time') onSort('units');
  };

  const byKey = useMemo(() => {
    const m = new Map();
    for (const p of picks || []) m.set(p.key, p);
    return m;
  }, [picks]);

  // Wide: a play is always selected, the strongest by default. Narrow: a tap
  // opens one card in place and a second tap closes it.
  const selected = openKey && byKey.has(openKey) ? openKey : (wide ? plan.first?.key || null : null);
  const onTap = useCallback((key) => {
    setOpenKey((cur) => (cur === key && !wide ? null : key));
  }, [wide]);
  const toggleFold = (id) => setUnfolded((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const row = (p) => {
    const open = selected === p.key;
    if (open && !wide) {
      return (
        <div key={p.key} className="sfp-open" data-play-open={p.key}>
          <button type="button" className="sfp-more" onClick={() => setOpenKey(null)}>
            Back to the list
            <ChevronUp size={14} strokeWidth={2.4} />
          </button>
          {renderCard(p)}
        </div>
      );
    }
    return renderRow(p, { open, onTap });
  };

  const trackedOpen = unfolded.has('tracked') || (plan.summary.plays === 0 && plan.tracked.length > 0);
  const chosen = wide && selected ? byKey.get(selected) : null;
  const bits = plan.summary;

  return (
    <div ref={rootRef} className="sfp" data-play-list={mode} style={{ '--sfp-top': `${top}px` }}>
      <div className="sfp-head">
        {showTitle ? <h2 className="sfp-title">{day === 'yesterday' ? 'Yesterday\u2019s plays' : 'Today\u2019s plays'}</h2> : null}
        <p className="sfp-sum" data-play-summary="">
          {bits.plays > 0 ? (
            <>
              <b>{bits.plays} {bits.plays === 1 ? 'play' : 'plays'}</b>
              {' \u00b7 '}<b>{fmtUnits(bits.units)}</b> staked
              {bits.tracked > 0 ? ` \u00b7 ${bits.tracked} more with no stake` : ''}
            </>
          ) : plan.summary.text}
        </p>
        {!wide && (bits.plays > 0 || bits.tracked > 0) ? <p className="sfp-hint">Tap a play for the full card.</p> : null}
        <div className="sfp-chips" role="tablist" aria-label="Group plays by">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              className={mode === m.id ? 'sfp-chip on' : 'sfp-chip'}
              data-play-mode={m.id}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        {plan.summary.plays > 0 ? <MyFlowHint /> : null}
      </div>

      <div className={wide ? 'sfp-cols wide' : 'sfp-cols'}>
        <div className="sfp-list">
          {plan.groups.map((g) => {
            const open = unfolded.has(g.id);
            return (
              <section key={g.id} data-play-group={g.id}>
                <div className="sfp-grp">
                  {g.level ? <Pips level={g.level} /> : null}
                  <span className="lab">{g.title}</span>
                  <span className="n">{g.note}</span>
                </div>
                {g.rows.map(row)}
                {g.folded.length > 0 && open ? g.folded.map(row) : null}
                {g.folded.length > 0 ? (
                  <button type="button" className="sfp-more" aria-expanded={open} onClick={() => toggleFold(g.id)}>
                    {open ? `Show fewer ${g.title.toLowerCase()} plays` : g.foldLabel}
                    {open ? <ChevronUp size={14} strokeWidth={2.4} /> : <ChevronDown size={14} strokeWidth={2.4} />}
                  </button>
                ) : null}
              </section>
            );
          })}
          {plan.tracked.length > 0 ? (
            <section data-play-group="tracked">
              <button
                type="button"
                className="sfp-more gap"
                aria-expanded={trackedOpen}
                onClick={() => toggleFold('tracked')}
              >
                {plan.trackedLabel}
                {trackedOpen ? <ChevronUp size={14} strokeWidth={2.4} /> : <ChevronDown size={14} strokeWidth={2.4} />}
              </button>
              {trackedOpen ? plan.tracked.map(row) : null}
            </section>
          ) : null}
        </div>
        {wide ? (
          <aside className="sfp-pane" data-play-pane={selected || ''}>
            <div className="sfp-grp">
              <span className="lab">The full card</span>
              <span className="n">Tap the card for every detail</span>
            </div>
            {chosen ? <div key={selected}>{renderCard(chosen)}</div> : null}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
