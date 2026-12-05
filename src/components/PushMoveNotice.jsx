import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { onesignalGetPushStatus } from '../lib/onesignal';
import {
  clearPushMoveNotice,
  isIosDevice,
  noteOldPush,
  pushIsOnHere,
  pushMoveNoticePending,
  shouldShowPushMoveNotice,
} from '../lib/pushMoveNotice';
import { consumeRetireReturn, retireOldPushWhenReady } from '../lib/oldPushRetire';

/**
 * One-time notice for members who had lock alerts on at nhlsavant.com.
 * Alerts have to be turned on again at this address. Shown only to
 * visitors the forward flagged; gone once alerts are on here or it is closed.
 */
export default function PushMoveNotice() {
  const location = useLocation();
  const [pending, setPending] = useState(() => {
    // Before anything clears the notice flag: remember that this browser had
    // alerts on at the old address, and finish a trip back from there.
    noteOldPush();
    consumeRetireReturn();
    return pushMoveNoticePending();
  });
  const [status, setStatus] = useState(null);

  // Alerts already on here, old ones still on there: this browser would get
  // every alert twice. One short trip to the old address switches those off.
  useEffect(() => {
    retireOldPushWhenReady({
      getStatus: onesignalGetPushStatus,
      ios: isIosDevice(),
      tries: 2,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!pending) return undefined;
    let cancelled = false;
    onesignalGetPushStatus()
      .then((s) => {
        if (cancelled) return;
        setStatus(s);
        if (pushIsOnHere(s)) {
          clearPushMoveNotice();
          setPending(false);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pending, location.pathname]);

  if (!shouldShowPushMoveNotice({ pending, status, pathname: location.pathname })) return null;

  const close = () => {
    clearPushMoveNotice();
    setPending(false);
  };

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '1rem',
        transform: 'translateX(-50%)',
        width: 'min(34rem, calc(100vw - 1.5rem))',
        zIndex: 9000,
        background: '#0F172A',
        border: '1px solid rgba(212, 175, 55, 0.55)',
        borderRadius: '12px',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
        padding: '0.875rem 1rem',
        color: '#E2E8F0',
        display: 'flex',
        gap: '0.75rem',
        alignItems: 'flex-start',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: '0.938rem', marginBottom: '0.25rem' }}>
          Turn lock alerts back on
        </div>
        <div style={{ fontSize: '0.813rem', lineHeight: 1.45, color: '#94A3B8' }}>
          We moved to SharpFlowHQ.com. Your browser treats it as a new site, so alerts need to be
          turned on here once.
          {isIosDevice() ? ' On iPhone, add SharpFlowHQ.com to your Home Screen first.' : ''}
        </div>
        <Link
          to="/account"
          style={{
            display: 'inline-block',
            marginTop: '0.625rem',
            padding: '0.45rem 0.9rem',
            background: 'linear-gradient(135deg, #D4AF37 0%, #FFD700 50%, #D4AF37 100%)',
            borderRadius: '8px',
            color: '#0A0E27',
            fontSize: '0.813rem',
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Turn on alerts
        </Link>
      </div>
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        style={{
          background: 'transparent',
          border: 'none',
          color: '#94A3B8',
          fontSize: '1.125rem',
          lineHeight: 1,
          cursor: 'pointer',
          padding: '0.125rem 0.25rem',
        }}
      >
        ×
      </button>
    </div>
  );
}
