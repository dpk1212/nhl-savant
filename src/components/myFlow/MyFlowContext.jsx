/**
 * My Flow state for the whole Sharp Flow page: the member's positions, the
 * Tail / Fade sheet and the undo toast. Rendered only when the preview
 * switch is on (lib/myFlowPreview.js); otherwise the context is null and
 * every Tail / Fade control renders nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { buildPosition, canFade, clampUnits, payout, splitPlayKey, UNIT_MAX, UNIT_MIN, UNIT_STEP } from '../../lib/myFlow.js';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { useMyFlowStyles } from './myFlowCss.js';
import { MyFlowCtx as Ctx, fmtOdds, fmtU } from './myFlowCtx.js';


/** The raw side doc behind a play, for the team name the record file uses. */
function playFor(face, lockedPicks) {
  const { docId, sideKey } = splitPlayKey(face.id);
  const sd = lockedPicks?.[docId]?.sides?.[sideKey] || null;
  const team = sd ? (sd.peak?.team || sd.lock?.team || sd.team || null) : (face.team || null);
  return { key: face.id, team, sport: face.sport, away: face.away, home: face.home, commenceMs: face.commenceMs };
}

/**
 * store: { load() → { handle, positions[] }, save(handle, pos), remove(id) }
 * The page passes a Firestore store; the preview page passes one in memory.
 */
export function MyFlowProvider({ enabled, store, lockedPicks = null, pnlPicks = null, children }) {
  const [handle, setHandle] = useState(null);
  const [byId, setById] = useState({});
  const [prefs, setPrefsState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    if (!enabled || !store) return undefined;
    let live = true;
    store.load().then((d) => {
      if (!live) return;
      setHandle(d.handle);
      setPrefsState(d.prefs || null);
      setById(Object.fromEntries((d.positions || []).map((p) => [p.id, p])));
      setLoaded(true);
    }).catch(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [enabled, store]);

  const showToast = useCallback((text, undo) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 10000);
  }, []);

  const put = useCallback(async (pos, prev) => {
    setById((m) => ({ ...m, [pos.id]: pos }));
    try { await store.save(handle, pos); } catch {
      setById((m) => { const n = { ...m }; if (prev) n[pos.id] = prev; else delete n[pos.id]; return n; });
      showToast('Could not save. Try again.');
      return false;
    }
    return true;
  }, [store, handle, showToast]);

  const drop = useCallback(async (id, prev) => {
    setById((m) => { const n = { ...m }; delete n[id]; return n; });
    try { await store.remove(id); } catch {
      if (prev) setById((m) => ({ ...m, [id]: prev }));
      showToast('Could not remove. Try again.');
    }
  }, [store, showToast]);

  const buzz = () => { try { navigator.vibrate?.(12); } catch { /* not supported */ } };

  const setPrefs = useCallback(async (next) => {
    setPrefsState(next);
    try { await store.savePrefs?.(handle, next); } catch { showToast('Could not save your settings.'); }
  }, [store, handle, showToast]);

  const value = useMemo(() => (enabled ? {
    handle,
    loaded,
    prefs,
    setPrefs,
    showToast,
    quickTail: (face) => {
      const pos = buildPosition({ face, play: playFor(face, lockedPicks), stance: 'tail' });
      if (pos.error) { setSheet({ face, play: playFor(face, lockedPicks), stance: 'tail' }); return; }
      buzz();
      confirmRef.current(pos);
    },
    positions: Object.values(byId),
    positionFor: (playKey) => byId[String(playKey || '').replace(/[^A-Za-z0-9_-]/g, '_')] || null,
    lockedPicks,
    pnlPicks,
    open: (face, stance) => { setToast(null); setSheet({ face, play: playFor(face, lockedPicks), stance }); },
  } : null), [enabled, handle, loaded, prefs, setPrefs, showToast, byId, lockedPicks, pnlPicks]);

  const confirm = async (pos) => {
    const prev = byId[pos.id] || null;
    setSheet(null);
    buzz();
    if (await put(pos, prev)) {
      const verb = pos.stance === 'tail' ? 'Tailed' : 'Faded';
      showToast(`${verb} ${pos.selection} \u00b7 ${fmtU(pos.units)} at ${fmtOdds(pos.odds)}`, async () => {
        setToast(null);
        if (prev) await put(prev, pos); else await drop(pos.id, pos);
      });
    }
  };
  confirmRef.current = confirm;
  const remove = async (pos) => {
    setSheet(null);
    await drop(pos.id, pos);
    showToast(`Removed ${pos.selection}`, async () => { setToast(null); await put(pos, null); });
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {enabled && sheet ? (
        <TailFadeSheet
          {...sheet}
          existing={byId[String(sheet.face.id).replace(/[^A-Za-z0-9_-]/g, '_')] || null}
          onClose={() => setSheet(null)}
          onConfirm={confirm}
          onRemove={remove}
        />
      ) : null}
      {enabled && toast ? createPortal(
        <div className="sfm sfm-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo ? <button type="button" className="sfm-btn" onClick={toast.undo}>Undo</button> : null}
        </div>,
        document.body,
      ) : null}
    </Ctx.Provider>
  );
}

function startLabel(ms) {
  if (!Number.isFinite(ms)) return null;
  return `${new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET`;
}

function TailFadeSheet({ face, play, stance: initial, existing, onClose, onConfirm, onRemove }) {
  useMyFlowStyles();
  const [stance, setStance] = useState(existing?.stance || initial || 'tail');
  const ours = Number(face.fullUnits ?? face.units) || 0;
  const [units, setUnits] = useState(() => clampUnits(existing?.units ?? (ours > 0 ? ours : 1)));
  const pos = buildPosition({ face, play, stance, units });
  const fadeOk = canFade(face);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const game = [face.away, face.home].filter(Boolean).join(' @ ');
  const start = startLabel(face.commenceMs);
  const err = pos.error === 'started' ? 'This game has started.'
    : pos.error === 'no_price' ? 'No price for this side right now.'
    : pos.error === 'no_fade' ? 'This play cannot be faded.' : null;
  const tags = pos.error ? [] : [
    pos.vsBoard === 'with' ? `With v13${pos.level ? ` \u00b7 ${pos.level}` : ''}` : 'Against v13',
    pos.sharpsWith.length ? `With ${pos.sharpsWith.length} proven sharp${pos.sharpsWith.length === 1 ? '' : 's'}` : null,
    pos.sharpsAgainst.length ? `Against ${pos.sharpsAgainst.length} sharp${pos.sharpsAgainst.length === 1 ? '' : 's'}` : null,
    pos.phase === 'pre_lock' ? 'Before lock' : 'After lock',
  ].filter(Boolean);
  const verb = stance === 'tail' ? 'Tail' : 'Fade';
  const step = (d) => setUnits((u) => clampUnits(u + d * UNIT_STEP));

  return createPortal(
    <div className="sfm">
      <div className="sfm-scrim" onClick={onClose} />
      <div className="sfm-sheet" role="dialog" aria-modal="true" aria-label={`${verb} ${face.pickLabel}`}>
        <div className="sfm-grab" />
        <div className="sfm-seg" role="tablist">
          <button type="button" role="tab" aria-selected={stance === 'tail'} className={`sfm-btn t${stance === 'tail' ? ' on' : ''}`} onClick={() => setStance('tail')}>
            <FinMark width={15} color={stance === 'tail' ? FACE.navy : FACE.gold} />Tail
          </button>
          <button type="button" role="tab" aria-selected={stance === 'fade'} disabled={!fadeOk} title={fadeOk ? undefined : 'No price on the other side'} className={`sfm-btn f${stance === 'fade' ? ' on' : ''}`} onClick={() => setStance('fade')}>
            <ArrowLeftRight size={16} strokeWidth={2.4} />Fade
          </button>
        </div>
        <div style={{ marginTop: 16 }}>
          <div className="sfm-meta">{[face.sport, game, start ? `starts ${start}` : null].filter(Boolean).join(' \u00b7 ')}</div>
          <div className="sfm-pick">{pos.selection || (stance === 'tail' ? face.pickLabel : face.oppMarketLabel)}</div>
        </div>
        {!pos.error ? (
          <>
            <div className="sfm-px">
              <span><b>{fmtOdds(pos.odds)}</b>{pos.book ? ` \u00b7 ${pos.book}` : ''}{' \u00b7 price now'}</span>
              <span>to win <span className="sfm-win">+{payout(units, pos.odds).toFixed(2)}u</span></span>
            </div>
            <div className="sfm-step">
              <button type="button" className="sfm-btn" aria-label="Less" disabled={units <= UNIT_MIN} onClick={() => step(-1)}>{'\u2212'}</button>
              <div className="v"><b>{fmtU(units)}</b><span className="sfm-meta">{ours > 0 ? `Sharp Flow staked ${fmtU(ours)}` : 'No stake from Sharp Flow'}</span></div>
              <button type="button" className="sfm-btn" aria-label="More" disabled={units >= UNIT_MAX} onClick={() => step(1)}>+</button>
            </div>
            <div className="sfm-k" style={{ marginTop: 14 }}>This goes on your record as</div>
            <div className="sfm-tags">{tags.map((t) => <span key={t} className="sfm-tag">{t}</span>)}</div>
            <button type="button" className={`sfm-btn sfm-cta${stance === 'fade' ? ' f' : ''}`} onClick={() => onConfirm(pos)}>
              {verb} {pos.selection} {'\u00b7'} {fmtU(units)} at {fmtOdds(pos.odds)}
            </button>
          </>
        ) : <div className="sfm-err">{err}</div>}
        <div className="sfm-foot">
          <span>You can change or remove it until the start.</span>
          {existing ? <button type="button" className="sfm-btn" onClick={() => onRemove(existing)}>Remove</button> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
