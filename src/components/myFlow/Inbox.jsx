/**
 * The bell on My Flow: results as they are graded, achievements and the
 * weekly result, newest first. Opening it marks everything read.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Bell, Check, Minus, Trophy, X } from 'lucide-react';
import { useMyFlowStyles } from './myFlowCss.js';

const ago = (ms, now) => {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
};

const ICON = { win: Check, loss: X, push: Minus, ach: Award, week: Trophy };

export function InboxBell({ unread, onOpen }) {
  return (
    <button type="button" className="sfm-btn sfm-gear sfm-bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={onOpen}>
      <Bell size={16} />
      {unread ? <span className="n">{unread > 9 ? '9+' : unread}</span> : null}
    </button>
  );
}

export default function Inbox({ items, seenAt, amt, onClose, onShare }) {
  useMyFlowStyles();
  const [now] = useState(() => Date.now());
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="sfm">
      <div className="sfm-scrim" onClick={onClose} />
      <div className="sfm-sheet sfm-inbox" role="dialog" aria-modal="true" aria-label="Notifications">
        <div className="sfm-grab" />
        <div className="sfm-share-h"><h2>Notifications</h2><button type="button" className="sfm-btn sfm-link" onClick={onClose}>Close</button></div>
        {items.length ? items.map((x) => {
          const Icon = ICON[x.kind] || Bell;
          const fresh = x.at > (seenAt || 0);
          return (
            <div key={x.id} className={`sfm-note ${x.kind}${fresh ? ' fresh' : ''}`}>
              <span className="ic"><Icon size={15} strokeWidth={2.6} /></span>
              <span className="tx">
                <b>{x.title}</b>
                <span className="sfm-meta">{x.body}</span>
              </span>
              <span className="rt">
                {Number.isFinite(x.units) && x.kind !== 'week' ? <b className={x.units > 0 ? 'w' : x.units < 0 ? 'l' : ''}>{amt(x.units)}</b> : null}
                <span className="sfm-meta">{ago(x.at, now)}</span>
                {x.posId && x.kind === 'win' ? <button type="button" className="sfm-btn sfm-mini" onClick={() => onShare(x.posId)}>Share</button> : null}
              </span>
            </div>
          );
        }) : <div className="sfm-empty">Results, achievements and your weekly finish show up here.</div>}
      </div>
    </div>,
    document.body,
  );
}
