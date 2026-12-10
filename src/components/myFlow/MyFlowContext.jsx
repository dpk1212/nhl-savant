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
import { proofFromFace } from '../../lib/shareProof.js';
import { getCardRecords } from '../../lib/cardRecords.js';
import { contestWeek, inboxItems, lineFor, previousWeek, rowFor, standing } from '../../lib/myFlowBoard.js';
import { CONSERVATIVE_UNIT_FACTOR, UNIT_DISPLAY_SCALE } from '../../lib/unitDisplayScale.js';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { useMyFlowStyles } from './myFlowCss.js';
import { MyFlowCtx as Ctx, fmtOdds, fmtU } from './myFlowCtx.js';
import ShareSheet from './ShareSheet.jsx';
import { track } from '../../lib/track.js';
import Moments from './Moments.jsx';

const posKey = (playKey) => String(playKey || '').replace(/[^A-Za-z0-9_-]/g, '_');

/** The raw side doc behind a play, for the team name the record file uses. */
function playFor(face, lockedPicks) {
  const { docId, sideKey } = splitPlayKey(face.id);
  const sd = lockedPicks?.[docId]?.sides?.[sideKey] || null;
  const team = sd ? (sd.peak?.team || sd.lock?.team || sd.team || null) : (face.team || null);
  return { key: face.id, team, sport: face.sport, away: face.away, home: face.home, commenceMs: face.commenceMs };
}

/** The card's proof right now; never throws. */
function proofNow(face) {
  try { return proofFromFace(face, getCardRecords()); } catch { return null; }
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
const BOARD_URL = '/api/my-flow-board.json';
const MOMENTS_PER_VISIT = 2;

/** The hourly standings, re-read every ten minutes. */
function useRemoteBoard(on) {
  const [board, setBoard] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const load = () => fetch(`${BOARD_URL}?t=${Math.floor(Date.now() / 600000)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (live && b && b.v === 1) setBoard(b); })
      .catch(() => {});
    load();
    const t = setInterval(load, 600000);
    return () => { live = false; clearInterval(t); };
  }, [on]);
  return board;
}

/** Earned achievement count and current winning-day run, for the live row. */
function liveExtras(graded, ach, today) {
  const net = new Map();
  for (const p of graded) net.set(p.date, (net.get(p.date) || 0) + p.profit);
  let st = 0;
  for (const d of [...net.keys()].filter((x) => x <= today).sort().reverse()) {
    if (net.get(d) > 0) st++;
    else break;
  }
  return { b: ach.filter((a) => a.tier > 0).length, st };
}

/**
 * board: pass an object (or null) to skip loading the hourly standings;
 * the preview page passes a sample.
 */
export function MyFlowProvider({ enabled, store, lockedPicks = null, pnlPicks = null, unitScale = UNIT_DISPLAY_SCALE.FULL, board: boardProp, memberKey = null, children }) {
  const [handle, setHandle] = useState(null);
  const [byId, setById] = useState({});
  const [prefs, setPrefsState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [shareId, setShareId] = useState(null);
  const [shareFace, setShareFace] = useState(null);
  const [moments, setMoments] = useState([]);
  const remoteBoard = useRemoteBoard(enabled && boardProp === undefined);
  const board = boardProp !== undefined ? boardProp : remoteBoard;
  const toastTimer = useRef(null);
  const confirmRef = useRef(null);
  const removeRef = useRef(null);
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
      prefsRef.current = d.prefs || null;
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
    try { await store.save(handleRef.current, pos, prev); } catch {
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

  // Takes a value or an updater; updates made in the same render compose.
  const prefsRef = useRef(null);
  const setPrefs = useCallback(async (next) => {
    const value = typeof next === 'function' ? next(prefsRef.current) : next;
    prefsRef.current = value;
    setPrefsState(value);
    try { await store.savePrefs?.(handleRef.current, value); } catch { showToast('Could not save your settings.'); }
  }, [store, showToast]);
  // Two moments a visit at most; the rest wait in the inbox.
  const shownMoments = useRef(new Set());
  const queueMoments = useCallback((list) => {
    const room = Math.max(0, MOMENTS_PER_VISIT - shownMoments.current.size);
    const fresh = list.filter((m) => !shownMoments.current.has(m.key)).slice(0, room);
    fresh.forEach((m) => { shownMoments.current.add(m.key); track('my_flow_moment', { kind: m.kind, id: m.a?.id || m.key }); });
    if (fresh.length) setMoments((q) => [...q, ...fresh]);
  }, []);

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
    track('share', {
      method: r === 'shared' ? 'native' : r === 'downloaded' ? 'download' : (r || 'native'),
      content_type: 'my_flow_achievement',
      item_id: a?.id || 'achievement',
    });
    if (r === 'downloaded') showToast('Image saved. Post it anywhere.', null);
  }, [showToast]);

  // Achievement moments: the first load sets a quiet baseline; after that a
  // newly earned tier gets a toast with Share.
  useEffect(() => {
    if (!enabled || !loaded || !prefs || !ach.length) return;
    const now = Object.fromEntries(ach.map((a) => [a.id, a.tier]));
    if (!prefs.seenAch) { setPrefs((p) => ({ ...p, seenAch: now })); return; }
    const fresh = ach.filter((a) => a.tier > (prefs.seenAch[a.id] || 0));
    if (!fresh.length) return;
    const at = Date.now();
    const items = fresh.map((a) => ({ id: `ach:${a.id}:${a.tier}`, kind: 'ach', at, title: `${a.name}, ${tierLabel(a)}`, body: `${a.value} ${a.unit}`, achId: a.id }));
    setPrefs((p) => ({ ...p, seenAch: { ...p.seenAch, ...now }, feed: [...(p.feed || []), ...items].slice(-30) }));
    setTimeout(() => queueMoments(fresh.slice(0, 3).map((a) => ({ kind: 'ach', key: `ach:${a.id}:${a.tier}`, a }))), 900);
  }, [enabled, loaded, prefs, ach, setPrefs, queueMoments]);

  const week = useMemo(() => contestWeek(Date.parse(`${today}T17:00:00Z`)), [today]);
  const live = useMemo(() => {
    if (!enabled || !handle) return null;
    return { ...rowFor(handle, graded, week.start, today), ...liveExtras(graded, ach, today) };
  }, [enabled, handle, graded, ach, week, today]);
  const stand = useMemo(() => {
    if (!enabled || !handle) return null;
    const base = board || { entries: [], line: lineFor(pnlPicks, week.start, today), week };
    return { ...standing(base, handle, live, memberKey), key: memberKey, week: base.week || week, live: !board, rarity: board?.rarity || null, board };
  }, [enabled, handle, board, live, pnlPicks, week, today, memberKey]);

  // The week that just ended, once: how the member did against the line.
  useEffect(() => {
    if (!enabled || !loaded || !prefs || !handle) return;
    const last = previousWeek(Date.now());
    if (prefs.seenWeek === last.start) return;
    const mine = rowFor(handle, graded, last.start, last.end);
    const line = board?.lastWeek?.start === last.start ? board.lastWeek.line : lineFor(pnlPicks, last.start, last.end);
    const top = board?.lastWeek?.start === last.start ? board.lastWeek.top : [];
    const place = top.findIndex((r) => r.h === handle);
    let item = null;
    if (mine.n) {
      const beat = mine.u > line.units;
      item = {
        id: `week:${last.start}`, kind: 'week', at: Date.now(),
        title: beat ? `You beat the sharps \u00b7 ${last.label}` : `${last.label} \u00b7 Sharp Flow kept the line`,
        body: `You ${mine.u > 0 ? '+' : ''}${mine.u}u (${mine.rec}), Sharp Flow ${line.units > 0 ? '+' : ''}${line.units}u`,
        units: mine.u,
      };
      const m = { kind: 'week', key: item.id, week: last, mine, line, beat, place: place >= 0 ? place + 1 : null };
      setTimeout(() => queueMoments([m]), 1400);
    }
    setPrefs((p) => ({ ...p, seenWeek: last.start, ...(item ? { feed: [...(p.feed || []), item].slice(-30) } : {}) }));
  }, [enabled, loaded, prefs, handle, graded, board, pnlPicks, setPrefs, queueMoments]);

  const inbox = useMemo(() => (enabled ? inboxItems({ graded, feed: prefs?.feed || [], now: Date.now() }) : []), [enabled, graded, prefs]);
  const inboxUnread = inbox.filter((x) => x.at > (prefs?.inboxSeenAt || 0)).length;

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
    open: (face, stance) => { setToast(null); setSheet({ face, play: playFor(face, lockedPicks), stance, proof: proofNow(face) }); },
    quickTail: (face) => {
      const pos = buildPosition({ face, play: playFor(face, lockedPicks), stance: 'tail', proof: proofNow(face) });
      if (pos.error) { setSheet({ face, play: playFor(face, lockedPicks), stance: 'tail', proof: proofNow(face) }); return; }
      buzz();
      confirmRef.current(pos);
    },
    removePosition: (pos) => removeRef.current?.(pos),
    updatePosition: (id, patch) => { const p = byId[id]; if (p) put({ ...p, ...patch }, p); },
    markSeen: () => { if (prefs) setPrefs((p) => ({ ...p, seenAt: Date.now() })); },
    shareAchievement,
    standing: stand,
    week,
    inbox,
    inboxUnread,
    markInboxSeen: () => { if (prefs) setPrefs((p) => ({ ...p, inboxSeenAt: Date.now() })); },
    showMoment: (m) => queueMoments([m]),
    share: (id, face = null) => { setToast(null); setSheet(null); setShareFace(face); setShareId(id); },
    saveHandle: async (h) => {
      const saved = await store.saveHandle?.(h);
      if (saved) setHandle(saved);
      return saved;
    },
    deleteAll: async () => {
      await store.deleteAll?.();
      setById({});
      prefsRef.current = null;
      setPrefsState(null);
    },
  } : null), [enabled, handle, loaded, prefs, setPrefs, showToast, unitScale, positions, graded, ach, newCount, byId, lockedPicks, boardPicks, put, store, shareAchievement, stand, week, inbox, inboxUnread, queueMoments]);

  const shareTarget = shareId ? byId[shareId] || null : null;
  const shareM = useMemo(() => {
    if (!shareTarget) return null;
    const fresh = shareFace ? proofNow(shareFace) : null;
    const pos = fresh ? { ...shareTarget, proof: { ...fresh, ours: fresh.ours || shareTarget.proof?.ours || null } } : shareTarget;
    return shareModel(
      gradePosition(pos, { lockedPicks, pnlIndex: indexPnl(boardPicks) }),
      { handle, graded, score: finalScore(shareTarget, lockedPicks) },
    );
  }, [shareTarget, shareFace, lockedPicks, boardPicks, handle, graded]);

  const confirm = async (pos) => {
    const prev = byId[pos.id] || null;
    const next = prev && prev.stance === pos.stance && Number.isFinite(prev.myOdds) ? { ...pos, myOdds: prev.myOdds } : pos;
    setSheet(null);
    buzz();
    if (await put(next, prev)) {
      track(next.stance === 'tail' ? 'my_flow_tail' : 'my_flow_fade', { sport: next.sport, market: next.marketType, units: next.units, edit: !!prev });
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
    track('my_flow_remove', { sport: pos.sport, market: pos.marketType });
    await drop(pos.id, pos);
    showToast(`Removed ${pos.selection}`, async () => { setToast(null); await put(pos, null); });
  };
  removeRef.current = remove;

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
          onClose={() => { setShareId(null); setShareFace(null); }}
          onShared={() => { if (shareTarget && !shareTarget.sharedAt) put({ ...shareTarget, sharedAt: Date.now() }, shareTarget); }}
          notify={(t) => showToast(t, null, 'Undo', 4000)}
        />
      ) : null}
      {enabled && moments.length ? (
        <Moments
          moment={moments[0]}
          handle={handle}
          rarity={board?.rarity || null}
          onShareAchievement={shareAchievement}
          onDone={() => setMoments((q) => q.slice(1))}
          left={moments.length - 1}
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

function TailFadeSheet({ face, play, stance: initial, proof = null, existing, onClose, onConfirm, onRemove }) {
  useMyFlowStyles();
  const [stance, setStance] = useState(existing?.stance || initial || 'tail');
  const ours = Number(face.units ?? face.fullUnits) || 0;
  const [units, setUnits] = useState(() => clampUnits(existing?.units ?? (ours > 0 ? ours : 1)));
  const pos = buildPosition({ face, play, stance, units, proof });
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
        {existing ? (
          <button type="button" className="sfm-btn sfm-remove" onClick={() => onRemove(existing)}>Remove from My Flow</button>
        ) : null}
        <div className="sfm-foot">
          <span>Got a different price at your book? Set it in My Flow.</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
