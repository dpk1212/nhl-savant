/**
 * Sharp Ladder moments: the full-screen card a member sees when they open the
 * site after something happened on their ladder (the ladder starting, a step,
 * a new level, the lowest price, a friend joining or counting). Same look and
 * motion as My Flow's achievement moments.
 *
 * One read of the member's own record a few seconds after sign-in, and
 * nothing else. What to show is decided by src/lib/ladderMoments.js from the
 * same view the account card draws, so a moment never shows a price the card
 * would not. What was last seen is kept in this browser only.
 */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { FinMark } from './brand/Brand';
import LadderMedal from './LadderMedal.jsx';
import { useMyFlowStyles } from './myFlow/myFlowCss.js';
import { ladderCardView, money } from '../lib/sharpLadderCard.js';
import { ladderMomentCopy, ladderMoments, ladderSnapshot, readLadderSeen, saveLadderSeen } from '../lib/ladderMoments.js';
import { inviteLink } from '../lib/ladderInvite.js';
import { track } from '../lib/track.js';

/** Glow colour for each level, Rookie to Hall of Fame. */
const GLOW = ['#8E97D6', '#D9A06A', '#D5D9E8', '#F5B82E', '#F5B82E', '#F4F1E8'];
const WAIT_MS = 2500;

const CSS = `
.sfl-mo-price { margin-top: 14px; }
.sfl-mo-price .k { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #8A91B4; }
.sfl-mo-price .n { margin-top: 2px; font-size: 44px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; color: #F5B82E; text-shadow: 0 0 24px rgba(245,184,46,0.35); font-feature-settings: 'tnum'; }
.sfl-mo-price .n small { font-size: 15px; font-weight: 600; color: #B4BAD4; text-shadow: none; letter-spacing: 0; }
.sfl-mo-price .was { margin-top: 4px; font-size: 13px; color: #8A91B4; }
.sfl-mo-price .was s { margin-right: 6px; }
.sfl-mo-price .off { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 800; color: #2FD57E; background: rgba(47,213,126,0.13); }
.sfl-mo-pips { display: flex; justify-content: center; gap: 10px; margin-top: 14px; }
.sfl-mo-pips i { width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid rgba(180,186,212,0.35); }
.sfl-mo-pips i.in { background: #F5B82E; border-color: #F5B82E; box-shadow: 0 0 10px rgba(245,184,46,0.45); }
.sfl-mo-pips i.wait { border-style: dashed; border-color: #F5B82E; }
.sfl-mo-fine { margin: 10px 0 0; font-size: 12px; color: #8A91B4; }
`;

const SPARKS = Array.from({ length: 14 }, (_, i) => ({ a: (i / 14) * 360 + (i % 2 ? 9 : 0), d: 110 + (i % 3) * 26, s: 9 + (i % 3) * 3, t: (i % 4) * 40 }));

function Sparks({ color }) {
  return (
    <span className="sfm-sparks" aria-hidden>
      {SPARKS.map((p, i) => (
        <i key={i} style={{ '--a': `${p.a}deg`, '--d': `${p.d}px`, animationDelay: `${p.t}ms` }}>
          <FinMark width={p.s} color={i % 3 ? color : '#F4F1E8'} />
        </i>
      ))}
    </span>
  );
}

function Pips({ friends }) {
  const pips = [];
  for (let i = 0; i < friends.max; i += 1) pips.push(i < friends.counted ? 'in' : i < friends.counted + friends.waiting ? 'wait' : '');
  return (
    <div className="sfl-mo-pips" role="img" aria-label={`${friends.counted} of ${friends.max} friends counted${friends.waiting ? `, ${friends.waiting} in the wait` : ''}`}>
      {pips.map((p, i) => <i className={p} key={i} />)}
    </div>
  );
}

/** Draws one moment. Nothing in here reads data. */
export function LadderMomentView({ moment: m, origin, left = 0, onDone, onOpen }) {
  useMyFlowStyles();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);
  useEffect(() => { setCopied(false); }, [m.key]);

  const copy = ladderMomentCopy(m);
  if (!copy) return null;
  const waiting = m.kind === 'friend_waiting';
  const friend = waiting || m.kind === 'friend_counted';
  // Friends are always gold; everything else takes the colour of the member's level.
  const color = friend ? '#F5B82E' : GLOW[Math.max(0, Math.min(GLOW.length - 1, m.tierIndex))];
  const canInvite = friend && m.friends && m.friends.left > 0;
  const showNext = !friend && m.kind !== 'floor' && m.nextTier && m.progress != null;
  const copyLink = async () => {
    const base = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://sharpflowhq.com');
    try {
      await navigator.clipboard.writeText(inviteLink(base, m.friends.code));
      setCopied(true);
    } catch {
      // No clipboard here. The link is on the account page.
    }
  };

  return createPortal(
    <div className="sfm sfm-moment sfl-moment" role="dialog" aria-modal="true" aria-label={`Sharp Ladder: ${copy.title}`}>
      <style>{CSS}</style>
      <div className="sfm-mo-scrim" onClick={onDone} />
      <div className="sfm-mo-card" key={m.key}>
        <div className="sfm-mo-stage">
          <span className="sfm-mo-rays" style={{ '--c': color }} />
          {waiting ? null : <Sparks color={color} />}
          <span className="sfm-mo-medal"><LadderMedal index={m.tierIndex} size={150} lit={m.position > 0} /></span>
        </div>
        <div className="sfm-mo-k" style={{ color }}>{copy.eyebrow}</div>
        <h2 className="sfm-mo-t">{copy.title}</h2>
        {copy.chip ? <span className="sfm-mo-tier" style={{ color, borderColor: color }}>{copy.chip}</span> : null}
        {copy.price ? (
          <div className="sfl-mo-price">
            <div className="k">Your next bill</div>
            <div className="n">{money(m.nextBillCents)}<small>/{m.per}</small></div>
            {m.wasCents ? (
              <div className="was">
                <s>{money(m.wasCents)}</s>
                {m.kind === 'welcome' ? <span className="off">{m.offPercent}% off</span> : 'before'}
              </div>
            ) : null}
          </div>
        ) : null}
        {friend && m.friends ? <Pips friends={m.friends} /> : null}
        {copy.body ? <p className="sfm-mo-b">{copy.body}</p> : null}
        {showNext ? (
          <div className="sfm-mo-next">
            <div className="sfm-row"><span>Next level: {m.nextTier.name}</span><span>{m.nextTier.payments} {m.nextTier.payments === 1 ? 'payment' : 'payments'}</span></div>
            <div className="sfm-prog"><i style={{ width: `${Math.round(m.progress * 100)}%` }} /></div>
          </div>
        ) : null}
        {copy.fine ? <p className="sfl-mo-fine">{copy.fine}</p> : null}
        <div className="sfm-mo-acts">
          {canInvite
            ? <button type="button" className="sfm-btn sfm-cta" onClick={copyLink}>{copied ? 'Link copied' : 'Copy my invite link'}</button>
            : <button type="button" className="sfm-btn sfm-cta" onClick={onOpen}>See my ladder</button>}
        </div>
        <button type="button" className="sfm-btn sfm-mo-done" onClick={onDone}>{left ? `Next (${left} more)` : 'Done'}</button>
      </div>
    </div>,
    document.body,
  );
}

export default function LadderMoments() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [open, setOpen] = useState(false);

  // One look at the member's own record, a little after sign-in.
  useEffect(() => {
    let timer = null;
    let live = true;
    const stop = onAuthStateChanged(auth, (user) => {
      clearTimeout(timer);
      setQueue([]);
      const uid = user?.uid || null;
      if (!uid) return;
      timer = setTimeout(async () => {
        try {
          const snap = await getDoc(doc(db, 'ladder_members', uid));
          if (!live || auth.currentUser?.uid !== uid) return;
          const view = ladderCardView(snap.exists() ? snap.data() : null);
          const now = ladderSnapshot(view);
          if (!now) return;
          const list = ladderMoments(readLadderSeen(window.localStorage, uid), view);
          // If this browser cannot remember, do not show the same moment on every visit.
          if (!saveLadderSeen(window.localStorage, uid, now)) return;
          if (list.length) setQueue(list);
        } catch {
          // No record, no permission, offline: nothing to show.
        }
      }, WAIT_MS);
    });
    return () => { live = false; clearTimeout(timer); stop(); };
  }, []);

  // Wait for a My Flow moment to close, so two never sit on top of each other.
  const waitingToOpen = queue.length > 0 && !open;
  useEffect(() => {
    if (!queue.length) { setOpen(false); return undefined; }
    if (!waitingToOpen) return undefined;
    const check = () => { if (!document.querySelector('.sfm-moment:not(.sfl-moment)')) setOpen(true); };
    check();
    const id = setInterval(check, 1200);
    return () => clearInterval(id);
  }, [queue.length, waitingToOpen]);

  const current = open ? queue[0] : null;
  const key = current?.key || null;
  const kind = current?.kind || null;
  useEffect(() => { if (key) track('ladder_moment', { kind }); }, [key, kind]);

  const done = useCallback(() => setQueue((q) => q.slice(1)), []);
  const openLadder = useCallback(() => { setQueue([]); navigate('/account'); }, [navigate]);

  if (!current) return null;
  return <LadderMomentView moment={current} left={queue.length - 1} onDone={done} onOpen={openLadder} />;
}
