/**
 * My Flow state for the whole Sharp Flow page: the member's positions,
 * settings, the Tail / Fade sheet, toasts and achievement moments.
 * Rendered only when the preview switch is on (lib/myFlowPreview.js);
 * otherwise the context is null and every My Flow control renders nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import {
  buildPosition, canFade, clampUnits, etDate, gradePosition, indexPnl, payout, playDropped,
  scalePnlPicks, splitPlayKey, stepUnits, UNIT_MAX, UNIT_MIN,
} from '../../lib/myFlow.js';
import { gradedPositions } from '../../lib/myFlowAnalytics.js';
import { achievements } from '../../lib/myFlowAchievements.js';
import { drawAchievement, refLink, shareCanvas } from '../../lib/myFlowShareCard.js';
import { shareModel } from '../../lib/positionShare.js';
import { CONSERVATIVE_UNIT_FACTOR, UNIT_DISPLAY_SCALE } from '../../lib/unitDisplayScale.js';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { useMyFlowStyles } from './myFlowCss.js';
import { MyFlowCtx as Ctx, fmtOdds, fmtU } from './myFlowCtx.js';
import ShareSheet from './ShareSheet.jsx';

const posKey = (playKey) => String(playKey || '').replace(/[^A-Za-z0-9_-]/g, '_');

/** The raw side doc behind a play, for the team name the record file uses. */
function playFor(face, lockedPicks) {
  const { docId, sideKey } = splitPlayKey(face.id);
  const sd = lockedPicks?.[docId]?.sides?.[sideKey] || null;
  const team = sd ? (sd.peak?.team || sd.lock?.team || sd.team || null) : (face.team || null);
  return { key: face.id, team, sport: face.sport, away: face.away, home: face.home, commenceMs: face.commenceMs };
}

const tierLabel = (a) => (a.single ? 'earned' : a.tierName);

/** Final score from the live doc, when it has one. */
function finalScore(pos, lockedPicks) {
  const r = lockedPicks?.[pos.docId]?.sides?.[pos.sideKey]?.result;
  const away = Number(r?.awayScore);
  const home = Number(r?.homeScore);
  return r && r.awayScore != null && r.homeScore != null && Number.isFinite(away) && Number.isFinite(home) ? { away, home } : null;
}

/**
 * store: { load(), save(handle, pos), remove(id), savePrefs(handle, prefs),
 *          saveHandle(handle), deleteAll() }
 * The page passes a Firestore store; the preview page passes one in memory.
 * unitScale: the member's unit book ('full' or 'conservative').
 */
export function MyFlowProvider({ enabled, store, lockedPicks = null, pnlPicks = null, unitScale = UNIT_DISPLAY_SCALE.FULL, children }) {
  const [handle, setHandle] = useState(null);
  const [byId, setById] = useState({});
  const [prefs, setPrefsState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [shareId, setShareId] = useState(null);
  const toastTimer = useRef(null);
  const confirmRef = useRef(null);
  const handleRef = useRef(null);
  handleRef.current = handle;

  const boardPicks = useMemo(
    () => scalePnlPicks(pnlPicks, unitScale === UNIT_DISPLAY_SCALE.CONSERVATIVE ? CONSERVATIVE_UNIT_FACTOR : 1),
    [pnlPicks, unitScale],
  );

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

  /** toast: { text, actionLabel?, action?, ms? } */
  const showToast = useCallback((text, action = null, actionLabel = 'Undo', ms = 10000) => {
    clearTimeout(toastTimer.current);
    setToast({ text, action, actionLabel });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  const put = useCallback(async (pos, prev) => {
    setById((m) => ({ ...m, [pos.id]: pos }));
    try { await store.save(handleRef.current, pos); } catch {
      setById((m) => { const n = { ...m }; if (prev) n[pos.id] = prev; else delete n[pos.id]; return n; });
      showToast('Could not save. Try again.');
      return false;
    }
    return true;
  }, [store, showToast]);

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
    try { await store.savePrefs?.(handleRef.current, next); } catch { showToast('Could not save your settings.'); }
  }, [store, showToast]);

  // Save each result and each dropped play onto the position as soon as the
  // live docs show it, so the record holds after those docs age out.
  useEffect(() => {
    if (!enabled || !loaded || !lockedPicks) return;
    const pnlIndex = indexPnl(boardPicks);
    const now = Date.now();
    let nudge = null;
    for (const p of Object.values(byId)) {
      const patch = {};
      if (!p.settled) {
        const g = gradePosition(p, { lockedPicks, pnlIndex });
        if (g.graded) patch.settled = { side: g.sideOutcome, at: now };
      }
      if (!p.dropped && playDropped(p, lockedPicks)) patch.dropped = { at: now };
      if (Object.keys(patch).length) put({ ...p, ...patch }, p);
      if (patch.settled && p.sharedAt) nudge = nudge || { ...p, ...patch };
    }
    if (nudge) {
      const g = gradePosition(nudge, { lockedPicks, pnlIndex });
      const word = g.outcome === 'WIN' ? 'cashed' : g.outcome === 'LOSS' ? 'lost' : 'pushed';
      setTimeout(() => showToast(`Your ${nudge.selection} ${nudge.stance} ${word}. Share the receipt?`, () => { setToast(null); setShareId(nudge.id); }, 'Share', 14000), 600);
    }
  }, [enabled, loaded, lockedPicks, boardPicks, byId, put, showToast]);

  const positions = useMemo(() => Object.values(byId), [byId]);
  const graded = useMemo(
    () => (enabled ? gradedPositions({ positions, pnlPicks: boardPicks, lockedPicks }) : []),
    [enabled, positions, boardPicks, lockedPicks],
  );
  const today = etDate(Date.now());
  const ach = useMemo(() => (enabled ? achievements(graded, boardPicks, today) : []), [enabled, graded, boardPicks, today]);
  const newCount = useMemo(() => {
    const since = prefs?.seenAt || 0;
    return positions.filter((p) => p.settled?.at > since).length;
  }, [positions, prefs]);

  const shareAchievement = useCallback(async (a) => {
    const canvas = document.createElement('canvas');
    drawAchievement(canvas, { handle: handleRef.current, achievement: a });
    const r = await shareCanvas(canvas, { filename: `my-flow-${a.id}.png`, text: `${a.name} (${tierLabel(a)}) on Sharp Flow. ${refLink(handleRef.current)}` });
    if (r === 'downloaded') showToast('Image saved. Post it anywhere.', null);
  }, [showToast]);

  // Achievement moments: the first load sets a quiet baseline; after that a
  // newly earned tier gets a toast with Share.
  useEffect(() => {
    if (!enabled || !loaded || !prefs || !ach.length) return;
    const now = Object.fromEntries(ach.map((a) => [a.id, a.tier]));
    if (!prefs.seenAch) { setPrefs({ ...prefs, seenAch: now }); return; }
    const fresh = ach.filter((a) => a.tier > (prefs.seenAch[a.id] || 0));
    if (!fresh.length) return;
    const top = fresh[0];
    const more = fresh.length - 1;
    setPrefs({ ...prefs, seenAch: { ...prefs.seenAch, ...now } });
    setTimeout(() => {
      showToast(`Achievement: ${top.name}, ${tierLabel(top)}${more ? ` (+${more} more)` : ''}`, () => shareAchievement(top), 'Share', 12000);
    }, 1200);
  }, [enabled, loaded, prefs, ach, setPrefs, showToast, shareAchievement]);

  const value = useMemo(() => (enabled ? {
    handle,
    loaded,
    prefs,
    setPrefs,
    showToast,
    unitScale,
    positions,
    graded,
    achievements: ach,
    newCount,
    lockedPicks,
    pnlPicks: boardPicks,
    positionFor: (playKey) => byId[posKey(playKey)] || null,
    open: (face, stance) => { setToast(null); setSheet({ face, play: playFor(face, lockedPicks), stance }); },
    quickTail: (face) => {
      const pos = buildPosition({ face, play: playFor(face, lockedPicks), stance: 'tail' });
      if (pos.error) { setSheet({ face, play: playFor(face, lockedPicks), stance: 'tail' }); return; }
      buzz();
      confirmRef.current(pos);
    },
    updatePosition: (id, patch) => { const p = byId[id]; if (p) put({ ...p, ...patch }, p); },
    markSeen: () => { if (prefs) setPrefs({ ...prefs, seenAt: Date.now() }); },
    shareAchievement,
    share: (id) => { setToast(null); setSheet(null); setShareId(id); },
    saveHandle: async (h) => {
      const saved = await store.saveHandle?.(h);
      if (saved) setHandle(saved);
      return saved;
    },
    deleteAll: async () => {
      await store.deleteAll?.();
      setById({});
      setPrefsState(null);
    },
  } : null), [enabled, handle, loaded, prefs, setPrefs, showToast, unitScale, positions, graded, ach, newCount, byId, lockedPicks, boardPicks, put, store, shareAchievement]);

  const shareTarget = shareId ? byId[shareId] || null : null;
  const shareM = useMemo(() => (shareTarget ? shareModel(
    gradePosition(shareTarget, { lockedPicks, pnlIndex: indexPnl(boardPicks) }),
    { handle, graded, score: finalScore(shareTarget, lockedPicks) },
  ) : null), [shareTarget, lockedPicks, boardPicks, handle, graded]);

  const confirm = async (pos) => {
    const prev = byId[pos.id] || null;
    const next = prev && prev.stance === pos.stance && Number.isFinite(prev.myOdds) ? { ...pos, myOdds: prev.myOdds } : pos;
    setSheet(null);
    buzz();
    if (await put(next, prev)) {
      const verb = next.stance === 'tail' ? 'Tailed' : 'Faded';
      showToast(`${verb} ${next.selection} \u00b7 ${fmtU(next.units)} at ${fmtOdds(next.odds)}`, async () => {
        setToast(null);
        if (prev) await put(prev, next); else await drop(next.id, next);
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
          existing={byId[posKey(sheet.face.id)] || null}
          onClose={() => setSheet(null)}
          onConfirm={confirm}
          onRemove={remove}
        />
      ) : null}
      {enabled && shareM ? (
        <ShareSheet
          model={shareM}
          onClose={() => setShareId(null)}
          onShared={() => { if (shareTarget && !shareTarget.sharedAt) put({ ...shareTarget, sharedAt: Date.now() }, shareTarget); }}
          notify={(t) => showToast(t, null, 'Undo', 4000)}
        />
      ) : null}
      {enabled && toast ? createPortal(
        <div className="sfm sfm-toast" role="status">
          <span>{toast.text}</span>
          {toast.action ? <button type="button" className="sfm-btn" onClick={toast.action}>{toast.actionLabel}</button> : null}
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
  const ours = Number(face.units ?? face.fullUnits) || 0;
  const [units, setUnits] = useState(() => clampUnits(existing?.units ?? (ours > 0 ? ours : 1)));
  const pos = buildPosition({ face, play, stance, units });
  const fadeOk = canFade(face);
  const dropped = existing?.dropped;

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
        {dropped ? <div className="sfm-dropnote">Sharp Flow dropped this play. Your position stands and is graded on the game.</div> : null}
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
              <button type="button" className="sfm-btn" aria-label="Less" disabled={units <= UNIT_MIN} onClick={() => setUnits((u) => stepUnits(u, -1))}>{'\u2212'}</button>
              <div className="v"><b>{fmtU(units)}</b><span className="sfm-meta">{ours > 0 ? `Sharp Flow staked ${fmtU(ours)}` : 'No stake from Sharp Flow'}</span></div>
              <button type="button" className="sfm-btn" aria-label="More" disabled={units >= UNIT_MAX} onClick={() => setUnits((u) => stepUnits(u, 1))}>+</button>
            </div>
            <div className="sfm-k" style={{ marginTop: 14 }}>This goes on your record as</div>
            <div className="sfm-tags">{tags.map((t) => <span key={t} className="sfm-tag">{t}</span>)}</div>
            <button type="button" className={`sfm-btn sfm-cta${stance === 'fade' ? ' f' : ''}`} onClick={() => onConfirm(pos)}>
              {verb} {pos.selection} {'\u00b7'} {fmtU(units)} at {fmtOdds(pos.odds)}
            </button>
          </>
        ) : <div className="sfm-err">{err}</div>}
        <div className="sfm-foot">
          <span>Got a different price at your book? Set it in My Flow.</span>
          {existing ? <button type="button" className="sfm-btn" onClick={() => onRemove(existing)}>Remove</button> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
